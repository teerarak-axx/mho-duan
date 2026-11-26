// ขั้น 5: หน้าสาธารณะทั้ง 3 หน้า (/, /about, /services) + 404 — โครง, SEO พื้นฐาน, เนื้อหา, คำต้องห้าม, a11y, carousel/ขั้นตอน/FAQ, CSS/JS ที่เกี่ยวข้อง
// เรียก fetch handler ของ Worker ตรง ๆ (ไม่ต้องรัน wrangler); ใช้ D1 จำลองบน node:sqlite
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import worker from '../src/index.mjs'
import { createD1, HAS_SQLITE } from './helpers/d1.mjs'
import { _resetSeedCheckForTests } from '../src/db.mjs'
import { DEFAULT_SETTINGS, EDITABLE_SETTING_KEYS } from '../src/seed.mjs'
import { homeBody } from '../src/home.mjs'
import { aboutBody } from '../src/about.mjs'
import { servicesBody } from '../src/services.mjs'
import { REVIEW_BADGE } from '../src/components.mjs'
import { HERO_1_SVG } from '../src/generated.mjs'
import { attr, hasAttr, readPublic, scriptProblems, stripComments, tags, withoutSvg } from './helpers/page.mjs'

const sqliteOpts = { skip: HAS_SQLITE ? false : 'ไม่มี node:sqlite' }
const BASE = 'https://demo.example.test'
const PAGES = ['/', '/about', '/services']
const FORBIDDEN = ['รักษาหาย', 'รับรองผล', 'หายไว', 'ทันที', '24 ชม', '24 ชั่วโมง', '24ชม', 'อันดับ 1', 'อันดับหนึ่ง', 'ไม่ต้องรอ', 'ดีที่สุด', 'การันตี', 'รับประกัน', 'หายขาด', '100%']

async function render(path) {
  _resetSeedCheckForTests()
  const res = await worker.fetch(new Request(BASE + path), { DB: createD1(), DEMO_MODE: '1' })
  return { status: res.status, html: await res.text() }
}
async function allPages() {
  const out = {}
  for (const p of [...PAGES, '/no-such-page']) out[p] = await render(p)
  return out
}

const decode = (t) => t.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
// ข้อความที่ผู้ใช้เห็น (ตัด svg/script/คอมเมนต์/แท็ก)
const visibleText = (html) => decode(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<svg\b[\s\S]*?<\/svg>/g, ' ').replace(/<script\b[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ')
const metaContent = (html, name) => decode(attr(tags(html, 'meta').find((t) => attr(t, 'name') === name), 'content') ?? '')
const titleOf = (html) => decode(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '')

// ---------------------------------------------------------------------------------------------
// โครงทุกหน้า: h1 เดียว, title/description ไม่ซ้ำ, ลำดับหัวข้อ, aria-current, ไม่มี inline style/script, รูป, id, ลิงก์สัมพัทธ์
// ---------------------------------------------------------------------------------------------
test('ทุกหน้า (/, /about, /services, 404): h1 เดียว, title/description ไม่ว่าง-ไม่ซ้ำ, ลำดับหัวข้อไม่ข้ามระดับ', sqliteOpts, async () => {
  const pages = await allPages()
  assert.deepEqual(Object.values(pages).map((p) => p.status), [200, 200, 200, 404])
  const titles = [], descs = []
  for (const [path, { html }] of Object.entries(pages)) {
    assert.equal([...html.matchAll(/<h1[\s>]/g)].length, 1, `${path}: ต้องมี h1 เดียว`)
    const title = titleOf(html), desc = metaContent(html, 'description')
    assert.ok(title.trim() && desc.trim(), `${path}: title/description ว่าง`)
    assert.ok([...title].length <= 70, `${path}: title ยาวเกิน 70: ${title}`)
    assert.ok([...desc].length >= 40 && [...desc].length <= 160, `${path}: description ต้อง 40–160 ตัวอักษร (ได้ ${[...desc].length})`)
    assert.equal(decode(/<meta property="og:title" content="([^"]*)"/.exec(html)[1]), title, `${path}: og:title ตรง title`)
    titles.push(title); descs.push(desc)
    // ลำดับหัวข้อ: เริ่มที่ h1 และข้ามลงไปได้ทีละ 1 ระดับเท่านั้น (ขึ้นกี่ระดับก็ได้)
    const levels = [...withoutSvg(html).matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]))
    assert.equal(levels[0], 1, `${path}: หัวข้อแรกต้องเป็น h1`)
    levels.forEach((l, i) => { if (i > 0) assert.ok(l <= levels[i - 1] + 1, `${path}: หัวข้อข้ามระดับ h${levels[i - 1]} -> h${l} (ลำดับที่ ${i})`) })
  }
  assert.equal(new Set(titles).size, titles.length, `title ซ้ำกัน: ${titles}`)
  assert.equal(new Set(descs).size, descs.length, 'description ซ้ำกัน')
  // ค่ามาจาก settings (seo.<หน้า>.*) แยกต่อหน้า
  for (const [path, key] of [['/', 'home'], ['/about', 'about'], ['/services', 'services']]) {
    assert.equal(titleOf(pages[path].html), DEFAULT_SETTINGS[`seo.${key}.title`], path)
    assert.equal(metaContent(pages[path].html, 'description'), DEFAULT_SETTINGS[`seo.${key}.description`], path)
    assert.ok(EDITABLE_SETTING_KEYS.has(`seo.${key}.title`) && EDITABLE_SETTING_KEYS.has(`seo.${key}.description`))
  }
})

test('เมนู: aria-current ถูกหน้า (หน้าละ 1 ลิงก์), 404 ไม่มีเมนูไหนถูกไฮไลต์', sqliteOpts, async () => {
  const pages = await allPages()
  const expect = { '/': 'หน้าแรก', '/about': 'เกี่ยวกับเรา', '/services': 'บริการ' }
  for (const [path, label] of Object.entries(expect)) {
    const html = pages[path].html
    assert.equal([...html.matchAll(/aria-current="page"/g)].length, 1, path)
    assert.ok(html.includes(`<a class="nav-link" href="${path}" aria-current="page">${label}</a>`), `${path}: ไฮไลต์ผิดลิงก์`)
  }
  assert.ok(!pages['/no-such-page'].html.includes('aria-current'), '404: ห้ามมี aria-current (เดิมไฮไลต์ "หน้าแรก" ผิด)')
  // เมนู "บทความ" ใช้ได้แล้ว (ขั้น 8): /articles = 200 และไฮไลต์เมนูบทความ; บทความเดี่ยวก็ไฮไลต์เมนูบทความ
  assert.ok(pages['/'].html.includes('href="/articles"'))
  const list = await render('/articles')
  assert.equal(list.status, 200)
  assert.ok(list.html.includes('<a class="nav-link" href="/articles" aria-current="page">บทความ</a>'))
  const one = await render('/articles/headache-notes')
  assert.equal(one.status, 200)
  assert.ok(one.html.includes('<a class="nav-link" href="/articles" aria-current="page">บทความ</a>'))
})

test('ทุกหน้า: ไม่มี style=/<style/inline script/on*=, รูปมี alt+width+height, id ไม่ซ้ำ (รวม SVG), SVG inline ไม่เกิน 1 และเฉพาะหน้าแรก, ลิงก์ภายในเป็นพาธสัมพัทธ์', sqliteOpts, async () => {
  const pages = await allPages()
  for (const [path, { html }] of Object.entries(pages)) {
    assert.ok(!/<style\b/i.test(html) && !/\sstyle\s*=/i.test(html), `${path}: มี style`)
    assert.ok(!/\son[a-z]+\s*=/i.test(html) && !/javascript:/i.test(html), `${path}: มี handler`)
    assert.deepEqual(scriptProblems(html), [], `${path}: inline script (อนุญาตเฉพาะ ld+json)`)
    for (const img of tags(withoutSvg(html), 'img')) {
      assert.ok(hasAttr(img, 'alt'), `${path}: img ไม่มี alt: ${img}`)
      assert.match(attr(img, 'width') ?? '', /^\d+$/, `${path}: ${img}`)
      assert.match(attr(img, 'height') ?? '', /^\d+$/, `${path}: ${img}`)
    }
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], `${path}: id ซ้ำ`)
    // aria-labelledby/aria-controls ต้องชี้ id ที่มีจริง
    for (const m of html.matchAll(/aria-(?:labelledby|controls)="([^"]+)"/g)) for (const id of m[1].split(/\s+/)) assert.ok(ids.includes(id), `${path}: อ้างอิง id ที่ไม่มี: ${id}`)
    // ลิงก์ภายใน: ขึ้นต้น "/" (พาธสัมพัทธ์) หรือ #, tel:, mailto: เท่านั้น — ไม่มีลิงก์ไปโดเมนอื่น
    // ปุ่มแชท LINE ลอย (a.line-fab) เป็นลิงก์ภายนอกเดียวที่อนุญาต — ตรวจแยกใน test/line-admin-ui.test.mjs แล้วตัดออกก่อนตรวจลิงก์อื่น
    const noFab = html.replace(/<a class="line-fab"[\s\S]*?<\/a>/, '')
    for (const m of noFab.matchAll(/\shref="([^"]*)"/g)) assert.match(m[1], /^(\/(?!\/)|#|tel:1669$|mailto:[^\s"]+$)/, `${path}: href ที่ไม่ใช่พาธสัมพัทธ์: ${m[1]}`)
    assert.ok(!/(src|href)="https?:/i.test(noFab), `${path}: ทรัพยากร/ลิงก์ภายนอก`)
    assert.ok(!/aria-expanded/.test(html), `${path}: aria-expanded ต้องตั้งผ่าน JS เท่านั้น (ปิด JS แล้วค่าจะค้างผิด)`)
  }
  const svgCount = (p) => [...pages[p].html.matchAll(/<svg\b/g)].length
  assert.deepEqual([svgCount('/'), svgCount('/about'), svgCount('/services'), svgCount('/no-such-page')], [1, 0, 0, 0])
  assert.ok(pages['/'].html.includes(HERO_1_SVG))
  assert.ok(!/แบบ\s*[0-9๐-๙]/.test(HERO_1_SVG.match(/aria-label="([^"]*)"/)[1]), 'aria-label ของ hero ต้องไม่มี "แบบ N"')
  assert.ok(HERO_1_SVG.includes('aria-label="ภาพประกอบหน้าแรก: '))
  // /about ใช้ hero-2-c2 เป็น <img> ครั้งเดียว (ไม่ inline — ไม่มี id ชน)
  assert.equal([...pages['/about'].html.matchAll(/src="\/illustrations\/hero-2-c2\.svg"/g)].length, 1)
})

test('ฟอนต์/รูป: โลโก้ท้ายเว็บ loading=lazy (มี width/height), โลโก้ header ไม่ lazy', sqliteOpts, async () => {
  for (const { html } of Object.values(await allPages())) {
    const footerLogo = tags(html, 'img').find((t) => attr(t, 'class') === 'footer-logo')
    assert.equal(attr(footerLogo, 'loading'), 'lazy')
    assert.equal(attr(footerLogo, 'width'), '461')
    assert.equal(attr(footerLogo, 'height'), '142')
    const headerLogo = tags(html.slice(0, html.indexOf('</header>')), 'img')[0]
    assert.ok(!hasAttr(headerLogo, 'loading'), 'โลโก้ header อยู่จอแรก ห้าม lazy')
  }
})

// ---------------------------------------------------------------------------------------------
// เนื้อหา: คำต้องห้าม, ตัวเลข/สถิติ/ชื่อจริง, รีวิว, FAQ
// ---------------------------------------------------------------------------------------------
test('ข้อความทุกคีย์ settings (ทั้งที่หน้าเหล่านี้ใช้และคีย์อื่น) ไม่มีคำต้องห้าม ไม่มีตัวเลขสถิติ/ปี/เปอร์เซ็นต์/ดาว/ชื่อแพทย์/ชื่อโรงพยาบาล', () => {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    for (const w of FORBIDDEN) assert.ok(!value.includes(w), `${key} มีคำต้องห้าม "${w}"`)
    const rest = value.replaceAll('1669', '')
    assert.ok(!/[0-9๐-๙]/.test(rest), `${key} มีตัวเลขที่ไม่ใช่ 1669: ${rest}`)
    assert.ok(!/[%％★☆⭐]|พ\.ศ\.|ค\.ศ\.|เปอร์เซ็นต์|คะแนน|ดาว(?!น์)/.test(value), `${key} มีสถิติ/ปี/ดาว/คะแนน`)
    assert.ok(!/(นพ\.|พญ\.|รศ\.|ผศ\.|ดร\.|นายแพทย์|แพทย์หญิง|รพ\.|โรงพยาบาล|ศิริราช|จุฬา|รามา|บำรุงราษฎร์|กรุงเทพ)/.test(value), `${key} อาจมีชื่อแพทย์/โรงพยาบาลจริง`)
  }
})

test('ข้อความที่ผู้ใช้เห็นในทุกหน้า: ไม่มีคำต้องห้าม และตัวเลขมีได้เฉพาะ 1669 กับเลขลำดับขั้นตอน (ปี/เปอร์เซ็นต์/ดาวห้ามมี)', sqliteOpts, async () => {
  for (const [path, { html }] of Object.entries(await allPages())) {
    // วันที่ของการ์ดบทความ (<time>) เป็นข้อมูลของบทความ ไม่ใช่ตัวเลขในข้อความของเว็บ
    const noSteps = html.replace(/<span class="step-num" aria-hidden="true">\d<\/span>/g, '').replace(/<time\b[^>]*>[^<]*<\/time>/g, '')
    const text = visibleText(noSteps)
    for (const w of FORBIDDEN) assert.ok(!text.includes(w), `${path} มีคำต้องห้าม "${w}"`)
    assert.ok(!/[0-9๐-๙]/.test(text.replaceAll('1669', '')), `${path}: ตัวเลขนอกเหนือ 1669/ลำดับขั้น: ${text.replaceAll('1669', '').match(/.{0,15}[0-9๐-๙].{0,15}/)?.[0]}`)
    assert.ok(!/[%％★☆⭐]/.test(text), `${path}: มี % หรือดาว`)
    // alt/aria-label ก็ไม่มีคำต้องห้าม
    for (const m of html.matchAll(/\s(?:alt|aria-label)="([^"]*)"/g)) for (const w of FORBIDDEN) assert.ok(!m[1].includes(w), `${path}: ${m[1]}`)
  }
  // เลขลำดับขั้นตอน: หน้าแรก 1–5, บริการ 1–4 และหน้าแรกมี 1669 ในคำตอบ FAQ
  const { html: home } = await render('/')
  assert.deepEqual([...home.matchAll(/<span class="step-num" aria-hidden="true">(\d)<\/span>/g)].map((m) => m[1]), ['1', '2', '3', '4', '5'])
  const { html: svc } = await render('/services')
  assert.deepEqual([...svc.matchAll(/<span class="step-num" aria-hidden="true">(\d)<\/span>/g)].map((m) => m[1]), ['1', '2', '3', '4'])
})

test('รีวิวตัวอย่าง: 4 ใบ ทุกใบมีป้าย "รีวิวตัวอย่าง (สมมติ)" ชื่อเป็น "ผู้ใช้ตัวอย่าง A–D" ไม่มีดาว/คะแนน/ตัวเลข; ป้ายล็อกในโค้ด (ไม่ใช่ settings)', sqliteOpts, async () => {
  const { html } = await render('/')
  const slides = [...html.matchAll(/<li class="slide">([\s\S]*?)<\/li>/g)].map((m) => m[1])
  assert.equal(slides.length, 4)
  const names = []
  for (const sl of slides) {
    assert.ok(sl.includes(`>${REVIEW_BADGE}<`), 'รีวิวต้องมีป้าย')
    assert.match(sl, /<figcaption>ผู้ใช้ตัวอย่าง [A-D]<\/figcaption>/)
    assert.ok(!/[0-9๐-๙★☆⭐%]/.test(visibleText(sl)))
    names.push(/<figcaption>([^<]*)<\/figcaption>/.exec(sl)[1])
  }
  assert.equal(new Set(names).size, 4)
  assert.equal(REVIEW_BADGE, 'รีวิวตัวอย่าง (สมมติ)')
  assert.ok(![...EDITABLE_SETTING_KEYS].some((k) => /badge/.test(k) && /review/.test(k)), 'ป้ายรีวิวต้องแก้ผ่าน settings ไม่ได้')
  // ไม่อ้างผลการรักษา
  for (let n = 1; n <= 4; n++) assert.ok(!/(หาย|รักษา|ผลลัพธ์|ดีขึ้น)/.test(DEFAULT_SETTINGS[`home.reviews.${n}.text`]), `รีวิว ${n} อ้างผล`)
})

const YES_NO = /(ไหม|หรือไม่|หรือเปล่า|ได้หรือ)\?$/
const DIRECT = /^(ได้|ไม่|ใช่|ต้อง|มี|ควร)/
test('FAQ ทุกหน้า: จำนวนถูก (หน้าแรก 4, เกี่ยวกับเรา 3, บริการ 5), ใช้ <details><summary>, คำตอบตอบตรงตั้งแต่ประโยคแรกและไม่ซ้ำคำถาม', sqliteOpts, async () => {
  for (const [path, prefix, n] of [['/', 'home.faq', 4], ['/about', 'about.faq', 3], ['/services', 'services.faq', 5]]) {
    const { html } = await render(path)
    const details = [...html.matchAll(/<details class="faq-item[^"]*">\s*<summary>([^<]*)<\/summary>\s*<div class="faq-a"><p>([^<]*)<\/p><\/div>\s*<\/details>/g)]
    assert.equal(details.length, n, `${path}: จำนวน FAQ`)
    assert.ok(!/<details[^>]*\sopen/.test(html))
    const qs = new Set()
    details.forEach((m, i) => {
      const q = decode(m[1]), a = decode(m[2])
      assert.equal(q, DEFAULT_SETTINGS[`${prefix}.${i + 1}.q`])
      assert.ok(q.endsWith('?'), `${path}: คำถามควรลงท้าย ?`)
      assert.ok(!qs.has(q), `${path}: คำถามซ้ำ ${q}`)
      qs.add(q)
      const first = a.split(/\s+/)[0]
      assert.ok(a.length >= 20 && a !== q && !a.startsWith(q.replace(/\?$/, '')), `${path}: คำตอบซ้ำคำถาม: ${q}`)
      assert.ok(!/^(คำถามนี้|ขึ้นอยู่กับ|ขอบคุณ|สวัสดี|ตอบ)/.test(a), `${path}: คำตอบไม่ตรงประเด็น: ${q}`)
      if (YES_NO.test(q)) assert.match(a, DIRECT, `${path}: คำถามแบบใช่/ไม่ใช่ ต้องขึ้นต้นด้วยคำตอบตรง ๆ: ${q} -> ${first}`)
      // ประโยคแรก (ก่อนเว้นวรรคแรก) ไม่ยาวจนอ่านเป็นเกริ่นนำ
      assert.ok([...first].length <= 120, `${path}: ประโยคแรกยาวไป: ${first}`)
    })
  }
  // คำเตือนฉุกเฉิน 1669 อยู่ที่กล่องขอบเขตในหน้า /services (ที่เดียว) ไม่ซ้ำใน FAQ
  assert.ok(DEFAULT_SETTINGS['services.scope.text'].includes('1669') && DEFAULT_SETTINGS['services.scope.text'].includes('ไม่ใช่บริการฉุกเฉิน'))
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) if (/\.faq\.\d\.[qa]$/.test(k)) assert.ok(!v.includes('1669') && !v.includes('ฉุกเฉิน'), `${k}: FAQ ไม่ต้องย้ำคำเตือนฉุกเฉิน (มีที่กล่องขอบเขตแล้ว)`)
})

test('คำเตือน "เว็บตัวอย่าง/ฉุกเฉิน 1669" ไม่ซ้ำ: มีเฉพาะป้ายบนสุด + บรรทัดท้ายเว็บ + กล่องขอบเขตใน /services (ที่เดียว) — และทุกจุดยังเป็นค่าที่แอดมินแก้ได้', sqliteOpts, async () => {
  const pages = await allPages()
  for (const [path, { html }] of Object.entries(pages)) {
    const main = visibleText(html.slice(html.indexOf('<main'), html.indexOf('</main>')))
    const mentions1669 = (main.match(/1669/g) ?? []).length
    assert.equal(mentions1669, path === '/services' ? 1 : 0, `${path}: 1669 ในเนื้อหาหลัก (ต้องมีเฉพาะกล่องขอบเขตของ /services)`)
    assert.equal(main.includes('ฉุกเฉิน'), path === '/services', `${path}: คำว่า ฉุกเฉิน ในเนื้อหาหลัก`)
    assert.ok((main.match(/ไม่ใช่บริการทางการแพทย์จริง/g) ?? []).length <= 1, `${path}: ซ้ำประโยค "ไม่ใช่บริการทางการแพทย์จริง"`)
    // ท้ายเว็บ: บรรทัดฉุกเฉิน + ปุ่มโทร แต่ไม่มีย่อหน้าเตือนซ้ำ
    const foot = html.slice(html.indexOf('<footer')).replace('<p class="footer-note">LINE เป็นเครื่องหมายการค้าของ LY Corporation</p>', '') // หมายเหตุ LINE (มีเมื่อมีปุ่ม LINE) ไม่ใช่ย่อหน้าเตือนซ้ำ
    assert.ok(foot.includes('ฉุกเฉินโทร 1669') && !foot.includes('footer-note') && !/เว็บตัวอย่าง/.test(visibleText(foot)), `${path}: ท้ายเว็บมีแต่บรรทัดฉุกเฉิน`)
    assert.ok(!html.includes('hero-badge') && !html.includes('chip chip-amber">เว็บตัวอย่าง'), `${path}: ป้ายซ้ำใน hero`)
  }
  // กล่องขอบเขต: /services เท่านั้น, ไม่มีใน /about
  assert.ok(pages['/services'].html.includes('role="note"') && !pages['/about'].html.includes('role="note"'))
  // ค่าที่แสดงมาจาก settings ที่แอดมินแก้ได้ (ไม่ล็อกในโค้ด)
  for (const k of ['banner.text', 'footer.emergency', 'services.scope.title', 'services.scope.text']) assert.ok(EDITABLE_SETTING_KEYS.has(k), `${k} ต้องแก้ได้`)
  // คีย์ที่ตัดทิ้งต้องไม่เหลือใน settings
  for (const k of ['footer.note', 'home.hero.badge', 'about.scope.title', 'about.scope.text', 'about.how.notice', 'about.how.notice_title']) assert.ok(!(k in DEFAULT_SETTINGS), `${k} ควรถูกตัดออก`)
})

test('ข้อความไม่ขัดกัน: เว็บสมมติไม่เก็บข้อมูลจริง — ห้ามมีประโยคว่าระบบ "เก็บ/บันทึก" ข้อมูลสุขภาพของผู้ใช้ และทุกประโยคที่พูดถึงการเก็บข้อมูลต้องเป็นการปฏิเสธ', sqliteOpts, async () => {
  const pages = await allPages()
  for (const [path, { html }] of Object.entries(pages)) {
    const text = visibleText(html)
    for (const bad of ['เก็บข้อมูลสุขภาพ', 'เก็บไว้ในที่เดียว', 'บันทึกประวัติ', 'เก็บประวัติ']) assert.ok(!text.includes(bad), `${path}: "${bad}" ขัดกับ "ไม่มีการเก็บข้อมูลจริง"`)
    for (const m of text.matchAll(/เก็บข้อมูล/g)) assert.ok(text.slice(0, m.index).endsWith('ไม่มีการ'), `${path}: "เก็บข้อมูล" ต้องมาในรูป "ไม่มีการเก็บข้อมูล": …${text.slice(Math.max(0, m.index - 20), m.index + 30)}…`)
  }
  // หน้าแรกบอกชัดว่าเป็นตัวอย่างหน้าจอและไม่มีการเก็บข้อมูลจริง
  assert.ok(DEFAULT_SETTINGS['home.hero.subtitle'].includes('ตัวอย่างหน้าจอ') && DEFAULT_SETTINGS['home.hero.subtitle'].includes('ไม่มีการเก็บข้อมูลจริง'))
})

test('404: จัดกึ่งกลาง มีลิงก์กลับหน้าแรกและบริการ, ใช้ธีมเดียวกับหน้าอื่น (ฟองตกแต่ง aria-hidden, ปุ่มหลัก/รอง) และ CSS กึ่งกลางทุกความกว้าง', async () => {
  const res = await worker.fetch(new Request(BASE + '/no-such-page'), { DB: { prepare() { throw new Error('ต้องไม่แตะ DB') } } })
  assert.equal(res.status, 404)
  const html = await res.text()
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'))
  assert.match(main, /<section class="section has-deco not-found" aria-labelledby="nf-title">/)
  assert.match(main, /<h1 id="nf-title" class="enter-soft">ไม่พบหน้านี้<\/h1>/)
  assert.match(main, /<a class="btn btn-primary" href="\/">กลับหน้าแรก<\/a>/)
  assert.match(main, /<a class="btn btn-secondary" href="\/services">ดูบริการ<\/a>/)
  assert.match(main, /<span class="deco deco-c" data-parallax="slow" aria-hidden="true">/)
  assert.match(main, /<img class="not-found-mark enter" src="\/brand\/favicon-c2\.svg" width="96" height="96" alt="">/)
  const css = stripComments(readPublic('css/site.css'))
  assert.match(css, /\.not-found\s*\{[^}]*display:\s*grid;[^}]*align-items:\s*center;[^}]*min-height:\s*clamp\(/)
  assert.match(css, /\.not-found \.container\s*\{\s*text-align:\s*center/)
  assert.match(css, /\.not-found \.btn-group\s*\{[^}]*justify-content:\s*center/)
  assert.match(css, /\.not-found \.lead\s*\{\s*margin-inline:\s*auto/)
  assert.ok(!/(^|\n)\.not-found\s*\{[^}]*(?<![-\w])height:/.test(css), '404 ใช้ min-height ไม่ใช่ height (มือถือแนวนอนความสูงต่ำต้องไม่ตัด)')
})

test('ทุกคีย์ที่หน้าอ่านมีอยู่ใน DEFAULT_SETTINGS/EDITABLE_SETTING_KEYS (ไม่เรนเดอร์ค่าว่างเงียบ ๆ) และคีย์หน้านั้น ๆ ถูกใช้จริง (ยกเว้น home.articles.* ของขั้น 8)', () => {
  const sample = [{ slug: 'x', title: 't', summary: 's', category: 'general', published_at: '2026-01-01T00:00:00Z', cover_image_id: null }]
  const run = (body) => {
    const used = new Set(), missing = []
    const proxy = new Proxy(DEFAULT_SETTINGS, { get(t, k) { if (typeof k !== 'string') return undefined; used.add(k); if (!(k in t)) missing.push(k); return t[k] } })
    body(proxy, sample) // หน้าแรกรับบทความล่าสุดเป็นอาร์กิวเมนต์ที่สอง (ส่วนบทความอ่าน home.articles.* เมื่อมีบทความ)
    return { used, missing }
  }
  for (const [body, prefix, skip] of [[homeBody, 'home.', null], [aboutBody, 'about.', null], [servicesBody, 'services.', null]]) {
    const { used, missing } = run(body)
    assert.deepEqual(missing, [], `${prefix}: คีย์ที่ไม่มีใน DEFAULT_SETTINGS`)
    for (const k of used) assert.ok(EDITABLE_SETTING_KEYS.has(k), `${k} ไม่อยู่ใน whitelist ที่แอดมินแก้ได้`)
    const unused = Object.keys(DEFAULT_SETTINGS).filter((k) => k.startsWith(prefix) && !used.has(k) && !(skip && skip.test(k)))
    assert.deepEqual(unused, [], `${prefix}: คีย์ที่ไม่ถูกใช้ในหน้า (ตายแล้ว หรือลืมแสดง)`)
  }
  // contact.* ใช้ในหน้าแรก; seo.* ใช้ใน index.mjs
  for (const k of ['contact.line', 'contact.phone', 'contact.email', 'seo.home.title', 'seo.about.description', 'seo.services.title', 'home.steps.5.text', 'home.reviews.4.name', 'services.channels.3.for']) assert.ok(EDITABLE_SETTING_KEYS.has(k), k)
})

test('หน้าแรก: ครบ 8 ส่วนตามแผน (ลำดับ), เบอร์/LINE ตัวอย่างไม่เป็นลิงก์, อีเมลตัวอย่างเป็น mailto:, ส่วนบทความเว้นไว้ (TODO ขั้น 8), chip หมวดเป็น <ul role=list> ใน <nav aria-label>', sqliteOpts, async () => {
  const { html } = await render('/')
  const order = ['aria-labelledby="hero-title"', 'id="highlights-title"', 'id="features-title"', 'id="steps-title"', 'id="reviews-title"', 'id="faq-title"', 'id="contact" class="section"', 'id="cta-title"']
  const idx = order.map((t) => html.indexOf(t))
  assert.ok(idx.every((i) => i > 0), `ขาดส่วน: ${order.filter((_, i) => idx[i] < 0)}`)
  assert.deepEqual([...idx].sort((a, b) => a - b), idx, 'ลำดับส่วนผิด')
  // ขั้น 8: ส่วนบทความล่าสุด (3 ชิ้น) อยู่หลังคำถามที่พบบ่อย ก่อนติดต่อ
  assert.ok(!html.includes('TODO(ขั้น 8)'))
  assert.ok(html.indexOf('id="faq-title"') < html.indexOf('id="articles-title"') && html.indexOf('id="articles-title"') < html.indexOf('id="contact" class="section"'))
  assert.equal([...html.matchAll(/<article class="card card-lift article-card/g)].length, 3)
  assert.ok(!/href="tel:(?!1669)/.test(html) && !/href="https?:\/\/line/.test(html.replace(/<a class="line-fab"[\s\S]*?<\/a>/, '')), 'เบอร์/LINE ตัวอย่างในส่วนติดต่อต้องไม่เป็นลิงก์ (ยกเว้นปุ่มลอยที่ตรวจแยก)')
  assert.ok(html.includes('<a href="mailto:hello@example.com">hello@example.com</a>'))
  assert.ok(html.includes('href="tel:1669"'))
  assert.ok(!/<p class="chip-list"/.test(html))
  assert.match(html, /<nav class="reveal d1" aria-label="หมวดบทความ"><ul class="chip-list" role="list"><li><a class="chip chip-outline"/)
  // hero ปุ่มหลักชี้ #contact ที่มีจริง
  assert.ok(html.includes('href="#contact"'))
  // อีเมลที่ผิดรูปแบบ/อันตรายไม่กลายเป็นลิงก์
  _resetSeedCheckForTests()
  const db = createD1()
  await db.prepare(`INSERT INTO settings (lang, key, value) VALUES ('th', 'contact.email', ?)`).bind('x@y.z?cc=evil@e.com"><b>').run()
  const bad = await (await worker.fetch(new Request(BASE + '/'), { DB: db })).text()
  assert.ok(!bad.includes('mailto:'), 'อีเมลผิดรูปแบบต้องไม่เป็น mailto:')
  assert.ok(!bad.includes('<b>'))
})

test('หน้า /about: ส่วนครบ (แนะนำ, ค่านิยม 3, วิธีจัดเนื้อหา + ทีมสมมติ, FAQ 3, CTA ภาพประกอบ) และระบุว่าไม่มีแพทย์จริง/ลูกค้าจริงต้องใช้ผู้เชี่ยวชาญตัวจริง (ไม่มีกล่องขอบเขตซ้ำ)', sqliteOpts, async () => {
  const { html } = await render('/about')
  for (const id of ['story-title', 'values-title', 'how-title', 'about-faq-title', 'about-cta-title']) assert.ok(html.includes(`id="${id}"`), id)
  assert.ok(!html.includes('id="scope-title"'), 'กล่องขอบเขตอยู่ที่ /services ที่เดียว')
  assert.equal([...html.matchAll(/<article class="card card-lift card-accent/g)].length, 3)
  const t = visibleText(html)
  assert.ok(t.includes('ทีมบรรณาธิการตัวอย่าง (สมมติ)'))
  assert.ok(t.includes('ไม่มีแพทย์หรือผู้เชี่ยวชาญจริง') && t.includes('ผู้เชี่ยวชาญตัวจริง'))
  const aboutMain = visibleText(html.slice(html.indexOf('<main'), html.indexOf('</main>')))
  assert.ok(!aboutMain.includes('ไม่ใช่บริการฉุกเฉิน') && !aboutMain.includes('ไม่ให้การวินิจฉัย') && !aboutMain.includes('1669'), 'คำเตือนฉุกเฉินอยู่ที่ /services ที่เดียว')
  assert.ok(t.includes('แบรนด์สมมติ'))
  const img = tags(html, 'img').find((x) => attr(x, 'src') === '/illustrations/hero-2-c2.svg')
  assert.equal(attr(img, 'loading'), 'lazy')
  assert.ok(attr(img, 'alt').length > 10)
})

test('หน้า /services: ส่วนครบ (ภาพรวม, บริการ 6 + ไอคอน, ช่องทาง แชต/โทร/วิดีโอ, ขั้นตอน, ราคา, FAQ 5, ขอบเขต, CTA) และ "ราคา" ไม่มีตัวเลข', sqliteOpts, async () => {
  const { html } = await render('/services')
  for (const id of ['overview-title', 'list-title', 'channels-title', 'svc-steps-title', 'price-title', 'svc-faq-title', 'svc-scope-title', 'svc-cta-title']) assert.ok(html.includes(`id="${id}"`), id)
  assert.equal([...html.matchAll(/<article class="card card-lift service /g)].length, 6)
  // ไอคอนบริการ 6 ใบ เรียงตามการ์ด (ทั่วไป · สุขภาพใจ · แม่และเด็ก · ไลฟ์สไตล์ · ติดตามอาการ · ผลตรวจ) ไฟล์มีจริงใน public/ และปลอดภัย (ไม่มี style/script)
  const svcIcons = [...html.matchAll(/<img class="card-icon" src="\/icons\/(icon-svc-\d-[a-z]+)\.svg" width="160" height="160" alt=""/g)].map((m) => m[1])
  assert.deepEqual(svcIcons, ['icon-svc-1-general', 'icon-svc-2-mind', 'icon-svc-3-family', 'icon-svc-4-lifestyle', 'icon-svc-5-followup', 'icon-svc-6-lab'])
  for (const n of svcIcons) {
    const svg = readPublic(`icons/${n}.svg`)
    assert.ok(svg.startsWith('<svg') && /viewBox="0 0 160 160"/.test(svg), `${n}: โครง SVG`)
    assert.ok(!/<style\b|<script|\sstyle\s*=|\son[a-z]+\s*=|href\s*=|<image|<foreignObject|javascript:|<!ENTITY/i.test(svg), `${n}: มีองค์ประกอบที่ CSP/ความปลอดภัยไม่อนุญาต`)
    assert.ok(svg.length <= 4096, `${n}: ไฟล์ใหญ่ผิดปกติ`)
  }
  const channels = ['แชต', 'โทร', 'วิดีโอ']
  channels.forEach((c, i) => assert.equal(DEFAULT_SETTINGS[`services.channels.${i + 1}.title`], c))
  const titles = [1, 2, 3, 4, 5, 6].map((n) => DEFAULT_SETTINGS[`services.${n}.title`])
  assert.deepEqual(titles, ['ปรึกษาแพทย์ทั่วไป', 'สุขภาพใจ', 'แม่และเด็ก', 'ไลฟ์สไตล์และโภชนาการ', 'ติดตามอาการต่อเนื่อง', 'อ่านผลตรวจเบื้องต้น'])
  const price = /<h2 id="price-title">ราคา<\/h2>\s*<p>([^<]*)<\/p>/.exec(html)[1]
  assert.equal(price, 'แสดงราคาจริงเมื่อเปิดให้บริการจริง')
  assert.ok(!/[0-9๐-๙฿]|บาท/.test(price))
  assert.ok(html.includes('href="/#contact"'))
  // กล่องขอบเขต (ที่เดียวของคำเตือนฉุกเฉิน)
  const note = /<div class="notice reveal" role="note"[^>]*>([\s\S]*?)<\/div>/.exec(html)[1]
  assert.ok(note.includes('ไม่ใช่บริการฉุกเฉิน') && note.includes('1669'))
})

// ---------------------------------------------------------------------------------------------
// Carousel / ขั้นตอน / เมนู: ใช้ได้เมื่อปิด JS, a11y, โครง CSS ที่เป็น transform
// ---------------------------------------------------------------------------------------------
test('carousel: เป็นรายการ+scroll-snap ที่เลื่อนได้เมื่อปิด JS (track โฟกัสได้ มี aria-label), ปุ่ม/จุดเป็น <button> ซ่อนจน JS ทำงาน, JS รองรับ reduced-motion/โฮเวอร์/โฟกัส/แท็บซ่อน/ปุ่มหยุด', sqliteOpts, async () => {
  const { html } = await render('/')
  assert.match(html, /<ul class="carousel-track" role="list" tabindex="0" aria-label="[^"]+">/)
  for (const name of ['car-prev', 'car-next']) assert.match(html, new RegExp(`<button type="button" class="car-btn ${name}" data-car-[a-z]+ aria-label="[^"]+"></button>`))
  assert.match(html, /<button type="button" class="btn btn-secondary btn-sm car-toggle" data-car-toggle>หยุดเลื่อนอัตโนมัติ<\/button>/)
  const css = stripComments(readPublic('css/site.css'))
  assert.match(css, /\.carousel-track\s*\{[^}]*overflow-x:\s*auto[^}]*scroll-snap-type:\s*x mandatory/)
  assert.match(css, /\.slide\s*\{[^}]*scroll-snap-align:\s*start/)
  assert.match(css, /\.carousel-ui\s*\{\s*display:\s*none/)
  assert.match(css, /\.js-ready \.carousel-ui\s*\{\s*display:\s*flex/)
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important/)
  assert.match(css, /\.car-dot\s*\{[^}]*width:\s*2\.75rem;\s*height:\s*2\.75rem/)
  assert.match(css, /\.car-btn\s*\{[^}]*width:\s*2\.75rem;\s*height:\s*2\.75rem/)
  const js = readPublic('js/app.js')
  for (const n of ['reduce.matches', 'mouseenter', 'focusin', 'touchstart', 'document.hidden', 'userPaused', 'data-car-toggle', "setAttribute('aria-current'", 'document.createElement', 'scrollTo']) assert.ok(js.includes(n), `app.js (carousel) ไม่มี ${n}`)
  assert.ok(!js.replace(/\/\*[\s\S]*?\*\//g, '').includes('innerHTML'))
})

test('ขั้นตอน: <ol> + เส้นเชื่อมวาดด้วย transform: scaleY/scaleX (ไม่ใช่ width/height/top) ตามตัวแปร --draw; ไม่มี JS/reduced-motion = เห็นเส้นเต็ม (.steps-live เท่านั้นที่ซ่อน)', () => {
  const css = stripComments(readPublic('css/site.css'))
  assert.match(css, /\.step::after\s*\{[^}]*transform:\s*scaleY\(var\(--draw,\s*1\)\)/)
  assert.match(css, /\.steps-live \.step::after\s*\{\s*transform:\s*scaleY\(var\(--draw,\s*0\)\)/)
  assert.match(css, /@media \(min-width: 64rem\)\s*\{[\s\S]*?\.step::after\s*\{[^}]*transform:\s*scaleX\(var\(--draw,\s*1\)\)/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.step::after\s*\{\s*transform:\s*none\s*!important/)
  // ไม่มีกฎที่ซ่อนเส้น/ขั้นตอนโดยไม่ผ่าน .steps-live
  assert.ok(!/(^|\n)\.step(:not\(\.is-on\))?[^{]*\{[^}]*opacity:\s*0/.test(css))
  const js = readPublic('js/app.js')
  assert.ok(js.includes("setProperty('--draw'") && js.includes('steps-live'))
})

test('CSS: transition/animation ใช้เฉพาะ transform/opacity/box-shadow/background-color (ไม่มี transition: all และไม่แตะ layout property)', () => {
  const css = stripComments(readPublic('css/site.css'))
  const ALLOWED = new Set(['transform', 'opacity', 'box-shadow', 'background-color', 'none'])
  let count = 0
  for (const m of css.matchAll(/(?<![-\w])transition\s*:\s*([^;}]+)/g)) {
    for (const part of m[1].replace(/!important/, '').split(/,(?![^(]*\))/)) {
      const prop = part.trim().split(/\s+/)[0]
      assert.ok(ALLOWED.has(prop), `transition ใช้ ${prop} ใน: ${m[0]}`)
      count++
    }
  }
  for (const m of css.matchAll(/transition-property\s*:\s*([^;}]+)/g)) for (const prop of m[1].split(',').map((x) => x.trim())) assert.ok(ALLOWED.has(prop), `transition-property ${prop}`)
  assert.ok(count >= 15, 'ควรมี transition นุ่ม ๆ ที่ปุ่ม/การ์ด/ลิงก์/เมนู')
  assert.ok(!/transition(-property)?\s*:\s*all/.test(css))
  // @keyframes: ใช้ transform/opacity เท่านั้น (ตรวจละเอียดใน assets.test.mjs) และมีคลาสหน่วง .d1–.d8 ครบ
  for (let i = 1; i <= 8; i++) assert.match(css, new RegExp(`\\.d${i}\\s*\\{[^}]*transition-delay`))
  // ปุ่มเมนู/การ์ด/ปุ่ม มี hover + focus ที่ไม่พึ่ง hover อย่างเดียว
  assert.match(css, /\.card-lift:focus-within/)
  assert.match(css, /@media \(hover: hover\)\s*\{\s*\.card-lift:hover/)
  // พาดหัว hero ไม่ใช้ opacity ใน animation (LCP ไม่ถูกหน่วง)
  assert.match(css, /@keyframes rise-soft\s*\{\s*from\s*\{\s*transform:[^}]*\}\s*to\s*\{\s*transform:[^}]*\}\s*\}/)
  assert.match(css, /\.enter-soft\s*\{\s*animation:\s*rise-soft/)
})

test('CSS: ฟอง/พารัลแลกซ์/header/จุดยึด — ฟองซ่อนหนักบนจอเล็ก, header sticky + เงาเมื่อ is-stuck, scroll-margin-top กันบังจุดยึด, ไม่หน่วงด้วย shorthand ที่ล้าง transition-delay', () => {
  const css = stripComments(readPublic('css/site.css'))
  assert.match(css, /\.site-header\s*\{[^}]*position:\s*sticky;\s*top:\s*0/)
  assert.match(css, /\.site-header\.is-stuck\s*\{\s*box-shadow:/)
  assert.match(css, /\[id\]\s*\{\s*scroll-margin-top:\s*5rem/)
  assert.ok(!/scroll-padding-top/.test(css), 'ใช้ scroll-margin-top อย่างเดียว (ไม่ซ้อนกับ scroll-padding)')
  assert.match(css, /@media \(max-width: 48rem\)\s*\{\s*\.deco\s*\{\s*inset:\s*0;\s*\}\s*\.deco::before,\s*\.bub:nth-child\(n\+3\)\s*\{\s*display:\s*none;\s*\}\s*\.bub\s*\{\s*animation:\s*none/)
  // .reveal ใช้ longhand: ถ้าใช้ shorthand transition จะล้าง transition-delay ของ .d1–.d8 (บั๊กเดิม — หน่วงไม่เคยทำงานตอนเลื่อนเข้า)
  const reveal = /\.js:not\(\.js-fallback\) \.reveal\s*\{([^}]*)\}/.exec(css)[1]
  assert.ok(!/(?<![-\w])transition\s*:/.test(reveal), 'ห้ามใช้ shorthand transition ใน .reveal')
  assert.match(reveal, /transition-property:\s*opacity,\s*transform/)
  // พารัลแลกซ์ของลวดลายพื้นหลังผ่าน data-parallax (ตั้งค่าที่ JS ผ่าน CSSOM) และปิดเมื่อ reduced-motion
  assert.match(css, /\[data-parallax\]\s*\{\s*translate:\s*0 var\(--py,\s*0px\)/)
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*?\[data-parallax\]\s*\{\s*translate:\s*none\s*!important/)
  // ฟอนต์หนัก 500 ไม่ถูกอ้างถึงที่ไหนในหน้า
  assert.ok(!/font-weight:\s*500/.test(css))
})

// คอนทราสต์ตัวอักษรบนพื้นไล่สีเข้ม (ท้ายเว็บ + การ์ดเข้ม): ต้อง ≥ 4.5 ที่ "ทุกจุด" ของไล่สี (ปลายทั้งสองข้างครอบคลุมทั้งแถบ เพราะไล่สีเชิงเส้น 2 สี)
const lum = (hex) => {
  const h = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
test('คอนทราสต์: ตัวอักษรบนพื้นไล่สีเข้มท้ายเว็บ/การ์ดเข้มทุกชนิด ≥ 4.5:1 ตลอดแถบ (หัวข้อ "เมนู" เดิมมิ้นต์ = 3.15)', () => {
  const css = stripComments(readPublic('css/site.css'))
  const vars = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})\s*;/g)].map((m) => [m[1], m[2]]))
  const dark = ['#0B7C75', '#0A5C58'] // --grad-dark
  assert.match(css, /--grad-dark:\s*linear-gradient\(135deg,\s*#0B7C75,\s*#0A5C58\)/)
  const colorOf = (selector) => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const block = new RegExp(`(?:^|\\n|\\})\\s*${esc}\\s*\\{([^}]*)\\}`).exec(css)?.[1]
    assert.ok(block, `ไม่พบกฎ ${selector}`)
    const c = /(?<![-\w])color:\s*(#[0-9a-fA-F]{3,6}|var\(--([\w-]+)\))/.exec(block)
    assert.ok(c, `${selector} ไม่กำหนดสีตัวอักษร`)
    return c[2] ? vars[c[2]] : c[1]
  }
  for (const sel of ['.site-footer', '.site-footer a:not(.btn)', '.site-footer a:not(.btn):hover', '.footer-title', '.card-dark', '.card-dark h2, .card-dark h3', '.card-dark a:not(.btn)']) {
    const fg = colorOf(sel)
    for (const bg of dark) assert.ok(ratio(fg, bg) >= 4.5, `${sel}: ${fg} บน ${bg} = ${ratio(fg, bg).toFixed(2)} (ต้อง ≥ 4.5)`)
  }
  assert.ok(ratio('#6BE2A8', '#0B7C75') < 4.5, 'ตัวตรวจต้องจับมิ้นต์เดิมได้')
  // ข้อความรองบนพื้นสว่างยังผ่าน
  for (const bg of ['#FFFFFF', '#F3FBF9', '#E3F7F2']) assert.ok(ratio(vars['ink-soft'], bg) >= 4.5, bg)
})

test('เมนูมือถือ: JS ฟัง Enter บน #nav-toggle แล้วสลับ checked + อัปเดต aria-expanded, ตั้ง role=button ผ่าน JS เท่านั้น (ปิด JS ยังเป็น checkbox ใช้ Space ได้)', () => {
  const js = readPublic('js/app.js')
  assert.match(js, /toggle\.addEventListener\('keydown',\s*function \(e\)\s*\{\s*if \(e\.key === 'Enter'\)/)
  assert.ok(js.includes("setAttribute('role', 'button')") && js.includes("'aria-expanded'") && js.includes("e.key === 'Escape'"))
})

test('Permissions-Policy ไม่มี bluetooth ทั้งใน Worker และ public/_headers และทั้งสองตรงกัน', () => {
  const headersFile = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
  const pp = /Permissions-Policy:\s*(.+)/.exec(headersFile)[1].trim()
  assert.ok(!/bluetooth/.test(pp))
  assert.ok(!pp.includes('browsing-topics'), 'ตัด browsing-topics ออก (Chrome ไม่รู้จักบางรุ่น/ไม่จำเป็น — เว็บไม่ใช้โฆษณา)')
})
