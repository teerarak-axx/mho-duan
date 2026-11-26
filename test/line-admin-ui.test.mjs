// รอบ "ปุ่ม LINE ลอย + หลังบ้านแบบการ์ด + ปุ่มย้อนกลับ + กันออกจากระบบพลาด":
//  - ปุ่มแชท LINE ลอยบนหน้าสาธารณะ (allowlist ลิงก์เข้ม, ปิดได้, ไม่อยู่ในหลังบ้าน/404, CSS เคารพ safe-area/คอนทราสต์/ไม่ใช้สี-โลโก้ LINE)
//  - แดชบอร์ดการ์ด, ปุ่มย้อนกลับในหน้าลึก, ฟอร์มบทความแบ่งการ์ด, ปุ่มออกจากระบบแยกจากเมนู + หน้ายืนยัน
import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker from '../src/index.mjs'
import { createD1, HAS_SQLITE } from './helpers/d1.mjs'
import { _resetSeedCheckForTests } from '../src/db.mjs'
import { LINE_DEFAULT_URL, lineButton, safeLineUrl } from '../src/line-button.mjs'
import { validateSetting } from '../src/settings-meta.mjs'
import { DEFAULT_SETTINGS } from '../src/seed.mjs'
import { readPublic, stripComments } from './helpers/page.mjs'
import { ENV, client, dashboardCsrf, loggedIn } from './helpers/admin-client.mjs'

const sqliteOpts = { skip: HAS_SQLITE ? false : 'ไม่มี node:sqlite' }
const BASE = 'https://demo.example.test'
const pub = async (path, env) => { _resetSeedCheckForTests(); const r = await worker.fetch(new Request(BASE + path), env); return { res: r, text: await r.text() } }
const fabCount = (h) => [...h.matchAll(/<a class="line-fab"/g)].length

test('safeLineUrl: รับเฉพาะ https + โฮสต์ line.me / lin.ee / page.line.me; userinfo/พอร์ต/โฮสต์ปลอม/ตัวควบคุม/อักขระแปลก = ปฏิเสธ', () => {
  for (const ok of ['https://line.me/R/', 'https://line.me/R/ti/p/@abc', 'https://line.me/R/ti/p/%40abc', 'https://lin.ee/AbC123', 'https://page.line.me/abc?openQrModal=true', 'https://line.me']) {
    assert.equal(safeLineUrl(ok), ok, ok)
  }
  // ตัวพิมพ์ใหญ่ของ scheme/โฮสต์ -> ทำเป็นตัวพิมพ์เล็ก (path คงเดิม); ส่วนอื่นของ allowlist ยังเข้ม
  assert.equal(safeLineUrl('HTTPS://LINE.ME/R/ti/p/@AbC'), 'https://line.me/R/ti/p/@AbC')
  assert.equal(safeLineUrl('https://LINE.me/'), 'https://line.me/')
  for (const b of ['HTTP://LINE.ME/', 'HTTPS://LINE.ME@EVIL.COM/', 'HTTPS://LINE.ME:8080/', 'HTTPS://SUB.LINE.ME/', 'https://liff.line.me/123-abc', 'HTTPS://LIFF.LINE.ME/1']) assert.equal(safeLineUrl(b), null, b)
  const bad = ['http://line.me/R/', 'https://line.me@evil.example/', 'https://evil.example/', 'https://line.me.evil.example/', 'https://line.me:8080/', 'https://user:pw@line.me/', 'https://line.me\\evil',
    'javascript:alert(1)', '//line.me/', 'https://line.me/ x', 'https://line.me/<script>', 'https://line.me/"x', "https://line.me/'x", 'https://line.me/ไอดี', 'https://line.me/\n', 'https://line.me/\u0000',
    'https://sub.line.me/', 'https://notline.me/', 'https://line.me/' + 'a'.repeat(300), '', null, undefined, 5, {}]
  for (const b of bad) assert.equal(safeLineUrl(b), null, JSON.stringify(b))
  assert.equal(safeLineUrl(LINE_DEFAULT_URL), LINE_DEFAULT_URL)
  assert.equal(DEFAULT_SETTINGS['contact.line.url'], 'https://line.me/R/', 'ค่าเริ่มต้นเป็นหน้าเปิดแอป LINE ทั่วไป ไม่ใช่บัญชีของใคร')
  assert.equal(DEFAULT_SETTINGS['contact.line.enabled'], 'on')
})

test('validateSetting: contact.line.url ผ่าน allowlist (ว่าง = ค่าเริ่มต้น); contact.line.enabled รับ on/off เท่านั้น (ไม่สนตัวพิมพ์)', () => {
  assert.deepEqual(validateSetting('contact.line.url', ' https://lin.ee/abc '), { value: 'https://lin.ee/abc' })
  assert.deepEqual(validateSetting('contact.line.url', ''), { value: 'https://line.me/R/' })
  assert.deepEqual(validateSetting('contact.line.url', 'HTTPS://LINE.ME/R/ti/p/@AbC'), { value: 'https://line.me/R/ti/p/@AbC' })
  assert.deepEqual(validateSetting('contact.line.url', 'https://LIN.EE/AbC'), { value: 'https://lin.ee/AbC' })
  for (const bad of ['https://liff.line.me/1', 'HTTPS://EVIL.COM/', 'https://evil.example/', 'http://line.me/', 'https://line.me@evil.example/', 'line.me/R/', 'https://line.me/ไอดี', 'javascript:alert(1)']) assert.ok(validateSetting('contact.line.url', bad).error, bad)
  assert.deepEqual(validateSetting('contact.line.enabled', 'OFF'), { value: 'off' })
  assert.deepEqual(validateSetting('contact.line.enabled', ' on '), { value: 'on' })
  assert.deepEqual(validateSetting('contact.line.enabled', ''), { value: 'on' })
  for (const bad of ['yes', 'true', '1', 'onn']) assert.ok(validateSetting('contact.line.enabled', bad).error, bad)
})

test('lineButton: ค่าเริ่มต้น = ลิงก์ target=_blank rel=noopener noreferrer + aria-label ภาษาไทย + ข้อความ "แชท LINE"; ปิด/ลิงก์ไม่ผ่าน = ไม่แสดง (ไม่แสดงลิงก์แปลก)', () => {
  const on = String(lineButton(DEFAULT_SETTINGS))
  assert.match(on, /^<a class="line-fab" href="https:\/\/line\.me\/R\/" target="_blank" rel="noopener noreferrer" aria-label="แชท LINE กับเรา \(เปิดในแท็บใหม่\)">/)
  assert.ok(on.includes('<span class="line-fab-text">แชท LINE</span>') && on.includes('aria-hidden="true"'))
  assert.ok(!/style=|<svg|<img|on[a-z]+=/i.test(on), 'ไม่มี inline style/สคริปต์; ไอคอนวาดใน CSS')
  assert.equal(String(lineButton({ ...DEFAULT_SETTINGS, 'contact.line.enabled': 'off' })), '')
  assert.equal(String(lineButton({ ...DEFAULT_SETTINGS, 'contact.line.enabled': 'maybe' })), '')
  for (const url of ['javascript:alert(1)', 'https://evil.example/', 'https://line.me@evil.example/', '', undefined]) assert.equal(String(lineButton({ ...DEFAULT_SETTINGS, 'contact.line.url': url })), '', String(url))
  assert.ok(String(lineButton({ ...DEFAULT_SETTINGS, 'contact.line.url': 'https://lin.ee/abc?x=1&y=2' })).includes('href="https://lin.ee/abc?x=1&amp;y=2"'), 'ค่าผ่าน html`` ที่ escape')
})

test('หน้าสาธารณะ (/, /about, /services, /articles, บทความ): มีปุ่ม LINE 1 ปุ่ม + หมายเหตุเครื่องหมายการค้าท้ายเว็บ; 404/หลังบ้านไม่มี', sqliteOpts, async () => {
  const env = { DB: createD1(), DEMO_MODE: '1' }
  for (const p of ['/', '/about', '/services', '/articles', '/articles/headache-notes']) {
    const { res, text } = await pub(p, env)
    assert.equal(res.status, 200, p)
    assert.equal(fabCount(text), 1, `${p}: ต้องมีปุ่มเดียว`)
    assert.ok(text.indexOf('class="line-fab"') > text.indexOf('</footer>'), `${p}: ปุ่มอยู่หลังท้ายเว็บ (ท้าย body)`)
    assert.ok(text.includes('<p class="footer-note">LINE เป็นเครื่องหมายการค้าของ LY Corporation</p>'), p)
  }
  const nf = await pub('/no-such-page', env)
  assert.equal(nf.res.status, 404)
  assert.equal(fabCount(nf.text), 0)
  const login = await pub('/admin/login', ENV())
  assert.equal(login.res.status, 200)
  assert.equal(fabCount(login.text), 0, 'หลังบ้านไม่มีปุ่มแชท LINE')
  assert.ok(!login.text.includes('footer-note'))
  const adminNotFound = await pub('/admin/no-such', ENV())
  assert.ok(adminNotFound.res.status === 302 || fabCount(adminNotFound.text) === 0)
})

test('ปุ่ม LINE ตามค่าใน settings: แก้ลิงก์ได้, off ซ่อน, ค่าในฐานข้อมูลที่ถูกแก้ให้อันตราย = ไม่แสดงปุ่ม (ไม่ตกกลับไปค่าเริ่มต้น)', sqliteOpts, async () => {
  const set = (db, k, v) => db.prepare(`INSERT INTO settings (lang, key, value) VALUES ('th', ?, ?) ON CONFLICT (lang, key) DO UPDATE SET value = excluded.value`).bind(k, v).run()
  const db = createD1()
  await set(db, 'contact.line.url', 'https://lin.ee/abc123')
  let r = await pub('/', { DB: db })
  assert.ok(r.text.includes('<a class="line-fab" href="https://lin.ee/abc123" target="_blank" rel="noopener noreferrer"'))
  await set(db, 'contact.line.enabled', 'off')
  r = await pub('/', { DB: db })
  assert.equal(fabCount(r.text), 0)
  await set(db, 'contact.line.enabled', 'on')
  await set(db, 'contact.line.url', 'javascript:alert(1)')
  r = await pub('/', { DB: db })
  assert.equal(fabCount(r.text), 0, 'ลิงก์ไม่ผ่านการตรวจ = ไม่แสดงปุ่ม')
  assert.ok(!r.text.includes('javascript:alert') && !r.text.includes('https://line.me/R/'))
})

test('CSS ปุ่ม LINE: fixed มุมขวาล่าง safe-area, เป้า ≥ 56px, z-index ต่ำกว่า header, สีทีลของเว็บ (ไม่ใช้เขียว LINE), ไอคอนไม่มีตัวอักษร, ซ่อนตอนพิมพ์, คอนทราสต์ตัวขาว ≥ 4.5', () => {
  const css = stripComments(readPublic('css/site.css'))
  const fab = /\.line-fab\s*\{([^}]*)\}/.exec(css)[1]
  assert.match(fab, /position:\s*fixed/)
  assert.match(fab, /right:\s*max\(1rem,\s*env\(safe-area-inset-right\)\)/)
  assert.match(fab, /bottom:\s*max\(1rem,\s*env\(safe-area-inset-bottom\)\)/)
  // ขนาดคุมด้วย min(3.5rem, 14vw): 56px ปกติ, ที่จอ 320px = 44.8px (≥ 44) และไม่โตตามฟอนต์ 200% เกิน 14vw
  assert.match(fab, /min-height:\s*min\(3\.5rem,\s*14vw\)/)
  assert.match(fab, /min-width:\s*min\(3\.5rem,\s*14vw\)/)
  assert.match(fab, /background:\s*var\(--teal\)/)
  assert.match(fab, /color:\s*#fff/)
  const z = Number(/z-index:\s*(\d+)/.exec(fab)[1])
  const header = Number(/\.site-header\s*\{[^}]*z-index:\s*(\d+)/.exec(css)[1])
  assert.ok(z < header, `ปุ่ม (z=${z}) ต้องต่ำกว่า header/เมนูมือถือ (z=${header})`)
  assert.ok(!/06C755/i.test(css) && !/067D3B/i.test(css), 'ไม่ใช้สีเขียวแบรนด์ LINE')
  const icon = /\.line-fab-icon\s*\{([^}]*)\}/.exec(css)[1]
  assert.match(icon, /url\("data:image\/svg\+xml,/)
  assert.ok(!/%3Ctext|%3Cimage|%3Cscript|font-family/i.test(icon), 'ไอคอนไม่มีตัวอักษร/ภาพ/สคริปต์')
  assert.match(css, /@media \(max-width: 40rem\)\s*\{\s*\.line-fab \{ padding: 0; width: min\(3\.5rem, 14vw\); height: min\(3\.5rem, 14vw\); \}/, 'จอเล็กเหลือไอคอน')
  assert.match(css, /@media print\s*\{[^}]*\.line-fab \{ display: none; \}|@media print\s*\{[^}]*\.line-fab[^}]*display: none/, 'ไม่แสดงตอนพิมพ์')
  assert.match(css, /:focus-visible/)
  assert.match(css, /\.line-fab:focus-visible\s*\{[^}]*outline:\s*3px/)
  // คอนทราสต์ WCAG: ขาวบน --teal
  const teal = /--teal:\s*(#[0-9A-Fa-f]{6})/.exec(css)[1]
  const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
  assert.ok(1.05 / (lum(teal) + 0.05) >= 4.5, `ขาวบน ${teal}`)
  assert.ok(/prefers-reduced-motion: reduce[\s\S]*animation: none !important/.test(css), 'reduced-motion ปิดแอนิเมชัน (รวมการเข้าของปุ่ม)')
})

// ---------------------------------------------------------------------------------------------
// หลังบ้าน
// ---------------------------------------------------------------------------------------------
const newArticle = (c, csrf) => c.send('/admin/articles/new', { method: 'POST', form: { csrf, title: 'ทดสอบ', slug: 'ui-test', summary: 'สรุป', category: 'general', body_markdown: '## หัวข้อ\n\nเนื้อหา', action: 'draft' } })
const backHrefs = (h) => [...h.matchAll(/<a class="btn btn-secondary admin-back-btn" href="([^"]+)"/g)].map((m) => m[1])

test('แดชบอร์ด: การ์ดใหญ่ (ไอคอน SVG, ชื่อ, คำอธิบาย, ตัวเลข, ปุ่มหลัก 1 ปุ่ม); ไม่มีฟอร์ม POST; เดโมเท่านั้นมีการ์ดรีเซ็ต; กล่องบัญชีแยกจากเมนู', sqliteOpts, async () => {
  const env = ENV()
  const c = await loggedIn(env)
  const dash = await (await c.send('/admin')).text()
  assert.equal([...dash.matchAll(/<li class="card dash-card">/g)].length, 3)
  for (const [href, cta] of [['/admin/content', 'แก้ข้อความ'], ['/admin/articles', 'จัดการบทความ'], ['/admin/images', 'จัดการรูป']]) {
    assert.ok(dash.includes(`<a class="btn btn-primary" href="${href}">${cta}</a>`), href)
  }
  assert.equal([...dash.matchAll(/<span class="dash-icon"><svg [^>]*aria-hidden="true"/g)].length, 3)
  assert.ok(!dash.includes('href="/admin/demo"') && !/<form\b/.test(dash))
  assert.match(dash, /<p class="dash-num"><strong>0<\/strong> ข้อความที่แก้ไขแล้ว<\/p>/)
  assert.match(dash, /<strong>0<\/strong> เผยแพร่แล้ว · ฉบับร่าง 0/)
  assert.match(dash, /<strong>0<\/strong> รูปที่อัปโหลดไว้/)
  const nav = /<nav class="admin-nav"[\s\S]*?<\/nav>/.exec(dash)[0]
  assert.ok(!nav.includes('ออกจากระบบ') && !nav.includes('/admin/logout'))
  assert.ok(dash.indexOf('class="admin-account"') > dash.indexOf('</ul>\n'), 'กล่องบัญชีอยู่ท้ายหน้า')
  assert.ok(dash.includes('<a class="btn btn-quiet btn-sm" href="/admin/logout/confirm">ออกจากระบบ…</a>'))
  const demo = await (await (await loggedIn(ENV({ DEMO_MODE: '1' }))).send('/admin')).text()
  assert.equal([...demo.matchAll(/<li class="card dash-card">/g)].length, 4)
  assert.ok(demo.includes('<a class="btn btn-primary" href="/admin/demo">ไปหน้ารีเซ็ต</a>'))
})

test('หน้ายืนยันออกจากระบบ: ต้องล็อกอิน (ไม่ล็อกอิน -> หน้าล็อกอิน); GET ไม่ออกจากระบบ; โฟกัสเริ่มต้นที่ "กลับ"; ปุ่มยืนยันเป็น POST + CSRF; POST /admin/logout เดิมยังใช้ได้', sqliteOpts, async () => {
  const env = ENV()
  const anon = await client(env).send('/admin/logout/confirm')
  assert.equal(anon.status, 302)
  assert.equal(anon.headers.get('Location'), '/admin/login')
  const c = await loggedIn(env)
  const r = await c.send('/admin/logout/confirm')
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('Cache-Control'), 'no-store')
  const html = await r.text()
  assert.equal(env.DB.count('sessions'), 1, 'เปิดหน้ายืนยันแล้วยังไม่ออกจากระบบ')
  assert.match(html, /<a class="btn btn-primary" href="\/admin" autofocus>/)
  assert.ok(!/<button[^>]*autofocus/.test(html))
  assert.match(html, /<form class="admin-inline-form" method="post" action="\/admin\/logout">\s*<input type="hidden" name="csrf" value="[^"]+">\s*<button class="btn btn-secondary" type="submit">ยืนยันออกจากระบบ<\/button>/)
  assert.ok(!/confirm\(|onclick|<script(?![^>]*src=)/i.test(html), 'ไม่ใช้ confirm() ของเบราว์เซอร์/สคริปต์ inline')
  const out = await c.send('/admin/logout', { method: 'POST', form: { csrf: await dashboardCsrf(c) } })
  assert.equal(out.status, 303)
  assert.equal(env.DB.count('sessions'), 0)
  assert.equal((await c.send('/admin/logout/confirm')).status, 302, 'ออกแล้วเข้าหน้ายืนยันไม่ได้')
})

test('ปุ่มย้อนกลับ: หน้าลึกมีปุ่ม (ลิงก์ GET ไม่ใช่ฟอร์ม) ด้านบนและด้านล่าง ไปปลายทางตรงบริบท', sqliteOpts, async () => {
  const env = ENV({ DEMO_MODE: '1' })
  const c = await loggedIn(env)
  const csrf = await dashboardCsrf(c)
  const created = await newArticle(c, csrf)
  assert.equal(created.status, 303, 'สร้างบทความทดสอบไม่สำเร็จ')
  const aid = /articles\/(\d+)/.exec(created.headers.get('Location'))[1]
  const page = async (p) => (await c.send(p)).text()
  const cases = [
    ['/admin/content', ['/admin']],
    ['/admin/content/site', ['/admin/content', '/admin/content']],
    ['/admin/articles', ['/admin']],
    ['/admin/articles/new', ['/admin/articles', '/admin/articles']],
    [`/admin/articles/${aid}`, ['/admin/articles', '/admin/articles']],
    [`/admin/articles/${aid}/delete`, [`/admin/articles/${aid}`]],
    ['/admin/images', ['/admin']],
    ['/admin/demo', ['/admin', '/admin']],
  ]
  for (const [p, want] of cases) {
    const html = await page(p)
    assert.deepEqual(backHrefs(html), want, p)
    assert.ok(!/<form[^>]*>\s*<a class="btn btn-secondary admin-back-btn"/.test(html.replace(/<div class="btn-group">/g, '')), `${p}: ปุ่มย้อนกลับต้องไม่เป็นปุ่มส่งฟอร์ม`)
  }
  assert.ok((await page('/admin/articles/new')).includes('<span aria-hidden="true">←</span> กลับไปรายการบทความ</a>'))
})

test('ฟอร์มบทความแบ่งการ์ดตามหัวข้อ (เนื้อหา / การแสดงผลและ SEO / รูป / การเผยแพร่) ในฟอร์มเดียว; รายการบทความ/ข้อความแบ่งกลุ่ม', sqliteOpts, async () => {
  const env = ENV()
  const c = await loggedIn(env)
  const csrf = await dashboardCsrf(c)
  await newArticle(c, csrf)
  const form = await (await c.send('/admin/articles/new')).text()
  assert.equal([...form.matchAll(/<form\b/g)].length, 1)
  assert.match(form, /<form class="admin-form" method="post" action="\/admin\/articles\/new">/)
  for (const id of ['blk-content', 'blk-seo', 'blk-images', 'blk-publish']) assert.ok(form.includes(`aria-labelledby="${id}"`) && form.includes(`<h2 id="${id}"`), id)
  assert.equal([...form.matchAll(/name="csrf"/g)].length, 1)
  for (const name of ['title', 'slug', 'category', 'summary', 'body_markdown', 'seo_title', 'seo_description', 'author_name', 'author_role', 'cover_image_id', 'og_image_id', 'published_date']) assert.ok(form.includes(`name="${name}"`), name)
  assert.ok(form.indexOf('blk-publish') > form.indexOf('blk-images') && form.indexOf('blk-images') > form.indexOf('blk-seo') && form.indexOf('blk-seo') > form.indexOf('blk-content'))
  assert.ok(form.indexOf('name="action" value="draft"') > form.indexOf('blk-publish'), 'ปุ่มบันทึก/เผยแพร่อยู่การ์ดสุดท้าย')
  const list = await (await c.send('/admin/articles')).text()
  assert.ok(list.includes('<section class="admin-group" aria-labelledby="g-drafts">') && list.includes('<section class="admin-group" aria-labelledby="g-published">'))
  assert.match(list, /<span class="chip">ฉบับร่าง<\/span>/)
  const content = await (await c.send('/admin/content')).text()
  assert.ok([...content.matchAll(/<section class="admin-group" aria-labelledby="g-/g)].length >= 5)
})

test('หลังบ้าน: ตั้งปุ่ม LINE จากหน้าข้อมูลติดต่อ — มีป้ายไทย/คำอธิบายวิธีใส่ลิงก์; ลิงก์ผิด = 422 ไม่บันทึก; ลิงก์ถูก = บันทึกและหน้าเว็บใช้ทันที; off ซ่อนปุ่ม', sqliteOpts, async () => {
  const env = ENV()
  const c = await loggedIn(env)
  const csrf = await dashboardCsrf(c)
  const form = await (await c.send('/admin/content/contact')).text()
  assert.ok(form.includes('name="s.contact.line.url"') && form.includes('name="s.contact.line.enabled"'))
  assert.ok(form.includes('ลิงก์ปุ่มแชท LINE (ปุ่มลอยมุมขวาล่าง)') && form.includes('https://lin.ee/รหัส') && form.includes('https://line.me/R/ti/p/@ไอดีของคุณ'))
  const bad = await c.send('/admin/content/contact', { method: 'POST', form: { csrf, 's.contact.line.url': 'https://evil.example/line' } })
  assert.equal(bad.status, 422)
  assert.ok((await bad.text()).includes('ลิงก์ไม่ถูกต้อง'))
  assert.equal(env.DB.count('settings'), 0)
  const ok = await c.send('/admin/content/contact', { method: 'POST', form: { csrf, 's.contact.line.url': 'https://lin.ee/abc123' } })
  assert.equal(ok.status, 303)
  assert.deepEqual(env.DB.rows(`SELECT key, value FROM settings`), [{ key: 'contact.line.url', value: 'https://lin.ee/abc123' }])
  assert.ok((await pub('/', env)).text.includes('href="https://lin.ee/abc123"'))
  const off = await c.send('/admin/content/contact', { method: 'POST', form: { csrf, 's.contact.line.enabled': 'OFF' } })
  assert.equal(off.status, 303)
  assert.equal(fabCount((await pub('/', env)).text), 0)
  const wrongSwitch = await c.send('/admin/content/contact', { method: 'POST', form: { csrf, 's.contact.line.enabled': 'maybe' } })
  assert.equal(wrongSwitch.status, 422)
})

test('CSS หลังบ้านแบบการ์ด: กฎใหม่ครบ (การ์ดแดชบอร์ด, กลุ่ม, ฟอร์มแบ่งการ์ด, ปุ่มย้อนกลับ, ปุ่มรอง) และกฎเดิมที่เทสต์อื่นล็อกไว้ยังอยู่; ไม่มี style attribute/url ภายนอก', () => {
  const css = stripComments(readPublic('css/admin.css'))
  for (const re of [/\.dash-grid\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(100%,\s*17rem\)/, /\.dash-icon\s*\{[^}]*width:\s*3\.5rem/, /\.admin-group\s*\{/, /\.group-head\s*\{/, /\.admin-form\s*\{[^}]*display:\s*grid/, /\.btn-quiet\s*\{[^}]*border-color:\s*var\(--line\)/, /\.admin-account\s*\{/, /\.admin-back\s*\{/]) assert.match(css, re, String(re))
  assert.ok(!/(?<![-\w])width:\s*\d+px/.test(css) && !/url\(\s*["']?https?:/.test(css))
})

test('แดชบอร์ด "ข้อความที่แก้ไขแล้ว": นับเฉพาะช่องที่ค่าต่างจากค่าเริ่มต้นจริง (แถวที่ค่าเท่าค่าเริ่มต้น/คีย์นอก whitelist ไม่นับ)', sqliteOpts, async () => {
  const env = ENV()
  const c = await loggedIn(env)
  const ins = env.DB._sqlite.prepare("INSERT INTO settings (lang, key, value) VALUES ('th', ?, ?)")
  ins.run('site.name', DEFAULT_SETTINGS['site.name'])            // เท่าค่าเริ่มต้น = ไม่นับ
  ins.run('home.hero.title', 'หัวข้อที่แก้เอง')                  // ต่าง = นับ
  ins.run('home.hero.cta', 'ปุ่มที่แก้เอง')                      // ต่าง = นับ
  ins.run('not.a.key', 'x')                                      // นอก whitelist = ไม่นับ
  const dash = await (await c.send('/admin')).text()
  assert.match(dash, /<p class="dash-num"><strong>2<\/strong> ข้อความที่แก้ไขแล้ว<\/p>/)
})
