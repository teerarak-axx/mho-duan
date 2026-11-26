// แพ็กชุดส่งมอบ: คัดลอก "เฉพาะรายการไฟล์ที่อนุญาต" ไปโฟลเดอร์ชั่วคราวนอกโปรเจกต์ → ตรวจด้วย release-check โหมด --pack → สร้าง .tar.gz
// ใช้แทนการ zip ทั้งโฟลเดอร์ (ซึ่งจะพา .dev.vars / .wrangler / node_modules / CLAUDE.md / docs ไปด้วย) — ไม่พึ่ง git, ไม่มี dependency (ใช้คำสั่ง tar ของระบบ:
// Linux/macOS มีมาให้ Windows 10 ขึ้นไปมี tar.exe)
//   npm run pack -- <โฟลเดอร์ปลายทาง นอกโปรเจกต์>      ผลลัพธ์: <ปลายทาง>/mho-duan-<เวอร์ชัน>.tar.gz
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { basename, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { runChecks } from './release-check.mjs'
import { COPY_LIST, HERO_SOURCE } from './build-assets.mjs'
import { FONT_DIR, SHIPPED_FONTS, SHIPPED_LICENSE, verifyFontFiles } from './fonts.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
// รายการที่ "อนุญาต" (ที่เหลือไม่ถูกคัดลอก) — docs/ และ CLAUDE.md เป็นเอกสารภายในทีม จึงไม่รวม; design/archive = งานออกแบบเก่าที่ไม่ใช้
export const PACK_ALLOW = ['package.json', 'package-lock.json', 'wrangler.jsonc', '.gitignore', '.dev.vars.example', 'README.md', 'migrations', 'public', 'scripts', 'src', 'design']   // ไม่รวม test/ (เทสต์อยู่ในชุดต้นฉบับของทีม; ชุดส่งมอบรัน npm ci + build:assets ได้ครบโดยไม่ต้องใช้)
// design/: ส่งเฉพาะไฟล์ที่ scripts/build-assets.mjs ต้องใช้ (COPY_LIST + hero) + ฟอนต์ IBM Plex ต้นฉบับ/OFL — ตัด archive, tools, preview png, ภาพ PNG ซ้ำ ฯลฯ
const DESIGN_FILES = new Set([...COPY_LIST.map(([from]) => from), HERO_SOURCE].map((f) => join('design', f)))
const DESIGN_DIRS = new Set(['design', ...[...DESIGN_FILES].flatMap((f) => { const parts = f.split(sep); return parts.slice(1, -1).map((_, i) => parts.slice(0, i + 2).join(sep)) })])
const designAllowed = (rel) => DESIGN_FILES.has(rel) || DESIGN_DIRS.has(rel) || rel === FONT_DIR || (rel.startsWith(FONT_DIR + sep) && (SHIPPED_FONTS.includes(basename(rel)) || basename(rel) === SHIPPED_LICENSE))
// design/fonts: ส่งเฉพาะฟอนต์ต้นฉบับ IBM Plex 4 ไฟล์ + OFL ของมัน (ไม่แก้ไข — ตรวจ SHA-256 ใน scripts/font-manifest.json) ฟอนต์อื่นใน design/ ไม่ส่ง
const SKIP = (rel) => /(^|[\\/])(\.DS_Store|Thumbs\.db)$/.test(rel) || ((rel === 'design' || rel.startsWith('design' + sep)) && !designAllowed(rel))

export function pack(outDir, { root = ROOT } = {}) {
  const out = resolve(outDir)
  if (out === resolve(root) || out.startsWith(resolve(root) + sep)) throw new Error('โฟลเดอร์ปลายทางต้องอยู่นอกโปรเจกต์')
  mkdirSync(out, { recursive: true })
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
  const stage = mkdtempSync(join(out, '.pack-'))
  const dir = join(stage, 'mho-duan')
  try {
    mkdirSync(dir)
    for (const item of PACK_ALLOW) {
      if (!existsSync(join(root, item))) throw new Error(`ไม่พบ ${item} ในโปรเจกต์`)
      cpSync(join(root, item), join(dir, item), { recursive: true, filter: (src) => !SKIP(relative(root, src)) })
    }
    // ก่อน/หลังคัดลอก: ต้นฉบับต้องตรง manifest (ห้ามทำชุดที่มีฟอนต์ถูกแก้)
    const srcProblems = verifyFontFiles(root)
    if (srcProblems.length) throw new Error(`ฟอนต์ต้นฉบับไม่ผ่านการตรวจ:\n${srcProblems.join('\n')}`)
    const copyProblems = verifyFontFiles(dir)
    if (copyProblems.length) throw new Error(`ฟอนต์ที่คัดลอกไม่ตรงต้นฉบับ:\n${copyProblems.join('\n')}`)
    for (const f of DESIGN_FILES) if (!existsSync(join(dir, f))) throw new Error(`ชุดส่งมอบขาด ${f} ที่ build:assets ต้องใช้`)
    const { errors } = runChecks({ root: dir, pack: true })
    if (errors.length) throw new Error(`ชุดส่งมอบไม่ผ่านการตรวจ:\n${errors.join('\n')}`)
    const file = join(out, `mho-duan-${version}.tar.gz`)
    execFileSync('tar', ['-czf', file, '-C', stage, 'mho-duan'])
    // หลังแพ็ก: แตกไฟล์ออกมาอีกที่แล้วเทียบ hash ซ้ำ (ผลต้องเหมือนก่อนแพ็ก)
    const check = mkdtempSync(join(out, '.unpack-'))
    try {
      execFileSync('tar', ['-xzf', file, '-C', check])
      const after = verifyFontFiles(join(check, 'mho-duan'))
      if (after.length) throw new Error(`หลังแพ็กฟอนต์ไม่ตรงต้นฉบับ:\n${after.join('\n')}`)
    } finally {
      rmSync(check, { recursive: true, force: true })
    }
    return { file, size: statSync(file).size, fonts: SHIPPED_FONTS.length + 1 }
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dest = process.argv[2]
  if (!dest) { console.error('ใช้: npm run pack -- <โฟลเดอร์ปลายทางนอกโปรเจกต์>'); process.exit(2) }
  try {
    const { file, size } = pack(dest)
    console.error(`แพ็กแล้ว: ${file} (${(size / 1024).toFixed(0)} KB) — ตรวจโหมด --pack ผ่าน`)
  } catch (e) {
    console.error(`✖ ${e.message}`)
    process.exit(1)
  }
}
