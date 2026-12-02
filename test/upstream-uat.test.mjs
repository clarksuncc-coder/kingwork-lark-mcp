/**
 * Proves @larksuiteoapi/lark-mcp@0.5.1 tools/call behavior:
 * - without -u/--oauth, a Bearer UAT is rejected before any Open API call
 * - after the auth patch, that Bearer is the token sent to Open API
 * - a startup -u value is not used when the request carries a different Bearer,
 *   and is not used when the request has no Bearer
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  patchInstalledPackage,
  patchTransportSource,
  unpatchTransportSource,
  TRANSPORT_FILES,
} from '../scripts/patch-lark-mcp-auth.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkgRoot = path.join(root, 'node_modules/@larksuiteoapi/lark-mcp')
const cli = path.join(pkgRoot, 'dist/cli.js')

function readTransports() {
  return TRANSPORT_FILES.map((rel) => ({
    rel,
    file: path.join(pkgRoot, rel),
    source: fs.readFileSync(path.join(pkgRoot, rel), 'utf8'),
  }))
}

function writeTransports(files, transform) {
  for (const item of files) {
    const { source } = transform(item.source)
    if (source !== item.source) fs.writeFileSync(item.file, source)
    item.source = source
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function startMock() {
  const hits = []
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      hits.push({
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization || '',
      })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          code: 0,
          msg: 'ok',
          data: { items: [{ chat_id: 'oc_mock' }] },
        }),
      )
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, hits, port: server.address().port })
    })
  })
}

function parseMcp(text) {
  const dataLines = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  const raw = dataLines.length ? dataLines[dataLines.length - 1] : text
  return JSON.parse(raw)
}

async function mcpCall(port, method, id, params, token) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  })
  const text = await res.text()
  let body
  try {
    body = parseMcp(text)
  } catch {
    body = text
  }
  return { status: res.status, body, text }
}

function resultText(body) {
  const content = body?.result?.content
  if (!Array.isArray(content)) return JSON.stringify(body)
  return content.map((part) => part.text || '').join('\n')
}

async function waitForUpstream(port, child) {
  const deadline = Date.now() + 30_000
  let lastError = 'not listening'
  while (Date.now() < deadline) {
    if (child.exitCode != null) {
      throw new Error(`upstream exited ${child.exitCode} before ready\n${child.output}`)
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/mcp`)
      if (res.status === 405) return
      lastError = `GET /mcp status ${res.status}`
    } catch (error) {
      lastError = error.message
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`upstream not ready (${lastError})\n${child.output}`)
}

function startUpstream({ port, domain, userAccessToken }) {
  const args = [
    cli,
    'mcp',
    '-a',
    'cli_test',
    '-s',
    'test_secret',
    '-d',
    domain,
    '-t',
    'im.v1.chat.list',
    '--token-mode',
    'user_access_token',
    '-m',
    'streamable',
    '--host',
    '127.0.0.1',
    '-p',
    String(port),
    '-l',
    'en',
  ]
  if (userAccessToken) args.push('-u', userAccessToken)
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: {
      ...process.env,
      APP_ID: 'cli_test',
      APP_SECRET: 'test_secret',
      USER_ACCESS_TOKEN: '',
      LARK_TOKEN_MODE: 'user_access_token',
      HTTP_PROXY: '',
      HTTPS_PROXY: '',
      ALL_PROXY: '',
      http_proxy: '',
      https_proxy: '',
      all_proxy: '',
      NO_PROXY: '127.0.0.1,localhost',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.output = ''
  child.stdout.on('data', (buf) => {
    child.output += buf.toString()
  })
  child.stderr.on('data', (buf) => {
    child.output += buf.toString()
  })
  return child
}

async function stopChild(child) {
  if (!child || child.exitCode != null) return
  child.kill('SIGTERM')
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolve()
    }, 3000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

test('forwarded Bearer UAT is used for tools/call only after the auth patch', { timeout: 120_000 }, async (t) => {
  assert.equal(fs.existsSync(cli), true, 'run npm ci so @larksuiteoapi/lark-mcp is installed')
  const files = readTransports()
  for (const item of files) {
    const recognized = patchTransportSource(unpatchTransportSource(item.source).source)
    assert.equal(recognized.status, 'patched')
  }
  const mock = await startMock()
  t.after(() => new Promise((resolve) => mock.server.close(resolve)))
  const domain = `http://127.0.0.1:${mock.port}`

  async function withUpstream(label, userAccessToken, fn) {
    const port = await freePort()
    const child = startUpstream({ port, domain, userAccessToken })
    t.after(() => stopChild(child))
    try {
      await waitForUpstream(port, child)
      await fn(port)
    } catch (error) {
      throw new Error(`${label}: ${error.message}\n--- upstream log ---\n${child.output}`)
    } finally {
      await stopChild(child)
    }
  }

  writeTransports(files, unpatchTransportSource)
  await withUpstream('unpatched', undefined, async (port) => {
    const listed = await mcpCall(port, 'tools/list', 1, {})
    assert.equal(listed.status, 200, listed.text)
    const names = (listed.body?.result?.tools || []).map((tool) => tool.name)
    assert.ok(names.includes('im_v1_chat_list'), names.join(','))

    const before = mock.hits.length
    const called = await mcpCall(port, 'tools/call', 2, {
      name: 'im_v1_chat_list',
      arguments: {},
    }, 'uat-user-a')
    const text = resultText(called.body)
    assert.match(text, /invalid or expired/)
    assert.equal(
      mock.hits.length,
      before,
      `unpatched tools/call must not reach Open API, saw ${JSON.stringify(mock.hits.slice(before))}`,
    )
  })

  writeTransports(files, patchTransportSource)
  const installed = patchInstalledPackage(pkgRoot)
  assert.deepEqual(
    installed.map((item) => item.status),
    ['already', 'already'],
  )

  await withUpstream('patched', undefined, async (port) => {
    const listed = await mcpCall(port, 'tools/list', 1, {})
    assert.equal(listed.status, 200, listed.text)

    const before = mock.hits.length
    const userA = await mcpCall(port, 'tools/call', 2, {
      name: 'im_v1_chat_list',
      arguments: {},
    }, 'uat-user-a')
    const userB = await mcpCall(port, 'tools/call', 3, {
      name: 'im_v1_chat_list',
      arguments: {},
    }, 'uat-user-b')
    const anonymous = await mcpCall(port, 'tools/call', 4, {
      name: 'im_v1_chat_list',
      arguments: {},
    })

    assert.equal(resultText(userA.body).includes('invalid or expired'), false, resultText(userA.body))
    assert.equal(resultText(userB.body).includes('invalid or expired'), false, resultText(userB.body))
    assert.match(resultText(userA.body), /oc_mock/)
    assert.match(resultText(userB.body), /oc_mock/)
    assert.match(resultText(anonymous.body), /invalid or expired/)

    const calls = mock.hits.slice(before)
    assert.deepEqual(
      calls.map((hit) => hit.authorization),
      ['Bearer uat-user-a', 'Bearer uat-user-b'],
    )
    assert.ok(calls.every((hit) => hit.url.startsWith('/open-apis/im/v1/chats')))
  })

  await withUpstream('patched with dummy -u', 'u-dummy-shared', async (port) => {
    const before = mock.hits.length
    const called = await mcpCall(port, 'tools/call', 5, {
      name: 'im_v1_chat_list',
      arguments: {},
    }, 'uat-real-user')
    const missing = await mcpCall(port, 'tools/call', 6, {
      name: 'im_v1_chat_list',
      arguments: {},
    })
    assert.match(resultText(called.body), /oc_mock/)
    assert.match(resultText(missing.body), /invalid or expired/)
    const calls = mock.hits.slice(before)
    assert.deepEqual(
      calls.map((hit) => hit.authorization),
      ['Bearer uat-real-user'],
    )
    assert.equal(
      calls.some((hit) => hit.authorization.includes('u-dummy-shared')),
      false,
    )
  })
})
