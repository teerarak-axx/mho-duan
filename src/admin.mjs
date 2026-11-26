// หลังบ้าน (ขั้น 6: ล็อกอิน/ออกจากระบบ + ด่าน default-deny · ขั้น 7: หน้าจัดการอยู่ใน src/admin-*.mjs ลงทะเบียนผ่าน route() ของไฟล์นี้)
//
// ===== โครงสิทธิ์: ด่านเดียว default-deny (adminRoute) =====
//  - ทุกคำขอที่ isAdminPath(path) (/admin*, /api/admin*, /_admin*, ทุกเมธอด ทุกภาษา) เข้า adminRoute() ที่เดียว (src/index.mjs เรียกก่อนทุกอย่าง)
//  - ตารางเส้นทาง ROUTES เป็นทางเดียวที่ทำให้ handler ถูกเรียกได้ และเส้นทาง "ไม่ต้องล็อกอิน" ต้องประกาศ { public: true } ชัดเจน (มีแค่ 2 รายการ: ฟอร์มล็อกอิน GET/POST)
//    (หน้า GET /admin แดชบอร์ดอยู่ใน src/admin-content.mjs — ลงทะเบียนผ่าน route() เหมือนหน้าอื่นของขั้น 7)
//    ทุกอย่างที่ไม่อยู่ในตารางหรือลืมใส่ public = ต้องมีเซสชัน -> ไม่มีเซสชัน = ปฏิเสธ (302 ไป /admin/login สำหรับการเปิดหน้า, 401 สำหรับ POST/API)
//  - เพิ่มหน้าใหม่ในขั้น 7: เรียก route('GET', '/admin/xxx', handler) เท่านั้น ห้ามเขียนตรวจเซสชันเองในแต่ละ handler และห้ามเพิ่ม { public: true } เว้นแต่ตั้งใจ
//  - เมธอดที่เปลี่ยนสถานะ (ไม่ใช่ GET/HEAD) ผ่านการตรวจ Origin/Sec-Fetch-Site + โทเคน CSRF ของเซสชันที่ด่านนี้ก่อนถึง handler เสมอ
//  - เมธอดออกจากระบบ = POST เท่านั้น (ห้าม GET /admin/logout)
import { html } from './html.mjs'
import { layout } from './layout.mjs'
import { decor } from './components.mjs'
import { DEFAULT_SETTINGS } from './seed.mjs'
import { isAdminPath, normalizeAdminPath, redirect, respond } from './headers.mjs'
import {
  DEVICE_TTL_MS, SESSION_ABSOLUTE_MS, authConfig, clearCookie, cookieProfile, createSession, csrfMatches, destroySession, deviceTrusted,
  isInsecureRemote, issueDeviceCookie, issuePreLogin, loadSession, originAllowed, parseCookies, passwordMatches, preLoginMatches,
  purgeExpiredSessions, reusablePreLogin, setCookie,
} from './auth.mjs'
import { clearAttempts, clientIpHash, reserveAttempt } from './ratelimit.mjs'
import { ensureSeeded } from './db.mjs'
import { logAuthEvent } from './audit.mjs'
import { siteOrigin } from './layout.mjs'
import { labelOf } from './settings-meta.mjs'
import { isEditableSettingKey } from './seed.mjs'
import { categoryLabel } from './categories.mjs'

// เพดานขนาดคำขอ (ไบต์): ค่าเริ่มต้นของฟอร์มสั้น ๆ (ล็อกอิน/ออกจากระบบ/ลบ) และเพดานแข็งของทุกเส้นทาง — เส้นทางที่ต้องการมากกว่าค่าเริ่มต้น (บทความ/ตั้งค่าข้อความ/รูป) ระบุ maxBytes เอง แต่เกิน HARD_MAX_BODY_BYTES ไม่ได้
export const DEFAULT_MAX_BODY_BYTES = 8 * 1024
export const HARD_MAX_BODY_BYTES = 600 * 1024
const SESSION_COOKIE_MAX_AGE = SESSION_ABSOLUTE_MS / 1000
const PRE_COOKIE_MAX_AGE = 60 * 60
const DEVICE_COOKIE_MAX_AGE = DEVICE_TTL_MS / 1000

// ---------------------------------------------------------------------------------------------
// ตารางเส้นทาง
// ---------------------------------------------------------------------------------------------
const ROUTES = new Map()      // 'GET /admin/login' -> entry (พาธตรงตัว)
const PATTERNS = []           // พาธมีพารามิเตอร์ เช่น /admin/articles/:id (ตรวจหลังพาธตรงตัวไม่ตรง)
const PARAM_RE = /^[a-z0-9-]{1,64}$/

/**
 * ขั้น 7 ลงทะเบียนหน้าใหม่ด้วยฟังก์ชันนี้เท่านั้น (ค่าเริ่มต้น = ต้องล็อกอิน + ผ่านตรวจ Origin/CSRF ก่อนถึง handler)
 *  - path: รูป canonical, ใช้ :ชื่อ เป็นพารามิเตอร์ได้ (ตัวพิมพ์เล็ก a-z0-9- เท่านั้น) handler รับ ctx.params
 *  - body: 'form' (ค่าเริ่มต้น: application/x-www-form-urlencoded -> ctx.form) | 'binary' (ไบต์ดิบ -> ctx.bytes ต้องส่งโทเคน CSRF ทางหัว X-CSRF-Token เท่านั้น)
 *  - maxBytes: เพดาน Content-Length (และจำนวนไบต์ที่อ่านจริง) ตรวจ "ก่อนอ่าน body"
 *  - public: อย่าใส่เว้นแต่ตั้งใจจริง (มีแค่ฟอร์มล็อกอิน)
 */
export function route(method, path, handler, { public: isPublic = false, body = 'form', maxBytes = DEFAULT_MAX_BODY_BYTES } = {}) {
  // เส้นทางต้องอยู่ในเขตหลังบ้าน (isAdminPath) และเขียนเป็นรูป canonical (ตัวพิมพ์เล็ก ไม่มี / ท้าย) — ไม่งั้นด่านใน adminRoute จะไม่เห็นมัน
  // แล้วเส้นทางจะ "พังเงียบ" (ถูกตอบ 404 หรือหลุดไปทางสาธารณะ) จึงให้โยนทันทีตอนโหลดโมดูล
  if (typeof path !== 'string' || !isAdminPath(path) || normalizeAdminPath(path) !== path) {
    throw new Error(`route: ${method} ${path} ต้องเป็นพาธหลังบ้านรูป canonical (ขึ้นต้น /admin, /api/admin หรือ /_admin)`)
  }
  if (!['form', 'binary'].includes(body) || !Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > HARD_MAX_BODY_BYTES) {
    throw new Error(`route: ${method} ${path} body/maxBytes ไม่ถูกต้อง`)
  }
  if (isPublic && (path.includes(':') || body !== 'form')) throw new Error(`route: ${method} ${path} เส้นทาง public ต้องเป็นพาธตรงตัวแบบฟอร์ม`)
  const names = []
  const segs = path.split('/').map((seg) => {
    if (!seg.startsWith(':')) return seg
    if (!/^:[a-z]+$/.test(seg)) throw new Error(`route: ${method} ${path} ชื่อพารามิเตอร์ไม่ถูกต้อง`)
    names.push(seg.slice(1))
    return null
  })
  const entry = { method, path, handler, public: isPublic, body, maxBytes, names, segs }
  if (names.length) PATTERNS.push(entry)
  else ROUTES.set(`${method} ${path}`, entry)
}
// รายการเส้นทางจริง (ให้เทสต์วนตรวจว่าทุกอันถูกปฏิเสธเมื่อไม่ล็อกอิน) — path ของเส้นทางมีพารามิเตอร์ยังเป็นรูป /admin/x/:id
export const adminRouteList = () => [...ROUTES.values(), ...PATTERNS].map(({ method, path, public: p, body, maxBytes }) => ({ method, path, public: p, body, maxBytes }))

// หาเส้นทางจากพาธที่ normalize แล้ว: ตรงตัวก่อน แล้วค่อยแบบมีพารามิเตอร์ (ค่าพารามิเตอร์ต้องเป็น a-z0-9- ยาว ≤ 64) — คืน { entry, params } หรือ null
function findRoute(method, norm) {
  const exact = ROUTES.get(`${method} ${norm}`)
  if (exact) return { entry: exact, params: {} }
  const parts = norm.split('/')
  for (const e of PATTERNS) {
    if (e.method !== method || e.segs.length !== parts.length) continue
    const params = {}
    let ok = true
    for (let i = 0; i < parts.length && ok; i++) {
      if (e.segs[i] === null) {
        if (!PARAM_RE.test(parts[i])) ok = false
        else params[e.names[e.segs.slice(0, i).filter((x) => x === null).length]] = parts[i]
      } else ok = e.segs[i] === parts[i]
    }
    if (ok) return { entry: e, params }
  }
  return null
}
// เมธอดทั้งหมดที่ตอบพาธนี้ (ไว้ทำ Allow ของ 405)
const methodsFor = (norm) => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].filter((m) => findRoute(m, norm))

// ---------------------------------------------------------------------------------------------
// ตัวช่วย
// ---------------------------------------------------------------------------------------------
export const plain = (env, status, text, extra = {}) => respond(env, text, { status, type: 'text/plain; charset=utf-8', ...extra })

// หน้า admin ใช้เลย์เอาต์เดียวกับเว็บ; ตัด SITE_INDEXABLE ออกจาก env ที่ส่งให้เลย์เอาต์ เพื่อให้มี <meta robots noindex> เสมอ (header ถูกบังคับที่ finalize)
export function adminPage(env, { title, body, status = 200, headers, cookies }) {
  const page = layout({ ...env, SITE_INDEXABLE: undefined }, DEFAULT_SETTINGS, {
    title: `${title} | ${DEFAULT_SETTINGS['site.name']}`,
    description: 'หลังบ้านของเว็บตัวอย่าง (เฉพาะผู้ดูแล)',
    body,
    extraCss: ['/css/admin.css'],
    extraJs: ['/js/admin.js'],   // pageshow: กู้หน้าจาก bfcache หลังออกจากระบบแล้วโหลดใหม่
  })
  return respond(env, String(page), { status, headers, cookies })
}

// อ่าน body แบบมีเพดาน (นับไบต์ที่อ่านจริง ไม่เชื่อ Content-Length อย่างเดียว) — คืน Uint8Array หรือ null เมื่อเกินเพดาน
async function readLimited(request, max) {
  const chunks = []
  let size = 0
  if (request.body) {
    const reader = request.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > max) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  }
  const bytes = new Uint8Array(size)
  let off = 0
  for (const c of chunks) { bytes.set(c, off); off += c.byteLength }
  return bytes
}

// ฟอร์ม urlencoded — คืน { form } หรือ { status }
async function readForm(request, max) {
  if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('Content-Type') ?? '')) return { status: 400 }
  const bytes = await readLimited(request, max)
  if (bytes === null) return { status: 413 }
  return { form: new URLSearchParams(new TextDecoder().decode(bytes)) }
}

// ---------------------------------------------------------------------------------------------
// หน้ากู้ข้อความเมื่อเซสชัน/โทเคน CSRF หมดอายุตอนส่งฟอร์ม (ธีมเดียวกับหลังบ้าน)
//  - ไม่เก็บลงฐานข้อมูล ไม่ log ไม่ทำอะไรกับข้อมูล: แค่แสดงกลับเป็น textarea อ่านอย่างเดียว (escape ผ่าน html``) ให้คัดลอก
//  - ไม่มีฟอร์ม/โทเคนใด ๆ ในหน้านี้ จึงทำให้ล็อกอินหรือเปลี่ยนสถานะไม่ได้
//  - ใช้เฉพาะคำขอ same-origin ที่ขนาดไม่เกินเพดานของเส้นทางนั้น; ข้ามช่อง csrf/action/confirm/password
// ---------------------------------------------------------------------------------------------
const RECOVERY_SKIP = new Set(['csrf', 'action', 'confirm', 'password'])
const ARTICLE_LABELS = {
  title: 'ชื่อบทความ', slug: 'slug', summary: 'คำโปรย', category: 'หมวด', body_markdown: 'เนื้อหา', seo_title: 'ชื่อสำหรับ Google', seo_description: 'คำอธิบายสำหรับ Google',
  author_name: 'ผู้เขียน', author_role: 'ตำแหน่งผู้เขียน', published_date: 'วันที่เผยแพร่', cover_image_id: 'รหัสรูปปก', og_image_id: 'รหัสรูปแชร์',
}
const MAX_RECOVERY_FIELDS = 120

async function readFormForRecovery(request, env, entry) {
  if (!originAllowed(request, env)) return null
  const declared = request.headers.get('Content-Length')
  if (declared !== null && !(/^\d+$/.test(declared) && Number(declared) <= entry.maxBytes)) return null
  const parsed = await readForm(request, entry.maxBytes)
  return parsed.form ?? null
}

function expiredPage(env, { reason, form, cookies = [] }) {
  const fields = [...form.entries()].filter(([k, v]) => !RECOVERY_SKIP.has(k) && v.trim() !== '').slice(0, MAX_RECOVERY_FIELDS)
  const labelFor = (name) => (name.startsWith('s.') && isEditableSettingKey(name.slice(2)) ? labelOf(name.slice(2)) : ARTICLE_LABELS[name] ?? name)
  const session = reason === 'session'
  return adminPage(env, {
    title: session ? 'เซสชันหมดอายุ' : 'ส่งข้อมูลไม่สำเร็จ',
    status: session ? 401 : 403,
    cookies,
    body: html`<section class="section admin-section" aria-labelledby="admin-title">
<div class="container admin-wide">
<h1 id="admin-title">${session ? 'เซสชันหมดอายุ' : 'ส่งข้อมูลไม่สำเร็จ'}</h1>
<div class="notice notice-error" role="alert" tabindex="-1" autofocus>
<h2>ยังไม่ได้บันทึกอะไร</h2>
<p>${session ? 'คุณถูกออกจากระบบเพราะไม่ได้ใช้งานนานหรือเซสชันหมดอายุ' : 'โทเคนความปลอดภัยของฟอร์มหมดอายุหรือไม่ถูกต้อง (เช่น เพิ่งเข้าสู่ระบบใหม่ในอีกแท็บ)'} ข้อความที่คุณพิมพ์ไว้แสดงอยู่ด้านล่าง — คัดลอกเก็บไว้ ${session ? 'เข้าสู่ระบบอีกครั้ง แล้ว' : 'กลับไปหน้าแอดมิน แล้ว'}วางลงในฟอร์มอีกครั้ง</p>
</div>
<p class="btn-group">${session ? html`<a class="btn btn-primary" href="/admin/login">เข้าสู่ระบบอีกครั้ง</a>` : html`<a class="btn btn-primary" href="/admin">กลับหน้าแอดมิน</a>`}</p>
${fields.length ? html`<h2>ข้อความที่คุณพิมพ์ไว้</h2>
${fields.map(([name, value], i) => html`<div class="field">
<label for="saved-${i}">${labelFor(name)}</label>
<textarea class="textarea" id="saved-${i}" readonly rows="${Math.min(14, Math.max(2, value.split('\n').length + 1))}">${name === 'category' ? categoryLabel(value) ?? value : value}</textarea>
</div>`)}` : ''}
</div></section>`,
  })
}

// ไม่ผ่านด่าน: เปิดหน้า (GET/HEAD) -> พาไปล็อกอิน; POST/เมธอดอื่น และ /api/* -> 401 (ไม่ redirect: ไม่ให้ฟอร์ม/สคริปต์เข้าใจผิดว่าสำเร็จ)
// ข้อยกเว้นเดียว: POST /admin/logout ตอนเซสชันหมดแล้ว -> 303 ไปหน้าล็อกอิน (ผู้ใช้กดออกจากระบบอยู่แล้ว ไม่ควรเจอข้อความดิบ; ไม่ทำอะไรกับข้อมูล)
// ข้อความเดียวกันทุกกรณี (ไม่บอกว่า "ไม่มีเซสชัน" หรือ "หมดอายุ" หรือ "ยังไม่ได้ตั้งค่า")
function deny(env, request, norm, staleCookie) {
  const cookies = staleCookie ? [staleCookie] : []
  const isApi = /^\/api\//.test(norm)
  if (!isApi && (request.method === 'GET' || request.method === 'HEAD')) return redirect(env, '/admin/login', 302, { cookies })
  if (!isApi && request.method === 'POST' && norm === '/admin/logout') return redirect(env, '/admin/login', 303, { cookies })
  return isApi
    ? respond(env, '{"error":"unauthorized"}', { status: 401, type: 'application/json; charset=utf-8', cookies })
    : respond(env, 'ต้องเข้าสู่ระบบก่อน', { status: 401, type: 'text/plain; charset=utf-8', cookies })
}

// http:// บนโฮสต์ที่ไม่ใช่ localhost: ห้ามเสิร์ฟฟอร์ม/รับรหัสผ่านทางช่องทางไม่เข้ารหัส — GET/HEAD พาไป https (ใช้ต้นทางของ SITE_URL ถ้าเป็น https ไม่งั้นโฮสต์เดิม)
// ส่วนเมธอดอื่น = 403 (redirect ไม่ช่วย: ข้อมูลที่ส่งมาแล้วอยู่บนสายแบบไม่เข้ารหัสอยู่ดี และ 308 จะส่งซ้ำ)
export function insecureTransport(env, request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return respond(env, 'ต้องใช้ HTTPS', { status: 403, type: 'text/plain; charset=utf-8' })
  const u = new URL(request.url)
  const configured = siteOrigin(env)
  const base = configured && configured.startsWith('https://') ? configured : `https://${u.host}`
  return respond(env, '', { status: 308, type: 'text/plain; charset=utf-8', headers: { Location: base + u.pathname + u.search } })
}

// ---------------------------------------------------------------------------------------------
// ด่านเดียว
// ---------------------------------------------------------------------------------------------
/**
 * จุดเข้าเดียวของ /admin* — คืน Response เสมอ ยกเว้น "ล็อกอินแล้วแต่ไม่มีเส้นทางนี้" คืน null ให้ผู้เรียกตอบ 404 หน้าเว็บ
 * lang: ภาษาที่ตัดจาก path แล้ว (/en/admin/... ผ่านด่านเหมือนกัน แต่ไม่มีเส้นทางของ en ให้ใช้)
 */
export async function adminRoute(request, env, path, lang = 'th') {
  // 0) ช่องทางไม่ปลอดภัย: ก่อนทำอย่างอื่นทั้งหมด (ไม่อ่านคุกกี้ ไม่แตะ D1)
  if (isInsecureRemote(request)) return insecureTransport(env, request)

  const method = request.method === 'HEAD' ? 'GET' : request.method
  // ค่า normalize เดียวกับที่ isAdminPath ใช้ตัดสินว่าเป็นหลังบ้าน — ที่อยู่ที่ไม่ใช่รูป canonical (ตัวพิมพ์/%-encode/ / ซ้ำ/ / ท้าย) ไม่ถึง handler สาธารณะเลย
  const norm = normalizeAdminPath(path)
  const found = lang === 'th' ? findRoute(method, norm) : null
  const entry = found?.entry
  const isPublic = entry?.public === true && path === norm
  const cfg = authConfig(env)
  const profile = cookieProfile(request)
  const now = Date.now()
  const cookies = parseCookies(request.headers.get('Cookie'))
  const ctx = { request, env, db: env.DB, cfg, profile, cookies, now, method, session: null, form: null, bytes: null, params: found?.params ?? {} }

  if (isPublic) {
    // เส้นทางสาธารณะของหลังบ้าน (ฟอร์มล็อกอิน) — ยังไม่ได้ตั้งค่าความลับ = ปฏิเสธทุกครั้ง (fail-closed)
    if (!cfg || !env.DB) return unconfigured(env)
  } else {
    // ===== gate: ทุกอย่างที่ไม่ใช่ public ต้องมีเซสชันที่ใช้ได้ =====
    const token = cookies.get(profile.session)
    const session = cfg && env.DB && token ? await loadSession(env.DB, cfg, token, now) : null
    if (!session) {
      const stale = token ? clearCookie(profile, profile.session) : null
      // ฟอร์มที่ส่งมาตอนเซสชันหมด: แทนที่จะทิ้งข้อความที่พิมพ์ไว้ ตอบหน้า HTML ที่ให้คัดลอกกลับได้ (เฉพาะคำขอ same-origin ของเส้นทางฟอร์ม; ไม่เก็บ ไม่ log ไม่สร้างเซสชัน)
      if (entry && !entry.public && entry.body === 'form' && path === norm && method === 'POST' && norm !== '/admin/logout' && cfg && env.DB) {
        const saved = await readFormForRecovery(request, env, entry)
        if (saved) return expiredPage(env, { reason: 'session', form: saved, cookies: stale ? [stale] : [] })
      }
      return deny(env, request, norm, stale)
    }
    ctx.session = session
  }

  // เส้นทางที่ไม่มี/เมธอดไม่รองรับ (ถึงตรงนี้ = ล็อกอินแล้วเท่านั้น หรือเป็นเส้นทาง public)
  if (!entry) {
    const allow = lang === 'th' ? methodsFor(norm) : []
    if (allow.length) return respond(env, 'Method Not Allowed', { status: 405, type: 'text/plain; charset=utf-8', headers: { Allow: [...new Set([...allow, ...(allow.includes('GET') ? ['HEAD'] : [])])].join(', ') } })
    return null
  }
  // ล็อกอินแล้วเปิดด้วยที่อยู่ที่ไม่ใช่ canonical: GET -> พาไปที่อยู่จริง; เมธอดอื่นไม่ทำงาน (ไม่มีการเปลี่ยนสถานะผ่านที่อยู่แปลก)
  if (path !== norm) return method === 'GET' ? redirect(env, norm, 301) : null

  // ===== เมธอดที่เปลี่ยนสถานะ — ลำดับตายตัว (ทุกเส้นทาง ข้ามไม่ได้): เซสชัน (ข้างบน) -> Origin/Sec-Fetch-Site -> เพดาน Content-Length -> CSRF ทางหัว (ก่อนอ่าน body)
  //      -> อ่าน body (มีเพดานนับไบต์จริง) -> CSRF ทางฟิลด์ฟอร์ม (เฉพาะฟอร์มที่ไม่ได้ส่งหัว) -> handler =====
  if (method !== 'GET') {
    if (!originAllowed(request, env)) return plain(env, 403, 'คำขอไม่ถูกต้อง')
    const max = entry.maxBytes
    const declared = request.headers.get('Content-Length')
    if (declared !== null && !(/^\d+$/.test(declared) && Number(declared) <= max)) return plain(env, 413, 'คำขอใหญ่เกินกำหนด')
    const headerToken = request.headers.get('X-CSRF-Token')
    if (ctx.session && headerToken !== null && !(await csrfMatches(ctx.session, headerToken))) return plain(env, 403, 'คำขอไม่ถูกต้อง')
    if (entry.body === 'binary') {
      // ไบต์ดิบ: ไม่มีฟิลด์ฟอร์มให้ส่งโทเคน — ต้องมีหัว X-CSRF-Token ที่ถูกต้อง (ตรวจแล้วข้างบน) ก่อนจะอ่าน body เสมอ
      if (!ctx.session || headerToken === null) return plain(env, 403, 'คำขอไม่ถูกต้อง')
      ctx.bytes = await readLimited(request, max)
      if (ctx.bytes === null) return plain(env, 413, 'คำขอใหญ่เกินกำหนด')
    } else {
      const parsed = await readForm(request, max)
      if (!parsed.form) return plain(env, parsed.status, 'คำขอไม่ถูกต้อง')
      ctx.form = parsed.form
      if (ctx.session && headerToken === null && !(await csrfMatches(ctx.session, ctx.form.get('csrf')))) return expiredPage(env, { reason: 'csrf', form: ctx.form })
    }
  }
  if (ctx.session) await ensureSeeded(env.DB, env) // DEMO_MODE เท่านั้น: ฐานข้อมูลว่างแล้วแอดมินเข้าก่อนมีคนเปิดหน้าสาธารณะ ก็ยัง seed (ไม่งั้นแก้ข้อความแล้วบทความตัวอย่างไม่มา)
  return entry.handler(ctx)
}

// ---------------------------------------------------------------------------------------------
// หน้า/handler
// ---------------------------------------------------------------------------------------------
function unconfigured(env) {
  logAuthEvent('unconfigured') // รายละเอียด (ต้องตั้งความลับอะไร) อยู่ใน log/README เท่านั้น ไม่บอกผู้เข้าชม
  return adminPage(env, {
    title: 'หลังบ้านยังไม่เปิดใช้งาน',
    status: 503,
    body: html`<section class="section has-deco admin-section" aria-labelledby="admin-title">
${decor('c')}
<div class="container page-narrow">
<h1 id="admin-title">หลังบ้านยังไม่เปิดใช้งาน</h1>
<div class="notice notice-error" role="alert"><h2>ขณะนี้ยังเข้าสู่ระบบไม่ได้</h2><p>ส่วนหลังบ้านยังไม่เปิดให้ใช้งานในขณะนี้ กรุณาลองใหม่ภายหลัง</p></div>
<p><a class="btn btn-secondary" href="/">กลับหน้าแรก</a></p>
</div></section>`,
  })
}

const LOGIN_MESSAGES = {
  invalid: { title: 'เข้าสู่ระบบไม่สำเร็จ', text: 'กรุณาตรวจสอบรหัสผ่านแล้วลองใหม่อีกครั้ง' },
  expired: { title: 'แบบฟอร์มหมดอายุ', text: 'กรุณากรอกรหัสผ่านอีกครั้ง (หากยังไม่ได้ ให้เปิดหน้านี้ใหม่)' },
}

// error: null | 'invalid' | 'expired' | 'locked'  (locked ต้องส่ง retryAfter เป็นวินาที — หน้า 429 ซ่อนฟอร์ม ไม่ออกคุกกี้/โทเคนใหม่)
// กล่องแจ้งเตือนมี tabindex=-1 + autofocus (ไม่ใช้ inline JS) ให้โปรแกรมอ่านหน้าจอ/คีย์บอร์ดได้ข้อความทันทีหลังส่งฟอร์มผิด
async function loginPage(ctx, { error = null, status = 200, retryAfter } = {}) {
  const { env, cfg, profile, cookies, now } = ctx
  if (error === 'locked') {
    return adminPage(env, {
      title: 'พยายามเข้าสู่ระบบหลายครั้งเกินไป',
      status,
      headers: { 'Retry-After': String(retryAfter) },
      body: html`<section class="section has-deco admin-section" aria-labelledby="admin-title">
${decor('c')}
<div class="container page-narrow">
<h1 id="admin-title">เข้าสู่ระบบหลังบ้าน</h1>
<div class="notice notice-error" role="alert" tabindex="-1" autofocus><h2>พยายามเข้าสู่ระบบหลายครั้งเกินไป</h2><p>กรุณารอประมาณ ${Math.ceil(retryAfter / 60)} นาทีแล้วลองใหม่</p></div>
<p><a class="btn btn-secondary" href="/">กลับหน้าแรก</a></p>
</div></section>`,
    })
  }
  // คุกกี้ก่อนล็อกอินที่ยังถูกต้อง/ไม่ใกล้หมดอายุ ใช้ซ้ำ (หลายแท็บไม่เขียนทับกัน); ไม่งั้นออกใหม่
  let formToken = await reusablePreLogin(cfg, cookies.get(profile.pre), now)
  const setCookies = []
  if (formToken === null) {
    const issued = await issuePreLogin(cfg, now)
    formToken = issued.formToken
    setCookies.push(setCookie(profile, profile.pre, issued.cookieValue, PRE_COOKIE_MAX_AGE))
  }
  const msg = error ? LOGIN_MESSAGES[error] : null
  return adminPage(env, {
    title: 'เข้าสู่ระบบหลังบ้าน',
    status,
    cookies: setCookies,
    body: html`<section class="section has-deco admin-section" aria-labelledby="admin-title">
${decor('c')}
<div class="container page-narrow">
<p class="chip chip-amber">หลังบ้าน · เว็บตัวอย่าง</p>
<h1 id="admin-title">เข้าสู่ระบบหลังบ้าน</h1>
<p class="lead">สำหรับผู้ดูแลเว็บเท่านั้น</p>
${msg ? html`<div class="notice notice-error" role="alert" tabindex="-1" autofocus><h2>${msg.title}</h2><p>${msg.text}</p></div>` : ''}
<form class="card admin-card" method="post" action="/admin/login">
<input type="hidden" name="csrf" value="${formToken}">
<div class="field">
<label for="admin-password">รหัสผ่าน</label>
<input class="input" id="admin-password" name="password" type="password" autocomplete="current-password" required maxlength="256">
</div>
<button class="btn btn-primary" type="submit">เข้าสู่ระบบ</button>
</form>
</div></section>`,
  })
}

route('GET', '/admin/login', async (ctx) => {
  // ล็อกอินอยู่แล้ว -> ไปแดชบอร์ด
  const token = ctx.cookies.get(ctx.profile.session)
  if (token && await loadSession(ctx.db, ctx.cfg, token, ctx.now)) return redirect(ctx.env, '/admin', 302)
  return loginPage(ctx)
}, { public: true })

route('POST', '/admin/login', async (ctx) => {
  const { env, db, cfg, profile, cookies, now, form } = ctx
  // 1) โทเคนฟอร์มก่อนล็อกอิน (ยังไม่แตะฐานข้อมูล: คำขอปลอม/หมดอายุไม่กินโควตาเขียน D1)
  if (!(await preLoginMatches(cfg, cookies.get(profile.pre), form.get('csrf'), now))) return loginPage(ctx, { error: 'expired', status: 403 })

  // 2) จำกัดอัตรา: จองสิทธิ์ 1 ครั้งก่อนตรวจรหัสเสมอ (ถูกล็อก = ไม่ตรวจรหัสเลย และไม่เขียนแถวใหม่)
  //    อุปกรณ์ที่เคยล็อกอินสำเร็จ (คุกกี้ HMAC) ข้ามเฉพาะเพดานรวม ยังโดนจำกัดต่อ IP
  const ipHash = await clientIpHash(cfg, ctx.request)
  const trusted = await deviceTrusted(cfg, cookies.get(profile.device), now)
  const slot = await reserveAttempt(db, ipHash, now, { trustedDevice: trusted })
  if (!slot.allowed) {
    logAuthEvent('login_locked', ipHash)
    return loginPage(ctx, { error: 'locked', status: 429, retryAfter: slot.retryAfter })
  }
  await purgeExpiredSessions(db, now)

  // 3) ตรวจรหัส (เวลาคงที่) — ข้อความผิดเหมือนกันทุกกรณี
  if (!(await passwordMatches(cfg, form.get('password')))) {
    logAuthEvent('login_failed', ipHash)
    return loginPage(ctx, { error: 'invalid', status: 401 })
  }

  // 4) สำเร็จ: ล้างความผิดของ IP นี้, ทิ้งเซสชันเก่าที่ส่งมา (ถ้ามี), "สร้างเซสชันใหม่เสมอ" (โทเคนใหม่ ไม่ใช้ค่าจากคำขอ), ตั้งคุกกี้อุปกรณ์
  await clearAttempts(db, ipHash)
  await destroySession(db, cookies.get(profile.session))
  const { token } = await createSession(db, cfg, now)
  logAuthEvent('login_success', ipHash)
  return redirect(env, '/admin', 303, {
    cookies: [
      setCookie(profile, profile.session, token, SESSION_COOKIE_MAX_AGE),
      setCookie(profile, profile.device, await issueDeviceCookie(cfg, now), DEVICE_COOKIE_MAX_AGE),
      clearCookie(profile, profile.pre),
    ],
  })
}, { public: true })

route('POST', '/admin/logout', async (ctx) => {
  const { env, db, cfg, request, profile, cookies } = ctx
  await destroySession(db, cookies.get(profile.session))
  logAuthEvent('logout', await clientIpHash(cfg, request))
  // Clear-Site-Data: "cache" ล้างแคชของเบราว์เซอร์สำหรับต้นทางนี้ (หน้าแดชบอร์ดที่ค้างอยู่); ส่วน bfcache ที่ล้างไม่ได้ด้วย header ใช้ public/js/admin.js (pageshow) ช่วยโหลดใหม่
  return redirect(env, '/admin/login', 303, { cookies: [clearCookie(profile, profile.session)], headers: { 'Clear-Site-Data': '"cache"' } })
})
