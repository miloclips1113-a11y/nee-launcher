import { BrowserWindow, session } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { HttpError, postJson, request, getJson } from '../http'

/**
 * Official Microsoft → Xbox Live → XSTS → Minecraft Services authentication chain.
 * Docs: https://learn.microsoft.com/en-us/gaming/gdk/ + https://minecraft.wiki/w/Microsoft_authentication
 *
 * Requires an Azure application (client) ID registered as a public client with the redirect URI
 * https://login.microsoftonline.com/common/oauth2/nativeclient, AND approved by Mojang for the
 * Minecraft Services API (https://aka.ms/mce-reviewappid). Ownership is always verified — nothing is bypassed.
 */
const AUTHORIZE = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize'
const TOKEN = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token'
export const REDIRECT = 'https://login.microsoftonline.com/common/oauth2/nativeclient'
const SCOPE = 'XboxLive.signin offline_access'

export interface MsTokens { accessToken: string; refreshToken: string; expiresAt: number }
export interface McSession {
  accessToken: string
  expiresAt: number
  uuid: string
  name: string
  xuid: string
  skinUrl?: string
  skinModel?: 'classic' | 'slim'
  capeUrl?: string
}

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Opens an isolated, non-persistent login window and returns the authorization code. */
export function interactiveLogin(clientId: string, parent?: BrowserWindow): Promise<{ code: string; verifier: string }> {
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))
  const url = `${AUTHORIZE}?` + new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPE,
    code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account', state
  })

  return new Promise((resolve, reject) => {
    // In-memory partition: Microsoft cookies and passwords never touch disk; the launcher never sees the password.
    const part = session.fromPartition(`msauth-${Date.now()}`, { cache: false })
    const win = new BrowserWindow({
      width: 520, height: 700, parent, modal: !!parent, title: 'Sign in with Microsoft',
      autoHideMenuBar: true, backgroundColor: '#05070d',
      webPreferences: { session: part, nodeIntegration: false, contextIsolation: true, sandbox: true }
    })
    let settled = false
    const finish = (err: Error | null, code?: string) => {
      if (settled) return
      settled = true
      if (!win.isDestroyed()) win.close()
      if (err) reject(err); else resolve({ code: code!, verifier })
    }
    const check = (target: string) => {
      if (!target.startsWith(REDIRECT)) return false
      const u = new URL(target)
      const err = u.searchParams.get('error')
      if (err) { finish(new Error(u.searchParams.get('error_description') || err)); return true }
      if (u.searchParams.get('state') !== state) { finish(new Error('Login state mismatch — please try again.')); return true }
      const code = u.searchParams.get('code')
      if (code) finish(null, code); else finish(new Error('No authorization code returned.'))
      return true
    }
    win.webContents.on('will-redirect', (e, target) => { if (check(target)) e.preventDefault() })
    win.webContents.on('will-navigate', (e, target) => { if (check(target)) e.preventDefault() })
    win.webContents.on('did-navigate', (_e, target) => { check(target) })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.on('closed', () => finish(new Error('Login window was closed.')))
    win.loadURL(url).catch((e) => finish(e))
  })
}

async function tokenRequest(params: Record<string, string>): Promise<MsTokens> {
  const res = await request(TOKEN, {
    method: 'POST', retries: 0,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString()
  })
  const json = (await res.json().catch(() => ({}))) as Record<string, string | number>
  if (!res.ok) throw new Error(`Microsoft sign-in failed: ${json.error_description || json.error || res.status}`)
  return {
    accessToken: String(json.access_token),
    refreshToken: String(json.refresh_token),
    expiresAt: Date.now() + Number(json.expires_in) * 1000
  }
}

export const exchangeCode = (clientId: string, code: string, verifier: string) =>
  tokenRequest({ client_id: clientId, grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier, scope: SCOPE })

export const refreshMs = (clientId: string, refreshToken: string) =>
  tokenRequest({ client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken, redirect_uri: REDIRECT, scope: SCOPE })

const XERR: Record<string, string> = {
  '2148916227': 'This Xbox account is banned.',
  '2148916229': 'This account is restricted by parental controls. An adult must allow online multiplayer at account.xbox.com.',
  '2148916233': 'This Microsoft account has no Xbox profile. Sign in once at xbox.com to create one, then try again.',
  '2148916235': 'Xbox Live is not available in your country/region.',
  '2148916236': 'This account needs adult verification (South Korea).',
  '2148916237': 'This account needs adult verification (South Korea).',
  '2148916238': 'This is a child account. It must be added to a Microsoft Family by an adult before it can sign in.'
}

async function xsts(xblToken: string, relyingParty: string) {
  try {
    return await postJson<{ Token: string; DisplayClaims: { xui: { uhs: string; xid?: string }[] } }>(
      'https://xsts.auth.xboxlive.com/xsts/authorize',
      { Properties: { SandboxId: 'RETAIL', UserTokens: [xblToken] }, RelyingParty: relyingParty, TokenType: 'JWT' },
      { 'x-xbl-contract-version': '1' }
    )
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) {
      const m = /"XErr"\s*:\s*(\d+)/.exec(e.body)
      throw new Error(m && XERR[m[1]] ? XERR[m[1]] : 'Xbox Live authorization was refused for this account.')
    }
    throw e
  }
}

/** Microsoft access token → Minecraft session (with ownership + profile check). */
export async function minecraftLogin(msAccessToken: string): Promise<McSession> {
  const xbl = await postJson<{ Token: string; DisplayClaims: { xui: { uhs: string }[] } }>(
    'https://user.auth.xboxlive.com/user/authenticate',
    { Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msAccessToken}` }, RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT' }
  )
  const mcXsts = await xsts(xbl.Token, 'rp://api.minecraftservices.com/')
  const uhs = mcXsts.DisplayClaims.xui[0].uhs

  let xuid = ''
  try { xuid = (await xsts(xbl.Token, 'http://xboxlive.com')).DisplayClaims.xui[0].xid ?? '' } catch { /* optional */ }

  let mc: { access_token: string; expires_in: number }
  try {
    mc = await postJson('https://api.minecraftservices.com/authentication/login_with_xbox', { identityToken: `XBL3.0 x=${uhs};${mcXsts.Token}` })
  } catch (e) {
    if (e instanceof HttpError && e.status === 403) {
      throw new Error('Minecraft Services rejected this app ID. New Azure app IDs must be approved by Mojang first (https://aka.ms/mce-reviewappid).')
    }
    throw e
  }
  const auth = { Authorization: `Bearer ${mc.access_token}` }

  const ent = await getJson<{ items: { name: string }[] }>('https://api.minecraftservices.com/entitlements/mcstore', { headers: auth })
  const owns = ent.items?.some((i) => i.name === 'game_minecraft' || i.name === 'product_minecraft')

  const res = await request('https://api.minecraftservices.com/minecraft/profile', { headers: auth })
  if (res.status === 404) {
    throw new Error(owns
      ? 'You own Minecraft but have not created a Java profile yet. Set your username at minecraft.net, then sign in again.'
      : 'This Microsoft account does not own Minecraft: Java Edition.')
  }
  if (!res.ok) throw new HttpError(res.status, 'minecraft/profile', await res.text())
  const profile = (await res.json()) as { id: string; name: string; skins?: { state: string; url: string; variant: string }[]; capes?: { state: string; url: string }[] }
  // Game Pass entitlements can be absent from mcstore while the profile exists; the profile check is authoritative.

  const skin = profile.skins?.find((s) => s.state === 'ACTIVE')
  const cape = profile.capes?.find((c) => c.state === 'ACTIVE')
  return {
    accessToken: mc.access_token,
    expiresAt: Date.now() + mc.expires_in * 1000,
    uuid: profile.id, name: profile.name, xuid,
    skinUrl: skin?.url, skinModel: skin?.variant?.toLowerCase() === 'slim' ? 'slim' : 'classic', capeUrl: cape?.url
  }
}
