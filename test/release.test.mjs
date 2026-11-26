// ขั้น 9: เช็กความพร้อมส่งมอบ (scripts/release-check.mjs) — ตัวตรวจต้องจับของผิดได้จริง และโค้ดที่ส่งมอบต้องผ่าน
//   RELEASE_CHECK=1 npm test       = เหมือนปกติ (ตรวจโค้ดที่ส่งมอบ; database_id PLACEHOLDER เป็นข้อเตือนไม่ใช่ข้อผิด เพราะเป็นค่าของผู้ใช้)
//   RELEASE_CHECK=deploy npm test  = เข้มก่อน deploy จริง: ล้มพร้อมข้อความบอกว่าต้องใส่ database_id ตรงไหน จนกว่าผู้ใช้จะแก้ wrangler.jsonc ของตัวเอง
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkWrangler, findPackSecrets, runChecks } from '../scripts/release-check.mjs'
import { SHIPPED_FONTS } from '../scripts/fonts.mjs'
import { pack, PACK_ALLOW } from '../scripts/pack.mjs'

const good = () => ({
  vars: { SITE_URL: 'https://x.example' },
  d1_databases: [{ binding: 'DB', database_name: 'a-db', database_id: '11111111-2222-3333-4444-555555555555' }],
  env: { demo: { vars: { DEMO_MODE: '1' }, d1_databases: [{ binding: 'DB', database_name: 'a-demo-db', database_id: '66666666-7777-8888-9999-000000000000' }] } },
})

test('checkWrangler: config ที่ถูกต้องผ่าน; ของผิดแต่ละอย่างถูกจับ', () => {
  assert.deepEqual(checkWrangler(good(), { deploy: true }), { errors: [], warnings: [] })
  const bad = (mut, re) => { const c = good(); mut(c); assert.ok(checkWrangler(c).errors.some((e) => re.test(e)), re.source) }
  bad((c) => { c.vars.DEMO_MODE = '1' }, /DEMO_MODE ใน vars หลัก/)
  bad((c) => { c.env.demo.vars.DEMO_MODE = '0' }, /env\.demo ต้องตั้ง DEMO_MODE/)
  bad((c) => { c.env.staging = { vars: { DEMO_MODE: '1' } } }, /env\.staging ตั้ง DEMO_MODE/)
  for (const k of ['ADMIN_PASSWORD', 'IP_HMAC_KEY', 'DEBUG_ROUTES']) bad((c) => { c.vars[k] = 'x' }, new RegExp(`${k} ต้องเป็น secret`))
  bad((c) => { c.vars.SITE_INDEXABLE = '1' }, /ห้ามตั้ง SITE_INDEXABLE=1/)
  bad((c) => { c.env.demo.d1_databases[0].database_name = 'a-db' }, /คนละตัว/)
  bad((c) => { delete c.d1_databases }, /ไม่มี d1_databases/)
})

test('checkWrangler: database_id PLACEHOLDER = เตือน (โค้ดส่งมอบ) แต่ล้มพร้อมคำสั่งที่ต้องรันในโหมด deploy; ไม่มี SITE_URL = เตือนเรื่อง vars ใน dashboard', () => {
  const c = good()
  c.d1_databases[0].database_id = 'PLACEHOLDER-xxx'
  c.env.demo.d1_databases[0].database_id = 'PLACEHOLDER-yyy'
  delete c.vars
  const normal = checkWrangler(c)
  assert.deepEqual(normal.errors, [])
  assert.equal(normal.warnings.length, 2)
  const strict = checkWrangler(c, { deploy: true })
  assert.equal(strict.errors.length, 2)
  assert.ok(strict.errors[0].includes('npx wrangler d1 create a-db'))
  assert.ok(strict.errors[1].includes('npx wrangler d1 create a-demo-db'))
  assert.ok(strict.warnings.some((w) => w.includes('SITE_URL') && w.includes('--keep-vars')))
})

test('โค้ดที่ส่งมอบผ่าน release:check (ไม่มีดีบัก/ความลับ/DEMO_MODE หลัก/ไฟล์แปลกใน public/ ฯลฯ)', () => {
  const { errors } = runChecks()
  assert.deepEqual(errors, [], `ต้องแก้:\n${errors.join('\n')}`)
})

test('RELEASE_CHECK=deploy: ก่อน deploy จริง wrangler.jsonc ต้องมี database_id จริง (ล้มพร้อมคำแนะนำ — ผู้ใช้แก้ไฟล์ของตัวเอง)', {
  skip: process.env.RELEASE_CHECK === 'deploy' ? false : 'ข้ามเมื่อไม่ได้ตั้ง RELEASE_CHECK=deploy (ใช้ก่อน deploy จริงเท่านั้น)',
}, () => {
  const { errors } = runChecks({ deploy: true })
  assert.deepEqual(errors, [], `ก่อน deploy ต้องแก้:\n${errors.join('\n')}`)
})

test('M1: routes/workers_dev:false ระดับบนต้อง override ใน env.demo (wrangler ให้ env สืบทอด) — ไม่ override = ผิด; override ถูก = ผ่าน', () => {
  const withTop = () => { const c = good(); c.routes = [{ pattern: 'www.example.com', custom_domain: true }]; c.workers_dev = false; return c }
  const errs = (c) => checkWrangler(c).errors
  assert.ok(errs(withTop()).some((e) => /routes\/route ระดับบน/.test(e)))
  assert.ok(errs(withTop()).some((e) => /workers_dev:false ระดับบน/.test(e)))
  const fixed = withTop(); fixed.env.demo.routes = []; fixed.env.demo.workers_dev = true
  assert.deepEqual(errs(fixed), [])
  const demoKeepsRoute = withTop(); demoKeepsRoute.env.demo.routes = [{ pattern: 'x.example.com', custom_domain: true }]; demoKeepsRoute.env.demo.workers_dev = true
  assert.ok(errs(demoKeepsRoute).some((e) => /routes\/route ระดับบน/.test(e)), 'env.demo ต้องไม่มีโดเมนจริงเอง')
})

test('L1: database_id เดียวกันของเว็บจริงกับเดโม = ผิด (PLACEHOLDER สองตัวไม่นับ)', () => {
  const c = good()
  c.env.demo.d1_databases[0].database_id = c.d1_databases[0].database_id
  assert.ok(checkWrangler(c).errors.some((e) => /เป็นค่าเดียวกัน/.test(e)))
  const p = good(); p.d1_databases[0].database_id = 'PLACEHOLDER-a'; p.env.demo.d1_databases[0].database_id = 'PLACEHOLDER-a'
  assert.ok(!checkWrangler(p).errors.some((e) => /เป็นค่าเดียวกัน/.test(e)))
})

test('L2: SITE_INDEXABLE=1 — ไฟล์ส่งมอบห้ามมี; โหมด --deploy ของผู้ซื้ออนุญาตเมื่อมี SITE_URL https; ไม่มี/เป็น http = ผิด', () => {
  const on = (url) => { const c = good(); c.vars = { SITE_INDEXABLE: '1', ...(url ? { SITE_URL: url } : {}) }; return c }
  assert.ok(checkWrangler(on('https://x.example')).errors.some((e) => /ห้ามตั้ง SITE_INDEXABLE=1 ในไฟล์ที่ส่งมอบ/.test(e)))
  assert.deepEqual(checkWrangler(on('https://x.example'), { deploy: true }).errors, [])
  for (const bad of [undefined, 'http://x.example']) assert.ok(checkWrangler(on(bad), { deploy: true }).errors.some((e) => /SITE_URL ไม่มี\/ไม่ใช่ https/.test(e)), String(bad))
})

test('L3: AI_TRAINING ค่าที่ไม่รู้จัก = เตือน (block/allow ไม่สนตัวพิมพ์ผ่าน); SITE_URL http ของโดเมนจริง = เตือน (โหมด deploy = ผิด)', () => {
  const t = (v) => { const c = good(); c.vars.AI_TRAINING = v; return checkWrangler(c).warnings.some((w) => /AI_TRAINING/.test(w)) }
  assert.equal(t('block'), false); assert.equal(t(' Block '), false); assert.equal(t('allow'), false)
  assert.equal(t('yes'), true); assert.equal(t('true'), true)
  const c = good(); c.vars.SITE_URL = 'http://www.example.com'
  assert.ok(checkWrangler(c).warnings.some((w) => /SITE_URL/.test(w)))
  assert.ok(checkWrangler(c, { deploy: true }).errors.some((w) => /SITE_URL/.test(w)))
})

test('M2: release-check โหมด pack ล้มเมื่อมี .dev.vars/.wrangler/node_modules/CLAUDE.md/docs ฯลฯ; โหมดปกติแค่เตือน .dev.vars/.wrangler', () => {
  const root = mkdtempSync(join(tmpdir(), 'mho-rc-'))
  try {
    for (const f of ['package.json', 'package-lock.json', 'wrangler.jsonc', 'README.md']) writeFileSync(join(root, f), f === 'package.json' ? '{"devDependencies":{"wrangler":"^4"}}' : '{}')
    for (const f of ['.dev.vars', 'CLAUDE.md', '.npmrc', 'x.pem']) writeFileSync(join(root, f), 'x')
    for (const d of ['.wrangler', 'node_modules', 'docs']) mkdirSync(join(root, d))
    const packErr = runChecks({ root, pack: true }).errors.join('\n')
    for (const f of ['.dev.vars', '.wrangler', 'node_modules', 'CLAUDE.md', 'docs', '.npmrc', 'x.pem']) assert.ok(packErr.includes(`ชุดส่งมอบมี ${f}`), f)
    const normal = runChecks({ root })
    assert.ok(!normal.errors.some((e) => /ชุดส่งมอบมี/.test(e)))
    assert.ok(normal.warnings.some((w) => w.includes('.dev.vars')) && normal.warnings.some((w) => w.includes('.wrangler')))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('pack: ไฟล์ความลับซ้อนในโฟลเดอร์ย่อย (ทุกระดับ) ถูกตรวจเจอ — .dev.vars*, .env*, .npmrc, *.pem, *.key, *.sqlite, โฟลเดอร์ node_modules/.git/.wrangler ที่ซ้อน; .dev.vars.example ผ่าน', () => {
  const root = mkdtempSync(join(tmpdir(), 'mho-nest-'))
  try {
    mkdirSync(join(root, 'src', 'deep', 'er'), { recursive: true })
    mkdirSync(join(root, 'public', 'x', 'node_modules'), { recursive: true })
    mkdirSync(join(root, 'scripts', '.wrangler'), { recursive: true })
    for (const f of ['src/deep/.dev.vars', 'src/deep/er/.dev.vars.local', 'public/.env', 'scripts/.env.production', 'src/.npmrc', 'src/deep/er/id.pem', 'public/x/a.key', 'src/deep/data.sqlite', 'src/deep/data.db', 'scripts/x.dump', 'src/old.bak', 'public/x/node_modules/m.js']) writeFileSync(join(root, f), 'x')
    writeFileSync(join(root, 'src/deep/.dev.vars.example'), 'A=change-me-locally')
    writeFileSync(join(root, 'src/deep/ok.mjs'), 'export {}')
    const found = findPackSecrets(root).join('\n')
    for (const f of ['src/deep/.dev.vars', 'src/deep/er/.dev.vars.local', 'public/.env', 'scripts/.env.production', 'src/.npmrc', 'src/deep/er/id.pem', 'public/x/a.key', 'src/deep/data.sqlite', 'src/deep/data.db', 'scripts/x.dump', 'src/old.bak', 'public/x/node_modules', 'scripts/.wrangler']) assert.ok(found.includes(`ชุดส่งมอบมี ${f}`), f)
    assert.ok(!found.includes('.dev.vars.example') && !found.includes('ok.mjs'))
    assert.ok(runChecks({ root, pack: true }).errors.some((e) => e.includes('src/deep/.dev.vars')), 'runChecks โหมด pack ต้องล้ม')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('M2: npm run pack — สร้าง .tar.gz นอกโปรเจกต์ มีของครบ ไม่มีไฟล์ต้องห้าม; ปลายทางในโปรเจกต์ถูกปฏิเสธ', () => {
  assert.throws(() => pack(new URL('../backups-x', import.meta.url).pathname), /นอกโปรเจกต์/)
  const out = mkdtempSync(join(tmpdir(), 'mho-pack-'))
  try {
    const { file } = pack(out)
    const list = execFileSync('tar', ['-tzf', file]).toString().split('\n').filter(Boolean)
    for (const item of PACK_ALLOW) assert.ok(list.some((l) => l.startsWith(`mho-duan/${item}`)), `ขาด ${item}`)
    for (const need of ['mho-duan/wrangler.jsonc', 'mho-duan/package-lock.json', 'mho-duan/migrations/0002_article_redirects.sql', 'mho-duan/public/_headers', 'mho-duan/.dev.vars.example', 'mho-duan/src/index.mjs', 'mho-duan/design/og-image-c2.png']) assert.ok(list.includes(need), `ขาด ${need}`)
    const bad = list.filter((l) => /^mho-duan\/(\.dev\.vars$|\.wrangler|node_modules|\.git\/|CLAUDE\.md|docs\/|\.npmrc|\.env)|design\/archive|\.sql$/.test(l) && !/migrations\/.+\.sql$/.test(l))
    assert.deepEqual(bad, [], 'ไฟล์ต้องห้ามอยู่ในชุดส่งมอบ')
    assert.deepEqual(readdirSync(out).filter((f) => f.startsWith('.pack-')), [], 'โฟลเดอร์ชั่วคราวต้องถูกลบ')
    assert.ok(existsSync(file))
    // ฟอนต์: เฉพาะต้นฉบับ IBM Plex 4 ไฟล์ + OFL คู่กัน (ไม่ดัดแปลง) — ไฟล์อื่นในชุดนี้ต้องไม่มี
    const ttfs = list.filter((l) => /\.(ttf|otf)$/i.test(l)).sort()
    assert.deepEqual(ttfs, ['mho-duan/design/fonts/IBMPlexSansThai-Bold.ttf', 'mho-duan/design/fonts/IBMPlexSansThai-Medium.ttf', 'mho-duan/design/fonts/IBMPlexSansThai-Regular.ttf', 'mho-duan/design/fonts/IBMPlexSansThai-SemiBold.ttf'])
    assert.ok(!list.some((l) => /mitr|prompt|sarabun/i.test(l)), 'ฟอนต์อื่นใน design/ ต้องไม่ส่งไป')
    // ตัดของที่ลูกค้าไม่ต้องใช้: test/ และ design/ ส่วนที่ build:assets ไม่อ้างถึง (archive, tools, preview, PNG ซ้ำ)
    assert.ok(!list.some((l) => /^mho-duan\/test(\/|$)/.test(l)), 'ไม่ส่ง test/')
    assert.ok(!list.some((l) => /^mho-duan\/design\/(tools|archive|style-tile|preview|og-image\.png|illustrations\/hero-1\.|illustrations\/hero-2\.)/.test(l)), 'ไม่ส่งไฟล์ design/ ที่ไม่ใช้')
    assert.ok(list.includes('mho-duan/design/illustrations/hero-1-c2.svg') && list.includes('mho-duan/design/logo/c2/logo-c2.svg') && list.includes('mho-duan/design/icons/icon-svc-1-general.svg'), 'design/ ที่ build:assets ใช้ต้องอยู่ครบ')
    assert.ok(list.includes('mho-duan/public/fonts/OFL-MhoThaiSans.txt') && list.includes('mho-duan/design/fonts/OFL-IBMPlexSansThai.txt'), 'ใบอนุญาต OFL ต้องยังอยู่ในชุดส่งมอบ')
    // hash ในชุดที่แพ็กแล้วต้องตรงต้นฉบับ (ตรวจซ้ำอิสระจาก pack.mjs)
    const manifest = JSON.parse(readFileSync(new URL('../scripts/font-manifest.json', import.meta.url), 'utf8')).files
    const dir = mkdtempSync(join(tmpdir(), 'mho-hash-'))
    try {
      execFileSync('tar', ['-xzf', file, '-C', dir])
      for (const [name, h] of Object.entries(manifest)) {
        const got = createHash('sha256').update(readFileSync(join(dir, 'mho-duan', 'design', 'fonts', name))).digest('hex')
        assert.equal(got, h, `${name} ในชุดต้องตรงต้นฉบับ`)
      }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  } finally { rmSync(out, { recursive: true, force: true }) }
})

// ---------------------------------------------------------------------------------------------
// ฟอนต์ต้นฉบับในชุดส่งมอบ (รอบ "ส่ง TTF ต้นฉบับ"): โหมด --pack ยอมรับเฉพาะ 4 ไฟล์ IBM Plex ที่ hash ตรง + OFL คู่กัน
// ทดสอบบนโฟลเดอร์ชั่วคราว (สำเนาโครงสร้างย่อ) เพื่อไม่แตะ design/ จริง
// ---------------------------------------------------------------------------------------------
function fontsRoot({ extra = [], skipLicense = false, modify = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'mho-fonts-'))
  const fonts = join(root, 'design', 'fonts')
  mkdirSync(fonts, { recursive: true })
  mkdirSync(join(root, 'scripts'))
  copyFileSync(new URL('../scripts/font-manifest.json', import.meta.url), join(root, 'scripts', 'font-manifest.json'))
  for (const f of [...SHIPPED_FONTS, 'OFL-IBMPlexSansThai.txt']) {
    if (f === 'OFL-IBMPlexSansThai.txt' && skipLicense) continue
    copyFileSync(new URL(`../design/fonts/${f}`, import.meta.url), join(fonts, f))
  }
  if (modify) writeFileSync(join(fonts, modify), 'modified')
  for (const e of extra) { mkdirSync(join(root, e.dir), { recursive: true }); writeFileSync(join(root, e.dir, e.name), 'x') }
  return root
}
const fontErrors = (root) => runChecks({ root, pack: true }).errors.filter((e) => /ฟอนต์|sha256|ไม่พบ|ไม่ตรง/.test(e))

test('ฟอนต์ --pack: ชุดที่มี IBM Plex 4 ไฟล์ตรงต้นฉบับ + OFL = ผ่าน (ไม่นับข้อผิดอื่น)', () => {
  const root = fontsRoot()
  try { assert.deepEqual(fontErrors(root), []) } finally { rmSync(root, { recursive: true, force: true }) }
})

test('ฟอนต์ --pack: ไฟล์ .ttf ที่ไม่อยู่ในรายการ / ฟอนต์นอก design/fonts / ไฟล์ที่ถูกแก้ / ไม่มี OFL = ล้ม', () => {
  const cases = [
    ['Mitr-Medium.ttf ที่ไม่อยู่ในรายการ', fontsRoot({ extra: [{ dir: join('design', 'fonts'), name: 'Mitr-Medium.ttf' }] }), /Mitr-Medium\.ttf.*ไม่อยู่ในรายการ/],
    ['ฟอนต์นอก design/fonts', fontsRoot({ extra: [{ dir: 'public', name: 'IBMPlexSansThai-Regular.ttf' }] }), /public\/IBMPlexSansThai-Regular\.ttf.*ไม่อยู่ในรายการ/],
    ['ไฟล์ฟอนต์ที่ถูกแก้ (hash ไม่ตรง)', fontsRoot({ modify: 'IBMPlexSansThai-Bold.ttf' }), /IBMPlexSansThai-Bold\.ttf ไม่ตรงต้นฉบับ/],
    ['ไม่มี OFL คู่กัน', fontsRoot({ skipLicense: true }), /OFL-IBMPlexSansThai\.txt/],
  ]
  for (const [label, root, re] of cases) {
    try { assert.ok(fontErrors(root).some((e) => re.test(e)), `${label}: ต้องล้มด้วย ${re}; ได้ ${fontErrors(root).join(' | ')}`) } finally { rmSync(root, { recursive: true, force: true }) }
  }
})

test('ฟอนต์: manifest ตรงกับไฟล์ต้นฉบับใน design/fonts ทุกไฟล์ (ไม่แก้ไข design/ — อ่านอย่างเดียว)', () => {
  const manifest = JSON.parse(readFileSync(new URL('../scripts/font-manifest.json', import.meta.url), 'utf8')).files
  assert.deepEqual(Object.keys(manifest).sort(), [...SHIPPED_FONTS, 'OFL-IBMPlexSansThai.txt'].sort())
  for (const [name, h] of Object.entries(manifest)) {
    assert.equal(createHash('sha256').update(readFileSync(new URL(`../design/fonts/${name}`, import.meta.url))).digest('hex'), h, name)
  }
})
