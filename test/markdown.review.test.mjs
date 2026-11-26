// เทสต์รอบแก้หลังตรวจความปลอดภัย + ตรวจโดย tester (M2/B1, B2, mutation ที่รอด 23 แบบ) — ทุกอย่างใน "ตรึงพฤติกรรม" ด้วยค่าตายตัว
// ไม่ใช้ค่าคงที่ที่ import จากโค้ดเป็นค่าคาดหวัง (เช่น rel เขียนซ้ำใน helpers/safehtml.mjs) เพื่อให้การแก้โค้ดผิดแล้วเทสต์แดง
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { renderMarkdown, excerptText, checkUrl, RENDER_VERSION, MAX_LENGTH } from '../src/markdown.mjs'
import * as markdownModule from '../src/markdown.mjs'
import { html } from '../src/html.mjs'
import { validateHtml, EXPECTED_REL } from './helpers/safehtml.mjs'

const REL = ` rel="${EXPECTED_REL}"`
function md(src) {
  const r = renderMarkdown(src)
  assert.equal(r.error, undefined, JSON.stringify(src))
  assert.equal(validateHtml(r.html), null, `${JSON.stringify(src)} => ${r.html}`)
  return r.html
}
const hasLink = (h) => /<a[\s>]/.test(h)

test('RENDER_VERSION เป็นจำนวนเต็มบวก (เพิ่มเมื่อผลลัพธ์ของตัวแปลงเปลี่ยน) และ MAX_LENGTH = 20,000', () => {
  assert.equal(RENDER_VERSION, 1)
  assert.equal(MAX_LENGTH, 20000)
})

// ---------------------------------------------------------------------------------------------
// rel ตรึงสตริงจริง (ไม่ import LINK_REL)
// ---------------------------------------------------------------------------------------------
test('ลิงก์ภายนอกทุกชนิดมี rel="noopener noreferrer nofollow ugc" ตรงตัว, ลิงก์ภายในไม่มี rel, ไม่มี target', () => {
  assert.equal(md('[a](https://a.com)'), `<p><a href="https://a.com"${REL}>a</a></p>`)
  assert.equal(md('[a](http://a.com)'), `<p><a href="http://a.com"${REL}>a</a></p>`)
  assert.equal(md('[a](mailto:x@y.com)'), `<p><a href="mailto:x@y.com"${REL}>a</a></p>`)
  assert.equal(md('[a](/p)'), '<p><a href="/p">a</a></p>')
  assert.ok(!md('[a](https://a.com)').includes('target'))
  assert.equal(EXPECTED_REL, 'noopener noreferrer nofollow ugc')
  assert.equal(markdownModule.LINK_REL, 'noopener noreferrer nofollow ugc')
})

test('แอตทริบิวต์ href ถูก escape: & เป็น &amp; (escapeAttr/escapeHtml ทำงาน)', () => {
  assert.equal(md('[a](https://a.com/?x=1&y=2)'), `<p><a href="https://a.com/?x=1&amp;y=2"${REL}>a</a></p>`)
  assert.equal(md('[a](https://a.com/?x=&amp;y)'), `<p><a href="https://a.com/?x=&amp;amp;y"${REL}>a</a></p>`)
})

// ---------------------------------------------------------------------------------------------
// M2/B1: \ ตามด้วย ` ไม่ครบคู่ — เคยทำให้ throw (backtickRuns.get(len) เป็น undefined)
// ---------------------------------------------------------------------------------------------
test('\\ ตามด้วย ` ไม่ครบคู่: ไม่ throw และได้ข้อความตรงตามที่หนี', () => {
  const cases = [
    ['\\``', '<p>``</p>'],
    ['a \\`` b', '<p>a `` b</p>'],
    ['- \\```', '<ul><li>```</li></ul>'],
    ['## \\```', '<h2>```</h2>'],
    ['**\\```**', '<p><strong>```</strong></p>'],
    ['x\\``y', '<p>x``y</p>'],
    ['\\````', '<p>````</p>'],
    ['\\`', '<p>`</p>'],
    ['\\`\\`', '<p>``</p>'],
  ]
  for (const [src, expected] of cases) {
    assert.doesNotThrow(() => renderMarkdown(src), src)
    assert.equal(md(src), expected, JSON.stringify(src))
    assert.doesNotThrow(() => excerptText(src), src)
  }
  // ข้อจำกัดที่ตรึงไว้: \` ภายในโค้ดอินไลน์ไม่ปิดโค้ด (ต่างจาก CommonMark แต่ปลอดภัยและคาดเดาได้)
  assert.equal(md('`a\\` b`'), '<p><code>a\\` b</code></p>')
  assert.equal(md('``a\\```'), '<p><code>a\\`</code></p>')
})

// ---------------------------------------------------------------------------------------------
// แท็กซ้อนถูกโครงสร้างเมื่อ [ ค้างระหว่างคู่ * (เดิมได้ <em><strong><a>a</strong></a></em> เมื่อไม่ทิ้ง [ ที่ค้าง)
// ---------------------------------------------------------------------------------------------
test('ตัวเปิด [ ที่ค้างระหว่างคู่ * ถูกทิ้ง: แท็กไม่ไขว้ (กรณีหลัก + กรณีใกล้เคียง 10+ แบบ)', () => {
  const cases = [
    ['***[a**](https://x.com)*', '<p><em><strong>[a</strong>](https://x.com)</em></p>'],
    ['**[a*](https://x.com)**', '<p><em><em>[a</em>](https://x.com)</em>*</p>'],
    ['*[a**b](https://x.com)*', '<p><em>[a</em><em>b](https://x.com)</em></p>'],
    ['*[a*](https://x.com)', '<p><em>[a</em>](https://x.com)</p>'],
    ['**a [b**](https://x.com)', '<p><strong>a [b</strong>](https://x.com)</p>'],
    ['_[a_](https://x.com)', '<p><em>[a</em>](https://x.com)</p>'],
    ['*a [b*](https://x.com) c](https://y.com)', '<p><em>a [b</em>](https://x.com) c](https://y.com)</p>'],
    ['[a *b](https://x.com)*', `<p><a href="https://x.com"${REL}>a *b</a>*</p>`],
    ['[**a](https://x.com)**', `<p><a href="https://x.com"${REL}>**a</a>**</p>`],
    ['[*a**](https://x.com) b*', `<p><a href="https://x.com"${REL}><em>a</em>*</a> b*</p>`],
    ['*[a [b](https://x.com)*](https://y.com)', `<p><em>[a <a href="https://x.com"${REL}>b</a></em>](https://y.com)</p>`],
    ['*[a](https://x.com)*', `<p><em><a href="https://x.com"${REL}>a</a></em></p>`],
    ['**[a](https://x.com)**', `<p><strong><a href="https://x.com"${REL}>a</a></strong></p>`],
    ['***a**b*', '<p><em><strong>a</strong>b</em></p>'],
  ]
  assert.ok(cases.length >= 11)
  for (const [src, expected] of cases) assert.equal(md(src), expected, JSON.stringify(src))
})

// ---------------------------------------------------------------------------------------------
// ตัวควบคุม: C0/C1 ทั้งช่วง, bidi, BOM, tab, CR ล้วน
// ---------------------------------------------------------------------------------------------
test('ตัวควบคุม C1 U+0080–U+009F ทุกตัวถูกแทนด้วย U+FFFD (ไม่ตัดทิ้ง ไม่หลุดไปในผลลัพธ์)', () => {
  for (let code = 0x80; code <= 0x9f; code++) {
    const c = String.fromCharCode(code)
    assert.equal(md(`a${c}b`), '<p>a\ufffdb</p>', `U+${code.toString(16)}`)
    assert.ok(!hasLink(md(`[x](https://a.com/${c})`)), `U+${code.toString(16)} ใน URL`)
  }
})

test('ตัวควบคุม C0 (ยกเว้น \\t \\n \\r), DEL, bidi override/isolate, BOM ถูกแทนด้วย U+FFFD และปฏิเสธลิงก์ที่มีมัน', () => {
  const codes = []
  for (let c = 0; c <= 0x1f; c++) if (![0x09, 0x0a, 0x0d].includes(c)) codes.push(c)
  codes.push(0x7f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0xfeff)
  for (const code of codes) {
    const c = String.fromCharCode(code)
    assert.equal(md(`a${c}b`), '<p>a\ufffdb</p>', `U+${code.toString(16)}`)
    assert.ok(!hasLink(md(`[x](https://a.com/${c}p)`)), `U+${code.toString(16)} กลาง URL`)
    assert.ok(!hasLink(md(`[x](${c}https://a.com)`)), `U+${code.toString(16)} หน้า URL`)
  }
  assert.equal(md('a\ufffdb'), '<p>a\ufffdb</p>') // U+FFFD ที่มากับต้นฉบับผ่านเป็นข้อความได้
  assert.ok(!hasLink(md('[x](https://a.com/\ufffd)')))
  assert.equal(checkUrl('https://a.com/\ufffd'), null)
})

test('Cf / zero-width / bidi ในส่วนอื่นของ URL (host, path, query, fragment, mailto) ถูกปฏิเสธ ไม่ใช่แค่ใน scheme', () => {
  const chars = ['\u200b', '\u200c', '\u200d', '\u200e', '\u200f', '\u2060', '\u2061', '\u00ad', '\u061c', '\u202a', '\u202e', '\u2066', '\u2069', '\u180e', '\u{e0001}']
  const templates = [
    (c) => `https://a${c}.com`, (c) => `https://a.com/x${c}y`, (c) => `https://a.com/?q=${c}1`, (c) => `https://a.com/#${c}f`,
    (c) => `http://a.com${c}/`, (c) => `/path${c}x`, (c) => `/${c}`, (c) => `mailto:a${c}@b.com`, (c) => `https://a.com/${c}`,
  ]
  for (const c of chars) {
    for (const t of templates) {
      const url = t(c)
      assert.equal(checkUrl(url), null, `checkUrl ${JSON.stringify(url)}`)
      assert.ok(!hasLink(md(`[x](${url})`)), `markdown ${JSON.stringify(url)}`)
    }
  }
  // BOM ที่ขอบสุดของ URL ถูก trim() ตัดทิ้ง (ผลคือ URL สะอาด ไม่ใช่ URL อันตราย); BOM กลาง URL ถูกปฏิเสธ
  assert.equal(checkUrl('\ufeffhttps://a.com').url, 'https://a.com')
  assert.equal(checkUrl('https://a.com/x\ufeffy'), null)
  // และถ้าไม่มีตัวแปลกปลอม ลิงก์เดียวกันผ่านตามปกติ (ยืนยันว่าเทมเพลตใช้ได้จริง)
  for (const t of templates) assert.notEqual(checkUrl(t('')), null, t(''))
})

test('tab ในรายการเยื้อง = 4 ช่องว่าง (ซ้อนรายการ), \\r ล้วน = ขึ้นบรรทัดใหม่ตามที่ออกแบบ', () => {
  assert.equal(md('- a\n\t- b'), '<ul><li>a<ul><li>b</li></ul></li></ul>')
  assert.equal(md('- a\n\t- b\n\t\t- c'), '<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li></ul>')
  assert.equal(md('1. x\n\t1. y'), '<ol><li>x<ol><li>y</li></ol></li></ol>')
  assert.equal(md('a\rb'), '<p>a<br>b</p>')
  assert.equal(md('a\r\rb'), '<p>a</p>\n<p>b</p>')
  assert.equal(md('- a\r- b'), '<ul><li>a</li><li>b</li></ul>')
  assert.equal(md('a\r\nb\r\n\r\nc'), '<p>a<br>b</p>\n<p>c</p>')
  assert.equal(md('a\u2028b'), '<p>a<br>b</p>')
  assert.ok(!hasLink(md('[x](https://a.com/\tp)'))) // tab กลาง URL = ช่องว่าง => ปฏิเสธ
})

// ---------------------------------------------------------------------------------------------
// checkUrl: host ว่าง, userinfo, วงเล็บ, การถอดรหัสหลายรอบ
// ---------------------------------------------------------------------------------------------
test('host ว่างไม่เป็นลิงก์: https://? https://# https:// https:///x https://:80 http://', () => {
  for (const url of ['https://?', 'https://#', 'https://', 'https:///x', 'https://:80', 'http://', 'http://?x', 'http://#x', 'http:///', 'HTTPS://?']) {
    assert.equal(checkUrl(url), null, url)
    assert.ok(!hasLink(md(`[a](${url})`)), url)
  }
  assert.equal(md('[a](https://?)'), '<p>[a](https://?)</p>')
  for (const url of ['https://a.com', 'https://a.com?x=1', 'https://a.com#h', 'https://[::1]/x', 'http://localhost:3000/x', 'https://a']) {
    assert.notEqual(checkUrl(url), null, url)
  }
})

test('userinfo หลอกคลิก (user:pass@host, good.com@evil.com) ถูกปฏิเสธ แต่ @ หลัง / ? # ได้', () => {
  for (const url of ['https://good.com@evil.com', 'https://good.com@evil.com/x', 'https://user:pw@a.com/', 'http://@a.com', 'http://a@b', 'https://a.com:80@evil.com/']) {
    assert.equal(checkUrl(url), null, url)
    assert.ok(!hasLink(md(`[a](${url})`)), url)
  }
  for (const url of ['https://a.com/p@x', 'https://a.com/?e=a@b.com', 'https://a.com#@x', 'https://a.com/@user']) {
    assert.notEqual(checkUrl(url), null, url)
  }
  assert.equal(md('[a](https://good.com@evil.com)'), '<p>[a](https://good.com@evil.com)</p>')
})

test('URL ที่มีวงเล็บ: ถูกตัดที่ ) ตัวแรก (ข้อจำกัดที่ README บอกไว้) — ต้องเขียนเป็น %28 %29', () => {
  assert.equal(md('[a](https://a.com/(x))'), `<p><a href="https://a.com/(x"${REL}>a</a>)</p>`)
  assert.equal(md('[a](https://a.com/%28x%29)'), `<p><a href="https://a.com/%28x%29"${REL}>a</a></p>`)
  assert.equal(md('[a](/x_(y))'), '<p><a href="/x_(y">a</a>)</p>')
})

test('ถอดรหัสหลายรอบ: /%252F… /%25252F… และผสม entity+percent ถูกปฏิเสธ (เปลี่ยนเป็น // หลังถอด)', () => {
  for (const url of [
    '/%2Fevil.com', '/%252Fevil.com', '/%25252Fevil.com', '/%5Cevil.com', '/%255Cevil.com', '/%25255Cevil.com',
    '/&#47;evil.com', '/&#x2F;evil.com', '/&sol;evil.com', '/&#37;2Fevil.com', '/&#37;252Fevil.com', '/%26%2347;evil.com', '/%2526%252347;evil.com',
    '/&amp;#47;evil.com', '/&amp;sol;evil.com',
  ]) {
    assert.equal(checkUrl(url), null, url)
    assert.ok(!hasLink(md(`[x](${url})`)), url)
  }
  // ตัวที่ถูก "ตัดทิ้ง" หลังถอดรหัส (ช่องว่าง/ตัวควบคุม/Cf) คั่นระหว่าง / สองตัว: ถอดแล้วต้องกลายเป็น // แล้วถูกปฏิเสธ
  for (const url of [
    '/&#9;/evil.com', '/&#x09;/evil.com', '/&Tab;/evil.com', '/&NewLine;/evil.com', '/&#10;/evil.com', '/&#8203;/evil.com', '/&#x200B;/evil.com',
    '/&#x202E;/evil.com', '/&#xFEFF;/evil.com', '/%09/evil.com', '/%0a/evil.com', '/%0D/evil.com', '/%00/evil.com', '/%20/evil.com', '/%25%32%30/evil.com',
  ]) {
    assert.equal(checkUrl(url), null, url)
    assert.ok(!hasLink(md(`[x](${url})`)), url)
  }
  assert.equal(checkUrl('https%3A//evil.com'), null) // ไม่ขึ้นต้น scheme จริง
  assert.notEqual(checkUrl('/a%2Fb'), null) // %2F กลางพาธ (ไม่ใช่ตำแหน่งที่สอง) ผ่านได้
  assert.notEqual(checkUrl('/a%252Fb'), null)
})

test('ตัวไล่หา ")" แบบแคช (nextParen): หลายลิงก์ ลิงก์ล้มเหลวคั่น ลิงก์ติดกัน ได้ URL ถูกอันเสมอ', () => {
  assert.equal(md('[a](https://a.com) and [b](https://b.com)'), `<p><a href="https://a.com"${REL}>a</a> and <a href="https://b.com"${REL}>b</a></p>`)
  assert.equal(md('[a](bad url) [b](https://b.com)'), `<p>[a](bad url) <a href="https://b.com"${REL}>b</a></p>`)
  assert.equal(md('[a](/x)[b](/y)'), '<p><a href="/x">a</a><a href="/y">b</a></p>')
  assert.equal(md('[a](/x)(/y)'), '<p><a href="/x">a</a>(/y)</p>')
  assert.equal(md('[a](https://a.com)) [b](/y)'), `<p><a href="https://a.com"${REL}>a</a>) <a href="/y">b</a></p>`)
  assert.equal(md('[a]() [b](/y)'), '<p>[a]() <a href="/y">b</a></p>')
  assert.equal(md('[a](())'), '<p>[a](())</p>')
  assert.equal(md('[a](/x\n[b](/y)'), '<p>[a](/x<br><a href="/y">b</a></p>') // ")" แรกอยู่หลังบรรทัดใหม่ => ลิงก์แรกมี URL ที่มีช่องว่าง/บรรทัดใหม่ => ไม่ใช่ลิงก์
  // ลิงก์ที่ไม่มี ")" เลยตามหลัง แล้วตามด้วยลิงก์ที่สมบูรณ์ทางซ้าย
  assert.equal(md('[a](/x) [b](/y'), '<p><a href="/x">a</a> [b](/y</p>')
  // ลิงก์ซ้ำหลายสิบอัน: แต่ละอันได้ href ของตัวเอง (แคชไม่ค้างค่าเก่า)
  const many = Array.from({ length: 50 }, (_, k) => `[l${k}](/p${k})`).join(' ')
  const out = md(many)
  for (let k = 0; k < 50; k++) assert.ok(out.includes(`<a href="/p${k}">l${k}</a>`), `ขาด p${k}`)
  assert.equal(out.match(/<a /g).length, 50)
})

// ---------------------------------------------------------------------------------------------
// B2: ลิงก์ล้มเหลวซ้ำ ๆ ต้องมีขอบเขตงานคงที่
// ---------------------------------------------------------------------------------------------
function worstFailedLinks(n) {
  let out = ''
  while (out.length < n) {
    let seg = ''
    while (seg.length < 1980) seg += '[a](/%2F'
    out += seg + ')'
  }
  return out.slice(0, n)
}

test('B2: [a](/%2F ซ้ำ ๆ — งบความยาว URL ที่ล้มเหลวจำกัดงานต่อบทความ (ลิงก์ดี ๆ หลังจากนั้นกลายเป็นข้อความ)', () => {
  const block = '[a](/%2F'.repeat(240) + ')' // ~1,920 ตัวอักษร ทุก ] เจอ ) ตัวเดียวกัน แต่ละอันถอดรหัส URL ยาวเกือบ 2,000 ตัว
  assert.ok(block.length < 2000)
  assert.ok(hasLink(md('[ok](https://ok.com)')))
  // ใช้งบไปเล็กน้อย (ลิงก์ล้มเหลวไม่กี่อัน) ลิงก์ดีหลังจากนั้นยังเป็นลิงก์ปกติ
  assert.ok(hasLink(md('[a](bad url) [b](/%2F) [ok](https://ok.com)')))
  // ใช้งบเกินแล้ว (งบ = 4 x 2,000 ตัวอักษร) ลิงก์ถัดไปไม่เป็นลิงก์แล้ว (แสดงเป็นข้อความ) — ผลต้องยังปลอดภัยและไม่ throw
  const exhausted = md(block + '\n\n' + block + '\n\n[ok](https://ok.com)')
  assert.ok(!hasLink(exhausted), exhausted.slice(-200))
  assert.ok(exhausted.endsWith('[ok](https://ok.com)</p>'), exhausted.slice(-80))
})

test('B2: เคสร้ายสุดที่ MAX_LENGTH (บล็อก [a](/%2F ซ้ำที่มี ")" ทุก ~2,000 ตัว) จบเร็ว', () => {
  const variants = [
    worstFailedLinks(MAX_LENGTH),
    worstFailedLinks(MAX_LENGTH).replaceAll('/%2F', '/%252F'),
    worstFailedLinks(MAX_LENGTH).replaceAll('/%2F', '/&#47;'),
    worstFailedLinks(MAX_LENGTH).replaceAll('/%2F', '/%26%2347;'),
    '[a](/%2F'.repeat(Math.ceil(MAX_LENGTH / 8)).slice(0, MAX_LENGTH - 1) + ')',
  ].map((x) => x.slice(0, MAX_LENGTH))
  for (const v of variants) {
    assert.ok(v.length <= MAX_LENGTH)
    for (let i = 0; i < 5; i++) renderMarkdown(v) // วอร์มอัพ
    let best = Infinity
    for (let i = 0; i < 9; i++) {
      const t0 = performance.now()
      const r = renderMarkdown(v)
      best = Math.min(best, performance.now() - t0)
      assert.equal(r.error, undefined)
    }
    // เป้า ≤ ~8 ms บน Node (วัดจริงได้ ~3-5 ms); ก่อนแก้ ~50-80 ms — เพดานเทสต์ผ่อนไว้ 30 ms กันเครื่องช้า
    assert.ok(best < 30, `ใช้ ${best.toFixed(1)} ms (ที่ ${v.length} ตัวอักษร): ${v.slice(0, 30)}`)
    if (variants.indexOf(v) === 0) console.log(`# B2 เคสร้ายสุดที่ ${v.length} ตัวอักษร: ${best.toFixed(2)} ms (best of 9)`)
  }
})

// ---------------------------------------------------------------------------------------------
// L6: excerptText
// ---------------------------------------------------------------------------------------------
test('ชื่อเดิม excerpt ถูกเปลี่ยนเป็น excerptText (ไม่มี export ชื่อเดิมให้ใช้ผิด)', () => {
  assert.equal(typeof markdownModule.excerptText, 'function')
  assert.equal(markdownModule.excerpt, undefined)
})

test('excerptText ลงหน้าผ่าน html`` ถูก escape ทั้งในเนื้อหาและแอตทริบิวต์', () => {
  const txt = excerptText('<script>alert(1)</script> & "x" \'y\' **b**', 200)
  assert.equal(txt, '<script>alert(1)</script> & "x" \'y\' b') // ข้อความถอด entity แล้ว — ของจริง ๆ ไม่ใช่ HTML
  const page = String(html`<meta name="description" content="${txt}"><p>${txt}</p>`)
  assert.ok(!page.includes('<script>'), page)
  assert.ok(!page.includes('content="<'), page)
  assert.equal(page, '<meta name="description" content="&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot; &#39;y&#39; b"><p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot; &#39;y&#39; b</p>')
})

test('ไม่มี raw( ใกล้ excerptText ในโค้ด src/ (ห้ามส่งข้อความสรุปเข้า raw)', () => {
  const files = readdirSync(new URL('../src/', import.meta.url)).filter((f) => f.endsWith('.mjs'))
  let uses = 0
  for (const f of files) {
    const lines = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (!line.includes('excerptText')) return
      if (f !== 'markdown.mjs') uses++
      const near = lines.slice(Math.max(0, i - 3), i + 4).join('\n')
      // ในคอมเมนต์ของ markdown.mjs มีคำว่า raw() เป็นคำเตือน — ข้ามบรรทัดคอมเมนต์
      const code = near.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
      assert.ok(!/\braw\s*\(/.test(code), `${f}:${i + 1} มี raw( ใกล้ excerptText:\n${near}`)
    })
  }
  assert.ok(uses >= 0)
})

// ช่องโหว่ของเทสต์ที่ tester ระบุ (10): เรียก checkUrl ตรง ๆ กับ C1 ทุกตัว (ไม่ผ่านตัวแปลง Markdown ซึ่งแทนตัวควบคุมเป็น U+FFFD ก่อน)
test('checkUrl เรียกตรง: C1 U+0080–U+009F ทุกตัวถูกปฏิเสธทุกตำแหน่งและทุกชนิดของ URL', () => {
  const templates = [
    (c) => `https://a.com/${c}`, (c) => `https://a${c}.com`, (c) => `http://a.com/?q=${c}`, (c) => `https://a.com/#${c}`,
    (c) => `/path${c}`, (c) => `/${c}x`, (c) => `mailto:a${c}@b.com`, (c) => `${c}https://a.com`, (c) => `https://a.com${c}`,
  ]
  for (let code = 0x80; code <= 0x9f; code++) {
    const c = String.fromCharCode(code)
    for (const t of templates) assert.equal(checkUrl(t(c)), null, `U+${code.toString(16)} ใน ${JSON.stringify(t(c))}`)
  }
  for (const t of templates) assert.notEqual(checkUrl(t('')), null, `เทมเพลตต้องผ่านเมื่อไม่มี C1: ${t('')}`)
  // ขอบเขต: U+007F (DEL) และ U+00A0 (NBSP, ไม่ใช่ C1) — DEL ปฏิเสธ
  assert.equal(checkUrl('https://a.com/\u007f'), null)
  assert.equal(checkUrl('https://a.com/\u009f'), null)
})
