/**
 * Bearer gateway in front of @larksuiteoapi/lark-mcp streamable HTTP.
 * Kingwork connects here; Lark App credentials stay on the upstream process.
 */
import http from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
loadDotEnv(resolve(__dirname, '../.env'))

const GATEWAY_HOST = process.env.GATEWAY_HOST || '0.0.0.0'
const GATEWAY_PORT = Number(process.env.GATEWAY_PORT || 3200)
const UPSTREAM =
  process.env.UPSTREAM_URL ||
  `http://${process.env.UPSTREAM_HOST || '127.0.0.1'}:${process.env.UPSTREAM_PORT || 3201}`
const MCP_PATH = '/mcp'
const TOKEN = (process.env.MCP_AUTH_TOKEN || '').trim()

if (!TOKEN || TOKEN === 'changeme') {
  console.error('[gateway] MCP_AUTH_TOKEN must be set to a non-default secret in .env')
  process.exit(1)
}

function loadDotEnv(path) {
  if (!existsSync(path)) return
  const text = readFileSync(path, 'utf8')
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const i = trimmed.indexOf('=')
    if (i <= 0) continue
    const key = trimmed.slice(0, i).trim()
    let val = trimmed.slice(i + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (!(key in process.env)) process.env[key] = val
  }
}

function safeEqual(a, b) {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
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

function auditRpc(buf) {
  try {
    const msg = JSON.parse(buf.toString('utf8') || '{}')
    const method = msg.method || ''
    if (method === 'tools/call') {
      const name = msg.params?.name || '?'
      console.log(
        `[audit] ${new Date().toISOString()} tools/call name=${name} id=${msg.id ?? '-'}`,
      )
    } else if (method) {
      console.log(`[audit] ${new Date().toISOString()} ${method} id=${msg.id ?? '-'}`)
    }
  } catch {
    /* ignore */
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)

  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ status: 'ok', upstream: UPSTREAM }))
    return
  }

  const isMcp =
    url.pathname === MCP_PATH || url.pathname.startsWith(`${MCP_PATH}/`)
  if (!isMcp) {
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'not_found' }))
    return
  }

  if (!checkBearer(req)) {
    unauthorized(res, 'Missing or invalid Authorization Bearer token')
    return
  }

  const headers = { ...req.headers }
  delete headers.host

  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
    const body = await readBody(req)
    auditRpc(body)
    headers['content-length'] = String(Buffer.byteLength(body))

    const upstreamUrl = new URL(url.pathname + url.search, UPSTREAM)
    const upstreamReq = http.request(
      upstreamUrl,
      { method: req.method, headers },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers)
        upstreamRes.pipe(res)
      },
    )
    upstreamReq.on('error', (err) => {
      console.error('[gateway] upstream error:', err.message)
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'upstream_unavailable', detail: err.message }))
      }
    })
    upstreamReq.end(body)
    return
  }

  // GET SSE / other
  const upstreamUrl = new URL(url.pathname + url.search, UPSTREAM)
  const upstreamReq = http.request(
    upstreamUrl,
    { method: req.method, headers },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers)
      upstreamRes.pipe(res)
    },
  )
  upstreamReq.on('error', (err) => {
    console.error('[gateway] upstream error:', err.message)
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'upstream_unavailable', detail: err.message }))
    }
  })
  req.pipe(upstreamReq)
})

server.listen(GATEWAY_PORT, GATEWAY_HOST, () => {
  console.log(
    `[gateway] listening http://${GATEWAY_HOST}:${GATEWAY_PORT}/mcp → ${UPSTREAM}`,
  )
  console.log(`[gateway] health http://${GATEWAY_HOST}:${GATEWAY_PORT}/health`)
})
