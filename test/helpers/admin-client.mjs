// ตัวช่วยเทสต์หลังบ้าน: ไคลเอนต์จำลองเบราว์เซอร์ (คุกกี้ + Origin/Sec-Fetch-Site) เรียก Worker ตรง ๆ ด้วย D1 จำลอง
import worker from '../../src/index.mjs'
import assert from 'node:assert/strict'
import { createD1 } from './d1.mjs'

export const BASE = 'https://demo.example.test'
export const PASSWORD = 'test-only-password-9F3k'          // ค่าทดสอบ (ไม่ใช่รหัสจริง)
export const KEY = 'test-only-hmac-key-0123456789abcdef'     // ค่าทดสอบ
export const ENV = (extra = {}) => ({ DB: createD1(), ADMIN_PASSWORD: PASSWORD, IP_HMAC_KEY: KEY, ...extra })
export const csrfIn = (html) => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? null

// ไคลเอนต์จำลองเบราว์เซอร์: เก็บคุกกี้ (เคารพ Max-Age=0) ส่ง Origin/Sec-Fetch-Site เหมือนเบราว์เซอร์จริงเมื่อ POST
export function client(env, { base = BASE, ip = '203.0.113.7' } = {}) {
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

export async function loggedIn(env, opts) {
  const c = client(env, opts)
  const res = await c.login(PASSWORD)
  assert.equal(res.status, 303)
  return c
}
// โทเคน CSRF ของเซสชัน: ดึงจากหน้ายืนยันออกจากระบบ (แดชบอร์ดไม่มีฟอร์ม POST แล้ว — ปุ่มออกจากระบบเป็นลิงก์ไปหน้ายืนยันก่อน)
export const dashboardCsrf = async (c) => csrfIn(await (await c.send('/admin/logout/confirm')).text())
export const setSession = (db, sql, ...p) => db._sqlite.prepare(sql).run(...p)

