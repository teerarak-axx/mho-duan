// ข้อมูลกำกับ "ข้อความหน้าเว็บที่แอดมินแก้ได้" (ขั้น 7): แบ่งเป็นส่วน (section) ตามคีย์ใน DEFAULT_SETTINGS, ป้ายชื่อภาษาไทย, กติกาความยาว/ชนิดต่อคีย์
// ทุกอย่างคำนวณจาก DEFAULT_SETTINGS (= whitelist EDITABLE_SETTING_KEYS) — เพิ่มคีย์ใน seed.mjs แล้วขึ้นในหลังบ้านเอง ไม่มีคีย์ที่แก้ได้นอกรายการนี้
import { DEFAULT_SETTINGS, isEditableSettingKey } from './seed.mjs'
import { CONTROL_MESSAGE, CONTROL_MULTILINE, CONTROL_SINGLE } from './textrules.mjs'
import { LINE_URL_MAX, safeLineUrl } from './line-button.mjs'

export const GROUPS = [
  { id: 'site', label: 'ทั่วไป · แบนเนอร์ · ท้ายเว็บ', match: (k) => /^(site|banner|nav|footer)\./.test(k) },
  { id: 'home', label: 'หน้าแรก', match: (k) => k.startsWith('home.') },
  { id: 'about', label: 'เกี่ยวกับเรา', match: (k) => k.startsWith('about.') },
  { id: 'articles', label: 'หน้ารายการบทความ', match: (k) => k.startsWith('articles.') },
  { id: 'services', label: 'บริการ', match: (k) => k.startsWith('services.') },
  { id: 'contact', label: 'ติดต่อ', match: (k) => k.startsWith('contact.') },
  { id: 'seo', label: 'SEO (ชื่อและคำอธิบายสำหรับ Google)', match: (k) => k.startsWith('seo.') },
]

// คีย์ที่อยู่ใน whitelist (EDITABLE_SETTING_KEYS) แต่ "ยังไม่มีผลบนหน้าใดของเว็บ" — ซ่อนจากหน้าแก้ไขเพื่อไม่ให้แอดมินแก้แล้วไม่เห็นอะไรเปลี่ยน
//  site.tagline: ยังไม่มีหน้าไหนอ่านค่า (footer.about ใช้ข้อความของตัวเอง)
// ขั้น 8: site.description (ใช้เป็นคำอธิบายองค์กรใน JSON-LD, สรุปใน llms.txt และค่าสำรองของ meta description) และ home.articles.title / .cta
// (ส่วนบทความล่าสุดบนหน้าแรก) มีผลบนหน้าเว็บแล้ว จึงเอาออกจากรายการซ่อน — แอดมินแก้ได้
export const HIDDEN_KEYS = Object.freeze(new Set(['site.tagline']))

const SECTION_TITLES = {
  site: 'ข้อมูลเว็บ', banner: 'แถบบนสุด (แบนเนอร์)', nav: 'ปุ่มในเมนู', footer: 'ท้ายเว็บ',
  hero: 'ส่วนบนสุด (Hero)', highlights: 'จุดเด่น 3 ข้อ', features: 'ฟีเจอร์ 6 อย่าง', steps: 'ขั้นตอนการใช้งาน', reviews: 'รีวิวตัวอย่าง',
  faq: 'คำถามที่พบบ่อย', articles: 'ส่วนบทความ', contact: 'ส่วนติดต่อ', cta: 'ส่วนชวนปรึกษา', intro: 'บทนำ', mission: 'พันธกิจ', values: 'ค่านิยม',
  how: 'วิธีทำงาน', review: 'การตรวจทานเนื้อหา', team: 'ทีมงาน (ตัวอย่าง)', overview: 'ภาพรวมบริการ', list: 'หัวข้อรายการบริการ',
  channels: 'ช่องทางปรึกษา', price: 'เรื่องค่าบริการ', scope: 'ขอบเขตบริการ', empty: 'ข้อความเมื่อยังไม่มีบทความ',
}
const SEO_TITLES = { home: 'SEO หน้าแรก', about: 'SEO หน้าเกี่ยวกับเรา', services: 'SEO หน้าบริการ', articles: 'SEO หน้ารายการบทความ' }
const FIELD_LABELS = {
  title: 'หัวข้อ', text: 'ข้อความ', subtitle: 'คำโปรย', cta: 'ข้อความปุ่ม', cta_secondary: 'ข้อความปุ่มรอง', title_mark: 'ข้อความเน้นท้ายหัวข้อ',
  link: 'ข้อความลิงก์', name: 'ชื่อ', role: 'บทบาท', lead: 'ข้อความนำ', q: 'คำถาม', a: 'คำตอบ', for: 'เหมาะกับ', button: 'ข้อความปุ่ม',
  image_alt: 'คำอธิบายรูป (alt)', description: 'คำอธิบาย', tagline: 'แท็กไลน์', line: 'LINE', phone: 'โทรศัพท์', email: 'อีเมล',
  emergency: 'ข้อความฉุกเฉิน', about: 'คำอธิบายสั้น', name_en: 'ชื่อภาษาอังกฤษ',
}

const KEY_LABELS = {
  'site.name': 'ชื่อเว็บ', 'site.name_en': 'ชื่อเว็บ (ภาษาอังกฤษ)', 'site.tagline': 'แท็กไลน์', 'site.description': 'คำอธิบายเว็บ',
  'banner.text': 'ข้อความแถบบนสุด', 'nav.cta': 'ข้อความปุ่มในเมนู', 'footer.emergency': 'ข้อความฉุกเฉิน (ท้ายเว็บ)', 'footer.about': 'ข้อความอธิบายท้ายเว็บ',
  'contact.line': 'LINE', 'contact.phone': 'เบอร์โทรศัพท์', 'contact.email': 'อีเมล',
  'contact.line.url': 'ลิงก์ปุ่มแชท LINE (ปุ่มลอยมุมขวาล่าง)', 'contact.line.enabled': 'แสดงปุ่มแชท LINE ลอย (on = แสดง, off = ซ่อน)',
}
const isNum = (s) => /^\d+$/.test(s)

export const groupOf = (key) => GROUPS.find((g) => g.match(key))

// รหัสส่วน: site/contact ใช้คำแรก, อื่น ๆ ใช้สองคำแรก (home.hero, services.1, about.review ฯลฯ)
export function sectionIdOf(key) {
  const segs = key.split('.')
  const g = groupOf(key)
  if (g.id === 'site' || g.id === 'contact') return segs[0]
  return `${segs[0]}.${segs[1]}`
}
// ใช้ใน URL: / admin/content/<slug> (จุด -> ขีด)
export const slugOf = (id) => id.replace(/\./g, '-')

function sectionTitle(id) {
  const [first, second] = id.split('.')
  if (first === 'seo') return SEO_TITLES[second] ?? `SEO ${second}`
  if (first === 'contact') return 'ช่องทางติดต่อ'
  if (second === undefined) return SECTION_TITLES[first] ?? first
  if (isNum(second)) return `บริการที่ ${second}`
  return SECTION_TITLES[second] ?? second
}

export const SECTIONS = (() => {
  const byId = new Map()
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (HIDDEN_KEYS.has(key)) continue
    const id = sectionIdOf(key)
    if (!byId.has(id)) byId.set(id, { id, slug: slugOf(id), group: groupOf(key).id, title: sectionTitle(id), keys: [] })
    byId.get(id).keys.push(key)
  }
  return [...byId.values()]
})()
export const sectionBySlug = (slug) => SECTIONS.find((s) => s.slug === slug) ?? null

export function labelOf(key) {
  if (KEY_LABELS[key]) return KEY_LABELS[key]
  const segs = key.split('.')
  const g = groupOf(key)
  if (g.id === 'site' || g.id === 'contact') return FIELD_LABELS[segs.slice(1).join('.')] ?? FIELD_LABELS[segs.at(-1)] ?? key
  const rest = segs.slice(2)
  const idx = rest.find(isNum)
  const field = rest.filter((x) => !isNum(x)).join('.')
  if (key.startsWith('seo.')) return segs[2] === 'title' ? 'ชื่อหน้า (title)' : 'คำอธิบายหน้า (description)'
  if (rest.length === 0) return `${FIELD_LABELS[segs[1]] ?? ''}`.trim() || sectionTitle(sectionIdOf(key))
  return `${idx ? `ข้อ ${idx} · ` : ''}${field ? (FIELD_LABELS[field] ?? field) : 'ข้อความ'}`
}

// ---------------------------------------------------------------------------------------------
// กติกาต่อคีย์
// ---------------------------------------------------------------------------------------------
const MULTILINE_FIELDS = new Set(['text', 'a', 'for', 'intro', 'subtitle', 'lead', 'about', 'description'])
export function ruleFor(key) {
  if (key === 'contact.line.url') return { max: LINE_URL_MAX, multiline: false }
  if (key === 'contact.line.enabled') return { max: 10, multiline: false }
  const last = key.split('.').at(-1)
  if (key.startsWith('seo.') && last === 'title') return { max: 70, multiline: false }
  if (key.startsWith('seo.') && last === 'description') return { max: 200, multiline: true }
  if (key === 'site.description') return { max: 300, multiline: true }
  if (key.startsWith('contact.')) return { max: 100, multiline: false }
  if (key === 'banner.text' || key === 'footer.emergency') return { max: 120, multiline: false }
  const multiline = MULTILINE_FIELDS.has(last) || /\.review\.\d+$/.test(key) || key === 'services.intro' || DEFAULT_SETTINGS[key]?.length > 90
  return multiline ? { max: 600, multiline: true } : { max: 150, multiline: false }
}


/**
 * ตรวจค่าหนึ่งช่อง — คืน { value } (ค่าที่จะเก็บ; ว่าง -> ค่าเริ่มต้นในโค้ด) หรือ { error }
 * ค่าที่เก็บเป็นข้อความล้วนเสมอ (แสดงผ่าน html`` ที่ escape) ไม่มี HTML/Markdown ในช่องเหล่านี้
 */
export function validateSetting(key, raw) {
  if (!isEditableSettingKey(key)) return { error: 'ไม่อนุญาตให้แก้ช่องนี้' }
  if (typeof raw !== 'string') return { error: 'ค่าไม่ถูกต้อง' }
  const { max, multiline } = ruleFor(key)
  let v = raw.replace(/\r\n?/g, '\n')
  if ((multiline ? CONTROL_MULTILINE : CONTROL_SINGLE).test(multiline ? v : v.replace(/[\n\t]/g, ' '))) return { error: CONTROL_MESSAGE }
  v = multiline ? v.split('\n').map((l) => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim() : v.replace(/\s+/g, ' ').trim()
  if (v.length > max) return { error: `ยาวเกินกำหนด (สูงสุด ${max} ตัวอักษร ตอนนี้ ${v.length})` }
  if (v === '') return { value: DEFAULT_SETTINGS[key] }
  // ปุ่มแชท LINE: ลิงก์ต้องผ่าน allowlist เข้ม (https + โฮสต์ของ LINE เท่านั้น); สวิตช์รับเฉพาะ on / off
  if (key === 'contact.line.url' && safeLineUrl(v)) return { value: safeLineUrl(v) }
  if (key === 'contact.line.url') return { error: 'ลิงก์ไม่ถูกต้อง — ต้องขึ้นต้นด้วย https:// และเป็นโฮสต์ line.me, lin.ee หรือ page.line.me เท่านั้น (เช่น https://line.me/R/ti/p/@ไอดีของคุณ หรือ https://lin.ee/รหัส) ไม่มีช่องว่าง/ตัวอักษรไทยในลิงก์' }
  if (key === 'contact.line.enabled') {
    const flag = v.toLowerCase()
    if (flag !== 'on' && flag !== 'off') return { error: 'พิมพ์ on (แสดงปุ่ม) หรือ off (ซ่อนปุ่ม) เท่านั้น' }
    return { value: flag }
  }
  return { value: v }
}

// คำอธิบายใต้ช่อง (ไม่มี = ไม่แสดง) — บอกวิธีใส่ค่าที่ไม่ชัดจากชื่อช่อง
export const HELP = Object.freeze({
  'contact.line.url': 'ใส่ลิงก์ LINE Official Account ของคุณ เช่น https://line.me/R/ti/p/@ไอดีของคุณ หรือลิงก์สั้น https://lin.ee/รหัส (รับเฉพาะ https และโฮสต์ line.me / lin.ee / page.line.me) · เว้นว่าง = ใช้ลิงก์เปิดแอป LINE ทั่วไป (ไม่ใช่บัญชีของคุณ — เว็บจริงต้องเปลี่ยน)',
  'contact.line.enabled': 'พิมพ์ on = แสดงปุ่มแชท LINE ลอยทุกหน้า · off = ซ่อนปุ่ม · เว้นว่าง = on',
})
export const helpOf = (key) => HELP[key] ?? null
