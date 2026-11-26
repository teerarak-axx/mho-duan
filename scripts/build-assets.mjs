// สร้างไฟล์ที่ได้จากต้นฉบับใน design/ (ไม่มี dependency — Node ล้วน) รันด้วย:  npm run build:assets
//  1) คัดลอก "เฉพาะไฟล์ที่ใช้จริง" จาก design/ ไป public/ (ห้ามแก้ใน design/ — แก้ที่ design/ แล้วรันสคริปต์นี้ใหม่)
//  2) สร้าง src/generated.mjs: HERO_1_SVG (hero-1-c2.svg เตรียมสำหรับฝัง inline) และ ASSET_VERSION (แฮชของ public/css + public/js)
// หลังแก้ public/css/*.css หรือ public/js/*.js ต้องรันใหม่ทุกครั้ง (เทสต์ test/assets.test.mjs ล้มถ้าลืม)
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DESIGN = join(ROOT, 'design')

// [ต้นทางใน design/, ปลายทางใน public/] — โลโก้ C2 เท่านั้น (ไม่ใช้ C/A/B)
export const COPY_LIST = [
  ...['logo-c2.svg', 'logo-c2-dark.svg', 'favicon-c2.svg', 'favicon-c2-dark.svg', 'favicon-c2-16.png', 'favicon-c2-32.png',
    'favicon-c2-dark-16.png', 'favicon-c2-dark-32.png', 'apple-touch-c2-180.png'].map((f) => [`logo/c2/${f}`, `brand/${f}`]),
  ['og-image-c2.png', 'brand/og-image-c2.png'],
  // ภาพประกอบหน้า /about (วิดีโอคอลที่บ้าน) ใช้เป็น <img> นิ่ง ๆ ไม่ฝัง inline จึงไม่มีปัญหา id ชน (ไฟล์ 14 KB)
  ['illustrations/hero-2-c2.svg', 'illustrations/hero-2-c2.svg'],
  ...['icon-1-schedule', 'icon-2-chat', 'icon-3-search', 'icon-4-channel', 'icon-5-records', 'icon-6-coverage']
    .map((n) => [`illustrations/icons/${n}.svg`, `icons/${n}.svg`]),
  // ไอคอนการ์ดบริการ 6 หัวข้อ (หน้า /services) — ตามลำดับการ์ด: ทั่วไป · สุขภาพใจ · แม่และเด็ก · ไลฟ์สไตล์ · ติดตามอาการ · ผลตรวจ
  ...['icon-svc-1-general', 'icon-svc-2-mind', 'icon-svc-3-family', 'icon-svc-4-lifestyle', 'icon-svc-5-followup', 'icon-svc-6-lab']
    .map((n) => [`icons/${n}.svg`, `icons/${n}.svg`]),
]

export const HERO_SOURCE = 'illustrations/hero-1-c2.svg'
const HERO_PARALLAX = { slow: ['h1-bg-blob', 'h1-rings'], fast: ['h1-heart', 'h1-mascot'] }

// แปลง SVG ของ hero ให้พร้อมฝัง inline: ตัดคำนำหน้า XML, เปลี่ยน <title> เป็น aria-label (ไม่ให้ขึ้นทูลทิปทั้งภาพ), ใส่ class/focusable,
// ตรวจ data-parallax ตามตารางใน design/README.md — แล้วตรวจว่าปลอดภัย (ไม่มี style/script/ลิงก์ภายนอก, id ไม่ซ้ำ, ขึ้นต้น h1)
export function prepareHeroSvg(source) {
  let svg = source.replace(/^﻿/, '').replace(/<\?xml[^>]*\?>\s*/, '').replace(/<!--[\s\S]*?-->/g, '').trim()
  const rawTitle = /<title>([^<]*)<\/title>/.exec(svg)?.[1] ?? ''
  if (/["&<>]/.test(rawTitle)) throw new Error('hero svg: title มีอักขระพิเศษ')
  // ชื่อภาพในไฟล์ต้นฉบับขึ้นต้นว่า "… แบบ 1: …" (เลขแบบของนักออกแบบ ไม่ใช่ข้อความสำหรับผู้ใช้) — ตัดคำว่า "แบบ N" ออกตอนฝัง ไม่แตะไฟล์ใน design/
  const title = rawTitle.replace(/\s*แบบ\s*[0-9๐-๙]+\s*[:：]\s*/, ': ').trim()
  if (/แบบ\s*[0-9๐-๙]/.test(title)) throw new Error('hero svg: aria-label ยังมีเลขแบบของนักออกแบบ')
  svg = svg.replace(/<title>[^<]*<\/title>/, '')
  svg = svg.replace(/^<svg\b([^>]*)>/, (_m, attrs) => {
    const clean = attrs.replace(/\s(role|data-hero|aria-label)="[^"]*"/g, '')
    return `<svg${clean} class="hero-art" role="img" aria-label="${title}" focusable="false">`
  })
  // ต้นฉบับมี data-parallax ครบตามตารางใน design/README.md อยู่แล้ว — ตรวจว่าครบและระดับถูกต้อง (ไม่เพิ่มซ้ำ)
  for (const [level, ids] of Object.entries(HERO_PARALLAX)) {
    for (const id of ids) {
      if (!new RegExp(`<[a-z]+ id="${id}" data-parallax="${level}"[ >]`).test(svg)) throw new Error(`hero svg: #${id} ต้องมี data-parallax="${level}"`)
    }
  }
  if ([...svg.matchAll(/data-parallax=/g)].length !== Object.values(HERO_PARALLAX).flat().length) throw new Error('hero svg: จำนวน data-parallax ไม่ตรงตาราง')
  if (/<[^>]*\s([a-z-]+)="[^"]*"[^>]*\s\1="/i.test(svg)) throw new Error('hero svg: มีแอตทริบิวต์ซ้ำในแท็กเดียว')
  if (/<(style|script|image|foreignObject|use|a)\b|\son[a-z]+\s*=|\sstyle\s*=|href\s*=|javascript:|<!\[CDATA|<!ENTITY/i.test(svg)) {
    throw new Error('hero svg: มีองค์ประกอบ/แอตทริบิวต์ที่ไม่อนุญาตสำหรับการฝัง inline')
  }
  const ids = [...svg.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1])
  if (new Set(ids).size !== ids.length) throw new Error('hero svg: id ซ้ำ')
  for (const id of ids) if (!/^h1[a-z0-9-]*$/.test(id)) throw new Error(`hero svg: id "${id}" ไม่ขึ้นต้น h1 (เสี่ยงชนกับส่วนอื่นของหน้า)`)
  if (!svg.startsWith('<svg') || !svg.endsWith('</svg>')) throw new Error('hero svg: โครงสร้างผิดปกติ')
  return svg
}

// แฮชเนื้อหา public/css/*.css และ public/js/*.js (เรียงชื่อ) -> 10 ตัวอักษร ใช้เป็น ?v= ของลิงก์ (ไฟล์เปลี่ยน = URL เปลี่ยน = แคช immutable ไม่ค้าง)
export function computeAssetVersion(publicDir = join(ROOT, 'public')) {
  const h = createHash('sha256')
  for (const dir of ['css', 'js']) {
    const d = join(publicDir, dir)
    if (!existsSync(d)) continue
    for (const f of readdirSync(d).sort()) {
      h.update(`${dir}/${f}\0`)
      h.update(readFileSync(join(d, f)))
      h.update('\0')
    }
  }
  return h.digest('hex').slice(0, 10)
}

export function generatedSource(heroSource, version) {
  return `// สร้างโดย scripts/build-assets.mjs (npm run build:assets) — ห้ามแก้ด้วยมือ\n` +
    `export const ASSET_VERSION = ${JSON.stringify(version)}\n` +
    `// hero-1-c2.svg เตรียมฝัง inline ครั้งเดียวต่อหน้า (ไฟล์ของเราเอง ไม่มีข้อมูลจากผู้ใช้) — ตรวจโดย prepareHeroSvg\n` +
    `export const HERO_1_SVG = ${JSON.stringify(prepareHeroSvg(heroSource))}\n`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!existsSync(DESIGN)) throw new Error('ไม่พบโฟลเดอร์ design/')
  for (const [from, to] of COPY_LIST) {
    const dest = join(ROOT, 'public', to)
    mkdirSync(dirname(dest), { recursive: true })
    copyFileSync(join(DESIGN, from), dest)
  }
  const out = generatedSource(readFileSync(join(DESIGN, HERO_SOURCE), 'utf8'), computeAssetVersion())
  writeFileSync(join(ROOT, 'src/generated.mjs'), out)
  console.log(`คัดลอก ${COPY_LIST.length} ไฟล์ + สร้าง src/generated.mjs (ASSET_VERSION=${computeAssetVersion()})`)
}
