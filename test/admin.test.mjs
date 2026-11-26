// ขั้น 6: ระบบล็อกอินหลังบ้าน — fail-closed, รหัสผิด/ถูก, CSRF/Origin, เซสชัน, คุกกี้, rate limit, default-deny ทุกเส้นทาง, ไม่รั่วความลับ, header
// เรียก fetch handler ของ Worker ตรง ๆ ด้วย D1 จำลอง (SQLite จริงในหน่วยความจำ + migrations/0001_init.sql จริง)
// รหัส/คีย์ในไฟล์นี้เป็น "ค่าทดสอบ" ที่แต่งขึ้นเพื่อเทสต์เท่านั้น ไม่ใช่รหัสจริงของใคร (ผู้ใช้ไม่ต้องรู้รหัสจริงเพื่อให้ npm test ผ่าน)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import worker from '../src/index.mjs'
import { adminRouteList, route as registerAdminRoute } from '../src/admin.mjs'
import {
  SESSION_ABSOLUTE_MS, SESSION_IDLE_MS, authConfig, constantTimeEqual, issuePreLogin, parseCookies, safeEqualStrings, sha256Hex,
} from '../src/auth.mjs'
import { LIMITS, clientIpHash, normalizeIp } from '../src/ratelimit.mjs'
import { finalize, isAdminPath, respond } from '../src/headers.mjs'
import { ASSET_VERSION } from '../src/generated.mjs'
import { createD1, HAS_SQLITE } from './helpers/d1.mjs'

const BASE = 'https://demo.example.test'
const PASSWORD = 'test-only-password-9F3k'          // ค่าทดสอบ
const KEY = 'test-only-hmac-key-0123456789abcdef'     // ค่าทดสอบ
const sqliteOpts = { skip: HAS_SQLITE ? false : 'ไม่มี node:sqlite' }
const ENV = (extra = {}) => ({ DB: createD1(), ADMIN_PASSWORD: PASSWORD, IP_HMAC_KEY: KEY, ...extra })
const CFG = { password: PASSWORD, key: KEY }
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')
const csrfIn = (html) => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? null

// ไคลเอนต์จำลองเบราว์เซอร์: เก็บคุกกี้ (เคารพ Max-Age=0) ส่ง Origin/Sec-Fetch-Site เหมือนเบราว์เซอร์จริงเมื่อ POST
function client(env, { base = BASE, ip = '203.0.113.7' } = {}) {
  const jar = new Map()
  const c = {
    jar,
    last: null,
    async send(path, { method = 'GET', form, rawBody, contentType, headers = {}, browser = true, ip: ipOverride } = {}) {
      const h = new Headers(headers)
      const addr = ipOverride === undefined ? ip : ipOverride
      if (addr !== null && !h.has('CF-Connecting-IP')) h.set('CF-Connecting-IP', addr)
      if (jar.size && !h.has('Cookie')) h.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
      const unsafe = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS'
      if (unsafe && browser) {
        if (!h.has('Origin')) h.set('Origin', new URL(base).origin)
        if (!h.has('Sec-Fetch-Site')) h.set('Sec-Fetch-Site', 'same-origin')
      }
      let body
      if (form) {
        body = new URLSearchParams(form).toString()
        h.set('Content-Type', 'application/x-www-form-urlencoded')
      } else if (rawBody !== undefined) {
        body = rawBody
        if (contentType) h.set('Content-Type', contentType)
      }
      const res = await worker.fetch(new Request(base + path, { method, headers: h, body, redirect: 'manual' }), env)
      for (const line of res.headers.getSetCookie()) {
        const [pair, ...attrs] = line.split(';').map((x) => x.trim())
        const i = pair.indexOf('=')
        const name = pair.slice(0, i), value = pair.slice(i + 1)
        if (attrs.some((a) => /^max-age=0$/i.test(a)) || value === '') jar.delete(name)
        else jar.set(name, value)
      }
      c.last = res
      return res
    },
    // เปิดฟอร์มแล้วส่งรหัสตามจริง (ได้โทเคนฟอร์ม + คุกกี้ก่อนล็อกอินจากหน้าจริง)
    async login(password, opts = {}) {
      const page = await c.send('/admin/login')
      const token = csrfIn(await page.text())
      return c.send('/admin/login', { method: 'POST', form: { csrf: token ?? '', password }, ...opts })
    },
    sessionCookie: () => [...jar].find(([k]) => k.endsWith('mho_session'))?.[1] ?? null,
  }
  return c
}

async function loggedIn(env, opts) {
  const c = client(env, opts)
  const res = await c.login(PASSWORD)
  assert.equal(res.status, 303)
  return c
}
const dashboardCsrf = async (c) => csrfIn(await (await c.send('/admin/logout/confirm')).text()) // แดชบอร์ดไม่มีฟอร์ม POST: โทเคนอยู่ที่หน้ายืนยันออกจากระบบ
const setSession = (db, sql, ...p) => db._sqlite.prepare(sql).run(...p)

// เก็บทุกอย่างที่เขียนลง console ระหว่างทำงาน (ต้องไม่มีความลับ/โทเคน/IP ดิบ)
async function captureConsole(fn) {
  const lines = []
  const orig = {}
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
    orig[k] = console[k]
    console[k] = (...a) => lines.push(a.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' '))
  }
  try { return { value: await fn(), lines } } finally { Object.assign(console, orig) }
}

// ---------------------------------------------------------------------------------------------
// fail-closed
// ---------------------------------------------------------------------------------------------
test('authConfig: ไม่มีรหัสเริ่มต้น/fallback — ไม่ตั้ง, สั้นเกิน, ค่าตัวอย่าง, คีย์ซ้ำรหัส/สั้น/ตัวอย่าง = null; ตั้งถูกต้อง = ใช้ได้', () => {
  assert.equal(authConfig({}), null)
  assert.equal(authConfig(undefined), null)
  const bad = [
    {}, { ADMIN_PASSWORD: PASSWORD }, { IP_HMAC_KEY: KEY },
    { ADMIN_PASSWORD: '', IP_HMAC_KEY: KEY }, { ADMIN_PASSWORD: 'short-pw', IP_HMAC_KEY: KEY },
    { ADMIN_PASSWORD: 'change-me-locally', IP_HMAC_KEY: KEY }, { ADMIN_PASSWORD: 'Change-Me-Please-1234', IP_HMAC_KEY: KEY },
    { ADMIN_PASSWORD: PASSWORD, IP_HMAC_KEY: 'short' }, { ADMIN_PASSWORD: PASSWORD, IP_HMAC_KEY: 'change-me-locally' },
    { ADMIN_PASSWORD: PASSWORD, IP_HMAC_KEY: PASSWORD },
    { ADMIN_PASSWORD: 12345678901234, IP_HMAC_KEY: KEY }, { ADMIN_PASSWORD: PASSWORD, IP_HMAC_KEY: ['a'.repeat(20)] },
  ]
  for (const env of bad) assert.equal(authConfig(env), null, JSON.stringify(Object.keys(env)))
  assert.deepEqual(authConfig({ ADMIN_PASSWORD: PASSWORD, IP_HMAC_KEY: KEY }), CFG)
  // ค่าตัวอย่างจริงใน .dev.vars.example ต้องใช้ล็อกอินไม่ได้ (คัดลอกไฟล์แล้วลืมแก้ = ปิดไว้)
  const ex = Object.fromEntries(read('.dev.vars.example').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split('=')))
  assert.equal(authConfig(ex), null)
})

test('fail-closed: ไม่ตั้งความลับ/ตั้งไม่ถูก -> ฟอร์ม 503, POST ปฏิเสธทุกครั้ง (แม้ส่งค่าตัวอย่าง), ไม่สร้างเซสชัน, ไม่มีคุกกี้ — รวมกรณี DEMO_MODE=1', sqliteOpts, async () => {
  const variants = [
    {}, { ADMIN_PASSWORD: PASSWORD }, { IP_HMAC_KEY: KEY }, { ADMIN_PASSWORD: 'change-me-locally', IP_HMAC_KEY: 'change-me-locally' },
    { ADMIN_PASSWORD: 'short', IP_HMAC_KEY: KEY }, { DEMO_MODE: '1' }, { DEMO_MODE: '1', ADMIN_PASSWORD: 'change-me-locally' },
  ]
  for (const extra of variants) {
    const env = { DB: createD1(), ...extra }
    const c = client(env)
    const page = await c.send('/admin/login')
    assert.equal(page.status, 503, JSON.stringify(Object.keys(extra)))
    assert.equal(page.headers.getSetCookie().length, 0)
    assert.ok(!(await page.text()).includes('name="password"'), 'ต้องไม่มีฟอร์มรับรหัสเมื่อยังไม่ตั้งค่า')
    for (const guess of ['change-me-locally', PASSWORD, '', 'admin', 'password', 'x'.repeat(30)]) {
      const r = await c.send('/admin/login', { method: 'POST', form: { csrf: 'x', password: guess } })
      assert.equal(r.status, 503)
      assert.equal(r.headers.getSetCookie().length, 0)
    }
    assert.equal(env.DB.count('sessions'), 0)
    assert.equal(env.DB.count('login_attempts'), 0, 'fail-closed ไม่แตะฐานข้อมูล')
    assert.equal((await c.send('/admin')).status, 302)
  }
})

test('fail-closed: เซสชันที่มีอยู่ใช้ไม่ได้ทันทีเมื่อความลับถูกถอด/เปลี่ยนคีย์', sqliteOpts, async () => {
  const env = ENV()
  const c = await loggedIn(env)
  assert.equal((await c.send('/admin')).status, 200)
  assert.equal((await worker.fetch(new Request(BASE + '/admin', { headers: { Cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ') } }), { ...env, ADMIN_PASSWORD: undefined })).status, 302)
  assert.equal((await c.send('/admin')).status, 200, 'ค่าเดิมกลับมาใช้ได้ (config หายไม่ลบเซสชัน)')
  assert.equal((await worker.fetch(new Request(BASE + '/admin', { headers: { Cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ') } }), { ...env, IP_HMAC_KEY: KEY + '-rotated' })).status, 302, 'เปลี่ยนคีย์ = เซสชันเดิมใช้ไม่ได้')
  assert.equal(env.DB.count('sessions'), 0, 'เซสชันที่ผูกกับคีย์เก่าถูกลบ')
})

test('ไม่มี DB binding = ปฏิเสธ ไม่ใช่ 500/ผ่าน', async () => {
  const env = { ADMIN_PASSWORD: PASSWORD, IP_HMAC_KEY: KEY }
  assert.equal((await worker.fetch(new Request(BASE + '/admin'), env)).status, 302)
  assert.equal((await worker.fetch(new Request(BASE + '/admin/login'), env)).status, 503)
})

// ---------------------------------------------------------------------------------------------
// เทียบรหัส
// ---------------------------------------------------------------------------------------------
test('constantTimeEqual / safeEqualStrings: ถูกต้อง, ความยาวต่างกันได้ผลเท็จโดยไม่โยน', async () => {
  assert.equal(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3])), true)
  assert.equal(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4])), false)
  assert.equal(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3])), false)
  assert.equal(await safeEqualStrings('abc', 'abc'), true)
  assert.equal(await safeEqualStrings('abc', 'abd'), false)
  assert.equal(await safeEqualStrings('abc', 'abcd'), false)
  assert.equal(await safeEqualStrings('', ''), true)
  const src = read('src/auth.mjs')
  assert.match(src, /crypto\.subtle\.digest\('SHA-256'/)
  assert.ok(!/(password|submitted)\s*(===|!==)/.test(src.replace(/\/\/.*$/gm, '').replace(/typeof \w+ [!=]== '\w+'/g, '')), 'ห้ามเทียบรหัสด้วย === / !==')
})

test('รหัสผิด: ข้อความเดียวกันทุกกรณี (ผิดสั้น/ยาว/ว่าง/ไม่มีฟิลด์/ใกล้เคียง/คล้ายค่าตัวอย่าง) สถานะ 401 ไม่สร้างเซสชัน', sqliteOpts, async () => {
  const env = ENV()
  const bodies = []
  const guesses = [PASSWORD.slice(0, -1), PASSWORD + 'x', 'wrong', '', 'x'.repeat(2000), 'change-me-locally']
  for (const guess of guesses) {
    const c = client(env, { ip: `198.51.100.${bodies.length + 1}` })   // คนละ IP กันไม่ชน rate limit
    const res = await c.login(guess)
    assert.equal(res.status, 401, guess.slice(0, 10))
    assert.ok(!res.headers.getSetCookie().some((l) => /session/.test(l)))
    bodies.push((await res.text()).replace(/name="csrf" value="[^"]*"/, ''))
  }
  // ไม่มีฟิลด์ password เลย
  const c = client(env, { ip: '198.51.100.99' })
  const page = await c.send('/admin/login')
  const r = await c.send('/admin/login', { method: 'POST', form: { csrf: csrfIn(await page.text()) } })
  assert.equal(r.status, 401)
  bodies.push((await r.text()).replace(/name="csrf" value="[^"]*"/, ''))
  for (const b of bodies) assert.equal(b, bodies[0], 'ข้อความ/โครงหน้าต้องเหมือนกันทุกกรณีที่ผิด')
  assert.match(bodies[0], /เข้าสู่ระบบไม่สำเร็จ/)
  assert.equal(env.DB.count('sessions'), 0)
})

test('รหัสถูก: 303 ไป /admin + คุกกี้เซสชัน, เข้าแดชบอร์ดได้, คุกกี้ก่อนล็อกอินถูกล้าง', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  const res = await c.login(PASSWORD)
  assert.equal(res.status, 303)
  assert.equal(res.headers.get('Location'), '/admin')
  assert.equal(env.DB.count('sessions'), 1)
  assert.ok(c.sessionCookie())
  assert.ok(![...c.jar.keys()].some((k) => k.endsWith('mho_pre')), 'คุกกี้ก่อนล็อกอินต้องถูกล้างหลังสำเร็จ')
  const dash = await c.send('/admin')
  assert.equal(dash.status, 200)
  assert.match(await dash.text(), /เข้าสู่ระบบแล้ว/)
})

// ---------------------------------------------------------------------------------------------
// เซสชัน
// ---------------------------------------------------------------------------------------------
test('เซสชัน: โทเคนสุ่ม 32 ไบต์, ใน D1 เก็บเฉพาะ SHA-256 (ไม่มีโทเคน/CSRF ดิบ), เวลา idle+absolute ตั้งถูก', sqliteOpts, async () => {
  const env = ENV()
  const t0 = Date.now()
  const c = await loggedIn(env)
  const token = c.sessionCookie()
  assert.match(token, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(Buffer.from(token, 'base64url').length, 32)
  const [row] = env.DB.rows('SELECT * FROM sessions')
  assert.equal(row.token_hash, await sha256Hex(token))
  assert.match(row.token_hash, /^[0-9a-f]{64}$/)
  const csrf = await dashboardCsrf(c)
  assert.equal(row.csrf_hash, await sha256Hex(csrf))
  for (const v of Object.values(row)) assert.ok(!String(v).includes(token) && !String(v).includes(csrf))
  assert.ok(row.created_at >= t0 && row.created_at <= Date.now())
  assert.equal(row.expires_at - row.created_at, SESSION_ABSOLUTE_MS)
  assert.equal(SESSION_ABSOLUTE_MS, 8 * 60 * 60 * 1000)
  assert.ok(SESSION_IDLE_MS > 0 && SESSION_IDLE_MS < SESSION_ABSOLUTE_MS)
  // สองครั้ง = โทเคนต่างกัน
  const c2 = await loggedIn(env, { ip: '203.0.113.8' })
  assert.notEqual(c2.sessionCookie(), token)
})

test('ล็อกอินสำเร็จสร้างเซสชันใหม่เสมอ: ไม่รับโทเคนที่ผู้ใช้ส่งมา (session fixation), เซสชันเก่าที่ส่งมาถูกลบ', sqliteOpts, async () => {
  const env = ENV()
  const a = await loggedIn(env)
  const old = a.sessionCookie()
  // ล็อกอินซ้ำจากไคลเอนต์เดิม (ยังมีคุกกี้เซสชันเก่า) — หน้าฟอร์มพาคนที่ล็อกอินอยู่ไปแดชบอร์ด จึงขอโทเคนฟอร์มผ่านไคลเอนต์อื่นแล้วส่งพร้อมคุกกี้เซสชันเก่า
  assert.equal((await a.send('/admin/login')).status, 302)
  const tmp = client(env, { ip: '203.0.113.7' })
  const tok = csrfIn(await (await tmp.send('/admin/login')).text())
  a.jar.set('__Host-mho_pre', tmp.jar.get('__Host-mho_pre'))
  const res = await a.send('/admin/login', { method: 'POST', form: { csrf: tok, password: PASSWORD } })
  assert.equal(res.status, 303)
  assert.notEqual(a.sessionCookie(), old)
  assert.equal(env.DB.rows('SELECT 1 FROM sessions WHERE token_hash = ?', await sha256Hex(old)).length, 0, 'เซสชันเก่าต้องถูกลบ')
  assert.equal(env.DB.count('sessions'), 1)
  // ผู้โจมตีฝังโทเคนที่ตัวเองเลือกไว้ในเบราว์เซอร์เหยื่อ
  const chosen = 'A'.repeat(43)
  const victim = client(env, { ip: '203.0.113.50' })
  victim.jar.set('__Host-mho_session', chosen)
  const r = await victim.login(PASSWORD)
  assert.equal(r.status, 303)
  assert.notEqual(victim.sessionCookie(), chosen)
  assert.equal(env.DB.rows('SELECT 1 FROM sessions WHERE token_hash = ?', await sha256Hex(chosen)).length, 0)
  const fixated = client(env)
  fixated.jar.set('__Host-mho_session', chosen)
  assert.equal((await fixated.send('/admin')).status, 302, 'โทเคนที่ฝังไว้ใช้ไม่ได้')
})

test('เซสชันหมดอายุ: idle, absolute (แม้แก้ expires_at ให้ยาว), ปลอม, รูปแบบผิด, ถูกลบ, csrf_hash ถูกแก้ — ทั้งหมดปฏิเสธและแถวที่หมดอายุถูกลบ', sqliteOpts, async () => {
  const env = ENV()
  const now = Date.now()
  const expectDenied = async (c, why) => {
    const r = await c.send('/admin')
    assert.equal(r.status, 302, why)
    assert.equal(r.headers.get('Location'), '/admin/login', why)
  }

  // idle
  let c = await loggedIn(env, { ip: '10.0.0.1' })
  setSession(env.DB, 'UPDATE sessions SET last_used = ?', now - SESSION_IDLE_MS - 1000)
  await expectDenied(c, 'idle')
  assert.equal(env.DB.count('sessions'), 0, 'แถวหมดอายุถูกลบเมื่อพบ')
  // หลังหมดอายุ คุกกี้ค้างถูกล้างโดยคำตอบ (ไม่ส่งเข้ามาอีก)
  assert.equal(c.sessionCookie(), null)

  // absolute (expires_at ถึงแล้ว)
  c = await loggedIn(env, { ip: '10.0.0.2' })
  setSession(env.DB, 'UPDATE sessions SET expires_at = ?', now - 1)
  await expectDenied(c, 'expires_at')

  // absolute โดย created_at เก่า แม้ใครแก้ expires_at ให้ยาว และ last_used สด
  c = await loggedIn(env, { ip: '10.0.0.3' })
  setSession(env.DB, 'UPDATE sessions SET created_at = ?, last_used = ?, expires_at = ?', now - SESSION_ABSOLUTE_MS - 1000, now, now + 10 * SESSION_ABSOLUTE_MS)
  await expectDenied(c, 'created_at')

  // csrf_hash ถูกแก้
  c = await loggedIn(env, { ip: '10.0.0.4' })
  setSession(env.DB, 'UPDATE sessions SET csrf_hash = ?', 'f'.repeat(64))
  await expectDenied(c, 'csrf_hash')

  // ถูกลบจาก D1
  c = await loggedIn(env, { ip: '10.0.0.5' })
  setSession(env.DB, 'DELETE FROM sessions')
  await expectDenied(c, 'deleted')

  // โทเคนปลอม/รูปแบบผิด — ไม่เกิดการเขียนใด ๆ
  env.DB._sqlite.exec('DELETE FROM sessions')
  const before = env.DB._log.prepared.length
  for (const fake of ['A'.repeat(43), 'B'.repeat(42), 'C'.repeat(44), '', ' ', '../../etc', "a'; DROP TABLE sessions;--", 'é'.repeat(43), 'x'.repeat(5000)]) {
    const f = client(env)
    const r = await f.send('/admin', { headers: { Cookie: `__Host-mho_session=${fake}` } })
    assert.equal(r.status, 302, JSON.stringify(fake.slice(0, 20)))
  }
  const queries = env.DB._log.prepared.slice(before)
  assert.ok(queries.length <= 1, 'รูปแบบผิดต้องไม่ไปถามฐานข้อมูล (มีเฉพาะ A*43 ที่ผ่านรูปแบบ)')
  assert.ok(queries.every((q) => /^SELECT/.test(q)), 'โทเคนปลอมต้องไม่ทำให้เกิดการเขียน')
  assert.equal(env.DB.count('sessions'), 0)
})

test('เซสชันที่ใช้อยู่: last_used อัปเดตแบบจำกัดความถี่ (ไม่เขียนทุกคำขอ) และยืดอายุ idle แต่ไม่ยืด absolute', sqliteOpts, async () => {
  const env = ENV()
  const c = await loggedIn(env)
  const [first] = env.DB.rows('SELECT last_used, expires_at FROM sessions')
  await c.send('/admin')
  assert.equal(env.DB.rows('SELECT last_used FROM sessions')[0].last_used, first.last_used, 'ภายใน 1 นาทีไม่เขียนซ้ำ')
  const old = Date.now() - 5 * 60 * 1000
  setSession(env.DB, 'UPDATE sessions SET last_used = ?', old)
  await c.send('/admin')
  const [after] = env.DB.rows('SELECT last_used, expires_at FROM sessions')
  assert.ok(after.last_used > old + 60_000)
  assert.equal(after.expires_at, first.expires_at, 'absolute expiry ไม่ถูกยืด')
})

test('ล้างเซสชันหมดอายุ: ทุกครั้งที่มีการพยายามล็อกอิน (ผิดก็ล้าง) แถวที่ยังใช้ได้ไม่ถูกแตะ', sqliteOpts, async () => {
  const env = ENV()
  const now = Date.now()
  const ins = env.DB._sqlite.prepare('INSERT INTO sessions (token_hash, csrf_hash, created_at, last_used, expires_at) VALUES (?, ?, ?, ?, ?)')
  ins.run('expired-abs', 'x', now - 9 * 3600e3, now, now - 3600e3)
  ins.run('expired-idle', 'x', now - 3600e3, now - 2 * 3600e3, now + 3600e3)
  ins.run('alive', 'x', now - 1000, now - 1000, now + 3600e3)
  const r = await client(env).login('wrong-password-xyz')
  assert.equal(r.status, 401)
  assert.deepEqual(env.DB.rows('SELECT token_hash FROM sessions').map((x) => x.token_hash), ['alive'])
})

test('ออกจากระบบ: POST + CSRF เท่านั้น; ลบแถวใน D1, ล้างคุกกี้, คุกกี้เก่าใช้ไม่ได้อีก; GET /admin/logout ไม่ออกจากระบบ', sqliteOpts, async () => {
  const env = ENV()
  const c = await loggedIn(env)
  const token = c.sessionCookie()
  const csrf = await dashboardCsrf(c)
  assert.ok(csrf)
  // GET ไม่ทำอะไร (405 สำหรับคนล็อกอิน) เซสชันยังอยู่
  const g = await c.send('/admin/logout')
  assert.equal(g.status, 405)
  assert.equal(g.headers.get('Allow'), 'POST')
  assert.equal(env.DB.count('sessions'), 1)
  // ไม่มี/ผิดโทเคน CSRF
  for (const form of [{}, { csrf: '' }, { csrf: 'wrong' }, { csrf: csrf + 'x' }, { csrf: csrf.slice(1) }]) {
    const r = await c.send('/admin/logout', { method: 'POST', form })
    assert.equal(r.status, 403, JSON.stringify(form))
    assert.equal(env.DB.count('sessions'), 1, 'CSRF ไม่ผ่านต้องไม่ลบเซสชัน')
  }
  // ที่มาไม่ถูกต้อง
  for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    const r = await c.send('/admin/logout', { method: 'POST', form: { csrf }, headers })
    assert.equal(r.status, 403)
  }
  assert.equal(env.DB.count('sessions'), 1)
  // สำเร็จ
  const keep = [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ')
  const ok = await c.send('/admin/logout', { method: 'POST', form: { csrf } })
  assert.equal(ok.status, 303)
  assert.equal(ok.headers.get('Location'), '/admin/login')
  assert.match(ok.headers.getSetCookie().find((l) => l.startsWith('__Host-mho_session=')), /Max-Age=0/)
  assert.equal(env.DB.count('sessions'), 0)
  assert.equal(c.sessionCookie(), null)
  // เอาคุกกี้เก่าที่ขโมยไว้มาใช้ซ้ำ
  const replay = await worker.fetch(new Request(BASE + '/admin', { headers: { Cookie: keep } }), env)
  assert.equal(replay.status, 302)
})

test('โทเคน CSRF ผูกกับเซสชัน: ของเซสชัน A ใช้กับเซสชัน B ไม่ได้, ฟอร์มหลังบ้านเปลี่ยนโทเคนเมื่อล็อกอินใหม่', sqliteOpts, async () => {
  const env = ENV()
  const a = await loggedIn(env, { ip: '203.0.113.1' })
  const b = await loggedIn(env, { ip: '203.0.113.2' })
  const ca = await dashboardCsrf(a), cb = await dashboardCsrf(b)
  assert.notEqual(ca, cb)
  const r = await b.send('/admin/logout', { method: 'POST', form: { csrf: ca } })
  assert.equal(r.status, 403)
  assert.equal(env.DB.count('sessions'), 2)
  assert.equal((await b.send('/admin/logout', { method: 'POST', form: { csrf: cb } })).status, 303)
  assert.equal(env.DB.count('sessions'), 1)
  // ส่งโทเคนผ่าน header ก็ได้ (สำหรับ fetch ในขั้น 7) แต่ต้องถูกต้อง
  assert.equal((await a.send('/admin/logout', { method: 'POST', form: { x: '1' }, headers: { 'X-CSRF-Token': 'nope' } })).status, 403)
})

// ---------------------------------------------------------------------------------------------
// CSRF / Origin ของฟอร์มล็อกอิน
// ---------------------------------------------------------------------------------------------
test('ฟอร์มล็อกอิน: ไม่มีโทเคน/โทเคนผิด/ไม่มีคุกกี้ก่อนล็อกอิน/คุกกี้ของคนอื่น/หมดอายุ -> 403 ไม่ตรวจรหัส ไม่นับเป็นความผิด ไม่สร้างเซสชัน', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  const page = await c.send('/admin/login')
  const token = csrfIn(await page.text())
  assert.ok(token)
  const attempts = [
    ['ไม่ส่งโทเคน', { form: { password: PASSWORD } }],
    ['โทเคนว่าง', { form: { csrf: '', password: PASSWORD } }],
    ['โทเคนผิด', { form: { csrf: token + 'x', password: PASSWORD } }],
    ['โทเคนมาจากที่อื่น', { form: { csrf: 'A'.repeat(43), password: PASSWORD } }],
  ]
  for (const [label, opts] of attempts) {
    const r = await c.send('/admin/login', { method: 'POST', ...opts })
    assert.equal(r.status, 403, label)
  }
  // ไม่มีคุกกี้ก่อนล็อกอิน (เช่นโทเคนที่คัดลอกจากเบราว์เซอร์อื่น)
  const noCookie = client(env)
  assert.equal((await noCookie.send('/admin/login', { method: 'POST', form: { csrf: token, password: PASSWORD } })).status, 403)
  // คุกกี้ก่อนล็อกอินของอีกเครื่อง + โทเคนของเครื่องนี้
  const other = client(env, { ip: '203.0.113.9' })
  await other.send('/admin/login')
  const mixed = client(env)
  mixed.jar.set('__Host-mho_pre', other.jar.get('__Host-mho_pre'))
  assert.equal((await mixed.send('/admin/login', { method: 'POST', form: { csrf: token, password: PASSWORD } })).status, 403)
  // หมดอายุ (ออกเมื่อ 2 ชม. ก่อน — ลายเซ็นถูกต้องแต่เก่าเกิน 1 ชม.)
  const old = await issuePreLogin(CFG, Date.now() - 2 * 3600e3)
  const stale = client(env)
  stale.jar.set('__Host-mho_pre', old.cookieValue)
  assert.equal((await stale.send('/admin/login', { method: 'POST', form: { csrf: old.formToken, password: PASSWORD } })).status, 403)
  // เวลาในอนาคตไกล ๆ
  const future = await issuePreLogin(CFG, Date.now() + 3600e3)
  stale.jar.set('__Host-mho_pre', future.cookieValue)
  assert.equal((await stale.send('/admin/login', { method: 'POST', form: { csrf: future.formToken, password: PASSWORD } })).status, 403)

  assert.equal(env.DB.count('sessions'), 0)
  assert.equal(env.DB.count('login_attempts'), 0, 'คำขอ CSRF ไม่ผ่านต้องไม่กินโควตา/ไม่เขียน D1')
  // ฟอร์มที่ถูกต้องยังผ่านได้ (ใช้โทเคนจากการเปิดหน้าครั้งแรกไม่ได้เพราะคุกกี้ถูกเขียนทับ — ใช้ login() ที่เปิดฟอร์มใหม่)
  assert.equal((await client(env).login(PASSWORD)).status, 303)
})

test('Origin / Sec-Fetch-Site: ที่มาผิด/null/ไม่มีเลย/cross-site/same-site -> 403 ทั้งล็อกอินและออกจากระบบ; same-origin/Origin ตรง ผ่าน', sqliteOpts, async () => {
  const env = ENV()
  const withForm = async (headers, { browser = false } = {}) => {
    const c = client(env, { ip: '203.0.113.' + (1 + Math.floor(Math.random() * 200)) })
    const page = await c.send('/admin/login')
    return c.send('/admin/login', { method: 'POST', form: { csrf: csrfIn(await page.text()), password: PASSWORD }, headers, browser })
  }
  assert.equal((await withForm({ Origin: 'https://evil.example' })).status, 403)
  assert.equal((await withForm({ Origin: 'null' })).status, 403)
  assert.equal((await withForm({ Origin: 'http://demo.example.test' })).status, 403, 'scheme ต่างกัน')
  assert.equal((await withForm({ Origin: 'https://demo.example.test.evil.example' })).status, 403)
  assert.equal((await withForm({ Origin: BASE, 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await withForm({ Origin: BASE, 'Sec-Fetch-Site': 'same-site' })).status, 403)
  assert.equal((await withForm({ 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await withForm({})).status, 403, 'ไม่มี Origin และไม่มี Sec-Fetch-Site')
  assert.equal((await withForm({ 'Sec-Fetch-Site': 'none' })).status, 403)
  assert.equal(env.DB.count('sessions'), 0)
  // ผ่านได้
  assert.equal((await withForm({ Origin: BASE })).status, 303, 'Origin ตรง (ไม่มี Sec-Fetch-Site: เบราว์เซอร์เก่า)')
  assert.equal((await withForm({ 'Sec-Fetch-Site': 'same-origin' })).status, 303, 'ไม่มี Origin แต่ same-origin')
  // SITE_URL ตั้งไว้: Origin ของ SITE_URL ใช้ได้ด้วย (เข้าผ่านโดเมนจริงหลัง proxy) แต่ของอื่นไม่ได้
  const env2 = ENV({ SITE_URL: 'https://www.example-clinic.test' })
  const c2 = client(env2)
  const page = await c2.send('/admin/login')
  const tok = csrfIn(await page.text())
  assert.equal((await c2.send('/admin/login', { method: 'POST', form: { csrf: tok, password: PASSWORD }, headers: { Origin: 'https://evil.example' } })).status, 403)
  assert.equal((await c2.send('/admin/login', { method: 'POST', form: { csrf: tok, password: PASSWORD }, headers: { Origin: 'https://www.example-clinic.test' } })).status, 303)
})

test('ขนาด/ชนิดเนื้อหาของฟอร์ม: เกิน 8 KB = 413, ชนิดอื่น = 400 (ก่อนแตะฐานข้อมูล)', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  await c.send('/admin/login')
  const big = 'password=' + 'a'.repeat(9000)
  const r1 = await c.send('/admin/login', { method: 'POST', rawBody: big, contentType: 'application/x-www-form-urlencoded' })
  assert.equal(r1.status, 413)
  const r2 = await c.send('/admin/login', { method: 'POST', rawBody: '{"password":"x"}', contentType: 'application/json' })
  assert.equal(r2.status, 400)
  const r3 = await c.send('/admin/login', { method: 'POST', rawBody: 'x', contentType: 'application/x-www-form-urlencoded', headers: { 'Content-Length': '99999' } })
  assert.equal(r3.status, 413)
  assert.equal(env.DB.count('login_attempts'), 0)
})

// ---------------------------------------------------------------------------------------------
// คุกกี้
// ---------------------------------------------------------------------------------------------
const attrsOf = (line) => line.split(';').slice(1).map((x) => x.trim())

test('คุกกี้บน https: __Host- + Secure + HttpOnly + SameSite=Strict + Path=/ ไม่มี Domain (เซสชัน, ก่อนล็อกอิน, ตอนล้าง)', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  const form = await c.send('/admin/login')
  const pre = form.headers.getSetCookie()
  assert.equal(pre.length, 1)
  assert.match(pre[0], /^__Host-mho_pre=/)
  const login = await c.login(PASSWORD)
  const lines = login.headers.getSetCookie()
  assert.equal(lines.length, 3)
  const session = lines.find((l) => l.startsWith('__Host-mho_session='))
  const device = lines.find((l) => l.startsWith('__Host-mho_dev='))
  const clearPre = lines.find((l) => l.startsWith('__Host-mho_pre='))
  assert.ok(session && clearPre && device)
  assert.ok(attrsOf(device).includes('Max-Age=2592000'), 'คุกกี้อุปกรณ์ 30 วัน')
  for (const line of [...pre, session, device, clearPre]) {
    const a = attrsOf(line)
    assert.ok(a.includes('Secure'), line)
    assert.ok(a.includes('HttpOnly'), line)
    assert.ok(a.includes('SameSite=Strict'), line)
    assert.ok(a.includes('Path=/'), line)
    assert.ok(!a.some((x) => /^domain=/i.test(x)), 'ห้ามมี Domain (ข้อบังคับของ __Host-)')
  }
  assert.ok(attrsOf(session).includes('Max-Age=28800'))
  assert.ok(attrsOf(clearPre).includes('Max-Age=0'))
  const logout = await c.send('/admin/logout', { method: 'POST', form: { csrf: await dashboardCsrf(c) } })
  const cleared = logout.headers.getSetCookie().find((l) => l.startsWith('__Host-mho_session='))
  assert.ok(attrsOf(cleared).includes('Secure') && attrsOf(cleared).includes('Max-Age=0'))
  // คำตอบที่ตั้งคุกกี้ห้ามแคช
  for (const r of [form, login, logout]) assert.equal(r.headers.get('Cache-Control'), 'no-store')
})

test('ผ่อนเฉพาะ localhost/127.0.0.1/[::1] บน http เท่านั้น: ใช้ชื่อไม่มี __Host-/ไม่มี Secure (ยัง HttpOnly+Strict) และล็อกอินได้จริง; ที่อื่นทุกที่ไม่ผ่อน', sqliteOpts, async () => {
  for (const base of ['http://localhost:8787', 'http://127.0.0.1:8787', 'http://[::1]:8787']) {
    const env = ENV()
    const c = client(env, { base })
    const res = await c.login(PASSWORD)
    assert.equal(res.status, 303, base)
    const line = res.headers.getSetCookie().find((l) => l.startsWith('mho_session='))
    assert.ok(line, `${base}: ต้องใช้ชื่อ mho_session`)
    const a = attrsOf(line)
    assert.ok(!a.includes('Secure'), base)
    assert.ok(a.includes('HttpOnly') && a.includes('SameSite=Strict') && a.includes('Path=/'), base)
    assert.equal((await c.send('/admin')).status, 200, `${base}: เข้าแดชบอร์ดได้`)
    assert.equal((await c.send('/admin/logout', { method: 'POST', form: { csrf: await dashboardCsrf(c) } })).status, 303)
  }
  // ไม่ผ่อน: https บน localhost/127.0.0.1 ยังใช้ __Host- + Secure; คุกกี้ชื่อแบบผ่อนที่ส่งมาไม่ถูกยอมรับ
  for (const base of ['https://localhost', 'https://127.0.0.1', 'https://mho.localhost', 'https://localhost.evil.example']) {
    const env = ENV()
    const c = client(env, { base })
    const form = await c.send('/admin/login')
    const line = form.headers.getSetCookie()[0]
    assert.match(line, /^__Host-mho_pre=/, base)
    assert.ok(attrsOf(line).includes('Secure'), `${base}: ต้อง Secure`)
    const sess = await loggedIn(env, { base: 'http://localhost:8787' })   // เซสชันจริงใน DB เดียวกัน (คุกกี้ชื่อแบบผ่อน)
    const r = await worker.fetch(new Request(base + '/admin', { headers: { Cookie: `mho_session=${sess.sessionCookie()}` } }), env)
    assert.equal(r.status, 302, `${base}: คุกกี้ชื่อแบบผ่อนต้องไม่ถูกยอมรับในโหมดเข้ม`)
  }
  // และกลับกัน: โหมดผ่อนไม่ยอมรับคุกกี้ชื่อ __Host-
  const env = ENV()
  const strict = await loggedIn(env)
  const r = await worker.fetch(new Request('http://localhost:8787/admin', { headers: { Cookie: `__Host-mho_session=${strict.sessionCookie()}` } }), env)
  assert.equal(r.status, 302)
})

test('parseCookies: ซ้ำชื่อใช้ตัวแรก, ไม่โยนกับข้อมูลแปลก', () => {
  assert.equal(parseCookies('a=1; a=2; b=3').get('a'), '1')
  assert.equal(parseCookies(null).size, 0)
  assert.equal(parseCookies('novalue; =x; ;;').size, 0)
})

// ---------------------------------------------------------------------------------------------
// rate limit
// ---------------------------------------------------------------------------------------------
test('normalizeIp: IPv4, IPv6 รวม /48, IPv4-mapped, ค่าแปลก -> unknown', () => {
  assert.equal(normalizeIp('203.0.113.7'), '203.0.113.7')
  assert.equal(normalizeIp(' 203.0.113.007 '), '203.0.113.7')
  assert.equal(normalizeIp('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), 'v6:2001:db8:1')
  assert.equal(normalizeIp('2001:DB8:1:2::1'), 'v6:2001:db8:1')
  assert.equal(normalizeIp('2001:db8:1:ffff:ffff:ffff:ffff:ffff'), normalizeIp('2001:db8:1::'), '/64 ต่างกันใน /48 เดียวกัน = ถังเดียว')
  assert.notEqual(normalizeIp('2001:db8:2::1'), normalizeIp('2001:db8:1::1'))
  assert.equal(normalizeIp('::1'), 'v6:0:0:0')
  assert.equal(normalizeIp('::ffff:203.0.113.7'), '203.0.113.7')
  assert.equal(normalizeIp('::ffff:cb00:7107'), '203.0.113.7')
  assert.equal(normalizeIp('fe80::1%eth0'), 'v6:fe80:0:0')
  for (const bad of [null, undefined, '', 'abc', '999.1.1.1', '1.2.3', '1:2:3', '1::2::3', '12345::1', 'g::1', '1:2:3:4:5:6:7:8:9', '::ffff:999.1.1.1']) assert.equal(normalizeIp(bad), 'unknown', String(bad))
})

test('rate limit: ผิด 5 ครั้งแรก 401, ครั้งที่ 6 = 429 + Retry-After; รหัสถูกระหว่างล็อกก็ 429; ไม่เขียนแถวใหม่ขณะล็อก; ไม่สร้างเซสชัน', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  for (let i = 1; i <= LIMITS.perIp; i++) assert.equal((await c.login('wrong-guess-' + i)).status, 401, `ครั้งที่ ${i}`)
  assert.equal(env.DB.count('login_attempts'), LIMITS.perIp)
  const locked = await c.login('wrong-guess-6')
  assert.equal(locked.status, 429)
  const ra = Number(locked.headers.get('Retry-After'))
  assert.ok(Number.isInteger(ra) && ra > LIMITS.windowMs / 1000 - 30 && ra <= LIMITS.windowMs / 1000, `Retry-After=${ra}`)
  assert.match(await locked.text(), /พยายามเข้าสู่ระบบหลายครั้งเกินไป/)
  assert.equal(locked.headers.get('Cache-Control'), 'no-store')
  // รหัสถูกก็ยังถูกล็อก (ไม่ตรวจรหัสเลย) และไม่มีเซสชัน
  const right = await c.login(PASSWORD)
  assert.equal(right.status, 429)
  assert.ok(right.headers.get('Retry-After'))
  assert.equal(env.DB.count('sessions'), 0)
  assert.ok(!c.sessionCookie())
  assert.equal(env.DB.count('login_attempts'), LIMITS.perIp, 'IP ที่ถูกล็อกต้องไม่เขียนแถวใหม่')
  // 429 มีเฉพาะที่ล็อก ไม่ใช่ทุกคำตอบ
  assert.ok(!(await c.send('/admin/login')).headers.has('Retry-After'))
})

test('rate limit: Retry-After คำนวณจากแถวเก่าที่สุดที่ทำให้ติดเพดาน และหายล็อกเมื่อพ้นหน้าต่าง (ไม่ล็อกถาวร)', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  const hash = await clientIpHash(CFG, new Request(BASE, { headers: { 'CF-Connecting-IP': '203.0.113.7' } }))
  const now = Date.now()
  const ins = env.DB._sqlite.prepare('INSERT INTO login_attempts (ip_hash, at) VALUES (?, ?)')
  const ages = [10, 8, 6, 4, 2].map((m) => now - m * 60e3)
  for (const at of ages) ins.run(hash, at)
  const r = await c.login(PASSWORD)
  assert.equal(r.status, 429)
  const expected = (ages[0] + LIMITS.windowMs - Date.now()) / 1000   // ≈ 5 นาที
  assert.ok(Math.abs(Number(r.headers.get('Retry-After')) - expected) <= 3, `Retry-After=${r.headers.get('Retry-After')} expected≈${expected}`)
  // แถวเก่าสุดหลุดหน้าต่าง -> เหลือ 4 -> ผ่านได้
  setSession(env.DB, 'UPDATE login_attempts SET at = at - ? WHERE at = ?', 6 * 60e3, ages[0])
  const ok = await c.login(PASSWORD)
  assert.equal(ok.status, 303)
  assert.equal(env.DB.rows('SELECT 1 FROM login_attempts WHERE ip_hash = ?', hash).length, 0, 'ล็อกอินสำเร็จล้างความผิดของ IP นั้น')
})

test('rate limit: ต่อ IP (IP อื่นไม่โดน), IPv6 /48 ใช้ถังร่วม, IPv4-mapped = IPv4 เดียวกัน, X-Forwarded-For ไม่ถูกเชื่อ, ไม่มี CF-Connecting-IP = ถัง unknown', sqliteOpts, async () => {
  const env = ENV()
  const burn = async (ip, opts = {}) => { const c = client(env, { ip }); for (let i = 0; i < LIMITS.perIp; i++) await c.login('nope-' + i, opts); return c }
  const a = await burn('203.0.113.7')
  assert.equal((await a.login('x1')).status, 429)
  // IP อื่นล็อกอินได้ปกติ
  assert.equal((await client(env, { ip: '203.0.113.8' }).login(PASSWORD)).status, 303)
  // XFF ปลอมไม่ช่วยเลี่ยง และไม่ถูกใช้นับ
  const spoof = client(env, { ip: '203.0.113.7' })
  const r = await spoof.send('/admin/login')
  const tok = csrfIn(await r.text())
  assert.equal((await spoof.send('/admin/login', { method: 'POST', form: { csrf: tok, password: PASSWORD }, headers: { 'X-Forwarded-For': '9.9.9.9', 'X-Real-IP': '8.8.8.8' } })).status, 429)
  // IPv6 /48
  const v6 = await burn('2001:db8:aaaa:bbbb::1')
  assert.equal((await client(env, { ip: '2001:db8:aaaa:bbbb:ffff::9' }).login(PASSWORD)).status, 429, 'ที่อยู่อื่นใน /64 เดียวกัน')
  assert.equal((await client(env, { ip: '2001:db8:aaaa:cccc::1' }).login(PASSWORD)).status, 429, '/64 อื่นใน /48 เดียวกันถังเดียวกัน')
  assert.equal((await client(env, { ip: '2001:db8:bbbb:bbbb::1' }).login(PASSWORD)).status, 303, '/48 อื่นไม่ถูกล็อก')
  assert.ok(v6)
  // IPv4-mapped
  await burn('198.51.100.20')
  assert.equal((await client(env, { ip: '::ffff:198.51.100.20' }).login(PASSWORD)).status, 429)
  // ไม่มีส่วนหัว CF-Connecting-IP -> ถัง unknown ร่วมกัน (ไม่ใช่ "ไม่จำกัด")
  const none = client(env, { ip: null })
  for (let i = 0; i < LIMITS.perIp; i++) assert.equal((await none.login('nope', {})).status, 401)
  assert.equal((await none.login(PASSWORD)).status, 429)
  // ส่วนหัว XFF อย่างเดียวไม่ทำให้พ้นถัง unknown
  const xff = client(env, { ip: null })
  const p = await xff.send('/admin/login')
  assert.equal((await xff.send('/admin/login', { method: 'POST', form: { csrf: csrfIn(await p.text()), password: PASSWORD }, headers: { 'X-Forwarded-For': '1.2.3.4' } })).status, 429)
})

test('rate limit: เก็บเฉพาะแฮช HMAC ที่ใช้คีย์ (ไม่มี IP ดิบ), ลบแถวเก่ากว่า 60 นาทีทุกครั้งที่พยายามล็อกอิน', sqliteOpts, async () => {
  const env = ENV()
  const ip = '203.0.113.77'
  const c = client(env, { ip })
  await c.login('nope-1')
  const rows = env.DB.rows('SELECT * FROM login_attempts')
  assert.equal(rows.length, 1)
  assert.match(rows[0].ip_hash, /^[0-9a-f]{64}$/)
  assert.ok(!JSON.stringify(rows).includes(ip) && !JSON.stringify(rows).includes('203.0.113'))
  const sha = await sha256Hex(ip)
  assert.notEqual(rows[0].ip_hash, sha, 'ต้องไม่ใช่แฮชเปล่าที่ย้อนด้วยตารางสายรุ้งได้')
  assert.notEqual(rows[0].ip_hash, await sha256Hex('ip-v1:' + ip))
  // คีย์ต่างกัน = แฮชต่างกัน
  const other = await clientIpHash({ key: KEY + '2' }, new Request(BASE, { headers: { 'CF-Connecting-IP': ip } }))
  assert.notEqual(other, rows[0].ip_hash)
  assert.equal(rows[0].ip_hash, await clientIpHash(CFG, new Request(BASE, { headers: { 'CF-Connecting-IP': ip } })))
  // แถวเก่า
  const now = Date.now()
  const ins = env.DB._sqlite.prepare('INSERT INTO login_attempts (ip_hash, at) VALUES (?, ?)')
  ins.run('old1', now - LIMITS.retentionMs - 1000)
  ins.run('old2', now - 5 * 3600e3)
  ins.run('recent', now - 30 * 60e3)
  await c.login('nope-2')
  const left = env.DB.rows('SELECT ip_hash FROM login_attempts').map((r) => r.ip_hash)
  assert.ok(!left.includes('old1') && !left.includes('old2') && left.includes('recent'))
})

test('rate limit: เพดานรวมทั้งระบบ — ครบแล้ว IP ใหม่ก็ถูกชะลอ (429) แต่ไม่ถาวร (พ้นหน้าต่างแล้วกลับมาได้)', sqliteOpts, async () => {
  const env = ENV()
  const now = Date.now()
  const ins = env.DB._sqlite.prepare('INSERT INTO login_attempts (ip_hash, at) VALUES (?, ?)')
  for (let i = 0; i < LIMITS.global; i++) ins.run(`h${i}`, now - i * 1000)
  const c = client(env, { ip: '192.0.2.200' })
  const r = await c.login(PASSWORD)
  assert.equal(r.status, 429)
  assert.ok(Number(r.headers.get('Retry-After')) >= 1)
  assert.equal(env.DB.count('login_attempts'), LIMITS.global, 'ไม่เขียนแถวใหม่ขณะติดเพดานรวม')
  setSession(env.DB, 'UPDATE login_attempts SET at = at - ?', 20 * 60e3)
  assert.equal((await c.login(PASSWORD)).status, 303)
})

test('rate limit ขนานกัน: คำขอพร้อมกันเกินเพดานก็ผ่านไม่เกิน 5 (จองแบบอะตอมิกก่อนตรวจรหัส)', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  const page = await c.send('/admin/login')
  const tok = csrfIn(await page.text())
  const cookie = `__Host-mho_pre=${c.jar.get('__Host-mho_pre')}`
  const mk = () => worker.fetch(new Request(BASE + '/admin/login', {
    method: 'POST',
    headers: { Cookie: cookie, Origin: BASE, 'Sec-Fetch-Site': 'same-origin', 'CF-Connecting-IP': '203.0.113.7', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf: tok, password: 'wrong-parallel' }).toString(),
  }), env)
  const results = await Promise.all(Array.from({ length: 20 }, mk))
  assert.equal(results.filter((r) => r.status === 401).length, LIMITS.perIp)
  assert.equal(results.filter((r) => r.status === 429).length, 20 - LIMITS.perIp)
})

// ---------------------------------------------------------------------------------------------
// default-deny: ทุกเส้นทาง /admin* ที่ยังไม่ล็อกอิน
// ---------------------------------------------------------------------------------------------
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
const isDenied = (res) => ((res.status === 302 || res.status === 303) && res.headers.get('Location') === '/admin/login') || res.status === 401

test('default-deny: ทุกเส้นทางในตารางจริง × ทุกเมธอด ไม่ล็อกอิน = ปฏิเสธ (ยกเว้นฟอร์มล็อกอิน 2 รายการที่ประกาศ public)', sqliteOpts, async () => {
  const env = ENV()
  const list = adminRouteList()
  assert.ok(list.length >= 4)
  const publics = list.filter((r) => r.public).map((r) => `${r.method} ${r.path}`).sort()
  assert.deepEqual(publics, ['GET /admin/login', 'POST /admin/login'], 'public ต้องมีเฉพาะฟอร์มล็อกอิน — เพิ่มอย่างอื่นต้องแก้เทสต์นี้โดยตั้งใจ')
  for (const r of list.filter((x) => !x.public)) {
    const samplePath = r.path.replace(/:[a-z]+/g, '1')   // เส้นทางมีพารามิเตอร์ -> ใส่ค่าตัวอย่าง (ไม่ล็อกอินต้องถูกปฏิเสธก่อนถึง handler ไม่ว่าค่าอะไร)
    for (const method of METHODS) {
      const c = client(env)
      const res = await c.send(samplePath, { method, form: method === 'POST' || method === 'PUT' ? { csrf: 'x' } : undefined })
      assert.ok(isDenied(res), `${method} ${r.path} -> ${res.status}`)
      assert.equal(res.headers.get('Cache-Control'), 'no-store')
    }
  }
  // เส้นทาง public: เมธอดอื่นที่ไม่ได้ประกาศก็ต้องถูกปฏิเสธ, POST โดยไม่มีหลักฐาน = ปฏิเสธ, ไม่มีเซสชันเกิดขึ้น
  for (const method of ['PUT', 'PATCH', 'DELETE', 'OPTIONS']) assert.ok(isDenied(await client(env).send('/admin/login', { method })), method)
  assert.equal((await client(env).send('/admin/login', { method: 'POST', form: { password: PASSWORD } })).status, 403)
  assert.equal((await client(env).send('/admin/login', { method: 'POST', form: { password: PASSWORD }, browser: false })).status, 403)
  assert.equal((await client(env).send('/admin/login', { method: 'GET' })).status, 200)
  assert.equal(env.DB.count('sessions'), 0)
})

test('default-deny: ที่อยู่ที่เดา/แปลงรูป (ตัวพิมพ์, %-encode, //, ;, .., /en/, /api/admin) ทุกเมธอด = ปฏิเสธ ไม่มี 200/404/405 รั่ว', sqliteOpts, async () => {
  const env = ENV()
  const paths = [
    '/admin', '/admin/', '/admin//', '//admin', '/admin//x', '/admin/unknown', '/admin/articles', '/admin/articles/new', '/admin/articles/1', '/admin/articles/1/delete',
    '/admin/images', '/admin/upload', '/admin/settings', '/admin/reset', '/admin/api', '/admin.html', '/admin.json', '/administrator', '/admin-panel', '/admin;x=1', '/admin%00',
    '/ADMIN', '/Admin/Articles', '/%61dmin', '/%61dmin/x', '/%41DMIN', '/admin%2Fx', '/admin%2f..%2fadmin', '/admin%5Cx', '/\\admin',
    '/admin/../admin', '/admin/./login/../x', '/en/admin', '/en/admin/', '/en/admin/login', '/en/ADMIN/x', '/EN/admin',
    '/api/admin', '/api/admin/', '/api/admin/articles', '/api/admin/upload', '/api/ADMIN/x', '/api/%61dmin/x', '/_admin', '/_admin/x',
  ]
  for (const p of paths) {
    for (const method of METHODS) {
      const c = client(env)
      let res
      try {
        res = await c.send(p, { method, form: method === 'POST' || method === 'PUT' ? { csrf: 'x' } : undefined })
      } catch (e) { assert.fail(`${method} ${p} โยน: ${e.message}`) }
      // /admin/login (หลังแปลง ../) คือหน้าฟอร์มสาธารณะ — อนุญาตเฉพาะ GET/HEAD ได้ 200 และ POST ที่ไม่มีหลักฐานได้ 403
      const normalized = new URL(BASE + p).pathname
      if (normalized === '/admin/login' && (method === 'GET' || method === 'HEAD')) { assert.equal(res.status, 200, `${method} ${p}`); continue }
      if (normalized === '/admin/login' && method === 'POST') { assert.equal(res.status, 403, `${method} ${p}`); continue }
      if (!isAdminPath(normalized)) continue    // เช่น /%00 ที่ URL ทำให้ไม่ใช่หลังบ้านจริง (ไม่มี)
      assert.ok(isDenied(res), `${method} ${p} (${normalized}) -> ${res.status}`)
    }
  }
  // API: ตอบ 401 JSON ไม่ redirect
  const api = await client(env).send('/api/admin/articles')
  assert.equal(api.status, 401)
  assert.match(api.headers.get('Content-Type'), /application\/json/)
  // เส้นทางสาธารณะจริงยังเข้าได้ (ด่านไม่ครอบเกิน)
  for (const p of ['/', '/about', '/services', '/healthz', '/articles', '/robots.txt']) assert.equal((await client(env).send(p)).status, 200, p)
  assert.equal((await client(env).send('/articles/no-such-article')).status, 404)   // ไม่มีบทความ — 404 หน้าเว็บ ไม่ใช่ถูกด่านหลังบ้านดัก
  assert.equal((await client(env).send('/administration-of-medicine')).status, 302, 'ขึ้นต้น /admin = ถือเป็นหลังบ้านโดยตั้งใจ (default-deny แบบกว้าง)')
})

test('default-deny: เส้นทางใหม่ที่ "ลืมใส่ public" ถูกปฏิเสธโดยปริยาย; ล็อกอินแล้วจึงเข้าถึง; POST ผ่านการตรวจ CSRF ที่ด่านก่อนถึง handler', sqliteOpts, async () => {
  let reached = 0
  registerAdminRoute('GET', '/admin/__t-forgot', () => { reached++; return respond({}, 'secret-content') })
  registerAdminRoute('POST', '/admin/__t-forgot', () => { reached++; return respond({}, 'changed') })
  registerAdminRoute('GET', '/api/admin/__t-forgot', () => { reached++; return respond({}, 'secret-api') })
  const env = ENV()
  const anon = client(env)
  for (const [m, p, want] of [['GET', '/admin/__t-forgot', 302], ['POST', '/admin/__t-forgot', 401], ['GET', '/api/admin/__t-forgot', 401]]) {
    const r = await anon.send(p, { method: m, form: m === 'POST' ? { csrf: 'x' } : undefined })
    assert.equal(r.status, want, `${m} ${p}`)
    assert.ok(!(await r.text()).includes('secret'))
  }
  assert.equal(reached, 0)
  const c = await loggedIn(env)
  assert.equal(await (await c.send('/admin/__t-forgot')).text(), 'secret-content')
  assert.equal(reached, 1)
  // POST ที่ล็อกอินแล้ว: ไม่มี CSRF / Origin ผิด ต้องไม่ถึง handler
  assert.equal((await c.send('/admin/__t-forgot', { method: 'POST', form: { a: '1' } })).status, 403)
  assert.equal((await c.send('/admin/__t-forgot', { method: 'POST', form: { csrf: await dashboardCsrf(c) }, headers: { Origin: 'https://evil.example' } })).status, 403)
  assert.equal((await c.send('/admin/__t-forgot', { method: 'POST', form: { csrf: await dashboardCsrf(c) }, browser: false })).status, 403)
  assert.equal(reached, 1)
  assert.equal(await (await c.send('/admin/__t-forgot', { method: 'POST', form: { csrf: await dashboardCsrf(c) } })).text(), 'changed')
  // ฟอร์มส่งเป็น multipart/JSON (ยังไม่รองรับในขั้นนี้) = ปฏิเสธ ไม่ใช่ข้ามการตรวจ
  assert.equal((await c.send('/admin/__t-forgot', { method: 'POST', rawBody: '{}', contentType: 'application/json' })).status, 400)
})

test('ล็อกอินแล้ว: เส้นทางที่ไม่มี = 404 หน้าเว็บ, เมธอดผิด = 405 + Allow, ที่อยู่ซ้ำ / -> 301, /en/admin/* = 404, /admin/login ล็อกอินแล้วพาไป /admin', sqliteOpts, async () => {
  const env = ENV()
  const c = await loggedIn(env)
  const nf = await c.send('/admin/unknown-page')
  assert.equal(nf.status, 404)
  assert.match(await nf.text(), /ไม่พบหน้านี้/)
  for (const p of ['/api/admin/x', '/en/admin', '/en/admin/login', '/admin/articles/1']) assert.equal((await c.send(p)).status, 404, p)
  const m = await c.send('/admin', { method: 'POST', form: { csrf: await dashboardCsrf(c) } })
  assert.equal(m.status, 405)
  assert.equal(m.headers.get('Allow'), 'GET, HEAD')
  const t = await c.send('/admin/', {})
  assert.equal(t.status, 301)
  assert.equal(t.headers.get('Location'), '/admin')
  const l = await c.send('/admin/login')
  assert.equal(l.status, 302)
  assert.equal(l.headers.get('Location'), '/admin')
  assert.equal((await c.send('/admin', { method: 'HEAD' })).status, 200)
})

// ---------------------------------------------------------------------------------------------
// ไม่รั่วความลับ + log
// ---------------------------------------------------------------------------------------------
test('ไม่มีรหัส/คีย์/โทเคนเซสชัน/IP ดิบ หลุดในเนื้อหา, header (ยกเว้น Set-Cookie ของเซสชัน), หรือ console ในทุกขั้นตอน — รวม DEMO_MODE=1 และ 500', sqliteOpts, async () => {
  for (const demo of [undefined, '1']) {
    const env = ENV({ DEMO_MODE: demo })
    const ip = '203.0.113.123'
    const seen = []
    const { lines } = await captureConsole(async () => {
      const grab = async (res, { allowSetCookie = false } = {}) => {
        const text = await res.clone().text()
        const heads = [...res.headers].filter(([k]) => allowSetCookie ? k.toLowerCase() !== 'set-cookie' : true).map(([k, v]) => `${k}: ${v}`).join('\n')
        seen.push(text, heads)
        return res
      }
      const c = client(env, { ip })
      await grab(await c.send('/admin/login'))
      await grab(await c.login('wrong-1'))
      for (let i = 0; i < LIMITS.perIp; i++) await grab(await c.login('wrong-more'))
      await grab(await c.login(PASSWORD))            // 429
      const d = client(env, { ip: '203.0.113.124' })
      await grab(await d.login(PASSWORD), { allowSetCookie: true })
      await grab(await d.send('/admin'))
      await grab(await d.send('/admin/logout', { method: 'POST', form: { csrf: 'bad' } }))
      await grab(await d.send('/admin/logout', { method: 'POST', form: { csrf: await dashboardCsrf(d) } }), { allowSetCookie: true })
      await grab(await client(env).send('/admin'))
      await grab(await client(env).send('/api/admin/x'))
      await grab(await client({ DB: createD1() }).send('/admin/login'))
      // 500: DB ล้ม
      const broken = { ...env, DB: { prepare() { throw new Error('boom') }, batch() { throw new Error('boom') } } }
      await grab(await client(broken).login(PASSWORD).catch(() => new Response('')))
    })
    const everything = seen.join('\n')
    for (const secret of [PASSWORD, KEY, ip, '203.0.113.124']) assert.ok(!everything.includes(secret), `รั่ว: ${secret.slice(0, 8)}… (demo=${demo})`)
    const logs = lines.join('\n')
    for (const secret of [PASSWORD, KEY, ip, '203.0.113.124', 'wrong-1', 'wrong-more']) assert.ok(!logs.includes(secret), `console รั่ว: ${secret.slice(0, 8)}…`)
    for (const [token] of env.DB.rows('SELECT token_hash FROM sessions').map((r) => [r.token_hash])) assert.ok(!logs.includes(token))
    assert.ok(!/Set-Cookie|mho_session|__Host-/.test(logs), 'console ต้องไม่มีคุกกี้')
    // ไม่ตั้ง DEMO_MODE/ตั้ง ก็ไม่มีรหัสตัวอย่างในหน้า
    assert.ok(!/change-me-locally/.test(everything))
  }
})

test('DEMO_MODE=1: ล็อกอินทำงานตามปกติ (รหัสผิดยัง 401, ถูก 303) และไม่มีรหัสเริ่มต้นสำหรับเดโม', sqliteOpts, async () => {
  const env = ENV({ DEMO_MODE: '1' })
  assert.equal((await client(env, { ip: '10.1.1.1' }).login('wrong-password-demo')).status, 401)
  const c = await loggedIn(env, { ip: '10.1.1.2' })
  const text = await (await c.send('/admin')).text()
  assert.ok(!text.includes(PASSWORD))
  assert.ok(!/รหัสผ่านเดโม|รหัสเดโม|demo password|รหัสแอดมิน\s*[:：]/i.test(text))
  const noSecrets = client({ DB: createD1(), DEMO_MODE: '1' })
  assert.equal((await noSecrets.login('demo')).status, 503)
})

test('โค้ดหลังบ้าน: ไม่มี console.* ในไฟล์ auth/ratelimit/admin; อ่าน ADMIN_PASSWORD/IP_HMAC_KEY เฉพาะใน auth.mjs; ไม่มีรหัสในไฟล์', () => {
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  for (const f of ['src/auth.mjs', 'src/ratelimit.mjs', 'src/admin.mjs']) {
    assert.ok(!/console\./.test(strip(read(f))), `${f} มี console.*`)
  }
  for (const f of ['src/admin.mjs', 'src/ratelimit.mjs', 'src/index.mjs', 'src/layout.mjs', 'src/headers.mjs']) {
    assert.ok(!/ADMIN_PASSWORD|IP_HMAC_KEY/.test(strip(read(f))), `${f} ไม่ควรอ้างถึงความลับโดยตรง (ผ่าน authConfig เท่านั้น)`)
  }
  assert.ok(!/CF-Connecting-IP/.test(strip(read('src/admin.mjs'))), 'อ่านที่อยู่ IP ใน ratelimit.mjs ที่เดียว')
  assert.ok(!/X-Forwarded-For|x-real-ip/i.test(strip(read('src/ratelimit.mjs') + read('src/admin.mjs') + read('src/auth.mjs'))), 'ไม่เชื่อ X-Forwarded-For')
})

// ---------------------------------------------------------------------------------------------
// header / หน้าตา
// ---------------------------------------------------------------------------------------------
const stripSvg = (h) => h.replace(/<svg\b[\s\S]*?<\/svg>/gi, '')

test('หน้า admin ทุกชนิด: noindex (header + meta) แม้ SITE_INDEXABLE=1, no-store, CSP ไม่ผ่อน, nosniff, frame DENY, HSTS, ไม่มี style=/<style/inline script/on*=', sqliteOpts, async () => {
  for (const indexable of [undefined, '1']) {
    const env = ENV({ SITE_INDEXABLE: indexable })
    const c = client(env, { ip: '10.2.2.2' })
    const pages = {
      'ฟอร์มล็อกอิน': await c.send('/admin/login'),
      'ล็อกอินผิด 401': await c.login('wrong-password-zzz'),
      'ฟอร์มหมดอายุ 403': await client(env, { ip: '10.2.2.3' }).send('/admin/login', { method: 'POST', form: { csrf: 'x' } }),
      'ยังไม่ตั้งค่า 503': await client({ DB: createD1(), SITE_INDEXABLE: indexable }).send('/admin/login'),
    }
    const d = await loggedIn(env, { ip: '10.2.2.4' })
    pages['แดชบอร์ด'] = await d.send('/admin')
    pages['ถูกปฏิเสธ (302)'] = await client(env).send('/admin')
    pages['ปฏิเสธ POST (401)'] = await client(env).send('/api/admin/x', { method: 'POST', form: { csrf: 'x' } })
    pages['logout หมดอายุ (303)'] = await client(env).send('/admin/logout', { method: 'POST', form: { csrf: 'x' } })
    pages['CSRF ผิด (403)'] = await d.send('/admin/logout', { method: 'POST', form: { csrf: 'x' } })
    pages['404 ล็อกอินแล้ว'] = await d.send('/admin/nope')
    pages['405'] = await d.send('/admin/logout')
    const lock = client(env, { ip: '10.2.2.5' })
    for (let i = 0; i < LIMITS.perIp; i++) await lock.login('nope')
    pages['429'] = await lock.login('nope')
    const expectStatus = { 'ฟอร์มล็อกอิน': 200, 'ล็อกอินผิด 401': 401, 'ฟอร์มหมดอายุ 403': 403, 'ยังไม่ตั้งค่า 503': 503, 'แดชบอร์ด': 200, 'ถูกปฏิเสธ (302)': 302, 'ปฏิเสธ POST (401)': 401, 'logout หมดอายุ (303)': 303, 'CSRF ผิด (403)': 403, '404 ล็อกอินแล้ว': 404, 405: 405, 429: 429 }
    for (const [label, res] of Object.entries(pages)) {
      assert.equal(res.status, expectStatus[label] ?? res.status, label)
      const h = res.headers
      assert.equal(h.get('X-Robots-Tag'), 'noindex, nofollow', `${label} indexable=${indexable}`)
      assert.equal(h.get('Cache-Control'), 'no-store', label)
      assert.equal(h.get('X-Content-Type-Options'), 'nosniff', label)
      assert.equal(h.get('X-Frame-Options'), 'DENY', label)
      assert.match(h.get('Strict-Transport-Security'), /max-age=\d{8}/, label)
      const csp = h.get('Content-Security-Policy')
      assert.ok(csp && !/unsafe-inline|unsafe-eval|\*|https?:|blob:/.test(csp), `${label}: CSP ${csp}`)
      assert.match(csp, /default-src 'self'/)
      assert.match(csp, /script-src 'self'(;|$)/)
      assert.match(csp, /style-src 'self'(;|$)/)
      assert.match(csp, /frame-ancestors 'none'/)
      assert.match(csp, /form-action 'self'/)
      assert.match(csp, /object-src 'none'/)
      const ct = h.get('Content-Type')
      if (/html/.test(ct)) {
        const body = await res.text()
        assert.match(body, /<meta name="robots" content="noindex, nofollow">/, `${label}: meta robots`)
        assert.match(body, /<meta name="viewport" content="width=device-width, initial-scale=1">/, label)
        assert.match(body, /<html lang="th">/)
        const code = stripSvg(body)
        assert.ok(!/<style\b/i.test(code) && !/\sstyle\s*=/i.test(code), `${label}: มี style (CSP)`)
        assert.ok(!/\son[a-z]+\s*=/i.test(code), `${label}: มี on*=`)
        assert.ok(![...code.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].some((m) => m[2].trim() !== '' || !/\ssrc="/.test(m[1])), `${label}: มี inline script`)
        assert.ok(!/<a[^>]*href="https?:\/\//i.test(code), `${label}: ไม่ควรมีลิงก์ออกนอกเว็บ`)
        if (res.status !== 404) assert.ok(body.includes(`/css/admin.css?v=${ASSET_VERSION}`), `${label}: ไม่ลิงก์ admin.css`)   // 404 ใช้หน้า 404 กลางของเว็บ
      }
    }
  }
})

test('ฟอร์ม/แดชบอร์ด: ฟอร์ม POST ไป /admin/login มีช่องรหัสผ่านที่ถูกต้อง (autocomplete, label, type=password); แดชบอร์ดมีปุ่มออกจากระบบแบบ POST + csrf และข้อความขั้นถัดไป', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  const login = await (await c.send('/admin/login')).text()
  assert.match(login, /<form class="card admin-card" method="post" action="\/admin\/login">/)
  assert.match(login, /<input class="input" id="admin-password" name="password" type="password" autocomplete="current-password" required maxlength="256">/)
  assert.match(login, /<label for="admin-password">/)
  assert.match(login, /<h1 id="admin-title">เข้าสู่ระบบหลังบ้าน<\/h1>/)
  assert.equal([...login.matchAll(/<h1\b/g)].length, 1)
  await c.login(PASSWORD)
  const dash = await (await c.send('/admin')).text()
  // ออกจากระบบ: ไม่มีฟอร์ม POST บนแดชบอร์ด; ปุ่มรอง (ไม่อยู่ในแถบเมนู) ลิงก์ไปหน้ายืนยันก่อน (GET ที่ไม่เปลี่ยนสถานะ) แล้วจึง POST + CSRF ที่หน้านั้น
  assert.match(dash, /<a class="btn btn-quiet btn-sm" href="\/admin\/logout\/confirm">ออกจากระบบ…<\/a>/)
  assert.ok(!/<form[^>]*\/admin\/logout/.test(dash), 'แดชบอร์ดต้องไม่มีฟอร์มออกจากระบบ')
  assert.ok(!/href="\/admin\/logout"/.test(dash), 'ออกจากระบบต้องไม่ใช่ลิงก์ GET ไปเส้นทางที่เปลี่ยนสถานะ')
  assert.ok(!/<nav class="admin-nav"[\s\S]*?<\/nav>/.exec(dash)[0].includes('ออกจากระบบ'), 'ปุ่มออกจากระบบต้องไม่อยู่ในแถบเมนูนำทาง')
  const confirm = await (await c.send('/admin/logout/confirm')).text()
  assert.match(confirm, /<form class="admin-inline-form" method="post" action="\/admin\/logout">/)
  assert.ok(csrfIn(confirm))
  assert.match(confirm, /<a class="btn btn-primary" href="\/admin" autofocus>/, 'โฟกัสเริ่มต้นที่ปุ่ม "กลับ"')
  assert.ok(!/<button[^>]*autofocus/.test(confirm), 'ปุ่มยืนยันออกจากระบบต้องไม่ใช่ autofocus')
  assert.ok(!confirm.includes('class="admin-account"'), 'หน้ายืนยันไม่ซ้ำกล่องบัญชี')
  assert.match(dash, /เข้าสู่ระบบแล้ว/)
  for (const href of ['/admin/content', '/admin/articles', '/admin/images']) assert.ok(dash.includes(`href="${href}"`), href)
  assert.ok(!dash.includes('href="/admin/demo"'), 'เมนูรีเซ็ตเดโมไม่แสดงเมื่อไม่ใช่ DEMO_MODE')
  assert.equal([...dash.matchAll(/<h1\b/g)].length, 1)
})

test('admin.css: ใช้ svh (ไม่ใช้ vh/vw), ไม่มี !important, ไม่มีความกว้างคงที่เป็นพิกเซล, ไม่โหลดทรัพยากรภายนอก; อยู่ในแฮชของไฟล์สถิตย์', () => {
  const css = read('public/css/admin.css').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.ok(!/\d\s*vh\b/.test(css) && !/\bvw\b/.test(css))
  assert.ok(/svh/.test(css))
  assert.ok(!/!important/.test(css))
  assert.ok(!/(^|[^-])(width|max-width|min-width)\s*:\s*\d+px/.test(css))
  assert.ok(!/@import|url\(/.test(css))
})

test('isAdminPath / finalize: รูปแบบที่หลบตา ถือเป็นหลังบ้าน; หน้าสาธารณะไม่ถูกบังคับ noindex เมื่อ SITE_INDEXABLE=1', () => {
  for (const p of ['/admin', '/admin/', '/ADMIN', '/Admin/x', '/%61dmin', '/%41dmin/x', '//admin', '/\\admin', '/admin%2fx', '/administrator', '/api/admin', '/api/Admin/x', '/api/%61dmin', '/_admin', '/admin%']) {
    assert.equal(isAdminPath(p), true, p)
  }
  for (const p of ['/', '/about', '/services', '/articles', '/articles/admin', '/img/admin', '/healthz', '/api', '/api/articles', '/ad', '/adm', '/%E0%A4%A']) {
    assert.equal(isAdminPath(p), false, p)
  }
  const idx = { SITE_INDEXABLE: '1', SITE_URL: 'https://x.example' }
  assert.equal(finalize(idx, respond(idx, 'x'), '/').headers.get('X-Robots-Tag'), null)
  assert.equal(finalize(idx, respond(idx, 'x'), '/admin/x').headers.get('X-Robots-Tag'), 'noindex, nofollow')
  assert.equal(finalize(idx, respond(idx, 'x'), '/api/admin/x').headers.get('X-Robots-Tag'), 'noindex, nofollow')
})

// ---------------------------------------------------------------------------------------------
// config / เอกสาร
// ---------------------------------------------------------------------------------------------
test('README อธิบายการตั้ง wrangler secret ของ ADMIN_PASSWORD และ IP_HMAC_KEY, ข้อจำกัดของ rate limit; .gitignore กัน .dev.vars', () => {
  const readme = read('README.md')
  assert.match(readme, /wrangler secret put ADMIN_PASSWORD/)
  assert.match(readme, /wrangler secret put IP_HMAC_KEY/)
  assert.match(readme, /fail-closed|ปฏิเสธทุกครั้ง/)
  assert.match(readme, /Retry-After|429/)
  assert.ok(/^\.dev\.vars$/m.test(read('.gitignore')))
  const example = read('.dev.vars.example')
  assert.match(example, /IP_HMAC_KEY=/)
  assert.ok(!/[A-Za-z0-9+/=_-]{40,}/.test(example.split('\n').filter((l) => !l.startsWith('#')).join('\n')), 'ตัวอย่างต้องไม่มีค่าที่ดูเหมือนความลับจริง')
})

// =============================================================================================
// รอบแก้ตามรายงาน tester/ผู้ตรวจความปลอดภัย (A–I + UX)
// =============================================================================================
import { readdirSync } from 'node:fs'
import { deviceTrusted, issueDeviceCookie } from '../src/auth.mjs'
import { normalizeAdminPath } from '../src/headers.mjs'
import { logAuthEvent } from '../src/audit.mjs'

const cookieHeader = (c) => [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ')

test('A: ออกจากระบบส่ง Clear-Site-Data "cache"; ทุกหน้า admin โหลด /js/admin.js (ไฟล์ภายนอก defer); admin.js โหลดหน้าใหม่เมื่อถูกกู้จาก bfcache', sqliteOpts, async () => {
  const env = ENV()
  const c = await loggedIn(env)
  const dash = await (await c.send('/admin')).text()
  assert.ok(dash.includes(`<script src="/js/admin.js?v=${ASSET_VERSION}" defer></script>`))
  assert.ok((await (await client(env).send('/admin/login')).text()).includes('/js/admin.js?v='))
  const out = await c.send('/admin/logout', { method: 'POST', form: { csrf: await dashboardCsrf(c) } })
  assert.equal(out.headers.get('Clear-Site-Data'), '"cache"')
  assert.equal(out.headers.get('Cache-Control'), 'no-store')
  const js = read('public/js/admin.js')
  assert.match(js, /addEventListener\('pageshow'/)
  assert.match(js, /e\.persisted/)
  assert.match(js, /location\.reload\(\)/)
  // หน้าสาธารณะไม่โหลด admin.js
  assert.ok(!(await (await client(env).send('/')).text()).includes('admin.js'))
})

test('B: เปลี่ยน ADMIN_PASSWORD แล้วเซสชันเก่าตายทันที (และถูกลบ); คีย์เดียวกัน/รหัสเดิมยังใช้ได้', sqliteOpts, async () => {
  const env = ENV()
  const c = await loggedIn(env)
  const cookie = cookieHeader(c)
  const at = (e) => worker.fetch(new Request(BASE + '/admin', { headers: { Cookie: cookie } }), e)
  assert.equal((await at(env)).status, 200)
  assert.equal((await at({ ...env, ADMIN_PASSWORD: PASSWORD + '-changed' })).status, 302)
  assert.equal(env.DB.count('sessions'), 0, 'เซสชันที่ผูกกับรหัสเก่าถูกลบ')
  assert.equal((await at(env)).status, 302, 'กลับมาใช้รหัสเดิมก็ฟื้นไม่ได้')
  // รหัสใหม่ล็อกอินได้
  const env2 = { ...env, ADMIN_PASSWORD: PASSWORD + '-changed' }
  assert.equal((await client(env2, { ip: '10.9.9.9' }).login(PASSWORD + '-changed')).status, 303)
})

test('C: คุกกี้ก่อนล็อกอินที่ถูกต้องใช้ซ้ำ ไม่ออกทับ (สองแท็บ/หน้าผิดพลาดไม่ทำให้ 403); ใกล้หมด/หมด/ผิดรูป = ออกใหม่', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  const r1 = await c.send('/admin/login')
  const tok1 = csrfIn(await r1.text())
  assert.equal(r1.headers.getSetCookie().length, 1)
  const r2 = await c.send('/admin/login')                       // "แท็บที่สอง"
  assert.equal(r2.headers.getSetCookie().length, 0, 'ต้องไม่ออกคุกกี้ใหม่ทับ')
  assert.equal(csrfIn(await r2.text()), tok1, 'โทเคนฟอร์มเดิมยังใช้ได้')
  // ส่งจากแท็บแรกด้วยรหัสผิด -> หน้าผิดพลาดก็ใช้คุกกี้/โทเคนเดิม
  const bad = await c.send('/admin/login', { method: 'POST', form: { csrf: tok1, password: 'wrong-password-ccc' } })
  assert.equal(bad.status, 401)
  assert.equal(bad.headers.getSetCookie().length, 0)
  assert.equal(csrfIn(await bad.text()), tok1)
  const expired = await c.send('/admin/login', { method: 'POST', form: { csrf: 'nope', password: PASSWORD } })
  assert.equal(expired.status, 403)
  assert.equal(expired.headers.getSetCookie().length, 0)
  assert.equal(csrfIn(await expired.text()), tok1)
  assert.equal((await c.send('/admin/login', { method: 'POST', form: { csrf: tok1, password: PASSWORD } })).status, 303)
  // ออกใหม่เมื่อ: เหลือน้อยกว่า 10 นาที, หมดอายุ, ผิดรูป, ลายเซ็นผิด
  const cases = {
    'ใกล้หมด': (await issuePreLogin(CFG, Date.now() - 55 * 60e3)).cookieValue,
    'หมดแล้ว': (await issuePreLogin(CFG, Date.now() - 2 * 3600e3)).cookieValue,
    'ผิดรูป': 'garbage',
    'คีย์อื่น': (await issuePreLogin({ key: KEY + 'x' }, Date.now())).cookieValue,
  }
  for (const [label, value] of Object.entries(cases)) {
    const d = client(env)
    d.jar.set('__Host-mho_pre', value)
    const r = await d.send('/admin/login')
    const fresh = r.headers.getSetCookie()
    if (label === 'คีย์อื่น') assert.equal(fresh.length, 0, 'ค่าคุกกี้เป็นแค่ nonce+เวลา (ลายเซ็นอยู่ที่โทเคนฟอร์ม) ไม่ใช่ความลับ')
    else assert.equal(fresh.length, 1, label)
  }
})

test('D: http:// ที่ไม่ใช่ localhost ไม่เสิร์ฟฟอร์ม/ไม่รับ POST: GET/HEAD -> 308 ไป https, POST -> 403 (ก่อนอ่านคุกกี้/แตะ D1); localhost ยังใช้ http ได้', sqliteOpts, async () => {
  const bases = ['http://example.com', 'http://localhost.evil.example', 'http://evil-localhost', 'http://127.0.0.1.evil.example', 'http://192.168.1.10:8787', 'http://mho.localhost', 'http://0.0.0.0:8787']
  for (const base of bases) {
    const env = ENV()
    const c = client(env, { base })
    const host = new URL(base).host
    for (const [p, loc] of [['/admin/login?x=1', `https://${host}/admin/login?x=1`], ['/admin', `https://${host}/admin`], ['/api/admin/x', `https://${host}/api/admin/x`]]) {
      const g = await c.send(p)
      assert.equal(g.status, 308, `${base}${p}`)
      assert.equal(g.headers.get('Location'), loc)
      assert.equal(g.headers.getSetCookie().length, 0)
      assert.ok(!(await g.text()).includes('<form'))
    }
    assert.equal((await c.send('/admin/login', { method: 'HEAD' })).status, 308)
    const before = env.DB._log.prepared.length
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const r = await c.send('/admin/login', { method, form: { csrf: 'x', password: PASSWORD } })
      assert.equal(r.status, 403, `${method} ${base}`)
      assert.equal(r.headers.getSetCookie().length, 0)
    }
    assert.equal(env.DB._log.prepared.length, before, 'ต้องไม่แตะฐานข้อมูล')
    assert.equal(env.DB.count('login_attempts') + env.DB.count('sessions'), 0)
  }
  // ยังไม่ตั้งความลับ + http = ยัง 308 (ก่อนทุกอย่าง)
  assert.equal((await client({ DB: createD1() }, { base: 'http://example.com' }).send('/admin/login')).status, 308)
  // SITE_URL เป็น https ใช้เป็นต้นทางของปลายทาง; ถ้าเป็น http ไม่ใช้ (ไม่พาไปที่ http)
  const withSite = client(ENV({ SITE_URL: 'https://www.example-clinic.test' }), { base: 'http://example.com' })
  assert.equal((await withSite.send('/admin')).headers.get('Location'), 'https://www.example-clinic.test/admin')
  const httpSite = client(ENV({ SITE_URL: 'http://www.example-clinic.test' }), { base: 'http://example.com' })
  assert.equal((await httpSite.send('/admin')).headers.get('Location'), 'https://example.com/admin')
  // localhost ยังทำงานบน http (ไม่ถูก redirect)
  assert.equal((await client(ENV(), { base: 'http://localhost:8787' }).send('/admin/login')).status, 200)
  // หน้าสาธารณะบน http ก็ถูกพาไป https เช่นกัน (path + query คงเดิม; *.workers.dev ตั้ง Always Use HTTPS ไม่ได้); POST = 403; localhost ไม่กระทบ
  const pub = client(ENV(), { base: 'http://example.com' })
  const home = await pub.send('/about?x=1')
  assert.equal(home.status, 308)
  assert.equal(home.headers.get('Location'), 'https://example.com/about?x=1')
  assert.equal((await pub.send('/robots.txt', { method: 'HEAD' })).status, 308)
  assert.equal((await pub.send('/about', { method: 'POST' })).status, 403)
  assert.equal((await client(ENV(), { base: 'http://localhost:8787' }).send('/')).status, 200)
})

test('E: คุกกี้อุปกรณ์ที่เคยล็อกอินสำเร็จ ข้ามเฉพาะเพดานรวม (ยังโดนต่อ IP); ปลอม/หมดอายุ/รหัสเปลี่ยน/คีย์เปลี่ยน = ไม่ได้รับการยกเว้น; ไม่ใช่เซสชัน', sqliteOpts, async () => {
  const env = ENV()
  const now = Date.now()
  const first = await loggedIn(env, { ip: '10.5.0.1' })
  const device = first.jar.get('__Host-mho_dev')
  assert.match(device, /^[A-Za-z0-9_-]{22}\.\d{12,14}\.[A-Za-z0-9_-]{43}$/)
  assert.equal(await deviceTrusted(CFG, device, now), true)
  // เพดานรวมเต็ม (IP อื่น ๆ ทั้งหมด)
  const ins = env.DB._sqlite.prepare('INSERT INTO login_attempts (ip_hash, at) VALUES (?, ?)')
  for (let i = 0; i < LIMITS.global; i++) ins.run(`h${i}`, now - i * 1000)
  const withDevice = (ip, value = device) => { const c = client(env, { ip }); c.jar.set('__Host-mho_dev', value); return c }
  assert.equal((await client(env, { ip: '10.5.0.2' }).login(PASSWORD)).status, 429, 'อุปกรณ์ใหม่ถูกชะลอ')
  assert.equal((await withDevice('10.5.0.3').login(PASSWORD)).status, 303, 'อุปกรณ์ที่เคยล็อกอินเข้าได้')
  // ไม่ใช่เซสชัน: คุกกี้อุปกรณ์อย่างเดียวเข้า /admin ไม่ได้
  assert.equal((await withDevice('10.5.0.4').send('/admin')).status, 302)
  // ที่ไม่ได้รับการยกเว้น
  const old = await issueDeviceCookie(CFG, now - 31 * 24 * 3600e3)
  const otherKey = await issueDeviceCookie({ ...CFG, key: KEY + 'x' }, now)
  const otherPw = await issueDeviceCookie({ ...CFG, password: PASSWORD + 'x' }, now)
  const future = await issueDeviceCookie(CFG, now + 3600e3)
  const tampered = device.slice(0, -1) + (device.endsWith('A') ? 'B' : 'A')
  for (const [label, v] of Object.entries({ old, otherKey, otherPw, future, tampered, garbage: 'x.y.z', empty: '' })) {
    assert.equal(await deviceTrusted(CFG, v, now), false, label)
    assert.equal((await withDevice('10.5.1.' + (label.length + 1), v).login(PASSWORD)).status, 429, label)
  }
  // ต่อ IP ยังใช้กับอุปกรณ์ที่เชื่อถือ: ผิดครบ 5 ครั้งแล้วโดนล็อก แม้เพดานรวมยังไม่เต็ม
  const env2 = ENV()
  const dev2 = (await loggedIn(env2, { ip: '10.6.0.1' })).jar.get('__Host-mho_dev')
  const t = client(env2, { ip: '10.6.0.2' })
  t.jar.set('__Host-mho_dev', dev2)
  for (let i = 0; i < LIMITS.perIp; i++) assert.equal((await t.login('wrong-device-' + i)).status, 401)
  assert.equal((await t.login(PASSWORD)).status, 429, 'อุปกรณ์เชื่อถือก็ยังโดนล็อกต่อ IP')
  // เปลี่ยนรหัสผ่านแล้วคุกกี้อุปกรณ์เดิมหมดสภาพ
  assert.equal(await deviceTrusted({ ...CFG, password: PASSWORD + '-new' }, device, now), false)
})

test('E: รหัสผ่าน/คีย์ที่อ่อน (ช่องว่างล้วน, ตัวอักษรเดียวซ้ำ, ขึ้นต้น changeme) ถูกปฏิเสธ', () => {
  const weak = ['            ', ' '.repeat(40), 'aaaaaaaaaaaa', '000000000000', 'ก'.repeat(20), 'changeme-1234567', 'ChangeMe_secret_123', 'CHANGE ME please 123', 'change-me-locally']
  for (const w of weak) {
    assert.equal(authConfig({ ADMIN_PASSWORD: w, IP_HMAC_KEY: KEY }), null, `password ${JSON.stringify(w)}`)
    assert.equal(authConfig({ ADMIN_PASSWORD: PASSWORD, IP_HMAC_KEY: w }), null, `key ${JSON.stringify(w)}`)
  }
  assert.ok(authConfig({ ADMIN_PASSWORD: 'aaaaaaaaaaab', IP_HMAC_KEY: KEY }), 'ไม่ได้ซ้ำทั้งหมด = ผ่านเกณฑ์นี้')
})

test('F: normalize พาธที่เดียว: ถอดรหัสทีละกลุ่มไม่โยนทั้งก้อน, ถอดซ้ำ, ที่อยู่ที่ไม่ใช่ canonical ไม่ถึง handler (public/ล็อกอินแล้ว)', sqliteOpts, async () => {
  assert.equal(normalizeAdminPath('/%61dmin%'), '/admin%')
  assert.equal(normalizeAdminPath('/%61dmin%E0%A4%A'), '/admin%e0%a4%a')
  assert.equal(normalizeAdminPath('/%2561dmin'), '/admin')
  assert.equal(normalizeAdminPath('/Admin//Login/'), '/admin/login')
  assert.equal(normalizeAdminPath('/admin%2Flogin'), '/admin/login')
  assert.equal(normalizeAdminPath('/admin%5clogin'), '/admin/login')
  assert.equal(normalizeAdminPath('/'), '/')
  for (const p of ['/%61dmin%', '/%2561dmin', '/%2561dmin%252Flogin', '/%E0%A4%A', '/%', '/%zz', '/%%61dmin']) assert.doesNotThrow(() => normalizeAdminPath(p), p)
  assert.equal(isAdminPath('/%61dmin%'), true)
  assert.equal(isAdminPath('/%2561dmin'), true)
  assert.equal(isAdminPath('/%E0%A4%A'), false)
  const env = ENV()
  // ไม่ล็อกอิน: ที่อยู่แปลก ๆ = ปฏิเสธ ไม่ใช่ 500 และไม่ใช่ฟอร์ม
  for (const p of ['/%61dmin%', '/%2561dmin', '/ADMIN/login', '/admin/login/', '/admin//login', '/%61dmin/login', '/admin%2Flogin']) {
    const r = await client(env).send(p)
    assert.equal(r.status, 302, p)
    assert.equal(r.headers.get('Location'), '/admin/login', p)
  }
  // ล็อกอินแล้ว: GET ที่อยู่แปลกที่ตรงเส้นทางจริง -> 301 ไปที่ canonical; เมธอดเปลี่ยนสถานะผ่านที่อยู่แปลก = 404 และไม่ทำงาน
  const c = await loggedIn(env)
  for (const p of ['/ADMIN', '/admin/', '/admin//', '/%61dmin', '/admin%2f']) {
    const r = await c.send(p)
    assert.equal(r.status, 301, p)
    assert.equal(r.headers.get('Location'), '/admin', p)
  }
  assert.equal((await c.send('/admin/login/')).status, 301)
  const csrf = await dashboardCsrf(c)
  for (const p of ['/Admin/logout', '/admin%2Flogout', '/admin//logout', '/admin/logout/']) {
    const r = await c.send(p, { method: 'POST', form: { csrf } })
    assert.equal(r.status, 404, p)
    assert.equal(env.DB.count('sessions'), 1, `${p}: ต้องไม่ออกจากระบบ`)
  }
})

test('G: route() โยนเมื่อพาธไม่ใช่รูป canonical ของหลังบ้าน; ไม่มีทางเรียก handler นอก adminRoute (สแกนซอร์ส)', () => {
  for (const bad of ['/articles', '/', '/api/articles', '/admin/Foo', '/admin/x/', '/ADMIN', 'admin', '', '//admin/x', '/%61dmin/x', '/admin//x']) {
    assert.throws(() => registerAdminRoute('GET', bad, () => null), /route:/, JSON.stringify(bad))
  }
  assert.throws(() => registerAdminRoute('GET', undefined, () => null), /route:/)
  assert.throws(() => registerAdminRoute('POST', null, () => null), /route:/)
  assert.doesNotThrow(() => registerAdminRoute('GET', '/admin/__t-ok', () => respond({}, 'ok')))
  assert.doesNotThrow(() => registerAdminRoute('GET', '/api/admin/__t-ok', () => respond({}, 'ok')))

  const dir = new URL('../src/', import.meta.url)
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  for (const f of readdirSync(dir)) {
    const code = strip(read(`src/${f}`))
    if (f === 'admin.mjs') continue
    // handler ของเส้นทางหลังบ้านเรียกได้ที่เดียว; เมธอดเปลี่ยนสถานะจัดการได้เฉพาะ admin.mjs(่ลบในขั้น 9)
    assert.ok(!/\.handler\s*\(/.test(code), `${f}: เรียก handler เอง`)
    // หน้าหลังบ้านลงทะเบียนผ่าน route('POST', ...) เท่านั้น (ผ่านด่านกลาง) — ที่อื่นห้ามมีสตริงเมธอดเปลี่ยนสถานะ
    const withoutRegistrations = /^admin-.*\.mjs$/.test(f) ? code.replace(/route\(\s*'(POST|PUT|PATCH|DELETE)'/g, 'route(') : code
    assert.ok(!/['"](POST|PUT|PATCH|DELETE)['"]/.test(withoutRegistrations), `${f}: จัดการเมธอดเปลี่ยนสถานะนอก admin.mjs`)
  }
  const admin = strip(read('src/admin.mjs'))
  assert.equal((admin.match(/\.handler\s*\(/g) ?? []).length, 1, 'handler ถูกเรียกที่จุดเดียวใน adminRoute')
  assert.ok(admin.indexOf('originAllowed(request, env)') < admin.indexOf('.handler('), 'ตรวจที่มาก่อนถึง handler')
  assert.ok(admin.indexOf('csrfMatches(') < admin.indexOf('.handler('), 'ตรวจ CSRF ก่อนถึง handler')
  assert.ok(admin.indexOf('loadSession(env.DB') < admin.indexOf('.handler('), 'ตรวจเซสชันก่อนถึง handler')
  assert.ok(!/export\s+(const|let|var)\s+ROUTES|export\s*\{[^}]*ROUTES/.test(admin), 'ห้าม export ตารางเส้นทางให้ใครแก้ตรง ๆ')
  const index = strip(read('src/index.mjs'))
  assert.ok(index.indexOf('isAdminPath(path)') > -1 && index.indexOf('isAdminPath(path)') < index.indexOf("request.method !== 'GET'"), 'ด่านหลังบ้านมาก่อนทุกเส้นทาง')
  assert.ok(index.indexOf('isAdminPath(path)') < index.indexOf("lang !== 'th'"))
})

test('I: log เหตุการณ์ล็อกอิน: ชนิด + เวลา + ip_hash ย่อ เท่านั้น ผ่านช่องทางเดียว (audit.mjs) ไม่รั่วรหัส/โทเคน/IP/คุกกี้', sqliteOpts, async () => {
  const env = ENV()
  const ip = '203.0.113.201'
  const { lines } = await captureConsole(async () => {
    const c = client(env, { ip })
    for (let i = 0; i < LIMITS.perIp; i++) await c.login('guess-' + i)
    await c.login(PASSWORD)                       // locked
    const d = await loggedIn(env, { ip: '203.0.113.202' })
    await d.send('/admin/logout', { method: 'POST', form: { csrf: await dashboardCsrf(d) } })
    await client({ DB: createD1() }, { ip }).send('/admin/login')
  })
  const events = lines.map((l) => JSON.parse(l))
  assert.deepEqual(events.map((e) => e.event), [...Array(LIMITS.perIp).fill('login_failed'), 'login_locked', 'login_success', 'logout', 'unconfigured'])
  for (const e of events) {
    assert.ok(Object.keys(e).every((k) => ['event', 'at', 'ip'].includes(k)), JSON.stringify(e))
    assert.ok(!Number.isNaN(Date.parse(e.at)))
    if (e.event !== 'unconfigured') assert.match(e.ip, /^[0-9a-f]{12}$/)
  }
  const full = await clientIpHash(CFG, new Request(BASE, { headers: { 'CF-Connecting-IP': ip } }))
  assert.equal(events[0].ip, full.slice(0, 12))
  const all = lines.join('\n')
  for (const secret of [PASSWORD, KEY, ip, '203.0.113.202', 'guess-', full, 'mho_', '__Host']) assert.ok(!all.includes(secret), `log รั่ว: ${secret}`)
  // ช่องทางเดียว: ชนิดนอกรายการ/แฮชแปลกปลอมถูกทิ้ง
  const out = await captureConsole(async () => {
    logAuthEvent('bogus', 'x'); logAuthEvent('login_failed', '203.0.113.1'); logAuthEvent('login_failed', PASSWORD); logAuthEvent(undefined)
  })
  assert.equal(out.lines.length, 2, 'เฉพาะ login_failed สองครั้งที่ชนิดถูกต้อง (bogus/undefined ถูกทิ้ง)')
  assert.ok(out.lines.every((l) => !JSON.parse(l).ip), 'แฮชที่ไม่ใช่ hex 64 ถูกทิ้ง (ไม่พิมพ์ IP ดิบ/รหัส)')
  assert.ok(!out.lines.join('').includes('203.0.113.1') && !out.lines.join('').includes(PASSWORD))
  for (const f of readdirSync(new URL('../src/', import.meta.url))) {
    if (f === 'audit.mjs' || f === 'index.mjs' || f === 'seed.mjs') continue
    assert.ok(!/console\./.test(strip(read(`src/${f}`))), `${f}: ห้ามเรียก console.* — ใช้ logAuthEvent (audit.mjs)`)
  }
})
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

test('UX: 429 ซ่อนฟอร์ม+ไม่ออกคุกกี้; กล่องแจ้งเตือนโฟกัสได้ (tabindex=-1 autofocus); 503 ข้อความกลาง ๆ; logout ตอนเซสชันหมด -> 303 ไปล็อกอิน', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  for (let i = 0; i < LIMITS.perIp; i++) {
    const r = await c.login('nope-' + i)
    assert.match(await r.text(), /<div class="notice notice-error" role="alert" tabindex="-1" autofocus>/)
  }
  const locked = await c.login(PASSWORD)
  const body = await locked.text()
  assert.equal(locked.status, 429)
  assert.ok(!/<form|name="password"|name="csrf"/.test(body), 'หน้า 429 ต้องไม่มีฟอร์ม')
  assert.equal(locked.headers.getSetCookie().length, 0)
  assert.ok(locked.headers.get('Retry-After'))
  assert.match(body, /role="alert" tabindex="-1" autofocus/)
  // 503
  const un = await client({ DB: createD1() }).send('/admin/login')
  const t = await un.text()
  assert.equal(un.status, 503)
  for (const word of ['README', 'secret', 'ความลับ', 'ADMIN_PASSWORD', 'IP_HMAC_KEY', 'wrangler', '.dev.vars']) assert.ok(!t.includes(word), `503 บอกรายละเอียด: ${word}`)
  // logout ตอนเซสชันหมด/ไม่มีเซสชัน
  const out = await client(env, { ip: '10.7.0.1' }).send('/admin/logout', { method: 'POST', form: { csrf: 'x' } })
  assert.equal(out.status, 303)
  assert.equal(out.headers.get('Location'), '/admin/login')
  const expired = await loggedIn(env, { ip: '10.7.0.2' })
  setSession(env.DB, 'UPDATE sessions SET last_used = ?', Date.now() - SESSION_IDLE_MS - 1000)
  const o2 = await expired.send('/admin/logout', { method: 'POST', form: { csrf: 'x' } })
  assert.equal(o2.status, 303)
  assert.match(o2.headers.getSetCookie().join('\n'), /__Host-mho_session=; .*Max-Age=0/)
  // ข้อความดิบ 401 ยังใช้กับ POST อื่น ๆ
  assert.equal((await client(env).send('/admin/other', { method: 'POST', form: { csrf: 'x' } })).status, 401)
})

test('H/README: เอกสารครบตามรอบแก้ (workers_dev, Always Use HTTPS, รหัส ≥ 20 ตัว, ไม่ขึ้นต้น changeme, /48, คุกกี้อุปกรณ์, รหัสเปลี่ยน=เซสชันตาย, หมายเหตุขั้น 7)', () => {
  const readme = read('README.md')
  for (const needle of ['workers_dev', 'Always Use HTTPS', '20 ตัว', 'changeme', '/48', 'คุกกี้อุปกรณ์', 'X-CSRF-Token', 'run_worker_first']) assert.ok(readme.includes(needle), `README ไม่มี ${needle}`)
  if (existsSync(new URL('../docs/PLAN.md', import.meta.url))) assert.ok(read('docs/PLAN.md').includes('X-CSRF-Token'), 'PLAN.md ต้องมีหมายเหตุขั้น 7') // docs/ ไม่อยู่ในชุดส่งมอบ
  assert.ok(!/"workers_dev"\s*:/.test(read('wrangler.jsonc').replace(/\/\/.*$/gm, '')), 'อย่าตั้ง workers_dev ในไฟล์ (เดโมต้องใช้ workers.dev)')
})
