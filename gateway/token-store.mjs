import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

/**
 * Per Kingwork-user Lark token vault (same company tenant, many employees).
 * File-backed JSON for CVM; replace with Redis/KMS later if needed.
 */
export function createTokenStore(filePath) {
  const path = resolve(filePath)
  mkdirSync(dirname(path), { recursive: true })

  function readAll() {
    if (!existsSync(path)) return { users: {} }
    try {
      return JSON.parse(readFileSync(path, 'utf8'))
    } catch {
      return { users: {} }
    }
  }

  function writeAll(data) {
    writeFileSync(path, JSON.stringify(data, null, 2), { mode: 0o600 })
  }

  return {
    path,
    get(userId) {
      const id = String(userId || '').trim()
      if (!id) return null
      return readAll().users[id] || null
    },
    set(userId, record) {
      const id = String(userId || '').trim()
      if (!id) throw new Error('userId required')
      const data = readAll()
      data.users[id] = {
        ...record,
        userId: id,
        updatedAt: new Date().toISOString(),
      }
      writeAll(data)
      return data.users[id]
    },
    delete(userId) {
      const id = String(userId || '').trim()
      if (!id) return false
      const data = readAll()
      if (!data.users[id]) return false
      delete data.users[id]
      writeAll(data)
      return true
    },
    status(userId) {
      const rec = this.get(userId)
      if (!rec?.accessToken) {
        return { bound: false, userId: String(userId || '') }
      }
      const expiresAt = rec.expiresAt || null
      const expired = expiresAt ? expiresAt * 1000 < Date.now() : false
      return {
        bound: true,
        userId: String(userId),
        expiresAt,
        expired,
        scopes: rec.scopes || [],
        updatedAt: rec.updatedAt || null,
        hasRefreshToken: Boolean(rec.refreshToken),
      }
    },
  }
}
