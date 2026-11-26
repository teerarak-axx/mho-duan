import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS, SEED_ARTICLES, SAMPLE_AUTHOR, renderSeedBody } from '../src/seed.mjs'
import { CATEGORIES } from '../src/categories.mjs'

// คำต้องห้ามตาม CLAUDE.md / แผนข้อ 1 และ 11 (คำสื่อเกินจริงเรื่องการรักษา/ความเร็ว/อันดับ)
const FORBIDDEN = [
  'รักษาหาย', 'รับรองผล', 'หายไว', 'ทันที', '24 ชม', '24 ชั่วโมง', '24ชม', 'อันดับ 1', 'อันดับหนึ่ง',
  'ไม่ต้องรอ', 'ดีที่สุด', 'การันตี', 'รับประกัน', 'หายขาด', '100%',
]

function allTexts() {
  const out = []
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) out.push({ where: `settings:${key}`, text: value })
  for (const a of SEED_ARTICLES) {
    for (const f of ['title', 'summary', 'body_markdown', 'seo_title', 'seo_description']) out.push({ where: `${a.slug}:${f}`, text: a[f] })
    a.faq.forEach((x, i) => { out.push({ where: `${a.slug}:faq${i}.q`, text: x.q }); out.push({ where: `${a.slug}:faq${i}.a`, text: x.a }) })
  }
  return out
}

test('ข้อความ seed ทุกชิ้นไม่มีคำต้องห้าม', () => {
  for (const { where, text } of allTexts()) {
    for (const word of FORBIDDEN) assert.ok(!text.includes(word), `${where} มีคำต้องห้าม "${word}"`)
  }
})

test('ไม่มีตัวเลขสถิติ/ราคา/เวลา: มีตัวเลขได้เฉพาะ 1669', () => {
  for (const { where, text } of allTexts()) {
    const rest = text.replaceAll('1669', '')
    assert.ok(!/[0-9๐-๙]/.test(rest), `${where} มีตัวเลขที่ไม่ใช่ 1669: ${rest.match(/.{0,10}[0-9๐-๙].{0,10}/)?.[0]}`)
  }
})

test('ไม่มีชื่อแพทย์/โรงพยาบาลจริง (ไม่มีคำนำหน้าชื่อแพทย์ และไม่มีชื่อสถานพยาบาล)', () => {
  for (const { where, text } of allTexts()) {
    assert.ok(!/(นพ\.|พญ\.|รศ\.|ผศ\.|ดร\.|นายแพทย์|แพทย์หญิง|รพ\.)/.test(text), `${where} อาจมีชื่อแพทย์`)
    // อนุญาตแค่วลีทั่วไป "การไปโรงพยาบาล" (เปรียบเทียบกับการปรึกษาออนไลน์) นอกนั้นห้ามมีคำว่าโรงพยาบาล
    assert.ok(!text.replaceAll('การไปโรงพยาบาล', '').includes('โรงพยาบาล'), `${where} อาจมีชื่อโรงพยาบาล`)
  }
})

test('มีบทความตัวอย่าง 4 ชิ้น หมวดละ 1 slug ไม่ซ้ำและเป็นรูปแบบที่ถูกต้อง', () => {
  assert.equal(SEED_ARTICLES.length, 4)
  assert.deepEqual(SEED_ARTICLES.map((a) => a.category).sort(), CATEGORIES.map((c) => c.key).sort())
  const slugs = SEED_ARTICLES.map((a) => a.slug)
  assert.equal(new Set(slugs).size, slugs.length)
  for (const s of slugs) assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/)
})

test('บทความทุกชิ้นบอกว่าเป็นตัวอย่าง + มีข้อความให้ปรึกษาแพทย์ + ฉุกเฉิน 1669', () => {
  for (const a of SEED_ARTICLES) {
    assert.ok(a.body_markdown.includes('ตัวอย่าง'), `${a.slug} ไม่มีข้อความว่าเป็นตัวอย่าง`)
    assert.ok(a.body_markdown.includes('ปรึกษาแพทย์'), `${a.slug} ไม่มีข้อความให้ปรึกษาแพทย์`)
    assert.ok(a.body_markdown.includes('1669'), `${a.slug} ไม่มี 1669`)
  }
})

test('ผู้เขียน/ผู้ตรวจทานเป็นทีมสมมติ', () => {
  assert.equal(SAMPLE_AUTHOR, 'ทีมบรรณาธิการตัวอย่าง (สมมติ)')
})

test('ความยาวฟิลด์อยู่ในเพดานของแผน (หัวข้อ ≤120, คำโปรย ≤200, เนื้อหา ≤20000, seo desc ≤160, seo title ≤60)', () => {
  for (const a of SEED_ARTICLES) {
    assert.ok([...a.title].length <= 120, `${a.slug} title ยาวเกิน`)
    assert.ok([...a.summary].length <= 200, `${a.slug} summary ยาวเกิน`)
    assert.ok([...a.body_markdown].length <= 20000, `${a.slug} body ยาวเกิน`)
    assert.ok([...a.seo_description].length <= 160, `${a.slug} seo_description ยาวเกิน`)
    assert.ok([...a.seo_title].length <= 60, `${a.slug} seo_title ยาวเกิน`)
  }
})

test('FAQ ต่อบทความ 1-2 ข้อ มีคำถามและคำตอบ', () => {
  for (const a of SEED_ARTICLES) {
    assert.ok(a.faq.length >= 1 && a.faq.length <= 2, `${a.slug} faq ต้อง 1-2 ข้อ`)
    for (const x of a.faq) {
      assert.ok(x.q.trim() && x.a.trim())
      assert.ok(x.q.trim().endsWith('?'), `${a.slug}: คำถามควรลงท้ายด้วย ?`)
    }
  }
})

test('settings: มีคีย์ครบตามโครงหน้าแรก/เกี่ยวกับเรา/บริการ/ติดต่อ และไม่มีค่าว่าง', () => {
  const need = [
    'home.hero.title', 'home.hero.subtitle', 'home.hero.cta', 'home.highlights.3.title', 'home.features.6.text',
    'home.reviews.3.text', 'home.steps.5.title', 'home.articles.title', 'home.faq.4.a', 'home.contact.text',
    'about.intro.text', 'about.mission.text', 'about.values.3.text', 'about.how.text', 'about.team.3.role',
    'services.6.for', 'services.channels.3.text', 'services.faq.5.a',
    'contact.line', 'contact.phone', 'contact.email', 'footer.emergency',
  ]
  for (const k of need) assert.ok(DEFAULT_SETTINGS[k], `ขาดคีย์ ${k}`)
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) assert.ok(String(v).trim(), `${k} ว่าง`)
  assert.equal(DEFAULT_SETTINGS['site.tagline'], 'ปรึกษาแพทย์ออนไลน์ สะดวก เข้าใจง่าย')
  assert.ok(DEFAULT_SETTINGS['footer.emergency'].includes('1669'))
})

test('ข้อความ "ตัวอย่าง/สมมติ" ปรากฏเฉพาะที่จำเป็น (แถบบนสุด, กล่องขอบเขตของ /services, ทีม, เบอร์ตัวอย่าง) — ไม่ซ้ำเป็นวงเล็บทุกหัวข้อ', () => {
  assert.ok(DEFAULT_SETTINGS['banner.text'].includes('เว็บตัวอย่าง'))
  assert.ok(DEFAULT_SETTINGS['services.scope.text'].includes('เว็บตัวอย่าง'))
  assert.ok(DEFAULT_SETTINGS['about.team.title'].includes('ตัวอย่าง'))
  assert.ok(DEFAULT_SETTINGS['contact.phone'].includes('ตัวอย่าง'))
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (/^(seo|site)\./.test(k)) continue // meta/ชื่อเว็บ ไม่ใช่ข้อความในหน้า
    assert.ok(!/\((ตัวอย่าง|สมมติ|เว็บตัวอย่าง)[^)]*\)/.test(v) || k === 'about.team.title' || k === 'contact.phone' || v.includes(SAMPLE_AUTHOR), `${k}: วงเล็บ "(ตัวอย่าง)" ซ้ำ: ${v}`)
  }
})

test('ข้อความ seed ไม่ขัดกัน: ไม่มีประโยคว่าระบบเก็บ/บันทึกข้อมูลสุขภาพ (เว็บสมมติไม่เก็บข้อมูลจริง) และประโยค "เก็บข้อมูล" ต้องเป็นการปฏิเสธ', () => {
  for (const { where, text } of allTexts()) {
    if (where.includes(':body_markdown') || where.includes(':faq')) continue // บทความ: พูดถึงการจดบันทึกของผู้อ่านเอง ไม่ใช่ระบบ
    for (const bad of ['เก็บข้อมูลสุขภาพ', 'เก็บไว้ในที่เดียว', 'บันทึกประวัติ', 'เก็บประวัติ']) assert.ok(!text.includes(bad), `${where}: "${bad}"`)
    for (const m of text.matchAll(/เก็บข้อมูล/g)) assert.ok(text.slice(0, m.index).endsWith('ไม่มีการ'), `${where}: "เก็บข้อมูล" ต้องเป็นรูปปฏิเสธ`)
  }
  assert.match(DEFAULT_SETTINGS['home.hero.subtitle'], /^ตัวอย่างหน้าจอ.*ไม่มีการเก็บข้อมูลจริง$/)
})

test('renderSeedBody แปลงบทความตัวอย่างเป็นหัวข้อ/รายการ และพังเร็วถ้าแปลงไม่ผ่าน', () => {
  const out = renderSeedBody('## หัวข้อ\n\n- ข้อหนึ่ง\n- ข้อสอง')
  assert.equal(out, '<h2>หัวข้อ</h2>\n<ul><li>ข้อหนึ่ง</li><li>ข้อสอง</li></ul>')
  assert.throws(() => renderSeedBody('ก'.repeat(60000)), /แปลงบทความตัวอย่างไม่ผ่าน/)
})

test('L6: contact.line เป็นข้อความตัวอย่างที่ชัดเจน — ไม่ใช่รูปแบบ LINE ID จริง (@ + อักษรละติน/ตัวเลข) และไม่ถูกสร้างเป็นลิงก์', () => {
  const v = DEFAULT_SETTINGS['contact.line']
  assert.ok(!/^@[A-Za-z0-9._-]{3,}$/.test(v), v)
  assert.ok(/ตัวอย่าง/.test(v) && /ไม่ใช่/.test(v))
})
