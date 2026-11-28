// ขั้น 6: ส่วนยืนยันตัวตนของหลังบ้าน — ความลับ, เทียบรหัส, เซสชัน, คุกกี้, CSRF
// ไม่มี dependency (ใช้ Web Crypto ที่ Workers/Node มีให้) · ห้าม log รหัส/โทเคน/คุกกี้/IP ดิบจากไฟล์นี้ (ไม่มี console.* เลยโดยตั้งใจ — มีเทสต์สแกน)
import { siteOrigin } from './layout.mjs'

const enc = new TextEncoder()

// ---------------------------------------------------------------------------------------------
// ตัวช่วยการเข้ารหัส
// ---------------------------------------------------------------------------------------------
export const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

export function toB64Url(bytes) {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)))
}
export const sha256Hex = async (text) => toHex(await sha256(text))

async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)))
}
export const hmacHex = async (key, text) => toHex(await hmac(key, text))
const hmacB64 = async (key, text) => toB64Url(await hmac(key, text))

// เทียบไบต์แบบเวลาคงที่ (วนครบทุกไบต์เสมอ ไม่ออกก่อน) — ใช้กับค่าที่ความยาวเท่ากันเสมอ (ผลแฮช 32 ไบต์)
export function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

// เทียบสตริงใด ๆ แบบเวลาคงที่ โดยแฮช SHA-256 ทั้งสองฝั่งก่อน (ความยาวต่างกันก็ใช้เวลาเท่ากัน ไม่รั่วความยาวรหัส)
export async function safeEqualStrings(a, b) {
  const [ha, hb] = await Promise.all([sha256(String(a)), sha256(String(b))])
  return constantTimeEqual(ha, hb)
}

export const randomToken = (bytes = 32) => toB64Url(crypto.getRandomValues(new Uint8Array(bytes)))

// ---------------------------------------------------------------------------------------------
// ความลับ — fail-closed
// ---------------------------------------------------------------------------------------------
export const MIN_PASSWORD_LENGTH = 12
export const MIN_KEY_LENGTH = 16

// ค่าตัวอย่างจาก .dev.vars.example ใช้จริงไม่ได้ (คัดลอกไฟล์ตัวอย่างแล้วลืมแก้ = ล็อกอินไม่ได้ ไม่ใช่ล็อกอินด้วยรหัสที่ใคร ๆ ก็เดาได้)
const isPlaceholder = (v) => /^\s*change[-_ ]?me/i.test(v)
// ค่าที่อ่อนจนไม่ควรเป็นความลับ: ว่าง/ช่องว่างล้วน, ตัวอักษรตัวเดียวซ้ำ (aaaaaaaaaaaa, 000000000000)
const isWeak = (v) => v.trim() === '' || /^([\s\S])\1*$/u.test(v)

/**
 * คืน { password, key } เมื่อตั้งค่าครบและใช้ได้ ไม่เช่นนั้น null = "ยังไม่ได้ตั้งค่า" -> ทุกเส้นทางที่ต้องใช้ความลับปฏิเสธ (fail-closed)
 * ไม่มีรหัสเริ่มต้น ไม่มี fallback; IP_HMAC_KEY ต้องไม่ซ้ำกับรหัสผ่าน
 * ฟังก์ชันนี้ไม่ throw และไม่เขียนค่าที่อ่านไปที่ใดเลย
 */
export function authConfig(env) {
  const password = env?.ADMIN_PASSWORD
  const key = env?.IP_HMAC_KEY
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || isPlaceholder(password) || isWeak(password)) return null
  if (typeof key !== 'string' || key.length < MIN_KEY_LENGTH || isPlaceholder(key) || isWeak(key) || key === password) return null
  return { password, key }
}

// รหัสที่ผู้ใช้ส่งมาถูกต้องไหม — ทำงานเท่ากันทุกกรณี (แฮชทั้งสองฝั่งเสมอ); รหัสยาวผิดปกติ/ไม่ใช่สตริง = ผิด (ยังแฮชค่าว่างเพื่อเวลาใกล้เคียงกัน)
export async function passwordMatches(cfg, submitted) {
  const ok = typeof submitted === 'string' && submitted.length > 0 && submitted.length <= 1024
  const same = await safeEqualStrings(ok ? submitted : '', cfg.password)
  return ok && same
}

// ---------------------------------------------------------------------------------------------
// คุกกี้
// ---------------------------------------------------------------------------------------------
// ค่าเริ่มต้น (ใช้กับทุกที่ที่ไม่ใช่ localhost): ชื่อขึ้นต้น __Host- (บังคับ Secure + Path=/ + ไม่มี Domain), HttpOnly, SameSite=Strict
// ข้อยกเว้นเดียว: คำขอที่ URL เป็น http:// และโฮสต์เป็น localhost / 127.0.0.1 / [::1] (wrangler dev) — Safari ไม่ยอมเก็บคุกกี้ Secure บน http
// จึงใช้ชื่อไม่มี __Host- และไม่ใส่ Secure (ยัง HttpOnly + SameSite=Strict) บน production คำขอเป็น https เสมอ และ Cloudflare ส่งคำขอตามชื่อโฮสต์ที่ลงทะเบียน
// จึงไม่มีทางเข้าเงื่อนไขนี้ได้ (มีเทสต์ทั้งสองทาง)
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

// CF-Visitor: Cloudflare ใส่โปรโตคอลที่ไคลเอนต์ใช้จริง ({"scheme":"http"|"https"}) — ใช้ตรวจเพิ่มเมื่อ request.url ของคำขอ
// ที่ตกมาจาก Static Assets อาจไม่บอกว่าเป็น http (ดู security-reports/REPORT-FOR-DEV.md ข้อ 1) ค่านี้ใช้ได้แค่ "พาไป https" จึงปลอมให้เกิดความเสียหายไม่ได้
const clientScheme = (request) => /"scheme"\s*:\s*"(https?)"/i.exec(request.headers.get('CF-Visitor') ?? '')?.[1].toLowerCase() ?? null

// http:// บนโฮสต์ที่ไม่ใช่ loopback = ช่องทางไม่ปลอดภัย: หลังบ้านไม่เสิร์ฟฟอร์ม/ไม่รับ POST (ดู src/admin.mjs)
// หรือ https ที่ Cloudflare บอกว่าไคลเอนต์มาทาง http (ให้พาไป https เหมือนกัน)
export function isInsecureRemote(request) {
  const u = new URL(request.url)
  if (u.protocol === 'http:') return !LOCAL_HOSTS.has(u.hostname)
  if (u.protocol !== 'https:') return true
  return clientScheme(request) === 'http' && !LOCAL_HOSTS.has(u.hostname)
}

export function cookieProfile(request) {
  const u = new URL(request.url)
  const relaxed = u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname)
  return relaxed
    ? { relaxed, session: 'mho_session', pre: 'mho_pre', device: 'mho_dev', attrs: 'Path=/; HttpOnly; SameSite=Strict' }
    : { relaxed, session: '__Host-mho_session', pre: '__Host-mho_pre', device: '__Host-mho_dev', attrs: 'Path=/; Secure; HttpOnly; SameSite=Strict' }
}

export function parseCookies(header) {
  const out = new Map()
  if (!header) return out
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const name = part.slice(0, i).trim()
    if (name && !out.has(name)) out.set(name, part.slice(i + 1).trim()) // ซ้ำชื่อ: ใช้ตัวแรก (ตัวที่เบราว์เซอร์ส่งก่อน = path เจาะจงกว่า)
  }
  return out
}

export const setCookie = (profile, name, value, maxAgeSeconds) => `${name}=${value}; ${profile.attrs}; Max-Age=${maxAgeSeconds}`
export const clearCookie = (profile, name) => `${name}=; ${profile.attrs}; Max-Age=0`

// ---------------------------------------------------------------------------------------------
// เซสชัน (D1: sessions) — เก็บเฉพาะ SHA-256 ของโทเคน; เวลาเป็น epoch ms
// ---------------------------------------------------------------------------------------------
export const SESSION_IDLE_MS = 60 * 60 * 1000          // ไม่ใช้งานเกิน 1 ชม. = หมดอายุ
export const SESSION_ABSOLUTE_MS = 8 * 60 * 60 * 1000  // อายุสูงสุด 8 ชม. ไม่ว่าจะใช้งานอยู่หรือไม่ (แผนข้อ 12)
const LAST_USED_WRITE_INTERVAL_MS = 60 * 1000          // อัปเดต last_used อย่างมากนาทีละครั้ง (ลดการเขียน D1; idle timeout คลาดได้ ≤ 1 นาที)
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/                 // 32 ไบต์ base64url = 43 ตัวอักษร — รูปแบบอื่นไม่ต้องไปถาม D1

// โทเคน CSRF ของเซสชัน = HMAC(IP_HMAC_KEY, 'csrf-v1:' + โทเคนเซสชัน) — คำนวณซ้ำได้จึงใส่ในฟอร์มทุกหน้าได้ โดยฐานข้อมูลเก็บแค่แฮช (csrf_hash)
// ผูกกับเซสชัน (เซสชันใหม่ = โทเคนใหม่) และเปลี่ยนคีย์หรือรหัสผ่าน = เซสชันเดิมใช้ไม่ได้ทั้งหมด (ตรวจใน loadSession)
// ผสม SHA-256 ของรหัสผ่านเข้าไปด้วย: เปลี่ยน ADMIN_PASSWORD = โทเคน CSRF ที่คำนวณได้ไม่ตรง csrf_hash เดิม = เซสชันเก่าตายทันที (และถูกลบ)
// (ลายนิ้วมือนี้อยู่ในข้อความของ HMAC ที่มีคีย์ลับ จึงไม่รั่วออกไปทางโทเคน)
const pwFingerprint = (cfg) => sha256Hex(cfg.password)
const csrfFor = async (cfg, token) => hmacB64(cfg.key, `csrf-v2:${await pwFingerprint(cfg)}:${token}`)

export async function createSession(db, cfg, now) {
  const token = randomToken(32)
  const csrf = await csrfFor(cfg, token)
  await db.prepare('INSERT INTO sessions (token_hash, csrf_hash, created_at, last_used, expires_at) VALUES (?1, ?2, ?3, ?3, ?4)')
    .bind(await sha256Hex(token), await sha256Hex(csrf), now, now + SESSION_ABSOLUTE_MS).run()
  return { token, csrf }
}

/** คืน { csrf, tokenHash } ถ้าโทเคนเป็นเซสชันที่ใช้ได้ ไม่เช่นนั้น null (ลบแถวที่หมดอายุ/ผิดปกติทิ้งด้วย) */
export async function loadSession(db, cfg, token, now) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null
  const tokenHash = await sha256Hex(token)
  const row = await db.prepare('SELECT csrf_hash, created_at, last_used, expires_at FROM sessions WHERE token_hash = ?').bind(tokenHash).first()
  if (!row) return null
  const csrf = await csrfFor(cfg, token)
  const valid = now < row.expires_at && now - row.created_at < SESSION_ABSOLUTE_MS && now - row.last_used < SESSION_IDLE_MS
    && await safeEqualStrings(await sha256Hex(csrf), row.csrf_hash)
  if (!valid) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run()
    return null
  }
  if (now - row.last_used >= LAST_USED_WRITE_INTERVAL_MS) {
    await db.prepare('UPDATE sessions SET last_used = ? WHERE token_hash = ?').bind(now, tokenHash).run()
  }
  return { csrf, tokenHash }
}

export async function destroySession(db, token) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run()
}

// ล้างเซสชันที่หมดอายุสัมบูรณ์หรือไม่ได้ใช้เกิน idle — เรียกทุกครั้งที่มีการพยายามล็อกอิน (ที่ผ่านด่านจำกัดอัตรา) ไม่มี cron
export async function purgeExpiredSessions(db, now) {
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?1 OR last_used <= ?2').bind(now, now - SESSION_IDLE_MS).run()
}

// ตรวจโทเคน CSRF ที่ส่งมากับคำขอเทียบกับของเซสชัน (เวลาคงที่)
export async function csrfMatches(session, submitted) {
  return typeof submitted === 'string' && submitted.length > 0 && submitted.length <= 256 && safeEqualStrings(submitted, session.csrf)
}

// ---------------------------------------------------------------------------------------------
// โทเคนฟอร์มล็อกอิน (ก่อนมีเซสชัน): "double-submit cookie แบบลงลายมือ"
//   คุกกี้ mho_pre = <nonce>.<เวลา> ; ฟอร์มส่ง HMAC(IP_HMAC_KEY, 'login-csrf-v1:' + ค่าคุกกี้)
//   ผู้โจมตีต่างเว็บตั้ง/อ่านคุกกี้เป้าหมายไม่ได้ (SameSite=Strict + __Host-) และปลอมโทเคนฟอร์มไม่ได้เพราะไม่มีคีย์
// ---------------------------------------------------------------------------------------------
export const PRE_LOGIN_TTL_MS = 60 * 60 * 1000
const PRE_RE = /^[A-Za-z0-9_-]{22}\.\d{12,14}$/

export async function issuePreLogin(cfg, now) {
  const cookieValue = `${randomToken(16)}.${now}`
  return { cookieValue, formToken: await hmacB64(cfg.key, `login-csrf-v1:${cookieValue}`) }
}

export async function preLoginFormToken(cfg, cookieValue, now) {
  if (typeof cookieValue !== 'string' || !PRE_RE.test(cookieValue)) return null
  const age = now - Number(cookieValue.split('.')[1])
  if (age < -60_000 || age > PRE_LOGIN_TTL_MS) return null
  return hmacB64(cfg.key, `login-csrf-v1:${cookieValue}`)
}

// ใช้คุกกี้ก่อนล็อกอินเดิมซ้ำถ้ายังถูกต้องและเหลือเวลาอย่างน้อย 10 นาที (เปิดหลายแท็บแล้วไม่เขียนทับกัน) — คืนโทเคนฟอร์ม หรือ null = ต้องออกใหม่
export async function reusablePreLogin(cfg, cookieValue, now) {
  if (typeof cookieValue !== 'string' || !PRE_RE.test(cookieValue)) return null
  if (now - Number(cookieValue.split('.')[1]) > PRE_LOGIN_TTL_MS - 10 * 60 * 1000) return null
  return preLoginFormToken(cfg, cookieValue, now)
}

export async function preLoginMatches(cfg, cookieValue, submitted, now) {
  const expected = await preLoginFormToken(cfg, cookieValue, now)
  return expected !== null && typeof submitted === 'string' && submitted.length <= 256 && safeEqualStrings(submitted, expected)
}

// ---------------------------------------------------------------------------------------------
// คุกกี้ "อุปกรณ์ที่เคยล็อกอินสำเร็จ" (30 วัน): <nonce>.<เวลา>.<HMAC ผูกคีย์ + ลายนิ้วมือรหัสผ่าน> ตั้งเมื่อล็อกอินสำเร็จ
// ใช้ข้ามเฉพาะ "เพดานรวมทั้งระบบ" (src/ratelimit.mjs) เพื่อให้แอดมินตัวจริงยังเข้าได้ระหว่างถูกโจมตีแบบกระจาย IP — ยังโดนจำกัดต่อ IP เสมอ
// ปลอมไม่ได้ (ต้องมีคีย์) และเปลี่ยนรหัสผ่าน/คีย์ = หมดสภาพ
// ---------------------------------------------------------------------------------------------
export const DEVICE_TTL_MS = 30 * 24 * 60 * 60 * 1000
const DEVICE_RE = /^[A-Za-z0-9_-]{22}\.\d{12,14}\.[A-Za-z0-9_-]{43}$/
const deviceSig = async (cfg, base) => hmacB64(cfg.key, `device-v1:${await pwFingerprint(cfg)}:${base}`)

export async function issueDeviceCookie(cfg, now) {
  const base = `${randomToken(16)}.${now}`
  return `${base}.${await deviceSig(cfg, base)}`
}

export async function deviceTrusted(cfg, value, now) {
  if (typeof value !== 'string' || !DEVICE_RE.test(value)) return false
  const i = value.lastIndexOf('.')
  const base = value.slice(0, i)
  const age = now - Number(base.split('.')[1])
  if (age < -60_000 || age > DEVICE_TTL_MS) return false
  return safeEqualStrings(value.slice(i + 1), await deviceSig(cfg, base))
}

// ---------------------------------------------------------------------------------------------
// ตรวจที่มาของคำขอที่เปลี่ยนสถานะ (POST/PUT/DELETE/PATCH ทุกตัว) — แผนข้อ 12
//   Sec-Fetch-Site ถ้ามีต้องเป็น same-origin; Origin ถ้ามีต้องตรงกับต้นทางของคำขอนี้หรือ SITE_URL;
//   ไม่มี Origin = ต้องมี Sec-Fetch-Site: same-origin; ไม่มีทั้งคู่ = ปฏิเสธ
// ---------------------------------------------------------------------------------------------
export function originAllowed(request, env) {
  const fetchSite = request.headers.get('Sec-Fetch-Site')
  if (fetchSite !== null && fetchSite !== 'same-origin') return false
  const origin = request.headers.get('Origin')
  if (origin !== null) {
    const allowed = new Set([new URL(request.url).origin])
    const configured = siteOrigin(env)
    if (configured) allowed.add(configured)
    return allowed.has(origin)
  }
  return fetchSite === 'same-origin'
}
