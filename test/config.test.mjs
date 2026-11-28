// ตรวจไฟล์ตั้งค่า: wrangler.jsonc (M1, L4), .dev.vars.example (L1), .gitignore (L5), README (ข้อจำกัด/ npm ci)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

import { parseJsonc } from '../scripts/jsonc.mjs'

test('parseJsonc: คอมเมนต์ในสตริง (เช่น URL) ไม่ถูกตัด และตัด comma ท้ายได้', () => {
  const v = parseJsonc('{\n // c\n "a": "http://x // y", /* b */ "b": [1, 2,],\n}')
  assert.deepEqual(v, { a: 'http://x // y', b: [1, 2] })
})

const wrangler = parseJsonc(read('wrangler.jsonc'))

test('M1: wrangler.jsonc หลัก "ไม่ตั้ง" DEMO_MODE (ส่งมอบแบบปิดเป็นค่าเริ่มต้น); เปิดเฉพาะ env.demo', () => {
  assert.ok(!wrangler.vars || !('DEMO_MODE' in wrangler.vars), 'vars หลักห้ามมี DEMO_MODE')
  assert.notEqual(wrangler.vars?.DEMO_MODE, '1')
  assert.equal(wrangler.env?.demo?.vars?.DEMO_MODE, '1')
  // ไม่มี DEMO_MODE ที่อื่นในระดับบนสุดของ config (เช่น define)
  assert.ok(!JSON.stringify({ ...wrangler, env: undefined }).includes('DEMO_MODE'))
  // env อื่นนอกจาก demo ต้องไม่เปิด DEMO_MODE
  for (const [name, e] of Object.entries(wrangler.env ?? {})) {
    if (name !== 'demo') assert.notEqual(e.vars?.DEMO_MODE, '1', `env.${name}`)
  }
})

test('M1: env.demo ประกาศ d1_databases ซ้ำ (wrangler ไม่สืบทอด) ผูกชื่อ DB เหมือนหลัก แต่เป็นฐานข้อมูลแยก', () => {
  const main = wrangler.d1_databases.find((d) => d.binding === 'DB')
  const demo = wrangler.env.demo.d1_databases.find((d) => d.binding === 'DB')
  assert.ok(main && demo)
  assert.equal(demo.migrations_dir, main.migrations_dir)
  assert.notEqual(demo.database_name, main.database_name, 'เดโมต้องใช้ฐานข้อมูลคนละตัวกับของลูกค้า')
  assert.notEqual(demo.database_id, main.database_id, 'database_id ต่างกัน — ในเครื่องจะไม่ใช้ไฟล์ SQLite เดียวกัน')
})

test('ไม่มีความลับใน vars: ADMIN_PASSWORD / IP_HMAC_KEY / DEBUG_ROUTES / SITE_INDEXABLE=1 ไม่อยู่ใน wrangler.jsonc', () => {
  const all = [wrangler.vars ?? {}, ...Object.values(wrangler.env ?? {}).map((e) => e.vars ?? {})]
  for (const vars of all) {
    for (const k of ['ADMIN_PASSWORD', 'IP_HMAC_KEY', 'DEBUG_ROUTES']) assert.ok(!(k in vars), `${k} ต้องเป็น secret/.dev.vars เท่านั้น`)
    assert.notEqual(vars.SITE_INDEXABLE, '1', 'SITE_INDEXABLE=1 ตั้งเฉพาะเว็บลูกค้าจริงผ่านตัวแปรของลูกค้า')
  }
})

test('L4: preview_urls ปิด (ชื่อค่าตรงกับ config-schema ของ wrangler ที่ติดตั้ง)', () => {
  assert.equal(wrangler.preview_urls, false)
  const schemaPath = new URL('../node_modules/wrangler/config-schema.json', import.meta.url)
  if (existsSync(schemaPath)) assert.ok(readFileSync(schemaPath, 'utf8').includes('"preview_urls"'), 'wrangler ที่ติดตั้งไม่รู้จัก preview_urls')
})

test('assets: html_handling/not_found_handling = none และ run_worker_first ทุก path ยกเว้นโฟลเดอร์ไฟล์สถิตย์ (security-reports ข้อ 1)', () => {
  assert.equal(wrangler.assets.html_handling, 'none')
  assert.equal(wrangler.assets.not_found_handling, 'none')
  assert.equal(wrangler.assets.binding, 'ASSETS')
  const [first, ...rest] = wrangler.assets.run_worker_first
  assert.equal(first, '/*', 'ทุก path ผ่าน Worker ก่อน — Worker จึงเห็น http จริงและพาไป https ได้')
  // ยกเว้นได้เฉพาะ "!/<โฟลเดอร์>/*" — ห้ามยกเว้นเขตหลังบ้าน (defense-in-depth: ไฟล์ชื่อชนต้องผ่านด่านของ Worker ก่อนเสมอ)
  const excluded = rest.map((r) => /^!\/([a-z0-9-]+)\/\*$/.exec(r)?.[1])
  assert.ok(excluded.every(Boolean), `รูปแบบข้อยกเว้นไม่ถูกต้อง: ${rest}`)
  for (const d of excluded) assert.ok(!/^(admin|api|_admin)/.test(d), `ห้ามยกเว้น /${d}/*`)
  // ทุกโฟลเดอร์ใน public/ ต้องถูกยกเว้น (ไม่งั้นไฟล์ 404 เพราะ Worker ไม่ส่งต่อให้ ASSETS) และไม่มีไฟล์ที่ระดับบนสุดที่ต้องเสิร์ฟ
  const entries = readdirSync(new URL('../public/', import.meta.url), { withFileTypes: true })
  assert.deepEqual(entries.filter((e) => e.isDirectory()).map((e) => e.name).sort(), [...excluded].sort())
  assert.deepEqual(entries.filter((e) => e.isFile()).map((e) => e.name).sort(), ['.assetsignore', '_headers'])
})

test('L1: .dev.vars.example ไม่ตั้ง DEMO_MODE จริง และไม่มี DEBUG_ROUTES (ลบแล้ว); รหัสตัวอย่างไม่ใช่ค่าที่ใช้จริงได้', () => {
  const lines = read('.dev.vars.example').split('\n')
  const active = lines.filter((l) => l.trim() && !l.trim().startsWith('#'))
  assert.deepEqual(active, ['ADMIN_PASSWORD=change-me-locally', 'IP_HMAC_KEY=change-me-locally'])   // ทั้งคู่เป็นค่าตัวอย่างที่ authConfig ปฏิเสธ (ดู test/admin.test.mjs)
  assert.ok(!lines.some((l) => /DEBUG_ROUTES/.test(l)))
  assert.ok(!lines.some((l) => /^\s*DEMO_MODE\s*=/.test(l)))
})

// git ใช้งานได้และโฟลเดอร์นี้เป็น git repo จริงหรือไม่ (L-T1: ถ้าไม่ใช่ ให้ข้ามเฉพาะส่วนที่เรียก git)
const ROOT = new URL('..', import.meta.url).pathname
function gitAvailable() {
  try {
    return execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() === 'true'
  } catch {
    return false
  }
}
const ignoredByGit = (f) => { try { execFileSync('git', ['check-ignore', '-q', f], { cwd: ROOT, stdio: 'ignore' }); return true } catch { return false } }

test('L5/L-4: .gitignore ครอบคลุมไฟล์ส่งออก/สำรองฐานข้อมูลและความลับ แต่ migrations/*.sql ยัง commit ได้', () => {
  const lines = read('.gitignore').split('\n').map((l) => l.trim())
  for (const want of ['*.sql', '!migrations/*.sql', 'backups/', '*.dump', '*.sqlite*', '*.db', '*.bak', '*.csv', '.dev.vars', '.wrangler/', 'node_modules/']) {
    assert.ok(lines.includes(want), `.gitignore ขาด ${want}`)
  }
  assert.ok(lines.indexOf('!migrations/*.sql') > lines.indexOf('*.sql'), 'ข้อยกเว้นต้องมาหลัง *.sql')
})

test('L5/L-4: ยืนยันด้วย git จริง (check-ignore) — ข้ามเมื่อไม่ใช่ git repo หรือไม่มี git', { skip: gitAvailable() ? false : 'ไม่ใช่ git repo หรือไม่มีคำสั่ง git' }, () => {
  for (const f of ['dump.sql', 'backups/x.sqlite', 'x.dump', '.dev.vars', 'data.sqlite', 'data.sqlite3', 'data.sqlite-wal', 'local.db', 'local.db-wal', 'old.bak', 'export.csv', 'sub/dir/export.csv']) {
    assert.equal(ignoredByGit(f), true, `${f} ต้องถูก ignore`)
  }
  assert.equal(ignoredByGit('migrations/0001_init.sql'), false, 'migrations ต้องไม่ถูก ignore')
  assert.equal(ignoredByGit('migrations/0002_next.sql'), false)
  assert.equal(ignoredByGit('public/css/site.css'), false)
})

test('(8) package.json: ไม่มี dependencies (runtime) เลย; devDependencies มีเฉพาะ wrangler', () => {
  const pkg = JSON.parse(read('package.json'))
  for (const key of ['dependencies', 'peerDependencies', 'optionalDependencies', 'bundledDependencies', 'bundleDependencies']) {
    assert.ok(!(key in pkg) || Object.keys(pkg[key]).length === 0, `package.json มี ${key}`)
  }
  assert.deepEqual(Object.keys(pkg.devDependencies ?? {}), ['wrangler'], 'devDependency เพิ่มได้ต้องขออนุมัติ (CLAUDE.md)')
  assert.equal(pkg.private, true)
  // lockfile: แพ็กเกจระดับบนสุดตรงกับ package.json
  const lock = JSON.parse(read('package-lock.json'))
  assert.ok(!lock.packages[''].dependencies || Object.keys(lock.packages[''].dependencies).length === 0)
})

test('L-3: public/.assetsignore กัน .gitkeep/ไฟล์ขยะ (wrangler ที่ติดตั้งรู้จักชื่อไฟล์นี้จริง) และไม่มี .gitkeep ค้างใน public/', () => {
  const lines = read('public/.assetsignore').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  for (const want of ['.gitkeep', '.DS_Store']) assert.ok(lines.includes(want), `.assetsignore ขาด ${want}`)
  const cli = new URL('../node_modules/wrangler/wrangler-dist/cli.js', import.meta.url)
  if (existsSync(cli)) assert.ok(readFileSync(cli, 'utf8').includes('".assetsignore"'), 'wrangler ที่ติดตั้งไม่รู้จัก .assetsignore')
  assert.ok(!existsSync(new URL('../public/.gitkeep', import.meta.url)), 'public/.gitkeep ไม่จำเป็นแล้ว (มีไฟล์จริงในโฟลเดอร์)')
})

test('README: ใช้ npm ci, บอกข้อจำกัดของตัวแปลง (วงเล็บใน URL, user:pass@host), วิธีเปิดเดโม และ DEMO_MODE ปิดเป็นค่าเริ่มต้น', () => {
  const readme = read('README.md')
  assert.ok(readme.includes('npm ci'))
  assert.ok(readme.includes('%29') && readme.includes('user:pass@'))
  assert.ok(readme.includes('--env demo'))
  assert.ok(readme.includes('IP_HMAC_KEY'))
  assert.ok(/DEMO_MODE[^\n]*(ปิด|ไม่ตั้ง)/.test(readme))
  assert.ok(!/DEMO_MODE[^\n]*แสดงรหัส/.test(readme) || /ไม่แสดงรหัส/.test(readme))
})

test('migration: ฉบับเดียวและมี IP_HMAC_KEY/นโยบายลบแถวเก่าใน login_attempts ตามที่สั่ง', () => {
  const sql = read('migrations/0001_init.sql')
  assert.ok(sql.includes('IP_HMAC_KEY'))
  assert.ok(sql.includes('60 นาที'))
  assert.ok(/CREATE TABLE login_attempts \(\s*ip_hash TEXT NOT NULL/.test(sql))
})
