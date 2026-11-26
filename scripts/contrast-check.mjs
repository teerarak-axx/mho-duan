// ตัวคำนวณคอนทราสต์ WCAG 2.x ของระบบสีใน public/css/site.css (ไม่มี dependency)
// ใช้ได้ 2 แบบ: `node scripts/contrast-check.mjs` พิมพ์ตาราง · หรือ import { checkContrast } จากเทสต์ (test/contrast.test.mjs)
// หลักคิด: ตัวอักษรที่ไม่มีพื้นทึบของตัวเองอาจทับฟองตกแต่ง (.bub) / ลวดลายจุด (.deco::before) ที่ตำแหน่งใดก็ได้ ตามความกว้างจอ
// จึงตรวจแบบ "กรณีเลวร้ายที่สุด": ซ้อนทุกชั้นที่เป็นไปได้ใต้ตัวอักษรเสมอ ไม่ใช่ดูจากตำแหน่งจริงบางความกว้าง
// (การตรวจพิกเซลจริงในเบราว์เซอร์ทำแยกต่างหาก; สคริปต์นี้ตรวจค่าสีที่เขียนใน CSS)
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const CSS_PATH = fileURLToPath(new URL('../public/css/site.css', import.meta.url))

export const hex = (h) => {
  const m = /^#([0-9a-f]{6})$/i.exec(h.trim())
  if (!m) throw new Error(`ไม่ใช่สี hex 6 หลัก: ${h}`)
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
export const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
export const contrast = (a, b) => {
  const la = luminance(a), lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
// ซ้อนสี fg (โปร่งใส alpha) บน bg
export const over = (fg, alpha, bg) => fg.map((c, i) => Math.round(c * alpha + bg[i] * (1 - alpha)))

// อ่านค่าจาก CSS เพื่อให้เทสต์ล้มเมื่อมีคนเปลี่ยนสี/ความทึบของฟองแล้วคอนทราสต์ตก
export function readTokens(css) {
  const v = (name) => {
    const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)
    if (!m) throw new Error(`ไม่พบตัวแปรสี --${name}`)
    return hex(m[1])
  }
  const rule = (selector) => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(?:^|\\n)\\s*${esc}\\s*\\{([^}]*)\\}`, 'g')
    let body = ''
    for (let m; (m = re.exec(css)); ) body += m[1] + ';'
    return body
  }
  const num = (body, prop) => { const m = new RegExp(`(?:^|[;\\s])${prop}:\\s*([0-9.]+)`).exec(body); return m ? Number(m[1]) : null }
  const gradStops = (name) => {
    const m = new RegExp(`--${name}:\\s*linear-gradient\\([^)]*\\)`).exec(css)
    if (!m) throw new Error(`ไม่พบไล่สี --${name}`)
    return [...m[0].matchAll(/#[0-9a-fA-F]{6}/g)].map((x) => hex(x[0]))
  }
  const bub = rule('.bub')
  const bub3 = rule('.bub:nth-child(3)')
  const deco = rule('.deco::before')
  const dot = /rgba\(11,\s*124,\s*117,\s*([0-9.]+)\)/.exec(deco)
  const dark = rule('.deco-dark .bub')
  // วงแหวน: เขียน rgba ตรง ๆ ในกฎ หรือผ่านตัวแปร --ring-dark
  const ringRe = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\)/
  const ring = ringRe.exec(/inset 0 0 0 2px ([^;]*)/.exec(dark)?.[1] ?? '') ?? (/var\(--ring-dark\)/.test(dark) ? new RegExp(`--ring-dark:\\s*${ringRe.source}`).exec(css)?.slice(0) : null)
  const small = /@media \(max-width: 48rem\) \{[\s\S]*?\n\}/.exec(css)?.[0] ?? ''
  return {
    ink: v('ink'), inkSoft: v('ink-soft'), teal: v('teal'), tealDeep: v('teal-deep'), amber: v('amber'),
    bg: v('bg'), mintSoft: v('mint-soft'), white: v('white'), line: v('line'),
    gradLight: gradStops('grad-light'), gradButton: gradStops('grad-button'), gradDark: gradStops('grad-dark'),
    bubOpacity: num(bub, 'opacity'),
    bubAmberOpacity: num(bub3, 'opacity'),
    bubSmallOpacity: num(small, 'opacity'),
    dotAlpha: dot ? Number(dot[1]) : null,
    ring: ring ? { rgb: [Number(ring[1]), Number(ring[2]), Number(ring[3])], alpha: Number(ring[4]) } : null,
    darkBubOpacity: num(dark, 'opacity'),
  }
}

// พื้นหลังที่เป็นไปได้ใต้ตัวอักษร "ไม่มีพื้นทึบ" บนส่วนสีอ่อน: ฐาน x ชั้นซ้อน (ลวดลายจุด, ฟอง, ฟองบนจุด)
export function lightBackgrounds(t) {
  const bases = { white: t.white, bg: t.bg, mint: t.mintSoft }
  const out = []
  const dotted = (b) => over(hex('#0B7C75'), t.dotAlpha, b)
  const bubbles = (b) => [
    ...t.gradLight.map((c) => over(c, Math.max(t.bubOpacity, t.bubSmallOpacity ?? 0), b)),
    over(t.amber, t.bubAmberOpacity ?? t.bubOpacity, b),
  ]
  for (const [name, b] of Object.entries(bases)) {
    out.push([`${name}`, b])
    out.push([`${name}+จุด`, dotted(b)])
    bubbles(b).forEach((x, i) => out.push([`${name}+ฟอง${i}`, x]))
    bubbles(dotted(b)).forEach((x, i) => out.push([`${name}+จุด+ฟอง${i}`, x]))
  }
  return out
}

/**
 * คืนรายการผลตรวจ: { name, ratio, need, ok }
 * need = 4.5 ข้อความปกติ · 3 ส่วนประกอบ UI/ข้อความใหญ่
 */
export function checkContrast(css = readFileSync(CSS_PATH, 'utf8')) {
  const t = readTokens(css)
  const rows = []
  const add = (name, fg, bg, need = 4.5) => {
    const ratio = contrast(fg, bg)
    rows.push({ name, ratio, need, ok: ratio >= need })
  }
  const light = lightBackgrounds(t)

  // 1) ตัวอักษรบนพื้นโปร่ง (ซ้อนทับฟอง/จุดได้ทุกแบบ)
  const texts = { 'ink (หัวข้อ/เนื้อความ)': t.ink, 'ink-soft (.lead/.muted/.hero-sub/.help)': t.inkSoft, 'teal-deep (ชื่อผู้รีวิว/เมนูปัจจุบัน)': t.tealDeep }
  for (const [tn, tc] of Object.entries(texts)) for (const [bn, bc] of light) add(`${tn} บน ${bn}`, tc, bc)
  // teal (#0B7C75) บนพื้นที่ถูกฟอง/จุดซ้อนไม่มีทางผ่าน 4.5 (ผ่านได้เฉพาะพื้นขาว/mint ล้วน) จึงกำหนดว่า teal ใช้กับพื้นทึบเท่านั้น
  // (.btn-secondary / .chip-outline มี background: var(--white); เทสต์ใน test/contrast.test.mjs ตรวจกฎนี้ใน CSS)
  for (const [bn, bc] of [['white', t.white], ['bg', t.bg], ['mint', t.mintSoft]]) add(`teal (ลิงก์/chip-outline/btn-secondary) บนพื้นทึบ ${bn}`, t.teal, bc)

  // 2) ปุ่ม/ชิปที่มีพื้นทึบของตัวเอง
  t.gradButton.forEach((c, i) => add(`btn-primary ตัวขาว บนไล่สีปุ่ม #${i}`, t.white, c))
  t.gradLight.forEach((c, i) => add(`btn-light ตัวหมึก บนไล่สีสว่าง #${i}`, t.ink, c))
  add('btn-amber/chip-amber/topbar ตัวหมึก บนอำพัน', t.ink, t.amber)
  add('chip ตัวหมึก บน mint-soft', t.ink, t.mintSoft)
  add('chip-solid ตัวขาว บน teal', t.white, t.teal)
  add('btn-secondary/chip-outline ตัวทีล บนพื้นขาว (ต้องมีพื้นทึบ)', t.teal, t.white)
  add('btn-secondary:hover ตัวทีลเข้ม บน mint-soft', t.tealDeep, t.mintSoft)

  // 3) พื้นเข้ม (ท้ายเว็บ, card-dark, แถบ CTA) ตัวขาว
  t.gradDark.forEach((c, i) => add(`ตัวขาว บนไล่สีเข้ม #${i}`, t.white, c))
  if (t.ring) t.gradDark.forEach((c, i) => add(`ตัวขาว บนวงแหวนฟองบนพื้นเข้ม #${i} (ซ้อนสุดเลวร้าย)`, t.white, over(t.ring.rgb, t.ring.alpha, c)))

  // 4) ส่วนประกอบ UI ≥ 3:1 (เส้นขอบปุ่ม/ชิป/ช่องกรอก เทียบกับพื้นที่ล้อมรอบเลวร้ายสุด)
  for (const [bn, bc] of light) add(`UI: เส้นขอบ teal เทียบ ${bn}`, t.teal, bc, 3)
  add('UI: เส้นขอบช่องกรอก --line บนพื้นขาว', t.line, t.white, 3)

  return rows
}

// พิมพ์ตารางเมื่อรันตรง ๆ
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const css = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : undefined
  const rows = checkContrast(css)
  const bad = rows.filter((r) => !r.ok)
  for (const r of rows) console.log(`${r.ok ? 'ผ่าน' : 'ตก '} ${r.ratio.toFixed(2).padStart(5)} (ต้อง ${r.need})  ${r.name}`)
  console.log(`\nรวม ${rows.length} คู่ ตก ${bad.length}  ต่ำสุด ${Math.min(...rows.map((r) => r.ratio / r.need)).toFixed(2)}x ของเกณฑ์`)
  process.exitCode = bad.length ? 1 : 0
}
