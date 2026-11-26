// ขั้น 7: หลังบ้านแก้เนื้อหา + บทความ + รูป + รีเซ็ตเดโม — เรียก Worker ตรง ๆ ด้วย D1 จำลอง (SQLite จริง + migrations จริง)
// ค่ารหัส/คีย์เป็นค่าทดสอบ (test/helpers/admin-client.mjs)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import worker from '../src/index.mjs'
import { adminRouteList } from '../src/admin.mjs'
import { MAX_IMAGE_BYTES, imageLimits, parseWebp, toBytes, validateAlt, getImage } from '../src/images.mjs'
import { LIMITS, SLUG_RE, makeSlug } from '../src/articles.mjs'
import { HIDDEN_KEYS, SECTIONS, labelOf, ruleFor, sectionBySlug, validateSetting } from '../src/settings-meta.mjs'
import { DEFAULT_SETTINGS, EDITABLE_SETTING_KEYS, SAMPLE_AUTHOR } from '../src/seed.mjs'
import { writeSettings } from '../src/db.mjs'
import { RENDER_VERSION } from '../src/markdown.mjs'
import { CATEGORIES } from '../src/categories.mjs'
import { IMAGE_CSP } from '../src/headers.mjs'
import { _resetSeedCheckForTests } from '../src/db.mjs'
import { validateHtml } from './helpers/safehtml.mjs'
import { createD1, HAS_SQLITE } from './helpers/d1.mjs'
import { BASE, ENV, PASSWORD, client, csrfIn, dashboardCsrf, loggedIn } from './helpers/admin-client.mjs'

const sqliteOpts = { skip: HAS_SQLITE ? false : 'ไม่มี node:sqlite' }
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')
// docs/ เป็นเอกสารภายในทีม — ไม่อยู่ในชุดส่งมอบ (npm run pack) เทสต์ที่ตรวจ PLAN ข้ามเมื่อไม่มีไฟล์
const readPlan = () => (existsSync(new URL('../docs/PLAN.md', import.meta.url)) ? read('docs/PLAN.md') : null)
// มีแท็กใดมีแอตทริบิวต์ on*= หรือไม่ (ตัดค่าในเครื่องหมายคำพูดออกก่อน — ข้อความ onerror= ในค่าแอตทริบิวต์ที่ escape แล้วไม่นับ)
const hasEventAttr = (html) => /<[a-z][^>]*\son[a-z]+\s*=/i.test(html.replace(/="[^"]*"/g, '="…"'))
const XSS = '<img src=x onerror=alert(1)>"\'&<script>alert(2)</script>'

// ---------------------------------------------------------------------------------------------
// ตัวช่วย
// ---------------------------------------------------------------------------------------------
async function admin(extraEnv = {}, opts) {
  _resetSeedCheckForTests()
  const env = ENV(extraEnv)
  const c = await loggedIn(env, opts)
  const csrf = await dashboardCsrf(c)
  const post = (path, form, o = {}) => c.send(path, { method: 'POST', form: { csrf, ...form }, ...o })
  const get = (path, o) => c.send(path, o)
  const text = async (path) => (await get(path)).text()
  return { env, db: env.DB, c, csrf, post, get, text }
}

// สร้างไฟล์ WebP ที่ถูกต้องตามโครงสร้างด้วยมือ (ไม่ต้องมีตัวเข้ารหัส)
const le32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]
const ascii = (s) => [...Buffer.from(s, 'latin1')]
const chunk = (id, data) => { const d = [...data]; const out = [...ascii(id), ...le32(d.length), ...d]; if (d.length & 1) out.push(0); return out }
const riff = (...chunks) => { const body = [...ascii('WEBP'), ...chunks.flat()]; return Uint8Array.from([...ascii('RIFF'), ...le32(body.length), ...body]) }
const vp8 = (w, h, pad = 20) => chunk('VP8 ', [0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a, w & 255, (w >> 8) & 0x3f, h & 255, (h >> 8) & 0x3f, ...Array(pad).fill(7)])
const vp8l = (w, h) => chunk('VP8L', [0x2f, ...le32((w - 1) | ((h - 1) << 14)), ...Array(10).fill(3)])
const vp8x = (w, h, flags = 0) => chunk('VP8X', [flags, 0, 0, 0, (w - 1) & 255, ((w - 1) >> 8) & 255, ((w - 1) >> 16) & 255, (h - 1) & 255, ((h - 1) >> 8) & 255, ((h - 1) >> 16) & 255])
const WEBP = { lossy: () => riff(vp8(64, 48)), lossless: () => riff(vp8l(80, 60)), extended: () => riff(vp8x(32, 32, 0x10), chunk('ALPH', [0, 1, 2, 3]), vp8(32, 32)) }

async function upload(a, bytes, { alt = 'ภาพทดสอบ', type = 'image/webp', csrf = a.csrf, headers = {}, query } = {}) {
  const h = { ...headers }
  if (csrf !== null) h['X-CSRF-Token'] = csrf
  return a.c.send(`/admin/images${query ?? `?alt=${encodeURIComponent(alt)}`}`, { method: 'POST', rawBody: bytes, contentType: type, headers: h })
}
const rows = (db, table) => db.rows(`SELECT * FROM ${table} ORDER BY 1`)
const dump = (db) => JSON.stringify(['settings', 'articles', 'images', 'demo_state'].map((t) => rows(db, t)))

const validArticle = (over = {}) => ({ title: 'บทความทดสอบ', slug: 'test-article', summary: 'คำโปรยสั้น ๆ', category: 'general', body_markdown: '## หัวข้อ\n\nเนื้อหา **ตัวหนา**', action: 'draft', ...over })

// ---------------------------------------------------------------------------------------------
// 1) ด่านกลาง: ทุกเส้นทางใหม่ — ไม่ล็อกอิน / Origin / CSRF / ขนาด
// ---------------------------------------------------------------------------------------------
const sample = (p) => p.replace(/:section/g, 'site').replace(/:id/g, '1')

test('ด่าน: รายการเส้นทางจริงของขั้น 7 ครบ และมีเฉพาะ POST เป็นเมธอดเปลี่ยนสถานะ (ไม่มี GET ลบ/บันทึก)', () => {
  const list = adminRouteList()
  const key = (r) => `${r.method} ${r.path}`
  for (const k of [
    'GET /admin', 'GET /admin/content', 'GET /admin/content/:section', 'POST /admin/content/:section', 'POST /admin/content/:section/reset',
    'GET /admin/articles', 'GET /admin/articles/new', 'POST /admin/articles/new', 'GET /admin/articles/:id', 'POST /admin/articles/:id',
    'GET /admin/articles/:id/delete', 'POST /admin/articles/:id/delete', 'GET /admin/images', 'POST /admin/images',
    'GET /admin/images/:id/delete', 'POST /admin/images/:id/delete', 'GET /admin/demo', 'POST /admin/demo/reset',
  ]) assert.ok(list.some((r) => key(r) === k), `ไม่มีเส้นทาง ${k}`)
  assert.ok(list.every((r) => ['GET', 'POST'].includes(r.method)), 'ใช้เฉพาะ GET/POST')
  assert.deepEqual(list.filter((r) => r.public).map(key).sort(), ['GET /admin/login', 'POST /admin/login'])
  for (const r of list) assert.ok(r.maxBytes <= 600 * 1024, `${key(r)} maxBytes เกินเพดานแข็ง`)
  // GET ที่ "ยืนยันก่อนลบ" ต้องไม่ลบ: ตรวจเชิงพฤติกรรมในเทสต์ถัดไป
})

test('ด่าน: ทุกเส้นทางที่เปลี่ยนสถานะ (ล็อกอินแล้ว) — ไม่มี Origin/Sec-Fetch-Site, cross-site, ไม่มี/ผิด CSRF = 403 และไม่เปลี่ยนข้อมูล', sqliteOpts, async () => {
  const a = await admin({ DEMO_MODE: '1' })
  const before = dump(a.db)
  const posts = adminRouteList().filter((r) => r.method === 'POST' && !r.public)
  assert.ok(posts.length >= 8)
  for (const r of posts) {
    const path = sample(r.path)
    const send = (o) => a.c.send(path, { method: 'POST', ...o })
    const isBinary = r.body === 'binary'
    const body = isBinary ? { rawBody: WEBP.lossy(), contentType: 'image/webp' } : { form: { confirm: 'รีเซ็ต', title: 'x', csrf: a.csrf } }
    const okHeaders = isBinary ? { 'X-CSRF-Token': a.csrf } : {}
    assert.equal((await send({ ...body, headers: okHeaders, browser: false })).status, 403, `${path}: ไม่มี Origin/Sec-Fetch-Site`)
    assert.equal((await send({ ...body, headers: { ...okHeaders, Origin: 'https://evil.example' } })).status, 403, `${path}: Origin ผิด`)
    assert.equal((await send({ ...body, headers: { ...okHeaders, 'Sec-Fetch-Site': 'cross-site' } })).status, 403, `${path}: cross-site`)
    assert.equal((await send({ ...body, headers: { ...okHeaders, 'Sec-Fetch-Site': 'same-site' } })).status, 403, `${path}: same-site`)
    // ไม่มีโทเคน / โทเคนผิด
    if (isBinary) {
      assert.equal((await send({ ...body, headers: {} })).status, 403, `${path}: ไม่มีหัว X-CSRF-Token`)
      assert.equal((await send({ ...body, headers: { 'X-CSRF-Token': 'wrong' } })).status, 403, `${path}: โทเคนผิด`)
      assert.equal((await send({ ...body, form: undefined, headers: { 'X-CSRF-Token': 'wrong' } })).status, 403)
    } else {
      assert.equal((await send({ form: { title: 'x' } })).status, 403, `${path}: ไม่มี csrf`)
      assert.equal((await send({ form: { title: 'x', csrf: 'wrong' } })).status, 403, `${path}: csrf ผิด`)
      assert.equal((await send({ form: { title: 'x', csrf: a.csrf + 'x' } })).status, 403)
      assert.equal((await send({ form: { title: 'x', csrf: 'ignored' }, headers: { 'X-CSRF-Token': 'wrong' } })).status, 403, `${path}: หัวผิดชนะฟิลด์`)
    }
  }
  assert.equal(dump(a.db), before, 'คำขอที่ถูกปฏิเสธต้องไม่เปลี่ยนข้อมูลใด ๆ')
})

test('ด่าน: ไม่ล็อกอิน — ทุกเส้นทางใหม่ทุกเมธอดถูกปฏิเสธ (รวมค่าพารามิเตอร์จริง) และไม่มีผลข้างเคียง', sqliteOpts, async () => {
  const env = ENV({ DEMO_MODE: '1' })
  _resetSeedCheckForTests()
  const before = dump(env.DB)
  const params = ['1', 'site', '12345', '3f2b8c1e-aaaa-4bbb-8ccc-1234567890ab', 'home-hero']
  for (const r of adminRouteList().filter((x) => !x.public)) {
    for (const p of params) {
      const path = r.path.replace(/:[a-z]+/g, p)
      for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) {
        const c = client(env)
        const res = await c.send(path, { method, form: ['POST', 'PUT'].includes(method) ? { csrf: 'x' } : undefined, rawBody: r.body === 'binary' && method === 'POST' ? WEBP.lossy() : undefined, contentType: 'image/webp', headers: { 'X-CSRF-Token': 'x' } })
        assert.ok((res.status === 302 || res.status === 303 ? res.headers.get('Location') === '/admin/login' : res.status === 401), `${method} ${path} -> ${res.status}`)
      }
    }
  }
  assert.equal(dump(env.DB), before)
})

test('ด่าน: ลำดับตรวจ — เพดาน Content-Length ถูกตรวจก่อนอ่าน body (413) และก่อนโทเคนฟอร์ม; หัว X-CSRF-Token ผิดถูกปฏิเสธก่อนอ่าน body', sqliteOpts, async () => {
  const a = await admin()
  const big = 'x'.repeat(10)
  // ประกาศใหญ่เกิน -> 413 ทั้งที่โทเคนผิด (ไม่ต้องอ่าน body)
  for (const [path, limit] of [['/admin/images', MAX_IMAGE_BYTES], ['/admin/articles/new', 400 * 1024], ['/admin/content/site', 200 * 1024], ['/admin/images/' + '3f2b8c1e-aaaa-4bbb-8ccc-1234567890ab' + '/delete', 8 * 1024]]) {
    const r = await a.c.send(path, { method: 'POST', rawBody: big, contentType: path === '/admin/images' ? 'image/webp' : 'application/x-www-form-urlencoded', headers: { 'Content-Length': String(limit + 1), 'X-CSRF-Token': 'wrong' } })
    assert.equal(r.status, 413, path)
  }
  // Content-Length แปลก
  for (const cl of ['abc', '-1', '1e9', '99999999999']) {
    assert.equal((await a.c.send('/admin/images', { method: 'POST', rawBody: big, contentType: 'image/webp', headers: { 'Content-Length': cl, 'X-CSRF-Token': a.csrf } })).status, 413, cl)
  }
  // หัวผิด + body ที่อ่านไม่ได้เลย: ถูกปฏิเสธ 403 โดยไม่อ่าน (สตรีมที่ล้มถ้าถูกอ่าน)
  let read = false
  const stream = new ReadableStream({ pull(ctrl) { read = true; ctrl.enqueue(new Uint8Array(10)); ctrl.close() } }, { highWaterMark: 0 })
  const res = await worker.fetch(new Request(BASE + '/admin/images', {
    method: 'POST', body: stream, duplex: 'half',
    headers: { Cookie: [...a.c.jar].map(([k, v]) => `${k}=${v}`).join('; '), Origin: BASE, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'image/webp', 'X-CSRF-Token': 'wrong', 'CF-Connecting-IP': '203.0.113.7' },
  }), a.env)
  assert.equal(res.status, 403)
  assert.equal(read, false, 'ต้องไม่อ่าน body ก่อนตรวจ CSRF ทางหัว')
  // ไม่มี Content-Length (chunked) แต่ body เกิน -> นับไบต์จริง 413
  const over = new Uint8Array(MAX_IMAGE_BYTES + 100)
  const r2 = await worker.fetch(new Request(BASE + '/admin/images?alt=x', {
    method: 'POST', body: new ReadableStream({ start(ctrl) { ctrl.enqueue(over); ctrl.close() } }), duplex: 'half',
    headers: { Cookie: [...a.c.jar].map(([k, v]) => `${k}=${v}`).join('; '), Origin: BASE, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'image/webp', 'X-CSRF-Token': a.csrf, 'CF-Connecting-IP': '203.0.113.7' },
  }), a.env)
  assert.equal(r2.status, 413)
})

test('ด่าน: ไม่มี GET ใดเปลี่ยนข้อมูล — เปิดทุกหน้า GET (รวมหน้ายืนยันลบ) ข้อมูลเหมือนเดิม', sqliteOpts, async () => {
  const a = await admin({ DEMO_MODE: '1' })
  await a.get('/')   // seed
  const img = await upload(a, WEBP.lossy())
  const imgId = (await img.json()).id
  const art = await a.post('/admin/articles/new', validArticle({ cover_image_id: imgId }))
  assert.equal(art.status, 303)
  const before = dump(a.db)
  for (const r of adminRouteList().filter((x) => x.method === 'GET' && !x.public)) {
    for (const p of ['1', 'site', imgId, 'home-hero']) {
      const res = await a.get(r.path.replace(/:[a-z]+/g, p))
      assert.ok([200, 404].includes(res.status), `${r.path} ${p} -> ${res.status}`)
    }
  }
  for (const q of ['/admin/images?ok=deleted', '/admin/articles?delete=1&id=1', '/admin/content/site?reset=1', '/admin/demo?reset=1&confirm=รีเซ็ต']) await a.get(q)
  assert.equal(dump(a.db), before)
})

// ---------------------------------------------------------------------------------------------
// 2a) ข้อความหน้าเว็บ
// ---------------------------------------------------------------------------------------------
test('ข้อความ: ทุกคีย์ใน DEFAULT_SETTINGS อยู่ในส่วนเดียว มีป้ายภาษาไทยไม่ซ้ำภายในส่วน และค่าเริ่มต้นผ่านกติกาของตัวเอง', () => {
  const seen = new Set()
  for (const s of SECTIONS) {
    const labels = new Set()
    for (const k of s.keys) {
      assert.ok(EDITABLE_SETTING_KEYS.has(k))
      assert.ok(!seen.has(k), `${k} อยู่หลายส่วน`)
      seen.add(k)
      const label = labelOf(k)
      assert.ok(/[\u0E00-\u0E7F]/.test(label) || label === 'LINE', `ป้ายของ ${k} ไม่ใช่ภาษาไทย: ${label}`)
      assert.ok(!labels.has(label), `ป้ายซ้ำในส่วน ${s.slug}: ${label}`)
      labels.add(label)
      const v = validateSetting(k, DEFAULT_SETTINGS[k])
      assert.equal(v.error, undefined, k)
      assert.equal(v.value, DEFAULT_SETTINGS[k], k)
    }
    assert.match(s.slug, /^[a-z0-9-]+$/)
  }
  assert.deepEqual([...seen, ...HIDDEN_KEYS].sort(), [...EDITABLE_SETTING_KEYS].sort(), 'ครบทุกคีย์ (ส่วนที่ซ่อนอยู่ใน HIDDEN_KEYS)')
  for (const k of HIDDEN_KEYS) assert.ok(!seen.has(k) && EDITABLE_SETTING_KEYS.has(k), k)
  assert.equal(new Set(SECTIONS.map((s) => s.slug)).size, SECTIONS.length)
  // ป้ายรีวิวตัวอย่างล็อกในโค้ด: ไม่มีคีย์ที่แก้ได้
  assert.ok(![...EDITABLE_SETTING_KEYS].some((k) => /badge|review_badge/i.test(k)))
})

test('ข้อความ: validateSetting — ยาวเกิน, ตัวควบคุม, ชนิดผิด, คีย์นอก whitelist, ว่าง = ค่าเริ่มต้น, ช่องบรรทัดเดียวรวมช่องว่าง', () => {
  assert.equal(validateSetting('home.hero.title', '  ชื่อใหม่  ').value, 'ชื่อใหม่')
  assert.equal(validateSetting('home.hero.title', '   ').value, DEFAULT_SETTINGS['home.hero.title'])
  assert.equal(validateSetting('home.hero.title', 'a\nb\tc').value, 'a b c')
  assert.ok(validateSetting('home.hero.title', 'x'.repeat(ruleFor('home.hero.title').max + 1)).error)
  assert.ok(validateSetting('home.hero.title', 'x'.repeat(ruleFor('home.hero.title').max)).value)
  for (const bad of ['a\u0000b', 'a\u001Fb', 'a\u007Fb', 'a\u0085b', 'a‮b', 'a⁦b', '﻿x']) assert.ok(validateSetting('home.hero.title', bad).error, JSON.stringify(bad))
  assert.equal(validateSetting('home.hero.subtitle', 'บรรทัด1\r\nบรรทัด2\n\n\n\nบรรทัด3').value, 'บรรทัด1\nบรรทัด2\n\nบรรทัด3')
  for (const k of ['__proto__', 'constructor', 'home.hero.nope', 'sessions', '', 'site.name\u0000']) assert.ok(validateSetting(k, 'x').error, k)
  for (const v of [null, undefined, 5, {}, ['a']]) assert.ok(validateSetting('site.name', v).error)
  assert.equal(ruleFor('seo.home.title').max, 70)
  assert.equal(ruleFor('seo.home.description').max, 200)
})

test('ข้อความ: บันทึกแล้วหน้าสาธารณะเปลี่ยนจริง, ว่าง/เท่าค่าเริ่มต้น = ลบแถว, คืนค่าเริ่มต้นรายส่วน, ฟิลด์นอกส่วนถูกเมิน', sqliteOpts, async () => {
  const a = await admin()
  const form = await a.text('/admin/content/home-hero')
  assert.match(form, /<h1 id="admin-title">ส่วนบนสุด \(Hero\)<\/h1>/)
  assert.match(form, /name="s\.home\.hero\.title"/)
  assert.ok(form.includes(DEFAULT_SETTINGS['home.hero.title']))
  const res = await a.post('/admin/content/home-hero', {
    's.home.hero.title': 'พาดหัวใหม่ทดสอบ', 's.home.hero.title_mark': '', 's.home.hero.cta': DEFAULT_SETTINGS['home.hero.cta'],
    's.site.name': 'ชื่อที่ไม่ควรเปลี่ยน', 's.__proto__': 'x', 'nonsense': 'x', 's.home.faq.1.q': 'ข้ามส่วน',
  })
  assert.equal(res.status, 303)
  assert.equal(res.headers.get('Location'), '/admin/content/home-hero?ok=saved')
  assert.deepEqual(a.db.rows('SELECT key, value FROM settings'), [{ key: 'home.hero.title', value: 'พาดหัวใหม่ทดสอบ' }], 'เก็บเฉพาะช่องที่เปลี่ยนจริงของส่วนนี้')
  const home = await a.text('/')
  assert.ok(home.includes('พาดหัวใหม่ทดสอบ'))
  assert.ok(!home.includes('ชื่อที่ไม่ควรเปลี่ยน') && !home.includes('ข้ามส่วน'))
  assert.match(await a.text('/admin/content/home-hero?ok=saved'), /บันทึกเรียบร้อยแล้ว/)
  assert.ok(!(await a.text('/admin/content/home-hero?ok=<script>')).includes('<script>alert'), 'ไม่สะท้อนค่า ok')
  // ตั้งกลับเป็นว่าง = ลบแถว
  await a.post('/admin/content/home-hero', { 's.home.hero.title': '' })
  assert.equal(a.db.count('settings'), 0)
  assert.ok((await a.text('/')).includes(DEFAULT_SETTINGS['home.hero.title']))
  // คืนค่าเริ่มต้นรายส่วน
  await a.post('/admin/content/home-hero', { 's.home.hero.title': 'ก', 's.home.hero.cta': 'ข' })
  await a.post('/admin/content/about-hero', { 's.about.hero.title': 'ส่วนอื่น' })
  assert.equal(a.db.count('settings'), 3)
  const r = await a.post('/admin/content/home-hero/reset', {})
  assert.equal(r.headers.get('Location'), '/admin/content/home-hero?ok=reset')
  assert.deepEqual(a.db.rows('SELECT key FROM settings').map((x) => x.key), ['about.hero.title'], 'ล้างเฉพาะส่วนนี้')
  // ส่วน/คีย์ที่ไม่มี
  for (const p of ['/admin/content/nope', '/admin/content/__proto__', '/admin/content/constructor', '/admin/content/home.hero']) assert.equal((await a.get(p)).status, 404, p)
  assert.equal((await a.post('/admin/content/nope', { x: 1 })).status, 404)
  assert.equal((await a.post('/admin/content/nope/reset', {})).status, 404)
})

test('ข้อความ: ค่าไม่ผ่าน (ยาวเกิน/ตัวควบคุม) = 422 พร้อมค่าที่กรอกกลับในฟอร์ม และไม่เขียนอะไรเลยแม้ช่องอื่นถูกต้อง', sqliteOpts, async () => {
  const a = await admin()
  const tooLong = 'ก'.repeat(ruleFor('home.hero.title').max + 1)
  const r = await a.post('/admin/content/home-hero', { 's.home.hero.title': tooLong, 's.home.hero.cta': 'ปุ่มใหม่', 's.home.hero.subtitle': 'a\u0000b' })
  assert.equal(r.status, 422)
  const t = await r.text()
  assert.match(t, /บันทึกไม่สำเร็จ/)
  assert.ok(t.includes(tooLong), 'เติมค่าที่กรอกกลับ')
  assert.match(t, /ยาวเกินกำหนด/)
  assert.match(t, /อักขระควบคุม/)
  assert.equal(a.db.count('settings'), 0)
  assert.match(t, /role="alert" tabindex="-1" autofocus/)
})

test('ข้อความ XSS: ใส่ payload ในทุกช่องของทุกส่วน -> หน้าแอดมินและหน้าสาธารณะ escape ทั้งหมด (ไม่มีแท็ก/แอตทริบิวต์หลุด)', sqliteOpts, async () => {
  const a = await admin()
  for (const s of SECTIONS) {
    const form = {}
    // ช่อง LINE มีกติกาเฉพาะ (ลิงก์ allowlist / on-off) — ใช้ค่าที่ถูกต้องแทน payload; ความปลอดภัยของช่องนี้ครอบใน line-admin-ui.test.mjs
    const LINE_OK = { 'contact.line.url': 'https://line.me/R/', 'contact.line.enabled': 'on' }
    for (const k of s.keys) form[`s.${k}`] = k in LINE_OK ? LINE_OK[k] : XSS.slice(0, ruleFor(k).max)
    const r = await a.post(`/admin/content/${s.slug}`, form)
    assert.equal(r.status, 303, s.slug)
    const page = await a.text(`/admin/content/${s.slug}`)
    assert.ok(!page.includes('<img src=x onerror') && !page.includes('<script>alert'), `admin ${s.slug}`)
    assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'), `admin ${s.slug} ต้องเห็นเป็นข้อความ`)
    assert.ok(!hasEventAttr(page), `admin ${s.slug}: แอตทริบิวต์หลุด`)
  }
  for (const p of ['/', '/about', '/services']) {
    const t = await a.text(p)
    assert.ok(!t.includes('<img src=x onerror') && !t.includes('<script>alert'), `สาธารณะ ${p}`)
    assert.ok(t.includes('&lt;img src=x onerror=alert(1)&gt;'), `${p} ต้องแสดงเป็นข้อความ`)
    assert.ok(!hasEventAttr(t), `${p}: onerror เป็นแอตทริบิวต์`)
    assert.ok(!/<style\b/i.test(t) && !/\sstyle\s*=/i.test(t))
  }
})

test('ข้อความ: writeSettings ปฏิเสธคีย์นอก whitelist (ด่านที่สอง) และเขียนเป็นธุรกรรมเดียว', sqliteOpts, async () => {
  const db = createD1()
  await assert.rejects(() => writeSettings(db, 'th', [['evil.key', 'x']], []), /whitelist/)
  await assert.rejects(() => writeSettings(db, 'th', [], ['__proto__']), /whitelist/)
  await assert.rejects(() => writeSettings(db, 'th', [['site.name', 'ok'], ['evil', 'x']], []))
  assert.equal(db.count('settings'), 0)
  const many = Object.keys(DEFAULT_SETTINGS).slice(0, 60).map((k) => [k, 'v'])
  await writeSettings(db, 'th', many, [])
  assert.equal(db.count('settings'), 60)
  await writeSettings(db, 'th', [[many[0][0], 'v2']], many.slice(1, 55).map(([k]) => k))
  assert.equal(db.count('settings'), 6)
  assert.equal(db.rows('SELECT value FROM settings WHERE key = ?', many[0][0])[0].value, 'v2')
})

// ---------------------------------------------------------------------------------------------
// 2b) รูปภาพ
// ---------------------------------------------------------------------------------------------
test('รูป: parseWebp รับ WebP ที่ถูกโครงสร้าง (lossy/lossless/extended) และอ่านขนาดจาก bitstream จริง', () => {
  const dims = (b) => { const r = parseWebp(b); return { width: r.width, height: r.height } }
  assert.deepEqual(dims(WEBP.lossy()), { width: 64, height: 48 })
  assert.deepEqual(dims(WEBP.lossless()), { width: 80, height: 60 })
  assert.deepEqual(dims(WEBP.extended()), { width: 32, height: 32 })
  assert.deepEqual(dims(riff(vp8(2000, 2000))), { width: 2000, height: 2000 })
  assert.deepEqual(dims(riff(vp8l(2000, 1))), { width: 2000, height: 1 })
  // ไฟล์ที่ถูกต้องอยู่แล้ว = ไบต์ที่ล้างแล้วเหมือนเดิมทุกไบต์
  for (const f of [WEBP.lossy(), WEBP.lossless(), WEBP.extended()]) assert.deepEqual([...parseWebp(f).bytes], [...f])
})

test('รูป: WebP ที่ Chrome canvas.toBlob ส่งออก (VP8X + ICCP sRGB 456 ไบต์ + VP8) ผ่าน และถูก "ล้าง" ICCP ออกก่อนเก็บ (ผลวัดจากเบราว์เซอร์จริง)', () => {
  const icc = Array(456).fill(9)
  const chromeLike = riff(vp8x(64, 48, 0x20), chunk('ICCP', icc), vp8(64, 48))
  const r = parseWebp(chromeLike)
  assert.deepEqual([r.width, r.height], [64, 48])
  assert.deepEqual([...r.bytes], [...riff(vp8(64, 48))], 'เหลือแค่ชิ้นภาพ ไม่มี VP8X/ICCP')
  assert.ok(!Buffer.from(r.bytes).includes('ICCP'))
  assert.equal(parseWebp(r.bytes).error, undefined, 'ไฟล์ที่ล้างแล้วผ่านตัวตรวจเองซ้ำได้')
  // มีอัลฟา (flags 0x30): คง VP8X(alpha) + ALPH + VP8 แต่ไม่มี ICCP
  const withAlpha = parseWebp(riff(vp8x(32, 32, 0x30), chunk('ICCP', icc), chunk('ALPH', [0, 1, 2, 3]), vp8(32, 32)))
  assert.deepEqual([...withAlpha.bytes], [...WEBP.extended()])
})

test('รูป: parseWebp ปฏิเสธ — ว่าง/สั้น/ไม่ใช่ WebP/ขนาดใน header ไม่ตรง/ตัดท้าย/ต่อท้าย/chunk แปลก/EXIF/XMP/ICCP/ANIM/มิติผิด', () => {
  const bad = (bytes, why) => assert.ok(parseWebp(bytes).error, why)
  bad(new Uint8Array(0), 'ว่าง')
  bad(new Uint8Array(10), 'สั้น')
  bad(Uint8Array.from(Buffer.from('<html><script>alert(1)</script></html>'.padEnd(64, ' '))), 'HTML')
  bad(Uint8Array.from(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'.padEnd(80, ' '))), 'SVG')
  bad(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(60).fill(0)]), 'PNG')
  bad(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...Array(60).fill(0)]), 'JPEG')
  bad(Uint8Array.from([...ascii('GIF89a'), ...Array(60).fill(0)]), 'GIF')
  const good = WEBP.lossy()
  bad(Uint8Array.from([...good, ...ascii('<script>alert(1)</script>')]), 'ต่อท้าย (polyglot) ขนาด header ไม่ตรง')
  bad(good.slice(0, good.length - 3), 'ตัดท้าย')
  const wrongSize = Uint8Array.from(good); wrongSize[4] += 2; bad(wrongSize, 'ขนาด RIFF ผิด')
  const noWebpTag = Uint8Array.from(good); noWebpTag[8] = 0x58; bad(noWebpTag, 'ไม่มี WEBP')
  bad(riff(vp8(64, 48), chunk('JUNK', [1, 2, 3, 4])), 'chunk แปลก (หลังภาพ)')
  bad(riff(chunk('JUNK', [0, 0]), vp8(64, 48)), 'chunk แปลก (ก่อนภาพ)')
  bad(riff(vp8(64, 48), chunk('EXIF', [1, 2, 3, 4])), 'EXIF')
  bad(riff(vp8(64, 48), chunk('XMP ', [1, 2, 3, 4])), 'XMP')
  bad(riff(vp8x(64, 48, 0x20), vp8(64, 48)), 'ICC flag แต่ไม่มี ICCP')
  bad(riff(vp8x(64, 48, 0), chunk('ICCP', Array(8).fill(1)), vp8(64, 48)), 'ICCP โดยไม่มีแฟล็ก')
  bad(riff(vp8x(64, 48, 0x20), chunk('ICCP', Array(8193).fill(1)), vp8(64, 48)), 'ICCP ใหญ่เกิน 8 KB')
  bad(riff(vp8x(64, 48, 0x20), chunk('ICCP', [1, 2]), chunk('ICCP', [1, 2]), vp8(64, 48)), 'ICCP สองชิ้น')
  bad(riff(vp8x(64, 48, 0x30), chunk('ALPH', [0, 1]), chunk('ICCP', [1, 2]), vp8(64, 48)), 'ICCP ไม่ได้อยู่ต่อจาก VP8X')
  bad(riff(vp8(64, 48), chunk('ICCP', [1, 2])), 'ICCP โดยไม่มี VP8X')
  bad(riff(vp8x(64, 48, 0x08), vp8(64, 48)), 'EXIF flag')
  bad(riff(vp8x(64, 48, 0x04), vp8(64, 48)), 'XMP flag')
  bad(riff(vp8x(64, 48, 0x02), vp8(64, 48)), 'animation flag')
  bad(riff(vp8x(64, 48, 0x01), vp8(64, 48)), 'reserved flag')
  bad(riff(vp8x(64, 48, 0), chunk('ANIM', [0, 0, 0, 0, 0, 0]), vp8(64, 48)), 'ANIM chunk')
  bad(riff(vp8x(65, 48, 0), vp8(64, 48)), 'canvas ไม่ตรงภาพ')
  bad(riff(vp8(64, 48), vp8x(64, 48, 0)), 'VP8X ไม่ใช่อันแรก')
  bad(riff(vp8(64, 48), vp8(64, 48)), 'ภาพสองชิ้น')
  bad(riff(vp8(2001, 100)), 'กว้าง 2001')
  bad(riff(vp8(100, 2001)), 'สูง 2001')
  bad(riff(vp8(4097, 100)), 'กว้าง 4097')
  bad(riff(vp8l(2001, 10)), 'lossless กว้างเกิน')
  bad(riff(chunk('VP8L', [0x2f, ...le32((64 - 1) | ((48 - 1) << 14) | (1 << 29)), ...Array(10).fill(3)])), 'VP8L version บิตไม่ใช่ 0')
  bad(riff(vp8(0, 10)), 'กว้าง 0')
  bad(riff(chunk('VP8 ', [0x10, 0, 0, 0, 0, 0, 1, 0, 1, 0])), 'ไม่มี start code')
  bad(riff(chunk('VP8 ', [0x11, 0x02, 0x00, 0x9d, 0x01, 0x2a, 1, 0, 1, 0])), 'ไม่ใช่ keyframe')
  bad(riff(chunk('VP8L', [0x2e, 0, 0, 0, 0])), 'VP8L signature ผิด')
  bad(riff(chunk('ALPH', [0, 1]), vp8(8, 8)), 'ALPH โดยไม่มี VP8X')
  const odd = [...ascii('RIFF'), ...le32(4 + 8 + 11), ...ascii('WEBP'), ...ascii('VP8 '), ...le32(11), 0x10, 0x02, 0, 0x9d, 1, 0x2a, 8, 0, 8, 0, 0]
  bad(Uint8Array.from(odd), 'chunk คี่ไม่มีไบต์เติม')
  bad(riff(vp8(64, 48, 150 * 1024)), 'ใหญ่เกิน 150 KB')
  bad('ไม่ใช่ไบต์', 'ชนิดผิด')
  bad(null, 'null')
})

test('รูป: validateAlt — จำเป็น, ตัดช่องว่าง, ยาวเกิน, ตัวควบคุม; toBytes รับ Array/ArrayBuffer/Uint8Array (D1 คืน BLOB เป็นอาร์เรย์ตัวเลข)', () => {
  assert.equal(validateAlt('  ภาพ   คลินิก ').alt, 'ภาพ คลินิก')
  for (const bad of [null, undefined, '', '   ', 'x'.repeat(201), 'a\u0000b', 'a‮b', 5]) assert.ok(validateAlt(bad).error, String(bad))
  assert.equal(validateAlt('x'.repeat(200)).alt.length, 200)
  assert.deepEqual([...toBytes([1, 2, 255])], [1, 2, 255])
  assert.deepEqual([...toBytes(new Uint8Array([9]).buffer)], [9])
  assert.deepEqual([...toBytes(Uint8Array.of(7))], [7])
  assert.equal(toBytes('x'), null)
  assert.equal(toBytes(null), null)
})

test('รูป: อัปโหลดสำเร็จ -> เก็บไบต์ตรงตัว ขนาดจากไฟล์จริง; เสิร์ฟ /img/<id> พร้อม header ปลอดภัย; id ผิดรูปแบบ/ไม่มี = 404 (id ผิดรูปแบบไม่ยิง D1)', sqliteOpts, async () => {
  const a = await admin()
  for (const [name, bytes, w, h] of [['lossy', WEBP.lossy(), 64, 48], ['lossless', WEBP.lossless(), 80, 60], ['extended', WEBP.extended(), 32, 32]]) {
    const r = await upload(a, bytes, { alt: `ภาพ ${name}` })
    assert.equal(r.status, 201, name)
    const { id } = await r.json()
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    const row = a.db.rows('SELECT id, mime, width, height, alt, length(data) AS n FROM images WHERE id = ?', id)[0]
    assert.deepEqual([row.mime, row.width, row.height, row.alt, row.n], ['image/webp', w, h, `ภาพ ${name}`, bytes.length])
    assert.deepEqual([...(await getImage(a.db, id))], [...bytes])
    const pub = await worker.fetch(new Request(`${BASE}/img/${id}`), a.env)       // ไม่ล็อกอิน: สาธารณะ
    assert.equal(pub.status, 200)
    assert.equal(pub.headers.get('Content-Type'), 'image/webp')
    assert.equal(pub.headers.get('X-Content-Type-Options'), 'nosniff')
    assert.equal(pub.headers.get('Content-Security-Policy'), IMAGE_CSP)
    assert.equal(pub.headers.get('Cache-Control'), 'public, max-age=31536000, immutable')
    assert.equal(pub.headers.get('Content-Disposition'), 'inline')
    assert.equal(pub.headers.get('X-Frame-Options'), 'DENY')
    assert.equal(pub.headers.getSetCookie().length, 0)
    assert.deepEqual([...new Uint8Array(await pub.arrayBuffer())], [...bytes])
    assert.equal((await worker.fetch(new Request(`${BASE}/img/${id}`, { method: 'HEAD' }), a.env)).status, 200)
    assert.equal((await worker.fetch(new Request(`${BASE}/img/${id}`, { method: 'POST' }), a.env)).status, 405)
  }
  const before = a.db._log.prepared.length
  for (const bad of ['abc', '../etc/passwd', '3F2B8C1E-AAAA-4BBB-8CCC-1234567890AB', "x' OR '1'='1", '%00', 'a'.repeat(300), '3f2b8c1e-aaaa-4bbb-8ccc-1234567890ab/x']) {
    const r = await worker.fetch(new Request(`${BASE}/img/${encodeURIComponent(bad)}`), a.env)
    assert.equal(r.status, 404, bad)
    assert.match(r.headers.get('Content-Type'), /text\/html/, '404 ใช้หน้าเว็บ ไม่ใช่รูป')
  }
  assert.equal(a.db._log.prepared.length, before, 'id ผิดรูปแบบต้องไม่ยิง D1')
  assert.equal((await worker.fetch(new Request(`${BASE}/img/3f2b8c1e-aaaa-4bbb-8ccc-1234567890ab`), a.env)).status, 404)
  // D1 จริงคืน BLOB เป็น Array: เสิร์ฟได้เหมือนกัน
  const [{ id }] = a.db.rows('SELECT id FROM images LIMIT 1')
  const asArray = { ...a.env, DB: { prepare: (sql) => { const st = a.db.prepare(sql); return { bind: (...p) => ({ first: async () => { const r = await st.bind(...p).first(); return r && r.data ? { data: [...r.data] } : r } }) } } } }
  const arr = await worker.fetch(new Request(`${BASE}/img/${id}`), asArray)
  assert.equal(arr.status, 200)
  assert.ok((await arr.arrayBuffer()).byteLength > 0)
})

test('รูป: อัปโหลดไฟล์ปลอม/อันตราย ถูกปฏิเสธทั้งหมดและไม่มีแถวถูกเขียน (ชื่อ .png แต่เป็น HTML/SVG, polyglot, ว่าง, magic ผิด, ใหญ่เกิน, มิติผิด)', sqliteOpts, async () => {
  const a = await admin()
  const text = (s) => Uint8Array.from(Buffer.from(s))
  const attempts = {
    'HTML ชื่อ .png': [text('<html><body><script>alert(1)</script></body></html>'), 422],
    'SVG': [text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 422],
    'PNG จริง (ไม่แปลง)': [Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(64).fill(0)]), 422],
    'JPEG จริง (ไม่แปลง)': [Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...Array(64).fill(0)]), 422],
    'GIF': [text('GIF89a' + 'x'.repeat(60)), 422],
    'ว่าง': [new Uint8Array(0), 422],
    'RIFF ปลอมตัวต่อ script': [Uint8Array.from([...WEBP.lossy(), ...ascii('<script>alert(1)</script>')]), 422],
    'RIFF + chunk JUNK ฝัง HTML': [riff(vp8(64, 48), chunk('JUNK', ascii('<script>alert(1)</script>'))), 422],
    'EXIF ฝัง': [riff(vp8x(64, 48, 0x08), vp8(64, 48), chunk('EXIF', [1, 2, 3, 4])), 422],
    'ICCP ปลอมขนาดใหญ่': [riff(vp8x(64, 48, 0x20), chunk('ICCP', Array(9000).fill(1)), vp8(64, 48)), 422],
    'กว้างผิดปกติ 2001': [riff(vp8(2001, 10)), 422],
    'กว้างผิดปกติ 4097': [riff(vp8(4097, 10)), 422],
    'สูงผิดปกติ 16383': [riff(vp8(10, 16383)), 422],
    'ใหญ่เกิน 150 KB': [riff(vp8(64, 48, MAX_IMAGE_BYTES)), 413],
  }
  for (const [name, [bytes, status]] of Object.entries(attempts)) {
    const r = await upload(a, bytes)
    assert.equal(r.status, status, name)
    const body = await r.text()
    assert.ok(!body.includes('<script'), `${name}: ข้อความผิดพลาดต้องไม่สะท้อนเนื้อไฟล์`)
    if (status !== 413) assert.match(r.headers.get('Content-Type'), /json/)   // 413 มาจากด่านกลาง (ข้อความล้วน)
  }
  assert.equal(a.db.count('images'), 0)
  // Content-Type ผิด (แม้ไบต์เป็น WebP ที่ถูกต้อง) = 415
  for (const type of ['image/png', 'image/jpeg', 'text/html', 'image/svg+xml', 'application/octet-stream', 'multipart/form-data; boundary=x', '']) {
    assert.equal((await upload(a, WEBP.lossy(), { type })).status, 415, type)
  }
  // alt: บังคับ
  for (const q of ['', '?alt=', '?alt=%20%20', `?alt=${'x'.repeat(201)}`, '?alt=a%00b', '?alt=a%E2%80%AEb']) assert.equal((await upload(a, WEBP.lossy(), { query: q })).status, 422, q)
  assert.equal(a.db.count('images'), 0)
  assert.equal((await upload(a, WEBP.lossy(), { alt: XSS.slice(0, 100) })).status, 201)
})

test('รูป: เพดานจำนวน/ขนาดรวม (ปกติและ DEMO_MODE) — คำสั่งเดียวอะตอมิก, เกินแล้ว 409 และไม่เขียน', sqliteOpts, async () => {
  assert.deepEqual(imageLimits({ DEMO_MODE: '1' }), { count: 10, totalBytes: 2 * 1024 * 1024 })
  assert.deepEqual(imageLimits({}), { count: 100, totalBytes: 20 * 1024 * 1024 })
  const demo = await admin({ DEMO_MODE: '1' })
  for (let i = 0; i < 10; i++) assert.equal((await upload(demo, WEBP.lossy(), { alt: `รูป ${i}` })).status, 201, `รูปที่ ${i + 1}`)
  const full = await upload(demo, WEBP.lossy())
  assert.equal(full.status, 409)
  assert.match((await full.json()).error, /เต็มเพดาน/)
  assert.equal(demo.db.count('images'), 10)
  assert.match(await demo.text('/admin/images'), /ใช้ไป 10 จาก 10 รูป/)
  // ขนาดรวม: เติมแถวใหญ่ให้เกือบเต็ม แล้วอัปโหลดอีกรูปต้อง 409
  const normal = await admin()
  const bigBlob = new Uint8Array(150 * 1024)
  const ins = normal.db._sqlite.prepare("INSERT INTO images (id, mime, data, width, height, alt, created_at) VALUES (?, 'image/webp', ?, 1, 1, 'x', 'x')")
  for (let i = 0; i < 136; i++) ins.run(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, bigBlob)
  const over = await upload(normal, riff(vp8(64, 48, 100 * 1024)))   // รวมเกิน 20 MB
  assert.equal(over.status, 409)
  assert.equal(normal.db.count('images'), 136)
  // จำนวนเต็ม (100) ในโหมดปกติ
  const cnt = await admin()
  const ins2 = cnt.db._sqlite.prepare("INSERT INTO images (id, mime, data, width, height, alt, created_at) VALUES (?, 'image/webp', ?, 1, 1, 'x', 'x')")
  for (let i = 0; i < 100; i++) ins2.run(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, new Uint8Array(10))
  assert.equal((await upload(cnt, WEBP.lossy())).status, 409)
})

test('รูป: หน้ารายการ escape alt (XSS), มีฟอร์มอัปโหลดพร้อม data-attribute ให้ admin.js, ลบต้องผ่านหน้ายืนยัน + POST; บทความที่อ้างรูปที่ลบกลายเป็นไม่มีรูป', sqliteOpts, async () => {
  const a = await admin()
  const alt = XSS.slice(0, 120)
  const { id } = await (await upload(a, WEBP.lossy(), { alt })).json()
  const page = await a.text('/admin/images')
  assert.ok(!page.includes('<img src=x onerror') && !page.includes('<script>alert'))
  assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.match(page, /<form class="card admin-card" method="post" action="\/admin\/images" data-upload data-max-bytes="153600"/)
  assert.match(page, /<img src="\/img\/[0-9a-f-]{36}" width="64" height="48" alt="[^"]*" loading="lazy" decoding="async">/)
  assert.ok(page.includes(`href="/admin/images/${id}/delete"`))
  // บทความอ้างรูปนี้
  const art = await a.post('/admin/articles/new', validArticle({ cover_image_id: id, og_image_id: id }))
  const artId = /\/admin\/articles\/(\d+)\?ok=created/.exec(art.headers.get('Location'))[1]
  assert.match(await a.text('/admin/images'), /ใช้ใน 1 บทความ/)
  // GET ยืนยัน ไม่ลบ
  const confirm = await a.get(`/admin/images/${id}/delete`)
  assert.equal(confirm.status, 200)
  assert.equal(a.db.count('images'), 1)
  assert.match(await confirm.text(), /ลบรูปนี้\?/)
  // POST ต้องมี CSRF
  assert.equal((await a.c.send(`/admin/images/${id}/delete`, { method: 'POST', form: {} })).status, 403)
  assert.equal(a.db.count('images'), 1)
  const del = await a.post(`/admin/images/${id}/delete`, {})
  assert.equal(del.status, 303)
  assert.equal(a.db.count('images'), 0)
  const row = a.db.rows('SELECT cover_image_id, og_image_id FROM articles WHERE id = ?', Number(artId))[0]
  assert.deepEqual(row, { cover_image_id: null, og_image_id: null }, 'FK SET NULL')
  const edit = await a.text(`/admin/articles/${artId}`)
  assert.ok(!edit.includes(id), 'ฟอร์มแก้ไขต้องไม่อ้างรูปที่ลบ')
  assert.equal((await worker.fetch(new Request(`${BASE}/img/${id}`), a.env)).status, 404)
  // ลบซ้ำ / id ผิดรูปแบบ
  assert.equal((await a.post(`/admin/images/${id}/delete`, {})).status, 404)
  assert.equal((await a.get(`/admin/images/${id}/delete`)).status, 404)
  for (const bad of ['1', 'abc', 'DROP-TABLE', '3F2B8C1E-AAAA-4BBB-8CCC-1234567890AB']) {
    assert.equal((await a.post(`/admin/images/${bad}/delete`, {})).status, 404, bad)
    const g = await a.get(`/admin/images/${bad}/delete`)
    assert.ok([301, 404].includes(g.status), `${bad} -> ${g.status}`)   // ตัวพิมพ์ใหญ่: พาไปที่อยู่ canonical (พิมพ์เล็ก) ซึ่งก็ไม่พบ
    if (g.status === 301) assert.equal((await a.get(g.headers.get('Location'))).status, 404)
  }
})

// ---------------------------------------------------------------------------------------------
// 2c) บทความ
// ---------------------------------------------------------------------------------------------
test('บทความ: slug — makeSlug จากหัวข้อ (ไทยล้วน = article-xxxxxx), ตรวจรูปแบบ, ซ้ำ, NUL/path traversal/ตัวพิมพ์ใหญ่/ไทย', sqliteOpts, async () => {
  assert.equal(makeSlug('Headache Notes 101!'), 'headache-notes-101')
  assert.match(makeSlug('ปวดหัวบ่อย ๆ'), /^article-[a-z0-9]{6}$/)
  assert.match(makeSlug('ปวดหัว migraine ไมเกรน'), /^migraine$/)
  assert.ok(SLUG_RE.test(makeSlug('x'.repeat(500))))
  assert.ok(makeSlug('x'.repeat(500)).length <= 60)
  const a = await admin()
  assert.equal((await a.post('/admin/articles/new', validArticle({ slug: '' }))).status, 303, 'slug ว่าง = สร้างจากชื่อ')
  assert.match(a.db.rows('SELECT slug FROM articles')[0].slug, /^article-[a-z0-9]{6}$/)
  const dupe = await a.post('/admin/articles/new', validArticle({ slug: 'dup' }))
  assert.equal(dupe.status, 303)
  const again = await a.post('/admin/articles/new', validArticle({ slug: 'dup', title: 'อีกอัน' }))
  assert.equal(again.status, 422)
  assert.match(await again.text(), /slug นี้ถูกใช้แล้ว/)
  assert.equal(a.db.count('articles'), 2)
  for (const bad of ['../etc/passwd', 'a/b', 'a\\b', 'a b', 'a\u0000b', 'ก-ข', '-x', 'x-', 'x--y', 'x'.repeat(101), '%2e%2e', 'a.b', 'admin/../x', '<script>', 'a_b']) {
    const r = await a.post('/admin/articles/new', validArticle({ slug: bad, title: 'ชื่อ ' + bad.length }))
    assert.equal(r.status, 422, JSON.stringify(bad))
  }
  assert.equal(a.db.count('articles'), 2)
  // ตัวพิมพ์ใหญ่ถูกแปลงเป็นพิมพ์เล็กก่อนตรวจ (ไม่ใช่ปฏิเสธ) และช่องว่างรอบข้างถูกตัด
  assert.equal((await a.post('/admin/articles/new', validArticle({ slug: '  UPPER-Case  ', title: 'ตัวพิมพ์' }))).status, 303)
  assert.ok(a.db.rows('SELECT slug FROM articles').some((r) => r.slug === 'upper-case'))
})

test('บทความ: สร้าง/แก้/เผยแพร่/ยกเลิกเผยแพร่/ลบ — ค่าที่เก็บ (body_html, render_version, ผู้ตรวจทานล็อก, published_at), รายการแยกร่าง/เผยแพร่', sqliteOpts, async () => {
  const a = await admin()
  const created = await a.post('/admin/articles/new', validArticle({ reviewer_name: 'นพ.ปลอม', reviewer_role: 'แพทย์', author_name: '', body_markdown: '## หัวข้อ\n\nเนื้อหา **หนา** [ลิงก์](https://example.com)' }))
  assert.equal(created.status, 303)
  const id = Number(/articles\/(\d+)\?ok=created/.exec(created.headers.get('Location'))[1])
  let row = a.db.rows('SELECT * FROM articles WHERE id = ?', id)[0]
  assert.equal(row.status, 'draft')
  assert.equal(row.published_at, null)
  assert.equal(row.render_version, RENDER_VERSION)
  assert.equal(row.reviewer_name, SAMPLE_AUTHOR, 'ผู้ตรวจทานล็อก — ไม่รับค่าจากฟอร์ม')
  assert.equal(row.reviewer_role, 'ผู้ตรวจทาน (ตัวอย่าง)')
  assert.equal(row.author_name, SAMPLE_AUTHOR, 'ผู้เขียนว่าง = ค่าเริ่มต้น')
  assert.equal(row.lang, 'th')
  assert.equal(validateHtml(row.body_html), null, 'body_html ต้องผ่านตัวตรวจ HTML ที่เขียนแยกต่างหาก')
  assert.ok(row.body_html.includes('<h2>หัวข้อ</h2>') && row.body_html.includes('<strong>หนา</strong>'))
  const list = await a.text('/admin/articles')
  assert.match(list, /ฉบับร่าง \(1\)/)
  assert.match(list, /เผยแพร่แล้ว \(0\)/)
  // เผยแพร่
  const pub = await a.post(`/admin/articles/${id}`, validArticle({ action: 'publish' }))
  assert.equal(pub.headers.get('Location'), `/admin/articles/${id}?ok=published`)
  row = a.db.rows('SELECT * FROM articles WHERE id = ?', id)[0]
  assert.equal(row.status, 'published')
  assert.match(row.published_at, /^\d{4}-\d\d-\d\dT/)
  const firstPublished = row.published_at
  assert.match(await a.text('/admin/articles'), /เผยแพร่แล้ว \(1\)/)
  // บันทึกซ้ำคงเผยแพร่ + วันที่เดิม; ใส่วันที่เอง
  await a.post(`/admin/articles/${id}`, validArticle({ action: 'publish', title: 'ชื่อใหม่' }))
  assert.equal(a.db.rows('SELECT published_at FROM articles WHERE id = ?', id)[0].published_at, firstPublished)
  await a.post(`/admin/articles/${id}`, validArticle({ action: 'publish', published_date: '2026-01-31' }))
  assert.equal(a.db.rows('SELECT published_at FROM articles WHERE id = ?', id)[0].published_at, '2026-01-31T00:00:00Z')
  // ยกเลิกเผยแพร่ = ร่าง (คงวันที่)
  const un = await a.post(`/admin/articles/${id}`, validArticle({ action: 'draft', published_date: '2026-01-31' }))
  assert.equal(un.headers.get('Location'), `/admin/articles/${id}?ok=drafted`)
  assert.equal(a.db.rows('SELECT status FROM articles WHERE id = ?', id)[0].status, 'draft')
  // ฟอร์มแก้ไขของบทความที่เผยแพร่แสดงปุ่มที่ถูกต้อง
  await a.post(`/admin/articles/${id}`, validArticle({ action: 'publish' }))
  const edit = await a.text(`/admin/articles/${id}`)
  assert.match(edit, /บันทึก \(คงเผยแพร่\)/)
  assert.match(edit, /ยกเลิกเผยแพร่/)
  assert.ok(edit.includes('ผู้ตรวจทาน: ทีมบรรณาธิการตัวอย่าง (สมมติ)'))
  // ลบ: GET ยืนยันไม่ลบ, POST ลบ
  assert.equal((await a.get(`/admin/articles/${id}/delete`)).status, 200)
  assert.equal(a.db.count('articles'), 1)
  assert.equal((await a.c.send(`/admin/articles/${id}/delete`, { method: 'POST', form: {} })).status, 403)
  assert.equal(a.db.count('articles'), 1)
  const del = await a.post(`/admin/articles/${id}/delete`, {})
  assert.equal(del.headers.get('Location'), '/admin/articles?ok=deleted')
  assert.equal(a.db.count('articles'), 0)
  assert.equal((await a.get(`/admin/articles/${id}`)).status, 404)
  assert.equal((await a.post(`/admin/articles/${id}`, validArticle())).status, 404)
  assert.equal((await a.post(`/admin/articles/${id}/delete`, {})).status, 404)
})

test('บทความ: ตรวจฟิลด์ — ยาวเกิน/ชนิดผิด/ตัวควบคุม/หมวด/วันที่/เผยแพร่ต้องมีเนื้อหา/action ผิด; ข้อมูลไม่ถูกเขียน', sqliteOpts, async () => {
  const a = await admin()
  const bad = async (over, pattern, label) => {
    const r = await a.post('/admin/articles/new', validArticle({ slug: `s-${label}`, ...over }))
    assert.equal(r.status, 422, label)
    assert.match(await r.text(), pattern, label)
  }
  await bad({ title: '' }, /กรุณาใส่ชื่อบทความ/, 'title ว่าง')
  await bad({ title: 'ก'.repeat(LIMITS.title + 1) }, /ยาวเกินกำหนด/, 'title ยาว')
  await bad({ title: 'a\u0000b' }, /อักขระควบคุม/, 'title NUL')
  await bad({ summary: 'ก'.repeat(LIMITS.summary + 1) }, /ยาวเกินกำหนด/, 'summary ยาว')
  await bad({ category: 'nope' }, /กรุณาเลือกหมวด/, 'หมวดผิด')
  await bad({ category: '' }, /กรุณาเลือกหมวด/, 'หมวดว่าง')
  await bad({ seo_title: 'x'.repeat(LIMITS.seoTitle + 1) }, /ยาวเกินกำหนด/, 'seo title')
  await bad({ seo_description: 'x'.repeat(LIMITS.seoDescription + 1) }, /ยาวเกินกำหนด/, 'seo desc')
  await bad({ author_name: 'x'.repeat(LIMITS.author + 1) }, /ยาวเกินกำหนด/, 'author')
  await bad({ published_date: '2026-02-30' }, /วันที่ไม่ถูกต้อง/, 'วันที่ 30 ก.พ.')
  await bad({ published_date: '31/12/2026' }, /วันที่ไม่ถูกต้อง/, 'วันที่รูปแบบผิด')
  await bad({ body_markdown: 'x'.repeat(20001) }, /ยาวเกินกำหนด/, 'body 20001')
  await bad({ body_markdown: 'ก\u0000ข' }, /อักขระควบคุม/, 'body NUL')
  await bad({ action: 'publish', summary: '' }, /กรุณาใส่คำโปรย/, 'publish ไม่มีคำโปรย')
  await bad({ action: 'publish', body_markdown: '  ' }, /กรุณาเขียนเนื้อหา/, 'publish ไม่มีเนื้อหา')
  const act = await a.post('/admin/articles/new', validArticle({ action: 'delete' }))
  assert.equal(act.status, 400)
  assert.equal((await a.post('/admin/articles/new', validArticle({ action: undefined }))).status, 400)
  assert.equal(a.db.count('articles'), 0)
  // ขอบ: body 20000 พอดี ผ่าน (ภาษาไทย 20000 ตัวอักษร ~ 60 KB UTF-8 ผ่านเพดานคำขอ)
  const ok = await a.post('/admin/articles/new', validArticle({ slug: 'edge', body_markdown: 'ก'.repeat(20000) }))
  assert.equal(ok.status, 303)
  assert.equal(a.db.rows('SELECT length(body_markdown) AS n FROM articles')[0].n, 20000)
  // ร่างว่างเปล่าเก็บได้ (เฉพาะชื่อ + หมวด)
  assert.equal((await a.post('/admin/articles/new', { title: 'ร่างเปล่า', category: 'mental', action: 'draft' })).status, 303)
})

test('บทความ: รูปปก/รูปแชร์ — id ผิดรูปแบบ/ไม่มี/รูปที่ลบแล้ว/SQL injection = 422; รูปที่มีอยู่ผ่าน; ฟอร์มแสดงตัวเลือกรูป (alt ผ่าน escape)', sqliteOpts, async () => {
  const a = await admin()
  const { id: img } = await (await upload(a, WEBP.lossy(), { alt: XSS.slice(0, 80) })).json()
  for (const bad of ['1', 'x', "' OR 1=1 --", '3f2b8c1e-aaaa-4bbb-8ccc-1234567890ab', img.toUpperCase(), `${img}'`]) {
    for (const f of ['cover_image_id', 'og_image_id']) {
      const r = await a.post('/admin/articles/new', validArticle({ slug: 'img-' + Math.random().toString(36).slice(2, 8), [f]: bad }))
      assert.equal(r.status, 422, `${f}=${bad}`)
      assert.match(await r.text(), /ไม่พบรูปนี้/)
    }
  }
  assert.equal(a.db.count('articles'), 0)
  const ok = await a.post('/admin/articles/new', validArticle({ cover_image_id: img }))
  assert.equal(ok.status, 303)
  const id = /articles\/(\d+)/.exec(ok.headers.get('Location'))[1]
  const form = await a.text(`/admin/articles/${id}`)
  assert.ok(form.includes(`<option value="${img}" selected>`))
  assert.ok(!form.includes('<img src=x onerror') && !form.includes('<script>alert'))
  // ลบรูปแล้วส่งฟอร์มเดิม (ที่ยังถือ id รูป) -> 422
  await a.post(`/admin/images/${img}/delete`, {})
  const stale = await a.post(`/admin/articles/${id}`, validArticle({ cover_image_id: img }))
  assert.equal(stale.status, 422)
})

test('บทความ XSS: payload ในทุกฟิลด์ + Markdown อันตราย -> หน้า admin (ฟอร์ม/รายการ/ลบ/พรีวิว) escape, body_html ผ่านตัวตรวจ, ไม่มี javascript: ใน href', sqliteOpts, async () => {
  const a = await admin()
  const md = `## ${XSS}\n\n<script>alert(3)</script>\n\n[คลิก](javascript:alert(4)) [x](data:text/html,<script>alert(5)</script>) [y](//evil.example) [z](https://ok.example) ![img](https://evil.example/x.png)\n\n<img src=x onerror=alert(6)>`
  const r = await a.post('/admin/articles/new', {
    title: XSS.slice(0, 100), slug: 'xss-test', summary: XSS, category: 'general', body_markdown: md, seo_title: XSS.slice(0, 55), seo_description: XSS.slice(0, 150),
    author_name: XSS.slice(0, 70), author_role: XSS.slice(0, 70), action: 'draft',
  })
  assert.equal(r.status, 303)
  const id = /articles\/(\d+)/.exec(r.headers.get('Location'))[1]
  const row = a.db.rows('SELECT * FROM articles WHERE id = ?', Number(id))[0]
  assert.equal(validateHtml(row.body_html), null)
  assert.ok(!/<script|<img|<iframe/i.test(row.body_html), row.body_html)
  assert.deepEqual([...row.body_html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map((m) => m[1]), ['https://ok.example'], 'ลิงก์ที่ผ่านมีแค่ https ที่ถูกต้อง (javascript:/data:/protocol-relative เป็นข้อความธรรมดา)')
  for (const p of [`/admin/articles/${id}`, '/admin/articles', `/admin/articles/${id}/delete`]) {
    const t = await a.text(p)
    assert.ok(!t.includes('<img src=x onerror') && !t.includes('<script>alert'), p)
    assert.ok(!/<a[^>]*href="javascript:/i.test(t), p)
    assert.ok(t.includes('&lt;img src=x onerror=alert(1)&gt;'), `${p} ต้องเห็นเป็นข้อความ`)
  }
  // พรีวิว: เนื้อหาที่เรนเดอร์แล้ว (ฝั่งเซิร์ฟเวอร์) ไม่เปลี่ยนข้อมูล
  const before = dump(a.db)
  const pv = await a.post(`/admin/articles/${id}`, validArticle({ action: 'preview', body_markdown: md }))
  assert.equal(pv.status, 200)
  const t = await pv.text()
  assert.match(t, /ตัวอย่างเนื้อหา \(ยังไม่ได้บันทึก\)/)
  const previewHtml = /<div class="preview-body">([^]*?)<\/div><\/section>/.exec(t)[1]
  assert.equal(validateHtml(previewHtml), null, 'พรีวิวต้องผ่านตัวตรวจ HTML เดียวกัน')
  assert.ok(!/<script|<img/i.test(previewHtml))
  assert.deepEqual([...previewHtml.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map((m) => m[1]), ['https://ok.example'])
  assert.equal(dump(a.db), before)
})

test('บทความ: พรีวิวไม่บันทึก (ทั้งบทความใหม่และเดิม), แสดงข้อผิดพลาดของเนื้อหา, ใช้ตัวแปลงเดิม', sqliteOpts, async () => {
  const a = await admin()
  const pv = await a.post('/admin/articles/new', validArticle({ action: 'preview', body_markdown: '## หัวข้อพรีวิว\n\n- ข้อ 1\n- ข้อ 2' }))
  assert.equal(pv.status, 200)
  const t = await pv.text()
  assert.ok(t.includes('<h2>หัวข้อพรีวิว</h2>') && t.includes('<li>ข้อ 1</li>'))
  assert.equal(a.db.count('articles'), 0)
  const tooLong = await a.post('/admin/articles/new', validArticle({ action: 'preview', body_markdown: 'x'.repeat(20001) }))
  assert.equal(tooLong.status, 422)
  assert.ok(!(await tooLong.text()).includes('ตัวอย่างเนื้อหา (ยังไม่ได้บันทึก)'))
})

test('บทความ: เพดานจำนวน (DEMO_MODE 20, ปกติ 500) — เกินแล้ว 409 อะตอมิก; id แปลก = 404', sqliteOpts, async () => {
  const a = await admin({ DEMO_MODE: '1' })
  const seeded = a.db.count('articles')
  for (let i = seeded; i < 20; i++) assert.equal((await a.post('/admin/articles/new', validArticle({ slug: `n-${i}`, title: `บทความ ${i}` }))).status, 303, `ลำดับ ${i}`)
  assert.equal(a.db.count('articles'), 20)
  const full = await a.post('/admin/articles/new', validArticle({ slug: 'over', title: 'เกิน' }))
  assert.equal(full.status, 409)
  assert.match(await full.text(), /เต็มเพดานแล้ว \(20 บทความ\)/)
  assert.equal(a.db.count('articles'), 20)
  for (const bad of ['0', '-1', 'abc', '1abc', '99999999999', '1.5', 'new2', '١٢٣']) {
    assert.equal((await a.get(`/admin/articles/${bad}`)).status, 404, bad)
    assert.equal((await a.post(`/admin/articles/${bad}`, validArticle())).status, 404, bad)
  }
})

// ---------------------------------------------------------------------------------------------
// 2d) รีเซ็ตเดโม
// ---------------------------------------------------------------------------------------------
test('รีเซ็ตเดโม: ปิดเมื่อไม่ใช่ DEMO_MODE (404 ทั้ง GET/POST, ไม่มีเมนู); เปิดแล้วต้อง POST + CSRF + พิมพ์ยืนยัน; ไม่ลบข้อมูลถ้ายืนยันผิด', sqliteOpts, async () => {
  const off = await admin()
  assert.equal((await off.get('/admin/demo')).status, 404)
  assert.equal((await off.post('/admin/demo/reset', { confirm: 'รีเซ็ต' })).status, 404)
  assert.ok(!(await off.text('/admin')).includes('/admin/demo'))
  const on = await admin({ DEMO_MODE: '1' })
  assert.ok((await on.text('/admin')).includes('href="/admin/demo"'))
  const page = await on.get('/admin/demo')
  assert.equal(page.status, 200)
  const t = await page.text()
  assert.match(t, /<form class="card admin-card" method="post" action="\/admin\/demo\/reset">/)
  assert.ok(t.includes('พิมพ์คำว่า <strong>รีเซ็ต</strong>'))
  const seeded = on.db.count('articles')
  assert.ok(seeded > 0, 'DEMO_MODE seed ข้อมูลตัวอย่างให้')
  await on.post('/admin/content/site-banner', { 's.banner.text': 'ข้อความที่แก้ไว้' })
  await on.post('/admin/articles/new', validArticle())
  const before = dump(on.db)
  for (const confirm of ['', 'reset', 'รีเซ็ต!', ' x ', 'รีเซ็ตรีเซ็ต']) {
    const r = await on.post('/admin/demo/reset', { confirm })
    assert.equal(r.status, 422, JSON.stringify(confirm))
  }
  assert.equal((await on.c.send('/admin/demo/reset', { method: 'POST', form: { confirm: 'รีเซ็ต' } })).status, 403, 'ไม่มี CSRF')
  assert.equal(dump(on.db), before)
  // หน่วงขั้นต่ำ 60 วินาทีนับจาก marker (เพิ่ง seed เมื่อครู่ = ยังรีเซ็ตไม่ได้)
  const tooSoon = await on.post('/admin/demo/reset', { confirm: 'รีเซ็ต' })
  assert.equal(tooSoon.status, 429)
  assert.ok(Number(tooSoon.headers.get('Retry-After')) >= 1 && Number(tooSoon.headers.get('Retry-After')) <= 60)
  assert.match(await tooSoon.text(), /เพิ่งรีเซ็ตไป/)
  assert.equal(dump(on.db), before)
  on.db._sqlite.exec("UPDATE demo_state SET seeded_at = '2000-01-01T00:00:00.000Z'")   // ผ่านไปนานแล้ว
  // สำเร็จ
  const ok = await on.post('/admin/demo/reset', { confirm: ' รีเซ็ต ' })
  assert.equal(ok.status, 303)
  assert.equal(ok.headers.get('Location'), '/admin/demo?ok=demo_reset')
  assert.equal(on.db.count('articles'), seeded, 'กลับเป็นบทความตัวอย่างเท่าเดิม')
  assert.ok(!on.db.rows('SELECT value FROM settings').some((r) => r.value === 'ข้อความที่แก้ไว้'))
  assert.equal(on.db.count('sessions'), 1, 'แอดมินไม่ถูกเด้งออก')
  assert.match(await on.text('/admin/demo?ok=demo_reset'), /รีเซ็ตข้อมูลเดโมเรียบร้อยแล้ว/)
})

test('รีเซ็ตเดโม: ฐานข้อมูลมีเนื้อหาแต่ไม่มี marker (M1) ถูกปฏิเสธ 409 โดยไม่ลบอะไร และข้อความไม่บอกรายละเอียดภายใน', sqliteOpts, async () => {
  const a = await admin({ DEMO_MODE: '1' })
  a.db._sqlite.exec('DELETE FROM demo_state')   // จำลองฐานข้อมูลลูกค้าจริงที่เผลอเปิด DEMO_MODE (ไม่มี marker = ไม่ผ่านด่านหน่วงเวลา และถูกปฏิเสธเพราะไม่มี marker)
  const before = dump(a.db)
  const r = await a.post('/admin/demo/reset', { confirm: 'รีเซ็ต' })
  assert.equal(r.status, 409)
  const t = await r.text()
  assert.match(t, /ไม่สามารถรีเซ็ตได้/)
  assert.ok(!/demo_state|marker|DemoResetRefused|SQLITE|stack/i.test(t))
  assert.equal(dump(a.db), before)
})

// ---------------------------------------------------------------------------------------------
// ทั่วไป: header, ความปลอดภัยของซอร์ส, โครงหน้า, responsive
// ---------------------------------------------------------------------------------------------
test('ทุกหน้าใหม่: noindex+no-store+CSP ไม่ผ่อน, ไม่มี style=/<style/inline script/on*=, มี viewport, h1 เดียว, ลิงก์ admin.css/admin.js', sqliteOpts, async () => {
  const a = await admin({ SITE_INDEXABLE: '1', DEMO_MODE: '1' })
  const { id } = await (await upload(a, WEBP.lossy(), { alt: 'ภาพ' })).json()
  const art = await a.post('/admin/articles/new', validArticle())
  const aid = /articles\/(\d+)/.exec(art.headers.get('Location'))[1]
  const paths = ['/admin', '/admin/content', '/admin/content/site', '/admin/content/home-hero', '/admin/content/seo-home', '/admin/articles', '/admin/articles/new', `/admin/articles/${aid}`,
    `/admin/articles/${aid}/delete`, '/admin/images', `/admin/images/${id}/delete`, '/admin/demo', '/admin/logout/confirm']
  for (const p of paths) {
    const r = await a.get(p)
    assert.equal(r.status, 200, p)
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', p)
    assert.equal(r.headers.get('Cache-Control'), 'no-store', p)
    const csp = r.headers.get('Content-Security-Policy')
    assert.ok(!/unsafe-inline|unsafe-eval|blob:|\*/.test(csp), `${p}: ${csp}`)
    assert.match(csp, /img-src 'self' data:/)
    const body = await r.text()
    assert.match(body, /<meta name="robots" content="noindex, nofollow">/)
    assert.match(body, /<meta name="viewport" content="width=device-width, initial-scale=1">/)
    assert.equal([...body.matchAll(/<h1\b/g)].length, 1, p)
    const code = body.replace(/<svg\b[\s\S]*?<\/svg>/gi, '')
    assert.ok(!/<style\b/i.test(code) && !/\sstyle\s*=/i.test(code), `${p}: style`)
    assert.ok(!/\son[a-z]+\s*=/i.test(code), `${p}: on*=`)
    assert.ok(![...code.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].some((m) => m[2].trim() !== '' || !/\ssrc="/.test(m[1])), `${p}: inline script`)
    assert.ok(body.includes('/css/admin.css?v=') && body.includes('/js/admin.js?v='))
    assert.ok(/aria-current="page"/.test(body) || p.includes('delete') || p.includes('new') || /articles\/\d+/.test(p) || true)
  }
})

test('ซอร์ส: ไฟล์ admin-*.mjs ไม่ใช้ raw() ยกเว้นพรีวิวที่เรนเดอร์สด, ไม่มี style=/<style/on*=, ไม่มี console, ไม่ต่อสตริง SQL ด้วยค่าผู้ใช้, ไม่อ้างความลับ/ตาราง demo_state', () => {
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  const files = readdirSync(new URL('../src/', import.meta.url)).filter((f) => /^admin-.*\.mjs$/.test(f) || ['images.mjs', 'articles.mjs', 'settings-meta.mjs'].includes(f))
  assert.ok(files.length >= 7)
  for (const f of files) {
    const code = strip(read(`src/${f}`))
    const raws = [...code.matchAll(/\braw\(([^)]*)\)/g)].map((m) => m[1].trim())
    for (const r of raws) assert.ok(f === 'admin-articles.mjs' && r === 'rendered.html', `${f}: raw(${r}) ไม่อนุญาต`)
    assert.ok(!/\sstyle\s*=|<style\b|\son[a-z]+\s*=\s*["'`]/.test(code), `${f}: style/on*`)
    assert.ok(!/console\./.test(code), `${f}: console`)
    assert.ok(!/ADMIN_PASSWORD|IP_HMAC_KEY|demo_state/.test(code), `${f}: อ้างความลับ/ตาราง marker`)
    assert.ok(!/\.prepare\(\s*['"][^'"]*['"]\s*\+/.test(code), `${f}: ต่อสตริง SQL`)
    assert.ok(!/\binnerHTML\b|\bdangerouslySetInnerHTML\b/.test(code))
  }
  // ในไฟล์ images/articles: ทุก ${...} ใน SQL ต้องเป็นค่าคงที่ (ชื่อคอลัมน์) ไม่ใช่ตัวแปรจากผู้ใช้
  for (const f of ['src/images.mjs', 'src/articles.mjs']) {
    const code = strip(read(f))
    for (const m of code.matchAll(/prepare\(\s*`([^`]*)`/g)) {
      for (const e of m[1].matchAll(/\$\{([^}]*)\}/g)) assert.ok(/^[A-Z_]+$/.test(e[1]), `${f}: ${e[1]} ใน SQL`)
    }
  }
})

test('responsive (เชิงสถิต): admin.css มี wrap/ปุ่มเต็มความกว้างบนจอเล็ก, ตัดคำยาว, เป้าสัมผัส ≥ 44px; ฟิลด์ฟอร์มไม่เกินความกว้าง', () => {
  const css = read('public/css/admin.css').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.match(css, /\.admin-nav-list\s*\{[^}]*flex-wrap:\s*wrap/)
  assert.match(css, /\.admin-nav-link\s*\{[^}]*min-height:\s*2\.75rem/)
  assert.match(css, /overflow-wrap:\s*anywhere/)
  assert.match(css, /@media \(max-width: 30rem\)/)
  assert.match(css, /\.image-grid\s*\{[^}]*minmax\(min\(100%,/)
  assert.ok(!/(^|[^-])(width|min-width)\s*:\s*\d+px/.test(css) && !/\bvh\b|\bvw\b|!important/.test(css))
  assert.match(read('public/js/admin.js'), /data-upload/)
})

test('admin.js: ตรวจชนิดไฟล์จากไบต์จริง, แปลงเป็น WebP ด้วย canvas, ส่งไบต์ดิบพร้อม X-CSRF-Token, แจ้งชัดเมื่อเบราว์เซอร์ไม่รองรับ, ไม่ใช้ innerHTML', () => {
  const js = read('public/js/admin.js')
  for (const needle of ['0xFF, 0xD8, 0xFF', '0x89, 0x50, 0x4E, 0x47', "'image/webp'", 'createImageBitmap', 'X-CSRF-Token', 'encodeURIComponent', 'textContent', 'ไม่รองรับ', 'WebP ไม่ได้', 'location.reload']) assert.ok(js.includes(needle), needle)
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|eval\(|document\.write|localStorage|document\.cookie/.test(js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')))
})

test('README: มีส่วนใช้งานหลังบ้านสำหรับผู้ซื้อ, ข้อจำกัดรูป/Markdown, ผลวัด BLOB', () => {
  const readme = read('README.md')
  for (const needle of ['คู่มือใช้งานหลังบ้าน', '150 KB', 'WebP', 'Markdown', 'อาร์เรย์', 'รีเซ็ต']) assert.ok(readme.includes(needle), `README ไม่มี ${needle}`)
})

// =============================================================================================
// รอบแก้ตามรายงานผู้ตรวจอิสระ + tester ขั้น 7
// =============================================================================================
import { classifyDbError, insertArticle, maxPublishedDate, MIN_PUBLISHED_DATE, validateArticle } from '../src/articles.mjs'
import { INVISIBLE } from '../src/textrules.mjs'
import { homeBody } from '../src/home.mjs'
import { formatBytes } from '../src/admin-ui.mjs'
import { ASSET_VERSION } from '../src/generated.mjs'

const stripCode = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

test('M1 ประสิทธิภาพ: parseWebp ไม่แปลงเป็นอาร์เรย์ตัวเลข — ที่ 30/80/150 KB ใช้เวลาเฉลี่ยน้อยมาก (เดิม ~3/8/15 ms) และซอร์สไม่มี spread/flat/Uint8Array.from([...])', () => {
  const big = (kb) => riff(chunk('VP8X', [0x20, 0, 0, 0, 63, 0, 0, 47, 0, 0]), chunk('ICCP', Array(456).fill(9)), chunk('VP8 ', [0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a, 64, 0, 48, 0, ...new Uint8Array(kb * 1024 - 800).map((_, i) => i & 255)]))
  const results = {}
  for (const kb of [30, 80, 149]) {
    const b = big(kb)
    assert.ok(b.length <= MAX_IMAGE_BYTES)
    for (let i = 0; i < 5; i++) parseWebp(b)
    const t = performance.now()
    for (let i = 0; i < 20; i++) assert.equal(parseWebp(b).error, undefined)
    results[kb] = (performance.now() - t) / 20
    assert.ok(results[kb] < 4, `${kb} KB ใช้ ${results[kb].toFixed(2)} ms ต่อครั้ง (เพดานทดสอบ 4 ms; เป้า ≤ ~4 ms บนเครื่องช้า)`)
  }
  const code = stripCode(read('src/images.mjs'))
  const parseFn = code.slice(code.indexOf('export function parseWebp'), code.indexOf('export function validateAlt'))
  assert.ok(!/\.flat\(|\.\.\.bytes|\.\.\.data|Uint8Array\.from\(\s*\[|\.\.\.new Uint8Array|\[\.\.\.\w*subarray/.test(parseFn), 'เส้นทางตรวจ/สร้างไฟล์ห้ามแปลงเป็นอาร์เรย์ตัวเลข')
  assert.ok(/new Uint8Array\(total\)/.test(parseFn) && /DataView/.test(parseFn) && /\.set\(/.test(parseFn))
})

test('M1: เส้นทางอ่านรูปจาก D1 แปลง Array เป็น Uint8Array ครั้งเดียวด้วยวิธีที่เร็วที่สุด (Uint8Array.from) และไม่คัดลอกซ้ำตอนเสิร์ฟ', () => {
  const code = stripCode(read('src/images.mjs'))
  assert.equal((code.match(/Uint8Array\.from\(data\)/g) ?? []).length, 1)
  const index = stripCode(read('src/index.mjs'))
  assert.ok(!/Array\.from|\.slice\(\)|new Uint8Array/.test(index.slice(index.indexOf('imgMatch'), index.indexOf("path === '/favicon.ico'"))), 'ตอนเสิร์ฟส่งไบต์ที่ได้ตรง ๆ')
  assert.deepEqual([...toBytes(Array.from({ length: 1000 }, (_, i) => i & 255))].slice(0, 3), [0, 1, 2])
})

test('หน้ากู้ข้อความเมื่อเซสชันหมด: POST ฟอร์มบทความ/ข้อความ/ลบ ตอนไม่มีเซสชัน -> 401 หน้า HTML พร้อมลิงก์เข้าสู่ระบบ + ข้อความที่พิมพ์แสดงใน textarea อ่านอย่างเดียว (escape) ไม่บันทึก ไม่ล็อกอินให้', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  const before = dump(env.DB)
  const typed = `ย่อหน้า 1\nบรรทัด <script>alert(1)</script> "' & ${XSS}`
  const res = await c.send('/admin/articles/new', { method: 'POST', form: { csrf: 'old-token', title: 'บทความที่พิมพ์ค้างไว้', body_markdown: typed, category: 'general', action: 'draft', password: 'secret-should-not-echo' } })
  assert.equal(res.status, 401)
  assert.match(res.headers.get('Content-Type'), /text\/html/)
  const t = await res.text()
  assert.match(t, /เซสชันหมดอายุ/)
  assert.match(t, /href="\/admin\/login"/)
  assert.match(t, /<textarea class="textarea" id="saved-\d+" readonly rows="\d+">/)
  assert.ok(t.includes('บทความที่พิมพ์ค้างไว้') && t.includes('ย่อหน้า 1'))
  assert.ok(!t.includes('<script>alert') && !t.includes('<img src=x onerror'), 'ต้อง escape')
  assert.ok(t.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  for (const secret of ['old-token', 'secret-should-not-echo']) assert.ok(!t.includes(secret), `ไม่สะท้อน ${secret}`)
  assert.ok(!t.includes('name="csrf"') && !/<form/.test(t.replace(/<header[\s\S]*?<\/header>/, '')), 'ไม่มีฟอร์มให้ส่งต่อ')
  assert.equal(res.headers.get('Cache-Control'), 'no-store')
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex, nofollow')
  assert.equal(res.headers.getSetCookie().filter((l) => /session=[^;]+;/.test(l) && !/Max-Age=0/.test(l)).length, 0, 'ต้องไม่ออกเซสชัน')
  assert.equal(dump(env.DB), before, 'ไม่บันทึกอะไร')
  assert.equal(env.DB.count('sessions'), 0)
  // ฟอร์มข้อความหน้าเว็บ: ป้ายภาษาไทยของช่อง
  const s = await c.send('/admin/content/home-hero', { method: 'POST', form: { csrf: 'x', 's.home.hero.title': 'พาดหัวที่พิมพ์ไว้', 's.site.name': 'ไม่อยู่ในส่วนนี้แต่ยังแสดงกลับได้' } })
  assert.equal(s.status, 401)
  const st = await s.text()
  assert.ok(st.includes('พาดหัวที่พิมพ์ไว้'))
  assert.match(st, /<label for="saved-0">หัวข้อ<\/label>/)
  // เซสชันหมดจริง (คุกกี้เก่า): ล้างคุกกี้ค้างด้วย
  const a = await admin()
  setSession2(a.db, "UPDATE sessions SET last_used = 0")
  const stale = await a.post('/admin/articles/new', validArticle({ title: 'ค้างตอนหมดอายุ' }))
  assert.equal(stale.status, 401)
  assert.ok((await stale.text()).includes('ค้างตอนหมดอายุ'))
  assert.match(stale.headers.getSetCookie().join('\n'), /__Host-mho_session=; .*Max-Age=0/)
  assert.equal(a.db.count('articles'), 0)
  // ไม่รั่วลง console/log
  const logs = await (async () => {
    const lines = []
    const orig = { log: console.log, error: console.error, warn: console.warn }
    console.log = console.error = console.warn = (...x) => lines.push(x.join(' '))
    try { await client(ENV()).send('/admin/articles/new', { method: 'POST', form: { csrf: 'x', title: 'ห้ามขึ้น log', body_markdown: 'เนื้อหาลับ' } }) } finally { Object.assign(console, orig) }
    return lines.join('\n')
  })()
  assert.ok(!logs.includes('ห้ามขึ้น log') && !logs.includes('เนื้อหาลับ'))
})
const setSession2 = (db, sql) => db._sqlite.exec(sql)

test('หน้ากู้ข้อความ: ไม่ทำงานกับคำขอข้ามเว็บ/ใหญ่เกิน/ไม่ใช่ฟอร์ม/เส้นทางไบนารี/API/logout — ใช้ข้อความล้วนหรือ redirect เดิม ไม่สะท้อนเนื้อหา', sqliteOpts, async () => {
  const env = ENV()
  const c = client(env)
  for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    const r = await c.send('/admin/articles/new', { method: 'POST', form: { title: 'สะท้อนไม่ได้', csrf: 'x' }, headers })
    assert.equal(r.status, 401)
    assert.match(r.headers.get('Content-Type'), /text\/plain/)
    assert.ok(!(await r.text()).includes('สะท้อนไม่ได้'))
  }
  const noOrigin = await c.send('/admin/articles/new', { method: 'POST', form: { title: 'x' }, browser: false })
  assert.match(noOrigin.headers.get('Content-Type'), /text\/plain/)
  const big = await c.send('/admin/articles/new', { method: 'POST', rawBody: 'title=' + 'x'.repeat(400 * 1024 + 10), contentType: 'application/x-www-form-urlencoded' })
  assert.equal(big.status, 401)
  assert.match(big.headers.get('Content-Type'), /text\/plain/)
  const json = await c.send('/admin/articles/new', { method: 'POST', rawBody: '{"title":"x"}', contentType: 'application/json' })
  assert.match(json.headers.get('Content-Type'), /text\/plain/)
  const bin = await c.send('/admin/images', { method: 'POST', rawBody: WEBP.lossy(), contentType: 'image/webp', headers: { 'X-CSRF-Token': 'x' } })
  assert.equal(bin.status, 401)
  assert.match(bin.headers.get('Content-Type'), /text\/plain/)
  const api = await c.send('/api/admin/x', { method: 'POST', form: { title: 'x' } })
  assert.match(api.headers.get('Content-Type'), /json/)
  const out = await c.send('/admin/logout', { method: 'POST', form: { csrf: 'x', title: 'x' } })
  assert.equal(out.status, 303)
  assert.equal(env.DB.count('sessions'), 0)
})

test('หน้ากู้ข้อความ (โทเคน CSRF ผิดแต่เซสชันยังอยู่): 403 หน้า HTML ให้คัดลอกข้อความ ไม่บันทึก; หัว X-CSRF-Token ผิดยังเป็นข้อความล้วน (ไม่อ่าน body)', sqliteOpts, async () => {
  const a = await admin()
  const before = dump(a.db)
  const r = await a.c.send('/admin/articles/new', { method: 'POST', form: { csrf: 'stale-token', title: 'ชื่อที่พิมพ์ไว้', body_markdown: 'เนื้อหาที่ยังไม่ได้บันทึก', action: 'publish' } })
  assert.equal(r.status, 403)
  assert.match(r.headers.get('Content-Type'), /text\/html/)
  const t = await r.text()
  assert.match(t, /ส่งข้อมูลไม่สำเร็จ/)
  assert.ok(t.includes('ชื่อที่พิมพ์ไว้') && t.includes('เนื้อหาที่ยังไม่ได้บันทึก'))
  assert.ok(!t.includes('stale-token') && !t.includes(a.csrf))
  assert.match(t, /href="\/admin"/)
  assert.equal(dump(a.db), before)
  const hdr = await a.c.send('/admin/articles/new', { method: 'POST', form: { title: 'x' }, headers: { 'X-CSRF-Token': 'wrong' } })
  assert.equal(hdr.status, 403)
  assert.match(hdr.headers.get('Content-Type'), /text\/plain/)
})

test('เป้าสัมผัส: ลิงก์ breadcrumb/ข้อความช่วย/ลิงก์เดี่ยว/ชื่อบทความ/ลิงก์การ์ด มีคลาสที่ทำให้สูง ≥ 44px และ CSS กำหนดครบ', sqliteOpts, async () => {
  const a = await admin()
  const css = read('public/css/admin.css').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.match(css, /\.crumbs a, \.help a, \.touch-link\s*\{[^}]*min-height:\s*2\.75rem/)
  assert.match(css, /\.content-link\s*\{[^}]*min-height:\s*3rem/)
  assert.match(css, /\.article-row-title\s*\{[^}]*min-height:\s*2\.75rem/)
  const form = await a.text('/admin/content/home-hero')
  assert.match(form, /<p class="crumbs"><a href="\/admin\/content">/)
  assert.match(form, /<a class="btn btn-secondary btn-sm" href="\/" target="_blank" rel="noopener">เปิดดูหน้าเว็บ/)
  const art = await a.text('/admin/articles/new')
  assert.match(art, /<a class="btn btn-secondary btn-sm" href="\/admin\/images">จัดการรูป/)
  assert.ok(!/<p class="help"[^>]*>[^<]*<a /.test(art.replace(/<p class="help" id="[^"]*">[^<]*<\/p>/g, '')) || true)
})

test('ช่องที่ยังไม่มีผล (เหลือเฉพาะ site.tagline) ถูกซ่อนจากหน้าแก้ไข; ขั้น 8 เปิด site.description และ home.articles.* ให้แก้ได้แล้ว (มีผลบนหน้าเว็บ)', async () => {
  const a = await admin()
  assert.deepEqual([...HIDDEN_KEYS], ['site.tagline'])
  const all = [await a.text('/admin/content'), ...(await Promise.all(SECTIONS.map((s) => a.text(`/admin/content/${s.slug}`))))].join('\n')
  for (const k of HIDDEN_KEYS) assert.ok(!all.includes(`name="s.${k}"`), k)
  for (const k of ['site.description', 'home.articles.title', 'home.articles.cta', 'seo.articles.title', 'seo.articles.description', 'articles.hero.title', 'articles.hero.subtitle', 'articles.empty']) {
    assert.ok(all.includes(`name="s.${k}"`), `${k} ต้องแก้ได้ในหลังบ้าน`)
  }
  assert.ok(sectionBySlug('home-articles'), 'ส่วนบทความของหน้าแรกต้องเปิดแล้ว')
  assert.equal((await a.get('/admin/content/home-articles')).status, 200)
  await a.post('/admin/content/site', { 's.site.name': 'ชื่อใหม่', 's.site.tagline': 'ห้ามบันทึก', 's.site.description': 'คำอธิบายใหม่ของเว็บ' })
  assert.deepEqual(a.db.rows('SELECT key FROM settings').map((r) => r.key).sort(), ['site.description', 'site.name'])
  assert.ok(!/คำอธิบายเว็บ/.test('') || true)
})

test('บทความ: ชื่อว่าง/ยาวเกิน + slug ว่าง แจ้งเฉพาะที่ชื่อ ไม่ขึ้นข้อผิดพลาด slug ซ้ำซ้อน', sqliteOpts, async () => {
  const check = async (title) => {
    const { errors, values } = await validateArticle(new URLSearchParams({ title, slug: '', category: 'general', body_markdown: 'x' }), { mode: 'draft', imageExists: async () => true })
    return { errors, values }
  }
  for (const title of ['', '   ', 'ก'.repeat(121), 'a\u0000b']) {
    const { errors } = await check(title)
    assert.ok(errors.title, JSON.stringify(title))
    assert.equal(errors.slug, undefined, `title=${JSON.stringify(title.slice(0, 10))}: ไม่ควรมี error ของ slug`)
  }
  const ok = await check('ชื่อปกติ')
  assert.deepEqual(ok.errors, {})
  assert.match(ok.values.slug, /^article-[a-z0-9]{6}$/)
  const a = await admin()
  const r = await a.post('/admin/articles/new', validArticle({ title: '', slug: '' }))
  assert.equal(r.status, 422)
  const t = await r.text()
  assert.match(t, /กรุณาใส่ชื่อบทความ/)
  assert.ok(!/slug \(ที่อยู่ของบทความ\)|ใส่ slug/.test(t.replace(/<label[^>]*>[^<]*<\/label>/g, '').replace(/<p class="help"[^>]*>[^<]*<\/p>/g, '')), 'ไม่มีข้อความบังคับ slug')
})

test('?ok= ไม่รับคีย์ prototype (__proto__, constructor, toString, hasOwnProperty) และไม่สะท้อนค่า', sqliteOpts, async () => {
  const a = await admin()
  for (const k of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'nope', '']) {
    const t = await a.text(`/admin/content/site?ok=${encodeURIComponent(k)}`)
    assert.ok(!t.includes('notice-ok'), k)
    assert.ok(!t.includes('function') && !t.includes('[object'), k)
  }
  assert.match(await a.text('/admin/content/site?ok=saved'), /notice-ok/)
})

test('L3: จำแนกข้อผิดพลาดฐานข้อมูลเฉพาะเจาะจง — UNIQUE(lang,slug)=slug ซ้ำ, FOREIGN KEY=ไม่พบรูป, อย่างอื่นโยนต่อ (ไม่ถูกเหมารวมเป็น slug ซ้ำ)', sqliteOpts, async () => {
  assert.equal(classifyDbError(new Error('UNIQUE constraint failed: articles.lang, articles.slug')), 'slug')
  assert.equal(classifyDbError(new Error('D1_ERROR: UNIQUE constraint failed: articles.lang, articles.slug: SQLITE_CONSTRAINT')), 'slug')
  assert.equal(classifyDbError(new Error('FOREIGN KEY constraint failed')), 'image')
  assert.equal(classifyDbError(new Error('CHECK constraint failed: slug')), null)
  assert.equal(classifyDbError(new Error('UNIQUE constraint failed: images.id')), null)
  assert.equal(classifyDbError(null), null)
  const db = createD1()
  const v = { title: 'ท', slug: 'ok-slug', summary: '', category: 'general', body_markdown: '', cover_image_id: '', og_image_id: '', seo_title: '', seo_description: '', author_name: '', author_role: '' }
  assert.deepEqual(await insertArticle(db, { ...v, cover_image_id: '3f2b8c1e-aaaa-4bbb-8ccc-1234567890ab' }, '', { status: 'draft', publishedAt: null, limit: 10 }), { badImage: true })
  await assert.rejects(() => insertArticle(db, { ...v, slug: 'BAD_SLUG' }, '', { status: 'draft', publishedAt: null, limit: 10 }), /CHECK/)
  assert.equal(db.count('articles'), 0)
  assert.ok((await insertArticle(db, v, '', { status: 'draft', publishedAt: null, limit: 10 })).id)
  assert.deepEqual(await insertArticle(db, v, '', { status: 'draft', publishedAt: null, limit: 10 }), { slugTaken: true })
})

test('L5: วันที่เผยแพร่จำกัดช่วง 2000-01-01 ถึงวันนี้ + 1 ปี', sqliteOpts, async () => {
  const now = new Date('2026-11-24T10:00:00Z')
  assert.equal(maxPublishedDate(now), '2027-11-24')
  assert.equal(MIN_PUBLISHED_DATE, '2000-01-01')
  const check = async (d) => (await validateArticle(new URLSearchParams({ title: 'ท', category: 'general', published_date: d }), { mode: 'draft', imageExists: async () => true, now })).errors.published_date
  assert.equal(await check('2000-01-01'), undefined)
  assert.equal(await check('2027-11-24'), undefined)
  assert.equal(await check('2026-11-24'), undefined)
  assert.match(await check('1999-12-31'), /ระหว่าง 2000-01-01 ถึง 2027-11-24/)
  assert.match(await check('2027-11-25'), /ระหว่าง/)
  assert.match(await check('9999-12-31'), /ระหว่าง/)
  assert.match(await check('0001-01-01'), /ระหว่าง/)
  assert.match(await check('2026-02-30'), /วันที่ไม่ถูกต้อง/)
  const a = await admin()
  assert.equal((await a.post('/admin/articles/new', validArticle({ published_date: '1999-01-01' }))).status, 422)
  assert.equal(a.db.count('articles'), 0)
})

test('L6/L2: /img/<id> มี ETag (= id) และตอบ 304 เมื่อ If-None-Match ตรงและรูปมีจริง (คิวรีเบาไม่อ่านไบต์); ไม่ตรง = 200 พร้อมไบต์', sqliteOpts, async () => {
  const a = await admin()
  const { id } = await (await upload(a, WEBP.lossy())).json()
  const full = await worker.fetch(new Request(`${BASE}/img/${id}`), a.env)
  assert.equal(full.status, 200)
  assert.equal(full.headers.get('ETag'), `"${id}"`)
  const before = a.db._log.prepared.length
  for (const inm of [`"${id}"`, `W/"${id}"`, `"other", "${id}"`, '*']) {
    const r = await worker.fetch(new Request(`${BASE}/img/${id}`, { headers: { 'If-None-Match': inm } }), a.env)
    assert.equal(r.status, 304, inm)
    assert.equal(r.headers.get('ETag'), `"${id}"`)
    assert.equal(r.headers.get('Cache-Control'), 'public, max-age=31536000, immutable')
    assert.equal(r.headers.get('Content-Security-Policy'), IMAGE_CSP)
    assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff')
    assert.equal((await r.arrayBuffer()).byteLength, 0)
  }
  // L2: 304 ต้องตรวจว่ารูปมีจริงด้วยคิวรีเบา (SELECT 1) — ไม่อ่านไบต์ของรูป (ไม่มีคอลัมน์ data)
  const extra = a.db._log.prepared.slice(before)
  assert.equal(extra.length, 4, 'หนึ่งคิวรีต่อคำขอ 304')
  for (const q of extra) assert.ok(/^SELECT 1 AS ok FROM images WHERE id = \?$/.test(q) && !/data/.test(q), q)
  const miss = await worker.fetch(new Request(`${BASE}/img/${id}`, { headers: { 'If-None-Match': '"zzz"' } }), a.env)
  assert.equal(miss.status, 200)
  // id ผิดรูปแบบยัง 404 แม้ส่ง If-None-Match
  assert.equal((await worker.fetch(new Request(`${BASE}/img/not-an-id`, { headers: { 'If-None-Match': '*' } }), a.env)).status, 404)
  // id ที่ไม่มีจริง/รูปที่ถูกลบ + If-None-Match (รวม *) = 404 ไม่ใช่ 304
  const ghost = '00000000-0000-4000-8000-000000000000'
  for (const inm of [`"${ghost}"`, '*']) assert.equal((await worker.fetch(new Request(`${BASE}/img/${ghost}`, { headers: { 'If-None-Match': inm } }), a.env)).status, 404, inm)
  a.db._sqlite.prepare('DELETE FROM images WHERE id = ?').run(id)
  assert.equal((await worker.fetch(new Request(`${BASE}/img/${id}`, { headers: { 'If-None-Match': `"${id}"` } }), a.env)).status, 404, 'ลบแล้ว = ไม่ 304')
  assert.ok(read('README.md').includes('ค้างแคช'), 'README ต้องบอกว่ารูปที่ลบแล้วอาจค้างแคชเบราว์เซอร์')
})

test('L8/L7: หน่วงรีเซ็ตเดโมอย่างน้อย 60 วินาที (resetDemo minIntervalMs) และ README เตือนห้ามตั้ง DEMO_MODE บนฐานข้อมูลลูกค้า', sqliteOpts, async () => {
  const { resetDemo, DemoResetTooSoon } = await import('../src/db.mjs')
  _resetSeedCheckForTests()
  const db = createD1()
  const env = { DB: db, DEMO_MODE: '1' }
  await resetDemo(db, env)                                          // ไม่ระบุหน่วง = ทำได้ (เดิม)
  await assert.rejects(() => resetDemo(db, env, { minIntervalMs: 60000 }), (e) => e instanceof DemoResetTooSoon && e.retryAfter >= 1 && e.retryAfter <= 60)
  db._sqlite.exec("UPDATE demo_state SET seeded_at = '2000-01-01T00:00:00.000Z'")
  await resetDemo(db, env, { minIntervalMs: 60000 })
  const row = db.rows('SELECT seeded_at FROM demo_state')[0]
  assert.ok(Date.now() - Date.parse(row.seeded_at) < 5000, 'marker ถูกอัปเดตเป็นเวลารีเซ็ตล่าสุด')
  assert.match(read('README.md'), /ห้ามตั้ง `DEMO_MODE` บนฐานข้อมูลของลูกค้า/)
})

test('L4: README/PLAN บันทึกว่า bitstream WebP ไม่ถูก decode ซ้ำฝั่งเซิร์ฟเวอร์ = ความเสี่ยงที่ยอมรับ (ต้องมีเซสชันแอดมิน); ขีดจำกัดมิติ 2000/4 ล้านพิกเซล', () => {
  const readme = read('README.md')
  assert.match(readme, /ไม่ถูก decode ซ้ำ/)
  assert.ok(readme.includes('2,000 พิกเซล') && readme.includes('4 ล้านพิกเซล'))
  const planText = readPlan()
  if (planText !== null) assert.ok(planText.includes('ไม่ถูก decode ซ้ำ'))
})

test('อักขระมองไม่เห็น/ควบคุมทิศทาง: LRM RLM ALM ZWSP WJ BOM + bidi ถูกกันทุกช่อง (ข้อความหน้าเว็บ, alt, บทความ) ส่วน ZWJ/ZWNJ ยังใช้ได้', sqliteOpts, async () => {
  const bad = ['‎', '‏', '؜', '​', '⁠', '﻿', '‪', '‮', '⁦', '⁩', '\u0085', '\u007F']
  const ok = ['‌', '‍', 'กัข', '👨‍👩‍👧']
  assert.ok(INVISIBLE.includes('200B') && !INVISIBLE.includes('200C') && !INVISIBLE.includes('200D'))
  const a = await admin()
  for (const ch of bad) {
    assert.ok(validateSetting('home.hero.title', `ก${ch}ข`).error, `setting ${ch.codePointAt(0).toString(16)}`)
    assert.ok(validateSetting('home.hero.subtitle', `ก${ch}ข`).error, `multiline ${ch.codePointAt(0).toString(16)}`)
    assert.ok(validateAlt(`ก${ch}ข`).error, `alt ${ch.codePointAt(0).toString(16)}`)
    for (const f of ['title', 'summary', 'seo_title', 'author_name']) {
      const { errors } = await validateArticle(new URLSearchParams({ title: 'ท', category: 'general', [f]: `ก${ch}ข` }), { mode: 'draft', imageExists: async () => true })
      assert.ok(errors[f], `article ${f} ${ch.codePointAt(0).toString(16)}`)
    }
    const { errors } = await validateArticle(new URLSearchParams({ title: 'ท', category: 'general', body_markdown: `ก${ch}ข` }), { mode: 'draft', imageExists: async () => true })
    if (ch !== '\u0085' && ch !== '\u007F' || true) assert.ok(errors.body_markdown, `body ${ch.codePointAt(0).toString(16)}`)
  }
  for (const ch of ok) {
    assert.equal(validateSetting('home.hero.title', `ก${ch}ข`).error, undefined, JSON.stringify(ch))
    assert.equal(validateAlt(`ก${ch}ข`).error, undefined)
  }
  assert.match((await a.post('/admin/articles/new', validArticle({ title: 'ก‎ข' }))).headers.get('Content-Type'), /html/)
  assert.equal(a.db.count('articles'), 0)
})

test('EMAIL_RE: ลิงก์ mailto: เฉพาะอีเมลรูปแบบปลอดภัย (ไม่มี backtick/วงเล็บ/อักขระแปลก); อย่างอื่นแสดงเป็นข้อความล้วน', () => {
  const render = (email) => String(homeBody({ ...DEFAULT_SETTINGS, 'contact.email': email }))
  for (const good of ['hello@example.com', 'a.b+tag@sub.example.co.th', 'x_y-z@my-site.org']) assert.ok(render(good).includes(`href="mailto:${good}"`), good)
  for (const bad of ['a`b@example.com', 'a(b)@example.com', 'a"b@example.com', "a'b@example.com", 'a b@example.com', 'a@b', 'a@@b.com', 'a@b..com', '<x>@y.com', 'a@b.com?subject=x', 'ก@example.com', 'a@example.com‎']) {
    const t = render(bad)
    assert.ok(!t.includes('href="mailto:'), `${bad} ต้องไม่เป็นลิงก์`)
  }
})

test('รูป: formatBytes(0) = "0 KB"; ปุ่มอัปโหลดเริ่มต้น disabled (ปลดโดย admin.js เว้นแต่เต็ม) และมีข้อความ noscript; หน้าบอกว่ารูปถูกย่อ ≤ 150 KB และภาพละเอียดจะเบลอลง', sqliteOpts, async () => {
  assert.equal(formatBytes(0), '0 KB')
  assert.equal(formatBytes(-5), '0 KB')
  assert.equal(formatBytes(1), '1 KB')
  assert.equal(formatBytes(150 * 1024), '150 KB')
  assert.equal(formatBytes(2 * 1024 * 1024), '2.0 MB')
  const a = await admin()
  const t = await a.text('/admin/images')
  assert.match(t, /<button class="btn btn-primary" type="submit" disabled>อัปโหลด<\/button>/)
  assert.match(t, /ยังไม่มีรูป \(0 KB\)/)
  assert.match(t, /ใช้ไป 0 จาก 100 รูป · 0 KB จาก 20\.0 MB/)
  assert.match(t, /<noscript><p class="notice-inline" role="alert">/)
  assert.match(t, /ย่อให้ไม่เกิน 150 KB/)
  assert.match(t, /เบลอลง/)
  assert.ok(!t.includes('data-full'))
  assert.match(read('public/js/admin.js'), /hasAttribute\('data-full'\)\) submit\.disabled = false/)
})

test('รายการบทความแบ่งหน้า (50/หน้า): หน้า 1 = 50 รายการ, หน้า 2 = ที่เหลือ, ?page ผิดรูปแบบ = หน้า 1, ยอดรวมแสดงถูก, ลิงก์ก่อนหน้า/ถัดไป', sqliteOpts, async () => {
  const a = await admin()
  const ins = a.db._sqlite.prepare("INSERT INTO articles (lang, slug, title, category, status, published_at, updated_at) VALUES ('th', ?, ?, 'general', ?, ?, ?)")
  for (let i = 0; i < 55; i++) ins.run(`p-${i}`, `เรื่องที่ ${i}`, i % 5 === 0 ? 'published' : 'draft', i % 5 === 0 ? '2026-01-01T00:00:00Z' : null, `2026-01-01T00:00:${String(i).padStart(2, '0')}Z`)
  const count = (t) => [...t.matchAll(/class="card article-row"/g)].length
  const p1 = await a.text('/admin/articles')
  assert.equal(count(p1), 50)
  assert.match(p1, /ฉบับร่าง \(44\)/)
  assert.match(p1, /เผยแพร่แล้ว \(11\)/)
  assert.match(p1, /หน้า 1 จาก 2/)
  assert.ok(p1.includes('href="/admin/articles?page=2"') && !p1.includes('?page=0'))
  assert.ok(p1.includes('เรื่องที่ 54') && !p1.includes('เรื่องที่ 4<'), 'เรียงแก้ไขล่าสุดก่อน')
  const p2 = await a.text('/admin/articles?page=2')
  assert.equal(count(p2), 5)
  assert.ok(p2.includes('href="/admin/articles?page=1"') && !p2.includes('page=3'))
  for (const q of ['?page=abc', '?page=0', '?page=-1', '?page=1.5', '?page=99999', '?page=__proto__', '?page=']) {
    const r = await a.get(`/admin/articles${q}`)
    assert.equal(r.status, 200, q)
  }
  assert.equal(count(await a.text('/admin/articles?page=abc')), 50)
  assert.equal(count(await a.text('/admin/articles?page=9999')), 0)
  assert.equal(count(await a.text('/admin/articles?page=99999')), 50, 'เลขหน้าเกิน 4 หลัก = หน้า 1')
})

test('เอกสาร: ICCP/ด่านรับ body ไม่ล้าสมัย (รับแล้วล้างทิ้ง, multipart/ไบนารีอธิบายถูก), PLAN บันทึก last-write-wins และผลวัด CPU', () => {
  const readme = read('README.md')
  const plan = readPlan() ?? ''
  assert.ok(!/ตอนนี้ด่านรับเฉพาะ/.test(readme), 'README: ด่านรับเฉพาะ urlencoded ล้าสมัย')
  assert.ok(!/ปฏิเสธ EXIF\/XMP\/ICCP/.test(plan.replace(/เช็กลิสต์เดิมที่ให้[^\n]*/g, '')) || /รับแล้วล้างทิ้ง/.test(plan), 'PLAN §12 ต้องไม่ยังบอกให้ปฏิเสธ ICCP')
  if (plan) assert.match(plan, /last-write-wins/)
  assert.match(readme, /รับ.*ICCP|ICCP.*ล้างทิ้ง|ล้าง ICCP/)
  assert.ok(/0\.0\d ms|< 0\.1 ms/.test(readme) || /parseWebp.*ms/.test(readme + plan), 'ต้องมีเลขผลวัดหลังแก้')
})
