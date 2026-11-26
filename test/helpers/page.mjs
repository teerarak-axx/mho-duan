// ตัวช่วยเทสต์หน้า HTML (regex ล้วน ไม่มี dependency) — ใช้กับ HTML ที่ Worker เรนเดอร์เองซึ่งรูปแบบคงที่
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url))
export const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')
export const readPublic = (rel) => readFileSync(join(PUBLIC_DIR, rel), 'utf8')
export const publicExists = (rel) => existsSync(join(PUBLIC_DIR, rel))

export const tags = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map((m) => m[0])
export const attr = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag)?.[1] ?? null
export const hasAttr = (tag, name) => new RegExp(`\\s${name}(\\s|=|>|/)`, 'i').test(tag)

// ลบ <svg>...</svg> ออก (ใช้เมื่อต้องการดูเฉพาะแท็กนอก SVG inline)
export const withoutSvg = (html) => html.replace(/<svg\b[\s\S]*?<\/svg>/gi, '')

// <script> ที่อนุญาตในหน้าสาธารณะ (CSP script-src 'self'): (1) ไฟล์ภายนอก /js/*.js?v=<แฮช> ตัวเปล่า หรือ (2) <script type="application/ld+json"> ที่เป็น JSON ล้วน
// (ข้อมูลที่ไม่ถูกรัน) — คืน [] ถ้าถูกต้องทั้งหมด หรือรายการข้อความบอกปัญหา
export function scriptProblems(html) {
  const problems = []
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/^ src="\/js\/[a-z]+\.js\?v=[0-9a-f]{10}"(?: defer)?$/.test(m[1]) && m[2] === '') continue
    if (m[1] === ' type="application/ld+json"') {
      try { JSON.parse(m[2]) } catch (e) { problems.push(`ld+json parse ไม่ได้: ${e.message}`) }
      if (/<|>/.test(m[2])) problems.push('ld+json มี < หรือ > ดิบ (ต้อง escape เป็น \\u003c / \\u003e)')
      continue
    }
    problems.push(`script ไม่อนุญาต: ${m[0].slice(0, 100)}`)
  }
  return problems
}
// JSON-LD ทุกก้อนในหน้า -> รายการโหนดของ @graph ทั้งหมด
export function jsonLdNodes(html) {
  const nodes = []
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    const doc = JSON.parse(m[1])
    nodes.push(...(doc['@graph'] ?? [doc]))
  }
  return nodes
}
