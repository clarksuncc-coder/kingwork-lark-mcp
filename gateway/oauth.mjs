import { createHmac, randomBytes, createHash, timingSafeEqual } from 'node:crypto'

function b64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

function pkcePair() {
  const codeVerifier = b64url(randomBytes(32))
  const codeChallenge = b64url(createHash('sha256').update(codeVerifier).digest())
  return { codeVerifier, codeChallenge }
}

function signState(payload, secret) {
  const body = b64url(JSON.stringify(payload))
  const sig = createHmac('sha256', secret).update(body).digest('base64url')
  return `${body}.${sig}`
}

function verifyState(state, secret, maxAgeSec = 600) {
  const [body, sig] = String(state || '').split('.')
  if (!body || !sig) return null
  const expect = createHmac('sha256', secret).update(body).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expect)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const json = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (!json?.userId || !json?.exp || !json?.cv) return null
    if (json.exp * 1000 < Date.now()) return null
    if (json.iat && Date.now() / 1000 - json.iat > maxAgeSec) return null
    return json
  } catch {
    return null
  }
}

export function createOAuth({
  appId,
  appSecret,
  domain,
  redirectUri,
  stateSecret,
  tokenStore,
  scope,
}) {
  const authorizeUrl = `${domain.replace(/\/$/, '')}/open-apis/authen/v1/authorize`
  const tokenUrl = `${domain.replace(/\/$/, '')}/open-apis/authen/v2/oauth/token`
  // Pending PKCE verifiers keyed by state nonce (also embedded in signed state).
  const pending = new Map()

  async function exchangeToken(body) {
    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.code) {
      const msg = data.msg || data.error_description || data.error || res.statusText
      throw new Error(`token exchange failed: ${msg}`)
    }
    // v2 may return flat OAuth fields or nested; normalize
    const accessToken = data.access_token
    const refreshToken = data.refresh_token
    const expiresIn = data.expires_in
    const scopes = typeof data.scope === 'string' ? data.scope.split(/\s+/).filter(Boolean) : []
    if (!accessToken) throw new Error('token exchange: missing access_token')
    return {
      accessToken,
      refreshToken: refreshToken || null,
      expiresAt: expiresIn ? Date.now() / 1000 + Number(expiresIn) : null,
      scopes,
      raw: data,
    }
  }

  return {
    redirectUri,
    buildStartUrl(userId) {
      const id = String(userId || '').trim()
      if (!id) throw new Error('user_id required')
      const { codeVerifier, codeChallenge } = pkcePair()
      const iat = Math.floor(Date.now() / 1000)
      const state = signState(
        { userId: id, cv: codeVerifier, iat, exp: iat + 600, n: b64url(randomBytes(8)) },
        stateSecret,
      )
      pending.set(state, { codeVerifier, userId: id, createdAt: Date.now() })
      const url = new URL(authorizeUrl)
      url.searchParams.set('client_id', appId)
      url.searchParams.set('response_type', 'code')
      url.searchParams.set('redirect_uri', redirectUri)
      url.searchParams.set('code_challenge', codeChallenge)
      url.searchParams.set('code_challenge_method', 'S256')
      url.searchParams.set('state', state)
      if (scope) url.searchParams.set('scope', scope)
      return url.toString()
    },

    async handleCallback(code, state) {
      const parsed = verifyState(state, stateSecret)
      if (!parsed) throw new Error('invalid or expired state')
      const pendingEntry = pending.get(state)
      pending.delete(state)
      const codeVerifier = pendingEntry?.codeVerifier || parsed.cv
      const token = await exchangeToken({
        grant_type: 'authorization_code',
        client_id: appId,
        client_secret: appSecret,
        code,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
      })
      tokenStore.set(parsed.userId, {
        accessToken: token.accessToken,
        refreshToken: token.refreshToken,
        expiresAt: token.expiresAt,
        scopes: token.scopes,
      })
      return { userId: parsed.userId, scopes: token.scopes, expiresAt: token.expiresAt }
    },

    async refreshIfNeeded(userId) {
      const rec = tokenStore.get(userId)
      if (!rec?.accessToken) return null
      const skew = 120
      const stillFresh =
        !rec.expiresAt || rec.expiresAt > Date.now() / 1000 + skew
      if (stillFresh) return rec.accessToken
      if (!rec.refreshToken) return null
      try {
        const token = await exchangeToken({
          grant_type: 'refresh_token',
          client_id: appId,
          client_secret: appSecret,
          refresh_token: rec.refreshToken,
        })
        tokenStore.set(userId, {
          accessToken: token.accessToken,
          refreshToken: token.refreshToken || rec.refreshToken,
          expiresAt: token.expiresAt,
          scopes: token.scopes.length ? token.scopes : rec.scopes,
        })
        return token.accessToken
      } catch (err) {
        console.error('[oauth] refresh failed for user', userId, err.message)
        return null
      }
    },
  }
}
