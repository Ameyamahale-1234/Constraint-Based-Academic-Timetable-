// Calls to the ClassSync database API (/api/v1) with the signed-in user's token.
// The session (token + refresh token + user) is kept in this browser; tokens are refreshed automatically.
const KEY = 'tt2_session'
let onSignedOut = null

export function getSession() {
  try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null }
}
function saveSession(s) {
  try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY) } catch { /* storage unavailable */ }
}
/** Called when the session can no longer be used (expired / revoked), so the app can show the login page. */
export const onSessionEnded = (fn) => { onSignedOut = fn }

async function send(method, path, body, token) {
  try {
    return await fetch('/api/v1' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw Object.assign(new Error('Could not reach the ClassSync server. Is it running?'), { status: 0 })
  }
}
async function parse(res) {
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(json.error || `Request failed (${res.status})`), { status: res.status, details: json.details || [] })
  return json
}

/** Signs in with username + password (checked by the server against the database). Returns the user. */
export async function signIn(username, password) {
  const s = await parse(await send('POST', '/auth/login', { username, password }))
  saveSession(s)
  return s.user
}
export function signOut() { saveSession(null) }

let refreshing = null
async function refreshSession(s) {
  refreshing ??= send('POST', '/auth/refresh', { refreshToken: s.refreshToken }).then(parse).finally(() => { refreshing = null })
  const fresh = await refreshing
  saveSession(fresh)
  return fresh
}

export async function api(method, path, body) {
  let s = getSession()
  let res = await send(method, path, body, s?.token)
  if (res.status === 401 && s?.refreshToken) {
    try {
      s = await refreshSession(s)
      res = await send(method, path, body, s.token)
    } catch { /* refresh failed: fall through to sign-out */ }
  }
  if (res.status === 401) {
    saveSession(null)
    if (onSignedOut) onSignedOut()
  }
  return parse(res)
}
