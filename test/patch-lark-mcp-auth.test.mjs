import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  PATCH_MARKER,
  patchTransportSource,
  unpatchTransportSource,
} from '../scripts/patch-lark-mcp-auth.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const UNPATCHED = `    if (!userAccessToken && needAuthFlow) {
        authHandler = new auth_1.LarkAuthHandler(app, options);
        if (oauth) {
            authHandler.setupRoutes();
        }
    }`

test('patch attaches LarkAuthHandler only when --oauth is on', () => {
  const { source, status } = patchTransportSource(`before\n${UNPATCHED}\nafter\n`)
  assert.equal(status, 'patched')
  assert.match(source, /if \(!userAccessToken && needAuthFlow && oauth\)/)
  assert.match(source, /authHandler\.setupRoutes\(\);/)
  assert.equal(source.includes('if (oauth)'), false)
  assert.match(source, new RegExp(PATCH_MARKER))
  const again = patchTransportSource(source)
  assert.equal(again.status, 'already')
  assert.equal(again.source, source)
})

test('unpatch restores the original handler block', () => {
  const patched = patchTransportSource(UNPATCHED).source
  const { source, status } = unpatchTransportSource(patched)
  assert.equal(status, 'unpatched')
  assert.equal(source, UNPATCHED)
  assert.equal(unpatchTransportSource(source).status, 'already')
})

test('patch refuses a transport file it does not recognize', () => {
  assert.throws(() => patchTransportSource('not the upstream file'), /expected exactly one/)
})

test('start-upstream launches the patched local CLI without a shared user token', () => {
  const sh = fs.readFileSync(path.join(root, 'scripts/start-upstream.sh'), 'utf8')
  const code = sh
    .split('\n')
    .filter((line) => {
      const trimmed = line.trim()
      return trimmed && !trimmed.startsWith('#')
    })
    .join('\n')
  assert.match(sh, /patch-lark-mcp-auth\.mjs/)
  assert.match(sh, /dist\/cli\.js/)
  assert.equal(/\bnpx\b/.test(code), false)
  assert.equal(/--oauth/.test(code), false)
  assert.match(code, /unset USER_ACCESS_TOKEN/)
  assert.match(code, /LARK_LEGACY_SINGLE_UAT/)
})
