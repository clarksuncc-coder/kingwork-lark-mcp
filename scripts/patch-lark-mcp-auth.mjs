#!/usr/bin/env node
/**
 * Patch installed @larksuiteoapi/lark-mcp@0.5.1 so streamable/SSE tools/call
 * uses a per-request Authorization Bearer user access token when --oauth is off.
 *
 * Unpatched, initStreamableServer still constructs LarkAuthHandler whenever -u
 * is absent (needAuthFlow is true for the Open API server). ensureGetUserAccessToken()
 * then runs isTokenValid(), which only succeeds if that exact token is in
 * lark-mcp's keytar/authStore. The gateway token is not in that store, reAuthorize()
 * no-ops without --oauth, and the tool returns "invalid or expired" without
 * calling Open API.
 *
 * With --oauth off, skip the handler. ensureGetUserAccessToken() already returns
 * the request token when this.auth is missing, and getNewServer still sets
 * userAccessToken from Authorization Bearer.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const LARK_MCP_VERSION = '0.5.1'

export const PATCH_MARKER = 'kingwork: per-request Bearer UAT when --oauth is off'

const UNPATCHED_BLOCK = `    if (!userAccessToken && needAuthFlow) {
        authHandler = new auth_1.LarkAuthHandler(app, options);
        if (oauth) {
            authHandler.setupRoutes();
        }
    }`

const PATCHED_BLOCK = `    // ${PATCH_MARKER}
    // Do not attach LarkAuthHandler unless --oauth is on. Otherwise
    // isTokenValid() rejects the gateway Bearer UAT (it is not in keytar).
    if (!userAccessToken && needAuthFlow && oauth) {
        authHandler = new auth_1.LarkAuthHandler(app, options);
        authHandler.setupRoutes();
    }`

export const TRANSPORT_FILES = [
  'dist/mcp-server/transport/streamable.js',
  'dist/mcp-server/transport/sse.js',
]

export function patchTransportSource(source) {
  if (source.includes(PATCH_MARKER)) {
    if (!source.includes('needAuthFlow && oauth')) {
      throw new Error('patch marker present but --oauth guard is missing')
    }
    return { source, status: 'already' }
  }
  const count = source.split(UNPATCHED_BLOCK).length - 1
  if (count !== 1) {
    throw new Error(
      `expected exactly one unpatched LarkAuthHandler block, found ${count}`,
    )
  }
  return {
    source: source.replace(UNPATCHED_BLOCK, PATCHED_BLOCK),
    status: 'patched',
  }
}

export function unpatchTransportSource(source) {
  if (!source.includes(PATCH_MARKER)) {
    const count = source.split(UNPATCHED_BLOCK).length - 1
    if (count !== 1) {
      throw new Error(
        `expected exactly one unpatched LarkAuthHandler block, found ${count}`,
      )
    }
    return { source, status: 'already' }
  }
  const count = source.split(PATCHED_BLOCK).length - 1
  if (count !== 1) {
    throw new Error(`expected exactly one patched LarkAuthHandler block, found ${count}`)
  }
  return {
    source: source.replace(PATCHED_BLOCK, UNPATCHED_BLOCK),
    status: 'unpatched',
  }
}

export function patchInstalledPackage(packageRoot, { write = true } = {}) {
  const pkgPath = path.join(packageRoot, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  if (pkg.version !== LARK_MCP_VERSION) {
    throw new Error(
      `expected @larksuiteoapi/lark-mcp@${LARK_MCP_VERSION}, found ${pkg.version} at ${packageRoot}`,
    )
  }
  const results = []
  for (const rel of TRANSPORT_FILES) {
    const file = path.join(packageRoot, rel)
    const before = fs.readFileSync(file, 'utf8')
    const { source, status } = patchTransportSource(before)
    if (write && status === 'patched') fs.writeFileSync(file, source)
    results.push({ file: rel, status })
  }
  return results
}

function isDirectRun() {
  const entry = process.argv[1]
  if (!entry) return false
  return pathToFileURL(path.resolve(entry)).href === import.meta.url
}

if (isDirectRun()) {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const packageRoot =
    process.argv[2] || path.resolve(here, '../node_modules/@larksuiteoapi/lark-mcp')
  const results = patchInstalledPackage(packageRoot)
  for (const result of results) {
    console.log(`[patch-lark-mcp-auth] ${result.status} ${result.file}`)
  }
}
