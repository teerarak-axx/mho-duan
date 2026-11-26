// หน้าที่ Worker เรนเดอร์ (ขั้น 4): โครง HTML, a11y พื้นฐาน, โลโก้ C2, favicon, og:image, ไม่มี inline style/script, id ไม่ซ้ำ, ลิงก์ไฟล์สถิตย์มีจริง
import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker from '../src/index.mjs'
import { createD1, HAS_SQLITE } from './helpers/d1.mjs'
import { _resetSeedCheckForTests } from '../src/db.mjs'
import { siteOrigin } from '../src/layout.mjs'
import { DEFAULT_SETTINGS } from '../src/seed.mjs'
import { HERO_1_SVG } from '../src/generated.mjs'
import { attr, hasAttr, publicExists, scriptProblems, tags, withoutSvg } from './helpers/page.mjs'

const sqliteOpts = { skip: HAS_SQLITE ? false : 'ไม่มี node:sqlite' }
const BASE = 'https://demo.example.test'
const get = (path, env, init) => worker.fetch(new Request(BASE + path, init), env)
const home = async (extra = {}) => {
  _resetSeedCheckForTests()
  const res = await get('/', { DB: createD1(), DEMO_MODE: '1', ...extra })
  assert.equal(res.status, 200)
  return res.text()
}

function assertPageBasics(html, label) {
  assert.ok(html.startsWith('<!doctype html>'), `${label}: ต้องมี doctype`)
  assert.match(html, /<html lang="th">/, `${label}: <html lang="th">`)
  assert.match(html, /<meta charset="utf-8">/, label)
  const viewport = tags(html, 'meta').find((t) => attr(t, 'name') === 'viewport')
  assert.equal(attr(viewport, 'content'), 'width=device-width, initial-scale=1', `${label}: viewport มาตรฐาน`)
  assert.ok(!/user-scalable|maximum-scale|minimum-scale/i.test(viewport), `${label}: ห้ามล็อกการซูม`)
  assert.equal([...html.matchAll(/<h1[\s>]/g)].length, 1, `${label}: ต้องมี h1 เดียว`)
  assert.equal([...html.matchAll(/<main[\s>]/g)].length, 1, label)
  // skip link ชี้ไปที่ #main ที่มีจริง และเป็นลิงก์ตัวแรกในหน้า
  assert.match(html, /<body>\s*<a class="skip-link" href="#main">[^<]+<\/a>/, `${label}: skip link ต้องเป็นองค์ประกอบแรกใน body`)
  assert.match(html, /<main id="main" tabindex="-1">/, label)
  // รูปทุกใบ (นอก SVG inline) ต้องมี alt (ว่างได้ถ้าตกแต่ง) + width/height กัน layout shift
  const imgs = tags(withoutSvg(html), 'img')
  assert.ok(imgs.length >= 2, `${label}: ต้องมีรูป`)
  for (const img of imgs) {
    assert.ok(hasAttr(img, 'alt'), `${label}: img ไม่มี alt: ${img}`)
    assert.match(attr(img, 'width') ?? '', /^\d+$/, `${label}: img ไม่มี width: ${img}`)
    assert.match(attr(img, 'height') ?? '', /^\d+$/, `${label}: img ไม่มี height: ${img}`)
  }
  // ทุก <nav> มี aria-label (แยกแยะเมนูหลัก/ท้ายเว็บ)
  const navs = tags(html, 'nav')
  assert.ok(navs.length >= 2, label)
  for (const n of navs) assert.ok(attr(n, 'aria-label'), `${label}: nav ไม่มี aria-label: ${n}`)
  assert.match(html, /<nav class="nav" aria-label="เมนูหลัก">/, label)
  for (const text of ['หน้าแรก', 'เกี่ยวกับเรา', 'บริการ', 'บทความ', 'ปรึกษาแพทย์']) assert.ok(html.includes(`>${text}</a>`), `${label}: เมนูไม่มี ${text}`)
  for (const href of ['/', '/about', '/services', '/articles']) assert.ok(html.includes(`class="nav-link" href="${href}"`), `${label}: เมนูไม่ลิงก์ ${href}`)
  // ฉุกเฉิน 1669 ท้ายเว็บ + ป้ายเว็บตัวอย่างบนสุด
  assert.ok(html.includes('ฉุกเฉินโทร 1669'), label)
  assert.ok(html.includes('href="tel:1669"'), `${label}: ลิงก์ tel:1669`)
  assert.match(html, /<div class="topbar"><p>เว็บตัวอย่าง · ไม่ใช่บริการทางการแพทย์จริง<\/p><\/div>/, `${label}: ป้ายเว็บตัวอย่าง`)
  assert.ok(html.indexOf('class="topbar"') < html.indexOf('<header'), `${label}: ป้ายอยู่เหนือ header`)
  assert.ok(html.indexOf('<footer') > html.indexOf('</main>'), label)
  // ไม่มี inline style/script/handler
  assert.ok(!/<style\b/i.test(html) && !/\sstyle\s*=/i.test(html), `${label}: มี style`)
  assert.ok(!/\son[a-z]+\s*=/i.test(html) && !/javascript:/i.test(html), `${label}: มี handler/javascript:`)
  assert.deepEqual(scriptProblems(html), [], `${label}: script ต้องเป็นไฟล์ภายนอกหรือ ld+json เท่านั้น`)
  assert.ok(!/<link[^>]+rel="stylesheet"[^>]+href="https?:/i.test(html), `${label}: stylesheet ภายนอก`)
  assert.ok(!/(src|href)="https?:\/\/[^"]*(fonts\.googleapis|fonts\.gstatic|cdn)/i.test(html), `${label}: ทรัพยากรภายนอก`)
  // โลโก้ C2 เท่านั้น: ทุก URL ใต้ /brand/ ต้องเป็นไฟล์ -c2
  const brand = [...html.matchAll(/\/brand\/([A-Za-z0-9._-]+)/g)].map((m) => m[1])
  assert.ok(brand.length >= 8, label)
  for (const f of brand) assert.match(f, /-c2[-.]/, `${label}: ไฟล์แบรนด์ที่ไม่ใช่ C2: ${f}`)
  assert.ok(!/logo-c\.|logo-a|logo-b|favicon-c\.|favicon-c-|mascot|cloud/i.test(withoutSvg(html)), `${label}: มีการอ้างโลโก้ A/B/C เดิม`)
  // id ไม่ซ้ำทั้งหน้า (รวม SVG inline)
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i)
  assert.deepEqual(dup, [], `${label}: id ซ้ำ`)
  // ไฟล์สถิตย์ที่ลิงก์ไปต้องมีจริงใน public/ (ลิงก์หน้า/จุดยึด/tel ข้าม)
  const pageRoutes = new Set(['/', '/about', '/services', '/articles'])
  for (const m of withoutSvg(html).matchAll(/\s(?:href|src)="(\/[^"#?]*)(?:\?[^"]*)?"/g)) {
    const p = m[1]
    if (pageRoutes.has(p) || p.startsWith('/articles/') || /^\/img\/[0-9a-f-]{36}$/.test(p)) continue
    assert.ok(publicExists(p.slice(1)), `${label}: ไฟล์ ${p} ไม่อยู่ใน public/`)
  }
}

test('หน้าแรก: โครง HTML/มาตรฐาน — lang, viewport, h1, skip link, รูปมี alt+ขนาด, nav aria-label, ป้ายเว็บตัวอย่าง, 1669, ไม่มี inline style/script, โลโก้ C2, id ไม่ซ้ำ, ไฟล์ที่ลิงก์มีจริง', sqliteOpts, async () => {
  assertPageBasics(await home(), '/')
})

test('หน้า 404 ใช้เลย์เอาต์เดียวกัน (ไม่พึ่ง DB) และผ่านมาตรฐานเดียวกัน', async () => {
  const res = await get('/no-such-page', { DB: { prepare() { throw new Error('ต้องไม่แตะ DB') } } })
  assert.equal(res.status, 404)
  const html = await res.text()
  assertPageBasics(html, '404')
  assert.ok(html.includes('ไม่พบหน้านี้'))
})

test('head: title/description/og, favicon ครบชุด C2 (svg สว่าง+มืดผ่าน media, png 16/32, apple-touch 180), preload ฟอนต์ 3 น้ำหนัก (400/600/700), css/js มี ?v=', sqliteOpts, async () => {
  const html = await home()
  const links = tags(html, 'link')
  const find = (pred) => links.find(pred)
  assert.ok(find((l) => attr(l, 'rel') === 'icon' && attr(l, 'type') === 'image/svg+xml' && attr(l, 'href') === '/brand/favicon-c2.svg' && !attr(l, 'media')))
  assert.ok(find((l) => attr(l, 'rel') === 'icon' && attr(l, 'href') === '/brand/favicon-c2-dark.svg' && attr(l, 'media') === '(prefers-color-scheme: dark)'))
  assert.ok(find((l) => attr(l, 'rel') === 'icon' && attr(l, 'sizes') === '32x32' && attr(l, 'href') === '/brand/favicon-c2-32.png'))
  assert.ok(find((l) => attr(l, 'rel') === 'icon' && attr(l, 'sizes') === '16x16' && attr(l, 'href') === '/brand/favicon-c2-16.png'))
  assert.ok(find((l) => attr(l, 'rel') === 'icon' && attr(l, 'href') === '/brand/favicon-c2-dark-32.png' && attr(l, 'media') === '(prefers-color-scheme: dark)'))
  assert.ok(find((l) => attr(l, 'rel') === 'apple-touch-icon' && attr(l, 'sizes') === '180x180' && attr(l, 'href') === '/brand/apple-touch-c2-180.png'))
  // preload ฟอนต์: same-origin + crossorigin (ฟอนต์ต้องใช้ CORS mode ไม่งั้นโหลดซ้ำ) และไฟล์มีจริง — CSP font-src 'self' ไม่ผิด
  const preloads = links.filter((l) => attr(l, 'rel') === 'preload')
  assert.deepEqual(preloads.map((l) => attr(l, 'href')), ['/fonts/mho-thai-sans-400.v1.woff2', '/fonts/mho-thai-sans-600.v1.woff2', '/fonts/mho-thai-sans-700.v1.woff2'])
  for (const l of preloads) {
    assert.equal(attr(l, 'as'), 'font')
    assert.equal(attr(l, 'type'), 'font/woff2')
    assert.ok(hasAttr(l, 'crossorigin'))
    assert.ok(publicExists(attr(l, 'href').slice(1)))
  }
  assert.match(html, /<link rel="stylesheet" href="\/css\/site\.css\?v=[0-9a-f]{10}">/)
  assert.match(html, /<script src="\/js\/boot\.js\?v=[0-9a-f]{10}"><\/script>/)
  assert.match(html, /<script src="\/js\/app\.js\?v=[0-9a-f]{10}" defer><\/script>/)
  assert.match(html, /<meta name="color-scheme" content="light">/)
  const desc = attr(tags(html, 'meta').find((t) => attr(t, 'name') === 'description'), 'content')
  assert.equal(desc, DEFAULT_SETTINGS['seo.home.description'])
  assert.match(html, /<title>หมอด่วน — ปรึกษาแพทย์ออนไลน์ สะดวก เข้าใจง่าย \(เว็บตัวอย่าง\)<\/title>/)
  assert.ok(html.includes(`<title>${DEFAULT_SETTINGS['seo.home.title']}</title>`))
})

test('og:image ใช้ SITE_URL เท่านั้น (ไม่ใช้ Host/request.url); ไม่ตั้งหรือรูปแบบผิด = ไม่ใส่ og:image', sqliteOpts, async () => {
  const none = await home()
  assert.ok(!none.includes('og:image'), 'ไม่ตั้ง SITE_URL ต้องไม่มี og:image')
  assert.ok(!none.includes('demo.example.test'), 'ห้ามนำ Host ของคำขอมาใส่ในหน้า')
  const ok = await home({ SITE_URL: 'https://mhoduan.example' })
  assert.match(ok, /<meta property="og:image" content="https:\/\/mhoduan\.example\/brand\/og-image-c2\.png">/)
  assert.match(ok, /<meta property="og:image:width" content="1200">/)
  assert.match(ok, /<meta property="og:image:height" content="630">/)
  assert.ok(!ok.includes('demo.example.test'))
  assert.match(await home({ SITE_URL: 'https://mhoduan.example/some/path?x=1' }), /content="https:\/\/mhoduan\.example\/brand\/og-image-c2\.png"/, 'ใช้เฉพาะ origin')
  for (const bad of ['javascript:alert(1)', 'ftp://x.example', 'not a url', 'https://user:pw@evil.example', '//evil.example', '"><script>', '']) {
    assert.equal(siteOrigin({ SITE_URL: bad }), null, bad)
    assert.ok(!(await home({ SITE_URL: bad })).includes('og:image'), bad)
  }
  assert.equal(siteOrigin({}), null)
  assert.equal(siteOrigin({ SITE_URL: 'http://localhost:8787' }), 'http://localhost:8787')
})

test('ข้อความทุกส่วนมาจาก settings (แก้ได้) และถูก escape — ข้อความสคริปต์/แอตทริบิวต์ไม่หลุดเป็น HTML', sqliteOpts, async () => {
  _resetSeedCheckForTests()
  const db = createD1()
  const evil = `"><script>alert(1)</script><img src=x onerror=alert(2)>`
  const set = (k, v) => db.prepare(`INSERT INTO settings (lang, key, value) VALUES ('th', ?, ?)`).bind(k, v).run()
  await set('banner.text', 'แถบทดสอบ ' + evil)
  await set('footer.emergency', 'ฉุกเฉินโทร 1669 ' + evil)
  await set('home.hero.title', evil)
  await set('home.features.1.title', evil)
  await set('site.name', evil)
  const html = await (await get('/', { DB: db })).text()
  assert.ok(html.includes('แถบทดสอบ'))
  assert.ok(!html.includes('<script>alert'), 'ต้อง escape')
  assert.ok(!/<img src=x/i.test(html))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  // ก้อน JSON-LD เป็นข้อมูลล้วน (ชื่อเว็บที่มี onerror= อยู่ในสตริง JSON ได้) — ต้อง parse ได้และไม่มี < > ดิบ (ตรวจโดย scriptProblems) แล้วค่อยตรวจแอตทริบิวต์ส่วนที่เหลือ
  assert.deepEqual(scriptProblems(html), [])
  const noLd = html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
  assert.ok(!/\sonerror\s*=/i.test(noLd.replace(/&quot;|&#39;|&lt;[^&]*&gt;/g, '')), 'ไม่มีแอตทริบิวต์ที่เกิดจากข้อความผู้ใช้')
})

test('Hero: ฝัง SVG inline "ครั้งเดียว" (ไม่มี <img> ของ hero) ไม่มี style/script/ลิงก์ในภาพ id ขึ้นต้น h1 และไม่ซ้ำกับส่วนอื่นของหน้า', sqliteOpts, async () => {
  const html = await home()
  const svgs = [...html.matchAll(/<svg\b/g)]
  assert.equal(svgs.length, 1, 'ต้องมี <svg> inline เพียงชิ้นเดียวทั้งหน้า (hero)')
  assert.equal([...html.matchAll(/class="hero-art"/g)].length, 1)
  assert.ok(html.includes(HERO_1_SVG), 'SVG ที่ฝังต้องตรงกับ src/generated.mjs ทุกไบต์')
  assert.match(HERO_1_SVG, /^<svg[^>]* class="hero-art" role="img" aria-label="[^"]+" focusable="false">/)
  assert.ok(!/<title>/.test(HERO_1_SVG), 'ใช้ aria-label แทน <title> (ไม่ให้ขึ้นทูลทิปทั้งภาพ)')
  const inner = HERO_1_SVG
  assert.ok(!/<(style|script|image|foreignObject|use|a)\b|\son[a-z]+\s*=|\sstyle\s*=|href\s*=|javascript:/i.test(inner))
  const ids = [...inner.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  assert.ok(ids.length > 40)
  for (const id of ids) assert.match(id, /^h1[a-z0-9-]*$/, id)
  // id ของ hero ที่ CSS/JS อ้างถึงต้องมีจริงและมี data-parallax ตามตาราง (slow: bg-blob, rings / fast: heart, mascot)
  for (const id of ['h1-bubble-1', 'h1-bubble-7', 'h1-sparkle-1', 'h1-heart', 'h1-mascot-inner', 'h1-phone', 'h1-msg-1', 'h1-typing-dot-3']) assert.ok(ids.includes(id), `ขาด #${id}`)
  for (const id of ['h1-bg-blob', 'h1-rings']) assert.match(inner, new RegExp(`id="${id}" data-parallax="slow"`))
  for (const id of ['h1-heart', 'h1-mascot']) assert.match(inner, new RegExp(`id="${id}" data-parallax="fast"`))
  // id ของส่วนอื่นของหน้าไม่ชนกับ id ใน SVG
  const outside = [...withoutSvg(html).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(outside.filter((id) => ids.includes(id)), [])
  // กล่องของ hero กำหนดขนาด (aspect-ratio) ใน CSS กัน layout shift
  const css = (await import('./helpers/page.mjs')).readPublic('css/site.css')
  assert.match(css, /\.hero-art-wrap\s*\{[^}]*aspect-ratio:\s*640\s*\/\s*600/)
})

test('หน้าแรก: ไอคอน 6 ชิ้นเป็น <img> จาก /icons/ (ไม่ inline), พาดหัว/ปุ่มของ hero มาจาก settings', sqliteOpts, async () => {
  const html = await home()
  const icons = [...html.matchAll(/<img class="card-icon" src="\/icons\/(icon-\d-[a-z]+)\.svg"/g)].map((m) => m[1])
  assert.deepEqual(icons.sort(), ['icon-1-schedule', 'icon-2-chat', 'icon-3-search', 'icon-4-channel', 'icon-5-records', 'icon-6-coverage'])
  assert.match(html, /<h1 id="hero-title" class="hero-title enter-soft">ปรึกษาแพทย์ออนไลน์ <span class="mark">สะดวก เข้าใจง่าย<\/span><\/h1>/)
  assert.ok(!html.includes('hero-badge'), 'ป้าย "เว็บตัวอย่าง" ซ้ำใน hero ถูกตัดแล้ว (เหลือแถบบนสุด)')
  const heroBtns = html.slice(html.indexOf('<section class="hero"'), html.indexOf('</section>'))
  assert.equal([...heroBtns.matchAll(/class="btn btn-(primary|secondary)"/g)].length, 2, 'ปุ่ม 2 ปุ่มใน hero')
  // ส่วนที่ซ่อนก่อนเลื่อนเข้า (reveal) ทั้งหมดมีคลาสหน่วง d1–d3 และไม่มี style=
  assert.ok([...html.matchAll(/class="[^"]*\breveal\b[^"]*"/g)].length >= 8)
  // hero ไม่ใช้ reveal (แสดงทันทีด้วย .enter — ไม่รอ JS เพื่อ LCP)
  const heroHtml = html.slice(html.indexOf('<section class="hero"'), html.indexOf('</section>'))
  assert.ok(!/\breveal\b/.test(heroHtml))
  // เนื้อหาไม่ถูกซ่อนด้วย HTML: ไม่มี hidden / aria-hidden บนเนื้อหาจริง (aria-hidden มีได้เฉพาะหน้าตาปุ่มเมนู)
  assert.ok(!/\shidden[\s>=]/.test(html))
  // aria-hidden มีได้เฉพาะของตกแต่ง: หน้าตาปุ่มเมนู, เลขลำดับขั้นตอน (<ol> บอกลำดับอยู่แล้ว), ฟอง/ลวดลายพื้นหลัง
  for (const t of tags(withoutSvg(html), 'span').filter((x) => hasAttr(x, 'aria-hidden'))) assert.match(attr(t, 'class'), /^(nav-btn-face|step-num|deco |line-fab-icon)/, `aria-hidden บนของที่ไม่ใช่ของตกแต่ง: ${t}`)
  assert.ok(!/aria-hidden/.test(html.replace(/<span[^>]*aria-hidden="true"[^>]*>/g, '')), 'aria-hidden นอก <span> ตกแต่ง')
})

test('เมนูมือถือใช้ได้โดยไม่พึ่ง JS: checkbox โฟกัสด้วยคีย์บอร์ดได้ + aria-controls/aria-label, รายการเมนูเป็นพี่น้องกับ checkbox (CSS :checked ~)', sqliteOpts, async () => {
  const html = await home()
  assert.match(html, /<input type="checkbox" id="nav-toggle" class="nav-toggle" aria-controls="nav-list" aria-label="เปิดหรือปิดเมนู">/)
  assert.match(html, /<ul id="nav-list" class="nav-list">/)
  assert.ok(!/<input[^>]*(hidden|display)/.test(html) && !/<input[^>]*tabindex="-1"/.test(html), 'checkbox ต้องโฟกัสได้')
  const css = (await import('./helpers/page.mjs')).readPublic('css/site.css')
  assert.match(css, /\.nav-toggle:checked ~ \.nav-list\s*\{\s*display:\s*block/)
  assert.match(css, /\.nav-toggle:focus-visible ~ \.nav-btn-face/)
  assert.ok(!/\.nav-toggle\s*\{[^}]*display:\s*none/.test(css.replace(/@media[^{]*\{[\s\S]*?\}\s*\}/g, '')), 'บนมือถือ checkbox ต้องไม่ display:none (จะโฟกัสไม่ได้)')
  // บนจอใหญ่รายการเมนูแสดงเสมอโดยไม่ขึ้นกับ checkbox
  assert.match(css, /@media \(min-width: 56rem\)\s*\{[\s\S]*?\.nav-list\s*\{\s*display:\s*flex/)
})

test('aria-current="page" บนลิงก์เมนูของหน้าปัจจุบัน (หน้าแรก)', sqliteOpts, async () => {
  const html = await home()
  assert.ok(html.includes('<a class="nav-link" href="/" aria-current="page">หน้าแรก</a>'))
  assert.equal([...html.matchAll(/aria-current="page"/g)].length, 1)
})

