// คอนทราสต์ WCAG AA ของระบบสี (ข้อความ ≥ 4.5:1, ส่วนประกอบ UI ≥ 3:1) แบบ "กรณีเลวร้ายที่สุด": ซ้อนฟอง/ลายจุดทุกแบบใต้ตัวอักษร
// คำนวณจริงจากค่าสีใน public/css/site.css ด้วย scripts/contrast-check.mjs (ไม่ใช่ดูด้วยตา) — เปลี่ยนสี/ความทึบแล้วตก เทสต์นี้ล้ม
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkContrast, contrast, hex, over, readTokens } from '../scripts/contrast-check.mjs'
import worker from '../src/index.mjs'
import { createD1, HAS_SQLITE } from './helpers/d1.mjs'
import { _resetSeedCheckForTests } from '../src/db.mjs'
import { readPublic, stripComments } from './helpers/page.mjs'

const css = readPublic('css/site.css')
const sqliteOpts = { skip: HAS_SQLITE ? false : 'ไม่มี node:sqlite' }

test('ตัวคำนวณถูกต้อง: ขาว/ดำ = 21, อำพันกับหมึก, ค่าที่ทราบจากเอกสารดีไซน์ (ทีลเข้มบนขาว 5.06)', () => {
  assert.equal(contrast(hex('#FFFFFF'), hex('#000000')).toFixed(2), '21.00')
  assert.equal(contrast(hex('#0B7C75'), hex('#FFFFFF')).toFixed(2), '5.06')
  assert.equal(contrast(hex('#23C0B6'), hex('#FFFFFF')).toFixed(2), '2.26')
  assert.deepEqual(over([0, 0, 0], 0.5, [255, 255, 255]), [128, 128, 128])
})

test('ทุกคู่สี/พื้นหลัง (ข้อความ ≥ 4.5, UI ≥ 3) ผ่านแม้ทับฟองและลายจุดทุกแบบ', () => {
  const rows = checkContrast(css)
  assert.ok(rows.length >= 100, `จำนวนคู่ที่ตรวจน้อยผิดปกติ: ${rows.length}`)
  const bad = rows.filter((r) => !r.ok).map((r) => `${r.ratio.toFixed(2)} < ${r.need}: ${r.name}`)
  assert.deepEqual(bad, [])
  // มีกรณีของ .lead (ink-soft), ชิป/ปุ่มหยุดสไลด์ (teal บนพื้นขาวทึบ), ตัวขาวบนแถบเข้ม+วงแหวนฟอง ครบ
  for (const part of ['ink-soft', 'teal (ลิงก์/chip-outline/btn-secondary) บนพื้นทึบ', 'btn-amber/chip-amber', 'ตัวขาว บนไล่สีเข้ม', 'วงแหวนฟองบนพื้นเข้ม', 'UI: เส้นขอบ teal']) assert.ok(rows.some((r) => r.name.includes(part)), `ไม่ได้ตรวจ: ${part}`)
})

test('ตัวตรวจจับของเดิมที่ตกได้จริง (กันตัวตรวจหลวม): ink-soft เดิม #4A6B68 + ฟองทึบ 0.4 + จุด 0.18, วงแหวนสีขาวบนพื้นเข้ม', () => {
  const old = css
    .replace(/--ink-soft:\s*#[0-9A-Fa-f]{6}/, '--ink-soft: #4A6B68')
    .replace('border-radius: 50%; opacity: 0.3;', 'border-radius: 50%; opacity: 0.4;')
    .replace('rgba(11, 124, 117, 0.12) 0.14rem', 'rgba(11, 124, 117, 0.18) 0.14rem')
    .replace('inset 0 0 0 2px var(--ring-dark)', 'inset 0 0 0 2px rgba(255, 255, 255, 0.3)')
  const t = readTokens(old)
  assert.equal(t.bubOpacity, 0.4)
  assert.deepEqual(t.ring, { rgb: [255, 255, 255], alpha: 0.3 })
  const bad = checkContrast(old).filter((r) => !r.ok)
  assert.ok(bad.some((r) => r.name.startsWith('ink-soft')), 'ต้องจับ ink-soft เดิมได้')
  assert.ok(bad.length > 10)
})

test('โครง CSS ที่คอนทราสต์พึ่งพา: ปุ่มรอง/ชิปเส้นขอบมีพื้นขาวทึบ (ไม่โปร่งให้ฟองทะลุ), วงแหวนฟองบนพื้นเข้มเป็นสีเข้ม, ฟองอำพันบนพื้นเข้มซ่อนบนจอเล็ก', () => {
  const c = stripComments(css)
  assert.match(c, /\.btn-secondary\s*\{\s*background:\s*var\(--white\)/)
  assert.match(c, /\.chip-outline\s*\{\s*background:\s*var\(--white\)/)
  assert.ok(!/(btn-secondary|chip-outline)\s*\{[^}]*background:\s*transparent/.test(c))
  assert.match(c, /--ring-dark:\s*rgba\(6,\s*40,\s*38,/)
  assert.match(c, /\.deco-dark \.bub\s*\{[^}]*inset 0 0 0 2px var\(--ring-dark\)/)
  assert.ok(!/\.deco-dark[^{]*\{[^}]*rgba\(255,\s*255,\s*255/.test(c), 'วงแหวนฟองบนพื้นเข้มห้ามเป็นสีขาว (ตัวอักษรขาวที่ทับจะคอนทราสต์ตก)')
  // .bub:nth-child(n+3) (รวมฟองอำพัน) ถูกซ่อนบน ≤ 48rem
  assert.match(c, /@media \(max-width: 48rem\)\s*\{[\s\S]*?\.deco::before,\s*\.bub:nth-child\(n\+3\)\s*\{\s*display:\s*none/)
  // ไม่มีกฎสีตัวอักษรเป็น teal/mint อ่อนบนส่วนที่มีฟอง (ลิงก์ในการ์ดขาวเท่านั้น): ตัวอักษรสีมิ้นต์/ทีลสว่างห้ามใช้
  assert.ok(!/(^|[;{\s])color:\s*(var\(--(mint|teal-light)\)|#6BE2A8|#23C0B6)/i.test(c), 'ห้ามใช้สีมิ้นต์/ทีลสว่างเป็นสีตัวอักษร')
})

test('ฟองตกแต่งทุกลูกเป็น aria-hidden และไม่มีข้อความ/โฟกัสได้อยู่ข้างใน (ทุกหน้า รวม 404)', sqliteOpts, async () => {
  const pages = []
  for (const p of ['/', '/about', '/services', '/no-such-page']) {
    _resetSeedCheckForTests()
    const res = await worker.fetch(new Request('https://demo.example.test' + p), { DB: createD1(), DEMO_MODE: '1' })
    pages.push([p, await res.text()])
  }
  let decos = 0
  for (const [p, html] of pages) {
    const body = html.replace(/<svg\b[\s\S]*?<\/svg>/g, '')
    // ทุก .bub ต้องอยู่ใน .deco; ทุก .deco ต้อง aria-hidden="true" และมีแต่ <span class="bub"></span> ว่าง ๆ
    const bubs = (body.match(/<span class="bub"><\/span>/g) ?? []).length
    const wrappers = [...body.matchAll(/<span class="deco deco-[a-d]( deco-dark)?" data-parallax="(?:slow|fast)" aria-hidden="true">((?:<span class="bub"><\/span>)*)<\/span>/g)]
    assert.equal(bubs, wrappers.reduce((n, m) => n + (m[2].match(/bub/g) ?? []).length, 0), `${p}: มีฟองนอก .deco ที่ aria-hidden`)
    assert.equal((body.match(/class="deco[ "]/g) ?? []).length, wrappers.length, `${p}: .deco ที่ไม่ aria-hidden/มีของข้างใน`)
    assert.ok(!/class="bub"[^>]*>[^<]/.test(body), `${p}: ข้อความทับในฟอง`)
    decos += wrappers.length
  }
  assert.ok(decos >= 8, `ควรมีฟองตกแต่งหลายชุด (พบ ${decos})`)
})
