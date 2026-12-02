/**
 * Multi-user Lark MCP gateway for Kingwork (same company tenant, many employees).
 *
 * Kingwork → Bearer MCP_AUTH_TOKEN + X-Kingwork-User-Id
 *   → lookup / refresh that user's Lark UAT
 *   → proxy /mcp to upstream lark-mcp with Authorization: Bearer <UAT>
 *
 * Employees bind Lark via browser OAuth:
 *   GET /oauth/start?user_id=<kingworkUserId>  (Bearer required)
 *   GET /oauth/callback                        (Lark redirect, public)
 *   GET /oauth/status?user_id=...              (Bearer required)
 *   POST /oauth/unbind?user_id=...             (Bearer required)
 */
import http from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadDotEnv } from './env.mjs'
import { createTokenStore } from './token-store.mjs'
import { createOAuth } from './oauth.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
loadDotEnv(resolve(__dirname, '../.env'))

const GATEWAY_HOST = process.env.GATEWAY_HOST || '0.0.0.0'
const GATEWAY_PORT = Number(process.env.GATEWAY_PORT || 3200)
const UPSTREAM =
  process.env.UPSTREAM_URL ||
  `http://${process.env.UPSTREAM_HOST || '127.0.0.1'}:${process.env.UPSTREAM_PORT || 3201}`
const MCP_PATH = '/mcp'
const USER_HEADER = (process.env.KINGWORK_USER_HEADER || 'x-kingwork-user-id').toLowerCase()
const TOKEN = (process.env.MCP_AUTH_TOKEN || '').trim()
const APP_ID = (process.env.APP_ID || '').trim()
const APP_SECRET = (process.env.APP_SECRET || '').trim()
const LARK_DOMAIN = (process.env.LARK_DOMAIN || 'https://open.larksuite.com').replace(/\/$/, '')
const PUBLIC_BASE_URL = (
  process.env.PUBLIC_BASE_URL || `http://127.0.0.1:${GATEWAY_PORT}`
).replace(/\/$/, '')
const OAUTH_REDIRECT_URI =
  (process.env.OAUTH_REDIRECT_URI || `${PUBLIC_BASE_URL}/oauth/callback`).trim()
const OAUTH_SCOPE = (process.env.OAUTH_SCOPE || '').trim()
const TOKEN_STORE_PATH =
  process.env.TOKEN_STORE_PATH || resolve(__dirname, '../.data/user-tokens.json')

if (!TOKEN || TOKEN === 'changeme') {
  console.error('[gateway] MCP_AUTH_TOKEN must be set to a non-default secret in .env')
  process.exit(1)
}
if (!APP_ID || !APP_SECRET) {
  console.error('[gateway] APP_ID and APP_SECRET are required')
  process.exit(1)
}

const tokenStore = createTokenStore(TOKEN_STORE_PATH)
const oauth = createOAuth({
  appId: APP_ID,
  appSecret: APP_SECRET,
  domain: LARK_DOMAIN,
  redirectUri: OAUTH_REDIRECT_URI,
  stateSecret: TOKEN,
  tokenStore,
  scope: OAUTH_SCOPE || undefined,
})

function safeEqual(a, b) {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

function html(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(body)
}

function unauthorized(res, detail) {
  res.writeHead(401, {
    'Content-Type': 'application/json',
    'WWW-Authenticate': 'Bearer',
  })
  res.end(JSON.stringify({ error: 'unauthorized', detail }))
}

function checkBearer(req) {
  const header = req.headers.authorization || ''
  const [scheme, value] = header.split(' ')
  if (scheme?.toLowerCase() !== 'bearer' || !value) return false
  return safeEqual(value, TOKEN)
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolveBody(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function getUserId(req, url) {
  return (
    url.searchParams.get('user_id') ||
    req.headers[USER_HEADER] ||
    ''
  )
    .toString()
    .trim()
}

function auditRpc(buf, userId) {
  try {
    const msg = JSON.parse(buf.toString('utf8') || '{}')
    const method = msg.method || ''
    if (method === 'tools/call') {
      const name = msg.params?.name || '?'
      console.log(
        `[audit] ${new Date().toISOString()} user=${userId} tools/call name=${name} id=${msg.id ?? '-'}`,
      )
    } else if (method) {
      console.log(
        `[audit] ${new Date().toISOString()} user=${userId} ${method} id=${msg.id ?? '-'}`,
      )
    }
  } catch {
    /* ignore */
  }
}

function proxyToUpstream(req, res, { pathWithQuery, method, headers, body }) {
  const upstreamUrl = new URL(pathWithQuery, UPSTREAM)
  const upstreamReq = http.request(
    upstreamUrl,
    { method, headers },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers)
      upstreamRes.pipe(res)
    },
  )
  upstreamReq.on('error', (err) => {
    console.error('[gateway] upstream error:', err.message)
    if (!res.headersSent) {
      json(res, 502, { error: 'upstream_unavailable', detail: err.message })
    }
  })
  if (body) upstreamReq.end(body)
  else req.pipe(upstreamReq)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)

  if (req.method === 'GET' && url.pathname === '/health') {
    json(res, 200, {
      status: 'ok',
      mode: 'multi_user',
      upstream: UPSTREAM,
      oauthRedirectUri: OAUTH_REDIRECT_URI,
      userHeader: USER_HEADER,
    })
    return
  }

  // --- OAuth: public callback ---
  if (req.method === 'GET' && url.pathname === '/oauth/callback') {
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state')
    const err = url.searchParams.get('error')
    if (err) {
      html(
        res,
        400,
        `<h1>Lark 授权失败</h1><p>${err}</p><p>可关闭此窗口回到 Kingwork 重试。</p>`,
      )
      return
    }
    if (!code || !state) {
      html(res, 400, '<h1>缺少 code/state</h1>')
      return
    }
    try {
      const result = await oauth.handleCallback(code, state)
      console.log(`[oauth] bound user=${result.userId} scopes=${(result.scopes || []).length}`)
      html(
        res,
        200,
        `<h1>Lark 绑定成功</h1><p>用户 ${result.userId} 已授权。</p><p>请关闭此窗口，回到 Kingwork 继续。</p>`,
      )
    } catch (e) {
      console.error('[oauth] callback error:', e.message)
      html(res, 500, `<h1>绑定失败</h1><pre>${e.message}</pre>`)
    }
    return
  }

  // --- OAuth: authenticated endpoints ---
  if (url.pathname === '/oauth/start' && req.method === 'GET') {
    if (!checkBearer(req)) {
      unauthorized(res, 'Missing or invalid Authorization Bearer token')
      return
    }
    const userId = getUserId(req, url)
    if (!userId) {
      json(res, 400, { error: 'user_id_required', detail: 'Pass user_id query or X-Kingwork-User-Id' })
      return
    }
    try {
      const location = oauth.buildStartUrl(userId)
      res.writeHead(302, { Location: location })
      res.end()
    } catch (e) {
      json(res, 500, { error: 'oauth_start_failed', detail: e.message })
    }
    return
  }

  if (url.pathname === '/oauth/status' && req.method === 'GET') {
    if (!checkBearer(req)) {
      unauthorized(res, 'Missing or invalid Authorization Bearer token')
      return
    }
    const userId = getUserId(req, url)
    if (!userId) {
      json(res, 400, { error: 'user_id_required' })
      return
    }
    json(res, 200, {
      ...tokenStore.status(userId),
      bindUrl: `${PUBLIC_BASE_URL}/oauth/start?user_id=${encodeURIComponent(userId)}`,
    })
    return
  }

  if (url.pathname === '/oauth/unbind' && (req.method === 'POST' || req.method === 'DELETE')) {
    if (!checkBearer(req)) {
      unauthorized(res, 'Missing or invalid Authorization Bearer token')
      return
    }
    const userId = getUserId(req, url)
    if (!userId) {
      json(res, 400, { error: 'user_id_required' })
      return
    }
    const ok = tokenStore.delete(userId)
    json(res, 200, { unbound: ok, userId })
    return
  }

  // --- MCP proxy ---
  const isMcp =
    url.pathname === MCP_PATH || url.pathname.startsWith(`${MCP_PATH}/`)
  if (!isMcp) {
    json(res, 404, { error: 'not_found' })
    return
  }

  if (!checkBearer(req)) {
    unauthorized(res, 'Missing or invalid Authorization Bearer token')
    return
  }

  const userId = (req.headers[USER_HEADER] || '').toString().trim()
  if (!userId) {
    json(res, 400, {
      error: 'kingwork_user_required',
      detail: `Send header ${USER_HEADER} with the logged-in Kingwork user id`,
    })
    return
  }

  let uat = await oauth.refreshIfNeeded(userId)
  if (!uat) {
    json(res, 403, {
      error: 'lark_not_bound',
      detail: 'This Kingwork user has not authorized Lark, or the token expired without refresh',
      userId,
      bindUrl: `${PUBLIC_BASE_URL}/oauth/start?user_id=${encodeURIComponent(userId)}`,
    })
    return
  }

  const headers = { ...req.headers }
  delete headers.host
  // Upstream is started with the oauth flag off. It then uses this Bearer as the
  // Lark user_access_token for tools/call. Do not send MCP_AUTH_TOKEN here.
  headers.authorization = `Bearer ${uat}`
  // Do not forward Kingwork shared secret or user id to Lark upstream
  delete headers[USER_HEADER]

  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
    const body = await readBody(req)
    auditRpc(body, userId)
    headers['content-length'] = String(Buffer.byteLength(body))
    proxyToUpstream(req, res, {
      pathWithQuery: url.pathname + url.search,
      method: req.method,
      headers,
      body,
    })
    return
  }

  proxyToUpstream(req, res, {
    pathWithQuery: url.pathname + url.search,
    method: req.method,
    headers,
  })
})

server.listen(GATEWAY_PORT, GATEWAY_HOST, () => {
  console.log(`[gateway] multi-user mode http://${GATEWAY_HOST}:${GATEWAY_PORT}`)
  console.log(`[gateway] mcp      http://${GATEWAY_HOST}:${GATEWAY_PORT}/mcp`)
  console.log(`[gateway] health   http://${GATEWAY_HOST}:${GATEWAY_PORT}/health`)
  console.log(`[gateway] oauth    redirect=${OAUTH_REDIRECT_URI}`)
  console.log(`[gateway] tokens   ${TOKEN_STORE_PATH}`)
  console.log(`[gateway] user hdr ${USER_HEADER}`)
})
