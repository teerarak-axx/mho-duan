// fuzz แบบกำหนด seed (ผลซ้ำได้): ตัวแปลง Markdown ต้อง "ไม่ throw" และผลลัพธ์ต้องผ่าน validateHtml (ตัวตรวจอิสระ) ทุกเคส
// ย้ายมาจากสคริปต์ fuzz ของผู้ตรวจความปลอดภัย (M2) — alphabet มี \ และ ` ถี่ ๆ เพื่อกันบั๊ก \` ที่เคย throw ซ้ำ
// ปรับจำนวนได้ด้วย FUZZ_CASES (ค่าเริ่มต้นต่อชุด 100,000) รวมทั้งหมดใช้ ~10 วินาทีบนเครื่องปกติ
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderMarkdown, excerptText, checkUrl } from '../src/markdown.mjs'
import { validateHtml } from './helpers/safehtml.mjs'

const CASES = Math.max(1000, Number(process.env.FUZZ_CASES) || 100000)

// PRNG แบบ mulberry32 (seed คงที่)
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function runSuite(name, seed, atoms, { minAtoms = 1, maxAtoms = 30, cases = CASES, checkHrefs = false } = {}) {
  const rnd = rng(seed)
  let throws = 0, bad = 0, errors = 0, links = 0
  const examples = []
  for (let t = 0; t < cases; t++) {
    let s = ''
    const n = minAtoms + Math.floor(rnd() * (maxAtoms - minAtoms + 1))
    for (let i = 0; i < n; i++) s += atoms[Math.floor(rnd() * atoms.length)]
    let r
    try {
      r = renderMarkdown(s)
    } catch (e) {
      if (throws++ < 5) examples.push(`THROW ${JSON.stringify(s)}: ${e.message}`)
      continue
    }
    if (r.error) { errors++; continue }
    const v = validateHtml(r.html)
    if (v) { if (bad++ < 5) examples.push(`BAD ${JSON.stringify(s)} => ${v} :: ${JSON.stringify(r.html)}`) }
    if (checkHrefs) {
      for (const m of r.html.matchAll(/<a href="([^"]*)"/g)) {
        links++
        const href = m[1].replace(/&amp;/g, '&')
        if (!checkUrl(href)) { if (bad++ < 5) examples.push(`HREF ${JSON.stringify(s)} => ${href}`) }
      }
    }
    // excerptText ต้องไม่ throw เช่นกัน (ทุก 10 เคส เพื่อประหยัดเวลา) และไม่เกินความยาวที่ขอ
    if (t % 10 === 0) {
      try {
        const x = excerptText(s, 40)
        if (Array.from(x).length > 40) { if (bad++ < 5) examples.push(`EXCERPT too long ${JSON.stringify(s)}`) }
      } catch (e) {
        if (throws++ < 5) examples.push(`EXCERPT THROW ${JSON.stringify(s)}: ${e.message}`)
      }
    }
  }
  assert.equal(throws + bad, 0, `${name}: throws=${throws} bad=${bad}\n${examples.join('\n')}`)
  return { errors, links }
}

test(`fuzz A: อะตอม Markdown/XSS ผสมกัน ${CASES} เคส (seed คงที่) — ไม่ throw + ผลผ่านตัวตรวจอิสระ`, () => {
  const atoms = [
    '*', '**', '_', '`', '[', ']', '(', ')', '](http://a.b)', '](javascript:alert(1))', '](/x)', '](/%2F', '](https://a.com)', '\n', '\n\n',
    '- ', '1. ', '> ', '# ', '## ', '  ', '\t', 'a', 'ab', '<', '>', '"', "'", '&', '&amp;', '\\', '\\`', '\\\\', '![', 'http://x',
    '&#106;avascript:', 'javascript:', '<script>', '</script>', '<img src=x onerror=1>', 'ก', 'สวัสดี', '😀', '\u202e', '\u200b', '\u0000', '\u0085',
    '%', '%2F', '---', '\r', '\r\n',
  ]
  runSuite('A', 0xa11ce, atoms)
})

test(`fuzz B: \\ และ \` ถี่ ๆ (เคส M2/B1) ${CASES} เคส — ไม่ throw`, () => {
  const atoms = ['\\', '\\', '`', '`', '``', '```', '\\`', '\\``', 'a', 'x', ' ', '\n', '*', '**', '_', '[', ']', '(', ')', '- ', '> ', '# ', '## ', '1. ']
  runSuite('B', 0xbad1d, atoms, { maxAtoms: 16 })
  // เคสที่เคย throw (ตรึงตายตัว)
  for (const s of ['\\``', 'a \\`` b', '- \\```', '## \\```', '**\\```**', 'x\\``y', '\\````', '> \\``', '`\\``', '\\`\\``']) {
    const r = renderMarkdown(s)
    assert.equal(typeof r.html, 'string', s)
    assert.equal(validateHtml(r.html), null, `${JSON.stringify(s)} => ${r.html}`)
    assert.equal(typeof excerptText(s), 'string')
  }
})

test(`fuzz C: ลิงก์/URL แปลก ๆ ${Math.floor(CASES / 2)} เคส — ลิงก์ที่ได้ต้องผ่าน checkUrl และ host/rel ถูกต้อง`, () => {
  const atoms = [
    '[a](', '[a](', '[a](https://a.com/x)', '[b](/x)', '[c](mailto:x@y.com)', '[d](https://a.com/?q=1&r=2#h)', '[a]', '[', ']', '(', ')', 'https://', 'http://', 'a.com', '/x', '/', '//', '/\\', '@', '?', '#', ':', '%2F', '%252F', '%25252F', '%5C',
    '&#47;', '&sol;', '&#x2F;', '&#106;avascript:', 'javascript:', 'mailto:', 'x@y.com', ' ', '"', "'", '`', '<', '>', '\u200b', '\u202e', '\u0000', '\ufffd',
    '\u00ad', 'good.com@evil.com', 'user:pass@', '*', '_', '\n', '![', '\\', 'ก',
  ]
  const { links } = runSuite('C', 0xc0ffee, atoms, { maxAtoms: 14, cases: Math.floor(CASES / 2), checkHrefs: true })
  assert.ok(links > 2000, `fuzz C สร้างลิงก์ได้น้อยเกินไป (${links}) — alphabet ไม่ครอบคลุมเส้นทางที่ผ่าน`)
})
