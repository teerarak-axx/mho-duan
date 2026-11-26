// ฟอนต์ต้นฉบับ IBM Plex Sans Thai ที่ส่งมอบไปกับชุดลูกค้า (ไม่ได้ดัดแปลง — ตรวจด้วย SHA-256 กับ scripts/font-manifest.json)
// ใช้ร่วมกันโดย scripts/pack.mjs (ก่อน/หลังคัดลอก/หลังแตกไฟล์ tar) และ scripts/release-check.mjs (--pack)
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const SHIPPED_FONTS = Object.freeze(['IBMPlexSansThai-Regular.ttf', 'IBMPlexSansThai-SemiBold.ttf', 'IBMPlexSansThai-Medium.ttf', 'IBMPlexSansThai-Bold.ttf'])
export const SHIPPED_LICENSE = 'OFL-IBMPlexSansThai.txt'
export const FONT_DIR = join('design', 'fonts')

export const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** คืนรายการปัญหา (ว่าง = ไฟล์ทุกไฟล์มีจริงและ SHA-256 ตรงต้นฉบับ) — ไม่แก้ไขไฟล์ใด ๆ */
export function verifyFontFiles(root, dir = FONT_DIR) {
  const mpath = join(root, 'scripts', 'font-manifest.json')
  if (!existsSync(mpath)) return [`ไม่พบ scripts/font-manifest.json (ใช้ตรวจ hash ของฟอนต์ต้นฉบับ)`]
  const manifest = JSON.parse(readFileSync(mpath, 'utf8')).files
  const problems = []
  for (const name of [...SHIPPED_FONTS, SHIPPED_LICENSE]) {
    const p = join(root, dir, name)
    if (!existsSync(p)) { problems.push(`ไม่พบ ${join(dir, name)} (ต้องส่งไปกับชุด)`); continue }
    const h = sha256(p)
    if (h !== manifest[name]) problems.push(`${join(dir, name)} ไม่ตรงต้นฉบับ (sha256 ${h.slice(0, 12)}… ≠ ${String(manifest[name]).slice(0, 12)}…) — ห้ามส่งฟอนต์ที่ถูกแก้ไข`)
  }
  return problems
}
