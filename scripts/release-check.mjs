// ตรวจความพร้อมส่งมอบ/deploy (ขั้น 9) — ไม่มี dependency, ไม่แตะเครือข่าย/บัญชี Cloudflare, อ่านไฟล์อย่างเดียว
//   npm run release:check             ตรวจ "โค้ดที่ส่งมอบ" (ผ่านได้ทั้งที่ database_id ยังเป็น PLACEHOLDER — ค่านั้นเป็นของผู้ใช้ ใส่ตอน deploy)
//   npm run release:check -- --deploy ตรวจเข้มก่อน deploy จริง (ของผู้ซื้อ): ล้มถ้า database_id ยังเป็น PLACEHOLDER (บอกว่าต้องแก้บรรทัดไหน); อนุญาต SITE_INDEXABLE=1 แต่ต้องมี SITE_URL https
//   npm run release:check -- --pack   ตรวจโฟลเดอร์ที่จะแพ็กส่งมอบ (scripts/pack.mjs เรียกเอง): ต้องไม่มี .dev.vars/.wrangler/node_modules/CLAUDE.md/docs ฯลฯ และไม่มี SITE_INDEXABLE=1
// ออกด้วยรหัส 1 เมื่อมี "ข้อผิด" (✖); "ข้อเตือน" (▲) ไม่ทำให้ล้ม
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { basename, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseJsonc } from './jsonc.mjs'
import { siteOrigin } from '../src/seo.mjs'
import { FONT_DIR, SHIPPED_FONTS, SHIPPED_LICENSE, verifyFontFiles } from './fonts.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const FORBIDDEN_VARS = ['ADMIN_PASSWORD', 'IP_HMAC_KEY', 'DEBUG_ROUTES']
const PUBLIC_DIRS = new Set(['brand', 'css', 'fonts', 'icons', 'illustrations', 'js'])
const PUBLIC_FILES = new Set(['_headers', '.assetsignore'])
const BAD_PUBLIC_EXT = /\.(html?|map|sql|md|env|bak|dump|sqlite3?|db|log|ts|mjs|json)$/i
const MAX_TODO = 2
// ของที่ห้ามอยู่ในชุดส่งมอบ (โหมด --pack): ความลับ/ของเครื่องพัฒนา/เอกสารภายในทีม (มีชื่อต้นแบบและ path ส่วนตัว)
const PACK_FORBIDDEN = ['.dev.vars', '.wrangler', 'node_modules', '.git', 'CLAUDE.md', 'docs', '.env', '.npmrc']
const PACK_FORBIDDEN_RE = /^(\.dev\.vars\..+(?<!\.example)|\.env\..+|.+\.(pem|key|dump|sqlite3?|db|bak))$/
const PACK_SECRET_NAMES = new Set(['.dev.vars', '.env', '.npmrc'])   // ชื่อไฟล์ที่ห้ามอยู่ "ทุกระดับโฟลเดอร์"
const PACK_SECRET_DIRS = new Set(['node_modules', '.git', '.wrangler'])

/** ตรวจ wrangler.jsonc ที่ parse แล้ว (ฟังก์ชันล้วน — เทสต์เรียกได้) คืน { errors, warnings } */
export function checkWrangler(cfg, { deploy = false } = {}) {
  const errors = [], warnings = []
  const envs = { '(เว็บจริง)': cfg, ...Object.fromEntries(Object.entries(cfg.env ?? {}).map(([k, v]) => [`env.${k}`, v])) }
  if (cfg.vars && 'DEMO_MODE' in cfg.vars) errors.push('wrangler.jsonc: ห้ามตั้ง DEMO_MODE ใน vars หลัก (เปิดเฉพาะ env.demo — ห้ามบนฐานข้อมูลลูกค้า)')
  if (JSON.stringify({ ...cfg, env: undefined }).includes('DEMO_MODE')) errors.push('wrangler.jsonc: มี DEMO_MODE ในส่วนหลักของไฟล์')
  for (const [name, e] of Object.entries(cfg.env ?? {})) {
    if (name !== 'demo' && e.vars?.DEMO_MODE) errors.push(`wrangler.jsonc: env.${name} ตั้ง DEMO_MODE (อนุญาตเฉพาะ env.demo)`)
  }
  if (cfg.env?.demo?.vars?.DEMO_MODE !== '1') errors.push('wrangler.jsonc: env.demo ต้องตั้ง DEMO_MODE = "1"')
  for (const [label, e] of Object.entries(envs)) {
    for (const k of FORBIDDEN_VARS) if (e.vars && k in e.vars) errors.push(`wrangler.jsonc ${label}: ${k} ต้องเป็น secret (wrangler secret put) ห้ามอยู่ใน vars`)
    // L2: ไฟล์ที่เราส่งมอบห้ามมี SITE_INDEXABLE=1; ในโหมด --deploy (ไฟล์ของผู้ซื้อ) ตั้งได้ แต่ต้องมี SITE_URL https ที่ใช้ได้ด้วย (ไม่งั้นระบบถือเป็น noindex อยู่ดี)
    if (e.vars?.SITE_INDEXABLE === '1') {
      if (!deploy && label === '(เว็บจริง)') errors.push('wrangler.jsonc: ห้ามตั้ง SITE_INDEXABLE=1 ในไฟล์ที่ส่งมอบ — ผู้ซื้อตั้งในไฟล์ของตัวเองเมื่อพร้อมเปิดทำดัชนี')
      else if (deploy && !siteOrigin({ SITE_URL: e.vars.SITE_URL })) errors.push(`wrangler.jsonc ${label}: ตั้ง SITE_INDEXABLE=1 แต่ SITE_URL ไม่มี/ไม่ใช่ https ที่ใช้ได้ — ระบบจะถือเป็น noindex (ใส่ SITE_URL เช่น "https://www.example.com" ใน vars ของ ${label})`)
    }
    // L3: SITE_URL ต้อง https (ยกเว้น localhost); AI_TRAINING รู้จักเฉพาะ allow/block
    if (e.vars?.SITE_URL && !siteOrigin({ SITE_URL: e.vars.SITE_URL })) (deploy ? errors : warnings).push(`wrangler.jsonc ${label}: SITE_URL "${e.vars.SITE_URL}" ไม่ใช่ https ที่ใช้ได้ (ระบบถือว่าไม่ตั้ง = noindex และไม่มี canonical/sitemap)`)
    if (e.vars && 'AI_TRAINING' in e.vars && !['', 'allow', 'block'].includes(String(e.vars.AI_TRAINING).trim().toLowerCase())) warnings.push(`wrangler.jsonc ${label}: AI_TRAINING="${e.vars.AI_TRAINING}" ไม่รู้จัก (ใช้ได้เฉพาะ "block" หรือ "allow"; ค่าอื่น = อนุญาต)`)
  }
  // M1: wrangler 4.166.0 ให้ env.demo สืบทอด routes/route/workers_dev จากระดับบน — ผูกโดเมนจริง/ปิด workers.dev ที่ระดับบนแล้ว deploy --env demo
  // จะปิด workers.dev ของเดโมและพยายามย้ายโดเมนจริงมาที่ Worker เดโม (ยืนยันด้วย unstable_readConfig) จึงต้อง override ใน env.demo
  const demo = cfg.env?.demo
  if (demo && ((cfg.routes?.length ?? 0) > 0 || cfg.route) && (!Array.isArray(demo.routes) || demo.routes.length > 0 || demo.route)) errors.push('wrangler.jsonc: มี routes/route ระดับบนแต่ env.demo ไม่ override — เพิ่ม "routes": [] ใน env.demo (ไม่งั้นเดโมจะสืบทอดโดเมนจริง)')
  if (demo && cfg.workers_dev === false && demo.workers_dev !== true) errors.push('wrangler.jsonc: workers_dev:false ระดับบนแต่ env.demo ไม่ override — เพิ่ม "workers_dev": true ใน env.demo (เดโมต้องใช้ workers.dev)')
  const dbs = [['(เว็บจริง)', cfg], ['env.demo', cfg.env?.demo]].map(([l, e]) => [l, (e?.d1_databases ?? []).find((d) => d.binding === 'DB')])
  for (const [label, db] of dbs) {
    if (!db) { errors.push(`wrangler.jsonc ${label}: ไม่มี d1_databases binding "DB"`); continue }
    if (/PLACEHOLDER/i.test(String(db.database_id))) {
      const msg = `wrangler.jsonc ${label}: database_id ยังเป็น PLACEHOLDER — รัน \`npx wrangler d1 create ${db.database_name}\` แล้วนำ database_id ที่ได้มาแทนที่ค่าในบล็อก d1_databases ของ ${label}`
      ;(deploy ? errors : warnings).push(msg)
    }
  }
  if (cfg.env?.demo && dbs[0][1] && dbs[1][1] && dbs[0][1].database_name === dbs[1][1].database_name) errors.push('wrangler.jsonc: เดโมต้องใช้ฐานข้อมูลคนละตัวกับเว็บจริง')
  // L1: database_id เดียวกัน (ที่ไม่ใช่ PLACEHOLDER) = เว็บจริงกับเดโมชี้ฐานข้อมูลเดียวกัน (DEMO_MODE จะ seed/รีเซ็ตข้อมูลลูกค้า)
  const ids = dbs.map(([, d]) => String(d?.database_id ?? '')).filter((v) => v && !/PLACEHOLDER/i.test(v))
  if (ids.length === 2 && ids[0] === ids[1]) errors.push('wrangler.jsonc: database_id ของเว็บจริงกับ env.demo เป็นค่าเดียวกัน — เดโมต้องใช้ฐานข้อมูลคนละตัว (สร้างใหม่ด้วย d1 create mho-duan-demo-db)')
  if (deploy && !cfg.vars?.SITE_URL) warnings.push('wrangler.jsonc: ไม่มี vars.SITE_URL — ถ้าตั้ง SITE_URL ใน dashboard อย่างเดียว `wrangler deploy` จะลบทิ้ง (เว้นแต่ใช้ --keep-vars) ให้ใส่ใน vars ของไฟล์นี้; ไม่มี SITE_URL = ไม่มี canonical/sitemap และถือเป็น noindex')
  return { errors, warnings }
}

const walk = (dir, out = []) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    statSync(p).isDirectory() ? walk(p, out) : out.push(p)
  }
  return out
}

/** เดินทุกระดับโฟลเดอร์หาไฟล์ความลับ/ฐานข้อมูล (.dev.vars*, .env*, .npmrc, *.pem, *.key, *.sqlite/db/dump/bak) และโฟลเดอร์ node_modules/.git/.wrangler ที่ซ้อนอยู่ — ไม่ลงไปใน PACK_SECRET_DIRS (รายงานแล้วข้าม) */
export function findPackSecrets(root) {
  const found = []
  const go = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f), rel = relative(root, p)
      if (statSync(p).isDirectory()) {
        if (PACK_SECRET_DIRS.has(f)) { if (rel !== f) found.push(`ชุดส่งมอบมี ${rel} (โฟลเดอร์ของเครื่องพัฒนาซ้อนอยู่)`) } else go(p)
      } else if (PACK_SECRET_NAMES.has(f) || PACK_FORBIDDEN_RE.test(f)) found.push(`ชุดส่งมอบมี ${rel} (ไฟล์ความลับ/ฐานข้อมูล)`)
    }
  }
  go(root)
  return found
}

export function runChecks({ root = ROOT, deploy = false, pack = false } = {}) {
  const errors = [], warnings = [], ok = []
  const read = (rel) => readFileSync(join(root, rel), 'utf8')
  const has = (rel) => existsSync(join(root, rel))
  const check = (cond, msg, passMsg) => { cond ? ok.push(passMsg ?? msg) : errors.push(msg) }

  // 1) wrangler.jsonc
  let cfg = null
  try { cfg = parseJsonc(read('wrangler.jsonc')) } catch (e) { errors.push(`wrangler.jsonc อ่านไม่ได้: ${e.message}`) }
  if (cfg) {
    const w = checkWrangler(cfg, { deploy: deploy && !pack })
    errors.push(...w.errors); warnings.push(...w.warnings)
    if (!w.errors.length) ok.push('wrangler.jsonc: ไม่มี DEMO_MODE ในส่วนหลัก, ไม่มีความลับใน vars, เดโมแยกฐานข้อมูล')
  }

  // 2) ของดีบัก
  check(!has('src/debug.mjs') && !has('public/css/design.css'), 'ต้องลบ src/debug.mjs และ public/css/design.css (เส้นทางดีบัก/หน้าตัวอย่างดีไซน์)', 'ไม่มีไฟล์ดีบัก')
  const srcFiles = has('src') ? walk(join(root, 'src')).filter((f) => f.endsWith('.mjs')) : []
  const jsFiles = has('public/js') ? walk(join(root, 'public/js')).filter((f) => f.endsWith('.js')) : []
  let todo = 0
  for (const f of [...srcFiles, ...jsFiles]) {
    const t = readFileSync(f, 'utf8'), rel = relative(root, f)
    if (/_debug|DEBUG_ROUTES|debugRoute/.test(t)) errors.push(`${rel}: มีของดีบัก (_debug/DEBUG_ROUTES)`)
    if (/\bdebugger\b/.test(t)) errors.push(`${rel}: มี debugger`)
    if (/console\.(log|debug)\(/.test(t) && !rel.endsWith('audit.mjs')) errors.push(`${rel}: มี console.log/debug (อนุญาตเฉพาะ src/audit.mjs ที่เป็นช่องทาง log เหตุการณ์ล็อกอิน)`)
    if (/TODO\(ก่อนส่งงาน/.test(t)) errors.push(`${rel}: ยังมี TODO(ก่อนส่งงาน)`)
    todo += (t.match(/\bTODO\b/g) ?? []).length
  }
  if (todo > MAX_TODO) errors.push(`มี TODO ในโค้ด ${todo} จุด (เกิน ${MAX_TODO}) — ทำให้เสร็จหรือย้ายไปเป็นหมายเหตุใน docs/`)
  else ok.push(`TODO ในโค้ด ${todo} จุด (≤ ${MAX_TODO})`)
  if (has('.dev.vars.example') && /DEBUG_ROUTES/.test(read('.dev.vars.example'))) errors.push('.dev.vars.example ยังมี DEBUG_ROUTES')

  // 3) ความลับ / git — โหมดแพ็ก: ชุดส่งมอบต้องไม่มีของเครื่องพัฒนา/เอกสารภายใน; โหมดปกติ: เจอ .dev.vars/.wrangler = เตือน (เครื่องพัฒนาปกติมี แต่ห้ามส่งทั้งโฟลเดอร์)
  for (const f of PACK_FORBIDDEN) {
    if (!has(f)) continue
    if (pack) errors.push(`ชุดส่งมอบมี ${f} — ห้ามส่ง (ความลับ/ของเครื่องพัฒนา/เอกสารภายในทีม); ใช้ npm run pack แทนการ zip ทั้งโฟลเดอร์`)
    else if (['.dev.vars', '.wrangler'].includes(f)) warnings.push(`พบ ${f} ในโฟลเดอร์นี้ (ปกติสำหรับเครื่องพัฒนา) — ห้าม zip/ส่งทั้งโฟลเดอร์ ใช้ npm run pack; ถ้าเคยส่งโฟลเดอร์ที่มี .dev.vars ออกไปแล้ว ให้เปลี่ยน ADMIN_PASSWORD และ IP_HMAC_KEY ทิ้ง`)
  }
  if (pack) errors.push(...findPackSecrets(root))
  // ฟอนต์: ยอมรับเฉพาะฟอนต์ต้นฉบับ IBM Plex 4 ไฟล์ใน design/fonts ที่ hash ตรงต้นฉบับ และมี OFL ของมันคู่กัน — ฟอนต์อื่นหรือที่ตำแหน่งอื่นล้ม
  if (pack) for (const f of walk(root)) {
    if (!/\.(ttf|otf)$/i.test(f)) continue // woff2 ใน public/ เป็นฟอนต์ที่แก้ไขแล้ว (Mho Thai Sans) ซึ่งอนุญาตตามปกติ
    const rel = relative(root, f)
    const allowed = rel.startsWith(FONT_DIR + sep) && SHIPPED_FONTS.includes(basename(rel))
    if (!allowed) errors.push(`ชุดส่งมอบมีฟอนต์ ${rel} ที่ไม่อยู่ในรายการอนุญาต (อนุญาตเฉพาะ ${FONT_DIR}/{${SHIPPED_FONTS.join(', ')}} และ ${SHIPPED_LICENSE})`)
  }
  if (pack) errors.push(...verifyFontFiles(root))
  const gi = has('.gitignore') ? read('.gitignore').split('\n').map((l) => l.trim()) : []
  for (const want of ['.dev.vars', '.wrangler/', 'node_modules/', '*.sql', '!migrations/*.sql']) if (!gi.includes(want)) errors.push(`.gitignore ขาด ${want}`)
  try {
    const tracked = execFileSync('git', ['ls-files'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\n')
    if (tracked.includes('.dev.vars')) errors.push('.dev.vars ถูก track ใน git — ต้องไม่อยู่ใน repo (git rm --cached .dev.vars)')
    for (const f of tracked) if (/\.(sql|dump|sqlite3?|db)$/.test(f) && !/^migrations\/.+\.sql$/.test(f)) errors.push(`${f}: ไฟล์ฐานข้อมูล/ส่งออกอยู่ใน git`)
  } catch { warnings.push('ไม่ใช่ git repo หรือไม่มี git — ข้ามการตรวจว่า .dev.vars/ไฟล์ส่งออกถูก track') }
  const secretRe = [/cfut_[A-Za-z0-9_-]{20,}/, /CLOUDFLARE_API_TOKEN\s*[=:]\s*['"]?[A-Za-z0-9_-]{16,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\b(?:ADMIN_PASSWORD|IP_HMAC_KEY)\s*=\s*(?!change-me|<|\$|\s)[^\s#]{8,}/]
  for (const rel of ['wrangler.jsonc', '.dev.vars.example', 'README.md', 'package.json', 'docs/PLAN.md', ...srcFiles.map((f) => relative(root, f)), ...jsFiles.map((f) => relative(root, f))]) {
    if (!has(rel)) continue
    const t = read(rel)
    for (const re of secretRe) if (re.test(t)) errors.push(`${rel}: คล้ายความลับ/โทเคน (${re.source.slice(0, 30)}…)`)
  }
  if (has('.dev.vars.example')) {
    const active = read('.dev.vars.example').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'))
    check(active.every((l) => /=change-me-locally$/.test(l)), '.dev.vars.example ต้องมีเฉพาะค่าตัวอย่าง change-me-locally (ใช้จริงไม่ได้)', '.dev.vars.example มีแต่ค่าตัวอย่าง')
  }

  // 4) แพ็กเกจ / lockfile / migrations
  check(has('package-lock.json'), 'ไม่มี package-lock.json (ต้อง commit เพื่อให้ npm ci ได้ผลเหมือนกัน)', 'มี package-lock.json')
  if (has('package.json')) {
    const pkg = JSON.parse(read('package.json'))
    check(!pkg.dependencies && Object.keys(pkg.devDependencies ?? {}).join() === 'wrangler', 'package.json: ไม่มี runtime dependency และ devDependency มีแค่ wrangler', 'package.json: ไม่มี runtime dependency, devDependency = wrangler')
  }
  const migs = has('migrations') ? readdirSync(join(root, 'migrations')).filter((f) => f.endsWith('.sql')).sort() : []
  check(migs.length > 0 && migs.every((f, i) => f.startsWith(String(i + 1).padStart(4, '0') + '_')), 'migrations/ ต้องเรียงเลข 0001_, 0002_ ... ต่อเนื่อง', `migrations ${migs.length} ไฟล์ เรียงต่อเนื่อง`)

  // 5) ไฟล์ที่จะถูกอัปโหลดเป็น Static Assets (public/ เท่านั้น — design/ test/ scripts/ docs/ ไม่อยู่ใน public/)
  if (has('public')) {
    for (const f of readdirSync(join(root, 'public'))) {
      const p = join(root, 'public', f)
      if (statSync(p).isDirectory() ? !PUBLIC_DIRS.has(f) : !PUBLIC_FILES.has(f)) errors.push(`public/${f}: ไม่อยู่ในรายการที่อนุญาตให้อัปโหลด`)
    }
    for (const f of walk(join(root, 'public'))) if (BAD_PUBLIC_EXT.test(f) && !f.endsWith('.txt')) errors.push(`${relative(root, f)}: ชนิดไฟล์ไม่ควรอยู่ใน public/ (อัปโหลดเป็น asset สาธารณะ)`)
    check(has('public/.assetsignore') && has('public/_headers'), 'ต้องมี public/.assetsignore และ public/_headers', 'มี public/_headers และ .assetsignore')
  }
  check(has('README.md') && /Deploy บน Cloudflare/.test(read('README.md')), 'README.md ต้องมีหัวข้อ "Deploy บน Cloudflare"', 'README มีหัวข้อ Deploy บน Cloudflare')
  return { errors, warnings, ok }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const deploy = process.argv.includes('--deploy')
  const pack = process.argv.includes('--pack')
  const { errors, warnings, ok } = runChecks({ deploy, pack })
  for (const m of ok) console.error(`✔ ${m}`)
  for (const m of warnings) console.error(`▲ ${m}`)
  for (const m of errors) console.error(`✖ ${m}`)
  console.error(errors.length ? `\nไม่ผ่าน: ${errors.length} ข้อ` : `\nผ่าน${deploy ? ' (โหมด --deploy)' : ''}${pack ? ' (โหมด --pack)' : ''}${warnings.length ? ` — มีข้อเตือน ${warnings.length} ข้อ` : ''}`)
  process.exit(errors.length ? 1 : 0)
}
