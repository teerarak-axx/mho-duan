import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderMarkdown, excerptText, jsonForScript, checkUrl, MAX_LENGTH, MAX_LIST_DEPTH, LINK_REL } from '../src/markdown.mjs'
import { SEED_ARTICLES } from '../src/seed.mjs'

// ---------------------------------------------------------------------------------------------
// ตัวตรวจผลลัพธ์แบบเข้มงวด: ทุก <...> ในผลลัพธ์ต้องเป็นแท็กที่อนุญาตเท่านั้น แอตทริบิวต์มีแค่ href/rel ของ <a>
// href ต้องเป็น http(s)/mailto/path ภายในตัวเดียว แท็กต้องปิดครบและซ้อนถูกต้อง ไม่มี < หรือ > หลุดในข้อความ
// ---------------------------------------------------------------------------------------------
const ALLOWED_TAGS = new Set(['a', 'p', 'h2', 'h3', 'strong', 'em', 'ul', 'ol', 'li', 'blockquote', 'hr', 'code', 'br'])
const VOID_TAGS = new Set(['br', 'hr'])
const A_OPEN = /^<a href="([^"<>]*)"(?: rel="([^"]*)")?>$/

function decodeAttr(v) {
  return v.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#96;/g, '`')
}

function assertSafeHtml(html, label = '') {
  const where = `${label} => ${html}`
  assert.ok(!/<script/i.test(html), `มี <script: ${where}`)
  assert.ok(!/<[^>]*\son[a-z]+\s*=/i.test(html), `มี on*= ในแท็ก: ${where}`)
  const stack = []
  let rest = html
  while (true) {
    const lt = rest.indexOf('<')
    const text = lt === -1 ? rest : rest.slice(0, lt)
    assert.ok(!text.includes('>'), `มี > หลุดในข้อความ: ${where}`)
    assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text), `มีตัวควบคุมหลุด: ${where}`)
    if (lt === -1) break
    const gt = rest.indexOf('>', lt)
    assert.ok(gt !== -1, `แท็กไม่ปิด: ${where}`)
    const tag = rest.slice(lt, gt + 1)
    rest = rest.slice(gt + 1)
    const m = /^<(\/?)([a-z0-9]+)/.exec(tag)
    assert.ok(m, `แท็กรูปแบบแปลก ${tag}: ${where}`)
    const [, closing, name] = m
    assert.ok(ALLOWED_TAGS.has(name), `แท็กที่ไม่อยู่ในรายการ <${name}>: ${where}`)
    if (closing) {
      assert.equal(tag, `</${name}>`, `แท็กปิดผิดรูป ${tag}: ${where}`)
      assert.equal(stack.pop(), name, `แท็กซ้อนไม่ถูกต้อง ${tag}: ${where}`)
    } else if (name === 'a') {
      const a = A_OPEN.exec(tag)
      assert.ok(a, `<a> มีแอตทริบิวต์เกินที่อนุญาต ${tag}: ${where}`)
      const href = decodeAttr(a[1])
      assert.ok(/^(?:https?:\/\/|mailto:)/i.test(href) || /^\/(?![/\\])/.test(href), `href ไม่อยู่ใน allowlist ${href}: ${where}`)
      assert.ok(!/[\s\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF<>"'`\\]/.test(href), `href มีอักขระต้องห้าม ${href}: ${where}`)
      if (!href.startsWith('/')) assert.equal(a[2], LINK_REL, `ลิงก์ภายนอกไม่มี rel: ${where}`)
      assert.ok(!/target=/i.test(tag))
      stack.push('a')
    } else {
      assert.ok(VOID_TAGS.has(name) ? tag === `<${name}>` : tag === `<${name}>`, `แท็กมีแอตทริบิวต์ ${tag}: ${where}`)
      if (!VOID_TAGS.has(name)) stack.push(name)
    }
  }
  assert.equal(stack.length, 0, `แท็กไม่ปิดครบ [${stack}]: ${where}`)
}

// เรนเดอร์ + ตรวจความปลอดภัยทุกครั้ง
function md(src) {
  const r = renderMarkdown(src)
  assert.equal(typeof r.html, 'string')
  assertSafeHtml(r.html, JSON.stringify(src).slice(0, 80))
  return r
}
const hasLink = (html) => /<a[\s>]/.test(html)

// ---------------------------------------------------------------------------------------------
// โครงสร้างปกติ
// ---------------------------------------------------------------------------------------------
test('ย่อหน้า: คั่นด้วยบรรทัดว่าง, ขึ้นบรรทัดใหม่ในย่อหน้า = <br>, ภาษาไทยผ่านตรง ๆ', () => {
  assert.equal(md('สวัสดีครับ\n\nบรรทัดหนึ่ง\nบรรทัดสอง').html, '<p>สวัสดีครับ</p>\n<p>บรรทัดหนึ่ง<br>บรรทัดสอง</p>')
  assert.equal(md('').html, '')
  assert.equal(md('   \n\n  ').html, '')
  assert.equal(md('a\r\n\r\nb\rc').html, '<p>a</p>\n<p>b<br>c</p>')
})

test('หัวข้อ: ## = h2, ### = h3, # เดียว = h2 (H1 เป็นของชื่อบทความ), #### ขึ้นไป = h3', () => {
  assert.equal(md('## หัวข้อใหญ่').html, '<h2>หัวข้อใหญ่</h2>')
  assert.equal(md('### หัวข้อย่อย').html, '<h3>หัวข้อย่อย</h3>')
  assert.equal(md('# หัวข้อเดียว').html, '<h2>หัวข้อเดียว</h2>')
  assert.equal(md('#### ลึกกว่า').html, '<h3>ลึกกว่า</h3>')
  assert.ok(!md('# x\n## y\n### z\n#### w').html.includes('<h1'))
  assert.equal(md('#ไม่มีช่องว่าง').html, '<p>#ไม่มีช่องว่าง</p>')
  assert.equal(md('####### เจ็ดตัว').html, '<p>####### เจ็ดตัว</p>')
  assert.equal(md('##').html, '<p>##</p>')
  assert.equal(md('## หัวข้อ **หนา**').html, '<h2>หัวข้อ <strong>หนา</strong></h2>')
  assert.equal(md('ย่อหน้า\n## หัวข้อตามหลังทันที').html, '<p>ย่อหน้า</p>\n<h2>หัวข้อตามหลังทันที</h2>')
})

test('ตัวหนา/ตัวเอียง/โค้ดอินไลน์/ตัวที่ไม่จับคู่', () => {
  assert.equal(md('**หนา** และ *เอียง* และ _เอียงอีกแบบ_').html, '<p><strong>หนา</strong> และ <em>เอียง</em> และ <em>เอียงอีกแบบ</em></p>')
  assert.equal(md('***ทั้งคู่***').html, '<p><em><strong>ทั้งคู่</strong></em></p>')
  assert.equal(md('**หนา *ซ้อนเอียง* ต่อ**').html, '<p><strong>หนา <em>ซ้อนเอียง</em> ต่อ</strong></p>')
  assert.equal(md('ติดอักษรไทย**หนา**ต่อเลย').html, '<p>ติดอักษรไทย<strong>หนา</strong>ต่อเลย</p>')
  assert.equal(md('snake_case_name ไม่เอียง').html, '<p>snake_case_name ไม่เอียง</p>')
  assert.equal(md('2 * 3 * 4').html, '<p>2 * 3 * 4</p>')
  assert.equal(md('**ไม่ปิด').html, '<p>**ไม่ปิด</p>')
  assert.equal(md('ปิดลอย**').html, '<p>ปิดลอย**</p>')
  assert.equal(md('ใช้ `a < b && c` ตรวจ').html, '<p>ใช้ <code>a &lt; b &amp;&amp; c</code> ตรวจ</p>')
  assert.equal(md('``มี ` ข้างใน``').html, '<p><code>มี ` ข้างใน</code></p>')
  assert.equal(md('`ไม่ปิด').html, '<p>`ไม่ปิด</p>')
  assert.equal(md('\\*ไม่เอียง\\*').html, '<p>*ไม่เอียง*</p>')
  assert.equal(md('**ในโค้ด `**x**` ไม่แปลง**').html, '<p><strong>ในโค้ด <code>**x**</code> ไม่แปลง</strong></p>')
})

test('รายการ: ul ด้วย - และ *, ol ด้วย 1., ซ้อนได้ ≤ 3 ชั้น, บรรทัดว่างคั่นได้, เปลี่ยนชนิดแยกรายการ', () => {
  assert.equal(md('- หนึ่ง\n- สอง\n* สาม').html, '<ul><li>หนึ่ง</li><li>สอง</li><li>สาม</li></ul>')
  assert.equal(md('1. ก\n2. ข\n3. ค').html, '<ol><li>ก</li><li>ข</li><li>ค</li></ol>')
  assert.equal(md('1. ก\n\n2. ข').html, '<ol><li>ก</li><li>ข</li></ol>')
  assert.equal(md('- ก\n- ข\n\n1. หนึ่ง').html, '<ul><li>ก</li><li>ข</li></ul><ol><li>หนึ่ง</li></ol>')
  assert.equal(md('- ก\n  - ข\n    - ค\n- ง').html, '<ul><li>ก<ul><li>ข<ul><li>ค</li></ul></li></ul></li><li>ง</li></ul>')
  assert.equal(md('1. ก\n   - ย่อย\n2. ข').html, '<ol><li>ก<ul><li>ย่อย</li></ul></li><li>ข</li></ol>')
  assert.equal(md('- ก **หนา**\n  ต่อบรรทัด\n- ข').html, '<ul><li>ก <strong>หนา</strong><br>ต่อบรรทัด</li><li>ข</li></ul>')
  assert.equal(md('ข้อความ\n- รายการ\nข้อความไม่เยื้อง').html, '<p>ข้อความ</p>\n<ul><li>รายการ</li></ul>\n<p>ข้อความไม่เยื้อง</p>')
  assert.equal(md('-ไม่มีช่องว่าง').html, '<p>-ไม่มีช่องว่าง</p>')
  assert.equal(md('- ').html, '<p>-</p>')
  assert.equal(md('*เอียง* ต้นบรรทัด').html, '<p><em>เอียง</em> ต้นบรรทัด</p>')
})

test('quote และเส้นคั่น', () => {
  assert.equal(md('> ข้อความอ้างอิง\n> บรรทัดสอง\n>\n> ย่อหน้าสอง **หนา**').html,
    '<blockquote><p>ข้อความอ้างอิง<br>บรรทัดสอง</p><p>ย่อหน้าสอง <strong>หนา</strong></p></blockquote>')
  assert.equal(md('ก\n\n---\n\nข').html, '<p>ก</p>\n<hr>\n<p>ข</p>')
  assert.equal(md('ก\n----------\nข').html, '<p>ก</p>\n<hr>\n<p>ข</p>')
  assert.equal(md('--').html, '<p>--</p>')
  assert.equal(md('>').html, '')
})

test('ลิงก์: http/https/mailto/path ภายในผ่าน, https ภายนอกมี rel ครบและไม่มี target', () => {
  const rel = `rel="${LINK_REL}"`
  assert.equal(md('[ข้อความ](https://a.com)').html, `<p><a href="https://a.com" ${rel}>ข้อความ</a></p>`)
  assert.equal(md('[x](HTTP://A.com/p?a=1&b=2#h)').html, `<p><a href="HTTP://A.com/p?a=1&amp;b=2#h" ${rel}>x</a></p>`)
  assert.equal(md('[เมล](mailto:a@b.com)').html, `<p><a href="mailto:a@b.com" ${rel}>เมล</a></p>`)
  assert.equal(md('[หน้า](/articles/x)').html, '<p><a href="/articles/x">หน้า</a></p>')
  assert.equal(md('[หน้าแรก](/)').html, '<p><a href="/">หน้าแรก</a></p>')
  assert.equal(md('[**หนา**ในลิงก์](https://a.com)').html, `<p><a href="https://a.com" ${rel}><strong>หนา</strong>ในลิงก์</a></p>`)
  assert.equal(md('ก [x](https://a.com) ข [y](https://b.com) ค').html.match(/<a /g).length, 2)
  assert.ok(!md('[x](https://a.com)').html.includes('target='))
  assert.equal(md('[x](https://a.com/a_b_c*d)').html, `<p><a href="https://a.com/a_b_c*d" ${rel}>x</a></p>`) // ใน URL ไม่ถูกตีเป็น Markdown
})

// ---------------------------------------------------------------------------------------------
// XSS — ผลลัพธ์ต้องผ่าน assertSafeHtml (ซึ่งผ่านใน md() อยู่แล้ว) และไม่มี <a>/แท็กอันตราย
// ---------------------------------------------------------------------------------------------
const RAW_HTML_CASES = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<svg onload=alert(1)>',
  '<svg/onload=alert(1)>',
  '<iframe src="https://evil.com"></iframe>',
  '<a href="javascript:alert(1)">x</a>',
  '<body onload=alert(1)>',
  '<style>body{display:none}</style>',
  '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
  '<!-- comment --><b>x</b>',
  '<![CDATA[x]]>',
  '</p><script>alert(1)</script><p>',
  '<scr<script>ipt>alert(1)</scr</script>ipt>',
  '<IMG SRC=JaVaScRiPt:alert(1)>',
  '<div onclick="alert(1)">คลิก</div>',
  '&lt;script&gt;alert(1)&lt;/script&gt;',
  '&#60;script&#62;alert(1)&#60;/script&#62;',
]

for (const src of RAW_HTML_CASES) {
  test(`HTML ดิบถูก escape เป็นข้อความ: ${src.slice(0, 40)}`, () => {
    // ใส่ในทุกตำแหน่งที่มีข้อความ: ย่อหน้า หัวข้อ รายการ quote ตัวหนา ข้อความลิงก์
    for (const wrap of ['{}', '## {}', '### {}', '- {}', '1. {}', '> {}', '**{}**', '*{}*', '_{}_', '[{}](https://a.com)', '`{}`', '- ก\n  - {}']) {
      const r = md(wrap.replace('{}', src))
      assert.ok(!/<(?:img|svg|iframe|style|body|div|math|b|script)\b/i.test(r.html), `${wrap}: ${r.html}`)
      assert.ok(!r.html.includes('<!--'))
    }
    // กรณีพื้นฐาน: ทุก < กลายเป็น &lt; และไม่มีแท็กอื่นนอกจาก <p>
    assert.equal(renderMarkdown(src).html, `<p>${src.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}</p>`)
  })
}

const URL_ATTACKS = [
  'javascript:alert(1)',
  'JaVaScRiPt:alert(1)',
  'JAVASCRIPT:alert(1)',
  ' javascript:alert(1)',
  'javascript:alert(1) ',
  '\tjavascript:alert(1)',
  'java\tscript:alert(1)',
  'java\nscript:alert(1)',
  'java\rscript:alert(1)',
  'java&#9;script:alert(1)',
  'java&#x09;script:alert(1)',
  'java&Tab;script:alert(1)',
  'java&NewLine;script:alert(1)',
  '&#106;avascript:alert(1)',
  '&#x6A;avascript:alert(1)',
  '&#0000106avascript:alert(1)',
  'javascript&colon;alert(1)',
  '%6Aavascript:alert(1)',
  '%6aavascript:alert(1)',
  'javascript%3Aalert(1)',
  'java%09script:alert(1)',
  'java\u200bscript:alert(1)', // zero-width space
  'java\u200cscript:alert(1)',
  'java\u2060script:alert(1)',
  'java\ufeffscript:alert(1)',
  'java\u00adscript:alert(1)', // soft hyphen
  'java\u0000script:alert(1)', // NUL
  '\u0001javascript:alert(1)',
  'j\u202eavascript:alert(1)', // RTL override
  '\u202ejavascript:alert(1)',
  'javascript：alert(1)', // ทวิภาคเต็มความกว้าง
  'jаvascript:alert(1)', // อักษรซีริลลิก а
  'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
  'DATA:text/html,<script>alert(1)</script>',
  'vbscript:msgbox(1)',
  'file:///etc/passwd',
  'ftp://a.com/x',
  'blob:https://a.com/uuid',
  'about:blank',
  'tel:+66000000000',
  'sms:+66000000000',
  '//evil.com',
  '//evil.com/x',
  '///evil.com',
  '/\\evil.com',
  '\\\\evil.com',
  '/%2Fevil.com',
  '/%5Cevil.com',
  '/&#47;evil.com',
  '/&sol;evil.com',
  'https:',
  'https://',
  'mailto:',
  'relative/path',
  './x',
  '../x',
  '#fragment',
  '?q=1',
  'x',
  '',
  'https://a.com" onmouseover="alert(1)',
  'https://a.com\' onmouseover=\'alert(1)',
  'https://a.com onmouseover=alert(1)',
  'https://a.com"onmouseover="alert(1)',
  'https://a.com/"><script>alert(1)</script>',
  'https://a.com/<script>',
  'https://a.com/`onmouseover=`alert(1)',
  'https://a.com/\\x',
  'javascript:alert(1)//https://a.com',
]

for (const url of URL_ATTACKS) {
  test(`ลิงก์ไม่ผ่าน allowlist ต้องไม่เป็น <a>: ${JSON.stringify(url).slice(0, 50)}`, () => {
    assert.equal(checkUrl(url), null, 'checkUrl ต้องปฏิเสธ')
    const r = md(`[x](${url})`)
    assert.ok(!hasLink(r.html), r.html)
    assert.ok(!r.html.includes('href'), r.html)
    // ในย่อหน้าที่มีข้อความอื่นรอบ ๆ และในรายการ/quote/หัวข้อก็เช่นเดียวกัน
    for (const wrap of ['ก [x]({}) ข', '- [x]({})', '> [x]({})', '## [x]({})', '**[x]({})**']) {
      const rr = md(wrap.replace('{}', url))
      assert.ok(!hasLink(rr.html), `${wrap}: ${rr.html}`)
    }
  })
}

test('NUL/ตัวควบคุมกลางลิงก์ถูกแทนด้วย U+FFFD แล้ว BAD_URL_CHAR ปฏิเสธ: ไม่เป็นลิงก์เลย (ไม่ต่อ URL ใหม่ให้)', () => {
  const r = md('[x](https://a.com\u0000javascript:alert(1))')
  assert.ok(!hasLink(r.html), r.html)
  assert.ok(!r.html.includes('href'), r.html)
  assert.equal(r.html, '<p>[x](https://a.com\uFFFDjavascript:alert(1))</p>')
})

test('ลิงก์รูปแบบอื่น: ชื่อลิงก์เป็น HTML, ซ้อนกัน, ว่าง, เครื่องหมายแปลก ๆ', () => {
  const t1 = md('[<script>alert(1)</script>](https://a.com)')
  assert.ok(t1.html.includes('&lt;script&gt;') && hasLink(t1.html))
  const t2 = md('[<img src=x onerror=alert(1)>](https://a.com)')
  assert.ok(!/<img/.test(t2.html))
  const t3 = md('[a [b](https://x.com) c](https://y.com)') // ลิงก์ซ้อนลิงก์: เหลือชั้นในชั้นเดียว
  assert.equal(t3.html.match(/<a /g).length, 1)
  assert.ok(t3.html.includes('href="https://x.com"') && !t3.html.includes('https://y.com"'))
  const t4 = md('[[a](https://x.com)](https://y.com)')
  assert.equal(t4.html.match(/<a /g).length, 1)
  assert.equal(md('[](https://a.com)').html, '<p>[](https://a.com)</p>') // ลิงก์ว่างไม่สร้าง <a> ล่องหน
  assert.ok(!hasLink(md('[x]( )').html))
  assert.ok(!hasLink(md('[x](https://a.com "title")').html)) // title ไม่รองรับ => ข้อความธรรมดา
  assert.ok(!hasLink(md('[x]\n(https://a.com)').html))
  assert.ok(!hasLink(md('[x] (https://a.com)').html))
  assert.ok(!hasLink(md('[x](<https://a.com>)').html))
  assert.ok(!hasLink(md('<https://a.com>').html))
  assert.ok(!hasLink(md('https://a.com').html)) // URL เปล่า ๆ ไม่แปลงเป็นลิงก์อัตโนมัติ
  assert.ok(!hasLink(md('[x][ref]\n\n[ref]: https://a.com').html)) // reference link ไม่รองรับ
  assert.ok(!hasLink(md('[x](https://a.com').html)) // ไม่มีวงเล็บปิด
  // [x](url) ใน ] ที่ escape แล้ว
  assert.ok(!hasLink(md('[x\\](https://a.com)').html))
  assert.ok(!hasLink(md('\\[x](https://a.com)').html))
})

test('ลิงก์ที่ช่องโหว่ attribute: " และ \' และ & ถูก escape / ปฏิเสธ', () => {
  // อักขระ " ' ใน URL ถูกปฏิเสธทั้งลิงก์ — ไม่มีทางหลุดแอตทริบิวต์
  const r = md('[x](https://a.com" onmouseover="alert(1))')
  assert.ok(!hasLink(r.html))
  assert.ok(!/<[^>]*onmouseover/i.test(r.html))
  const r2 = md('[x](https://a.com/?a=1&b="2")')
  assert.ok(!hasLink(r2.html))
  const r3 = md('[x](https://a.com/?a=1&b=2&c=&amp;d)')
  assert.ok(r3.html.includes('href="https://a.com/?a=1&amp;b=2&amp;c=&amp;amp;d"'), r3.html)
})

test('ข้อความที่มี " \' & < > ผ่านการ escape ในย่อหน้า หัวข้อ รายการ quote ตัวหนา ลิงก์', () => {
  const nasty = `a "q" b 'q' c & d < e > f &amp; g &lt;`
  const esc = 'a &quot;q&quot; b &#39;q&#39; c &amp; d &lt; e &gt; f &amp;amp; g &amp;lt;'
  assert.equal(md(nasty).html, `<p>${esc}</p>`)
  assert.equal(md(`## ${nasty}`).html, `<h2>${esc}</h2>`)
  assert.equal(md(`### ${nasty}`).html, `<h3>${esc}</h3>`)
  assert.equal(md(`- ${nasty}`).html, `<ul><li>${esc}</li></ul>`)
  assert.equal(md(`1. ${nasty}`).html, `<ol><li>${esc}</li></ol>`)
  assert.equal(md(`> ${nasty}`).html, `<blockquote><p>${esc}</p></blockquote>`)
  assert.equal(md(`**${nasty}**`).html, `<p><strong>${esc}</strong></p>`)
  assert.equal(md(`[${nasty}](https://a.com)`).html, `<p><a href="https://a.com" rel="${LINK_REL}">${esc}</a></p>`)
  assert.equal(md('`' + nasty + '`').html, `<p><code>${esc}</code></p>`)
})

test('**<b>x</b>** และ Markdown ซ้อน HTML', () => {
  assert.equal(md('**<b>x</b>**').html, '<p><strong>&lt;b&gt;x&lt;/b&gt;</strong></p>')
  assert.equal(md('*<i onclick=alert(1)>x</i>*').html, '<p><em>&lt;i onclick=alert(1)&gt;x&lt;/i&gt;</em></p>')
  assert.equal(md('[**<u>x</u>**](https://a.com)').html.includes('<u>'), false)
})

test('รูป ![]() ไม่สร้าง <img> และไม่กลายเป็นลิงก์', () => {
  for (const src of ['![img](x)', '![img](https://a.com/x.png)', '![](https://a.com/x.png)', '![a](javascript:alert(1))', '![a][b]', '! [a](https://a.com)x', '![<script>](x)', '![[a](https://a.com)](https://b.com)']) {
    const r = md(src)
    assert.ok(!/<img/i.test(r.html), r.html)
  }
  assert.equal(md('![img](https://a.com/x.png)').html, '<p>![img](https://a.com/x.png)</p>')
  assert.ok(!hasLink(md('![img](https://a.com/x.png)').html))
  assert.ok(!hasLink(md('![ลิงก์](https://a.com)').html))
})

test('สิ่งที่ไม่รองรับแสดงเป็นข้อความธรรมดา: ตาราง, code block, footnote, HTML entity', () => {
  assert.equal(md('| a | b |\n|---|---|\n| 1 | 2 |').html.includes('<table'), false)
  assert.ok(!md('```js\nalert(1)\n```').html.includes('<pre'))
  assert.ok(!md('ข้อความ[^1]\n\n[^1]: ที่มา').html.includes('<sup'))
  assert.equal(md('&copy; &nbsp; &#60;').html, '<p>&amp;copy; &amp;nbsp; &amp;#60;</p>')
})

test('unicode / RTL / zero-width / อีโมจิ / NUL', () => {
  // zero-width ในข้อความผ่านได้ (ภาษาไทยใช้) แต่ bidi override ถูกตัด, NUL/ตัวควบคุมถูกตัด
  assert.equal(md('คำ\u200bคำ').html, '<p>คำ\u200bคำ</p>')
  // ตัวควบคุมถูกแทนด้วย U+FFFD (ไม่ตัดทิ้ง — ดูเหตุผลที่ normalizeSource) ความยาวไม่เปลี่ยน
  assert.equal(md('a\u202eb\u2066c').html, '<p>a\uFFFDb\uFFFDc</p>')
  assert.equal(md('a\u0000b\u0001c\u007fd').html, '<p>a\uFFFDb\uFFFDc\uFFFDd</p>')
  assert.equal(md('\u0000<script>\u0000alert(1)</script>').html, '<p>\uFFFD&lt;script&gt;\uFFFDalert(1)&lt;/script&gt;</p>')
  assert.equal(md('**\u0000x**').html, '<p><strong>\uFFFDx</strong></p>')
  assert.equal(md('مرحبا **بالعالم** שלום').html, '<p>مرحبا <strong>بالعالم</strong> שלום</p>')
  assert.equal(md('👨‍👩‍👧 **ครอบครัว** 😀').html, '<p>👨‍👩‍👧 <strong>ครอบครัว</strong> 😀</p>')
  assert.equal(md('\ud83d').html, '<p>\ud83d</p>') // surrogate เดี่ยวไม่ทำให้พัง
  assert.equal(md('**\ud83d**').html.includes('strong'), true)
  assert.equal(md('\u2028<b>x</b>\u2029').html, '<p>&lt;b&gt;x&lt;/b&gt;</p>')
  assert.ok(!hasLink(md('[x](java\u200bscript:alert(1))').html))
  assert.ok(!hasLink(md('[x](\u202ejavascript:alert(1))').html))
  assert.ok(!hasLink(md('[x](java\u0000script:alert(1))').html))
  assert.ok(!hasLink(md('[x](ja\u00advascript:alert(1))').html))
  // Markdown ที่ตัวควบคุมแทรกในเครื่องหมาย: ตัดตัวควบคุมแล้วจึงอ่าน
  assert.equal(md('#\u0000# หัวข้อ').html, '<p>#\uFFFD# หัวข้อ</p>') // ตัวควบคุมไม่ทำให้ # สองตัวเชื่อมกันเป็นหัวข้อ
})

test('markdown ผิดรูปแบบไม่ทำให้พัง: คืนผลเสมอ ไม่ throw', () => {
  const junk = [
    '[', ']', '[]', '[](', '[](]', '](', ')(', '[[[[', ']]]]', '((((', '))))', '[a](', '[a](b', '[a]((b))', '[a](())',
    '**', '***', '****', '*', '_', '__', '*_*_*_', '_*_*_*', '**_**_**', '***a**b*c', '*a**b*c**', '_a*b_c*', '*a_b*c_',
    '`', '``', '```', '`a``b`', '\\', '\\\\', '\\`', '\\[', '!', '![', '![](', '![]()',
    '#', '# ', '## ', '-', '- ', '1.', '1. ', '99999999999. x', '>', '> >', '> > >', '>>> x', '---', '- - -', '* * *',
    '\n\n\n', ' ', '\t', '\t- a\n\t\t- b', '- a\n    - b\n  - c\n - d\n- e', '1. a\n   1. b\n      1. c',
    '- a\n\n\n\n- b', '1. a\n- b\n1. c', '  - a\n- b', '    - a', '- a\n> b\n- c', '- # h', '> - a', '- > a', '- ---',
    '[a](https://a.com)[b](https://b.com)', '[a](https://a.com)(https://b.com)', '*[a*](https://a.com)', '[*a](https://a.com)*',
    '[a](https://a.com)]', '[a]](https://a.com)', '[[a]](https://a.com)', '][a](https://a.com)[',
  ]
  for (const j of junk) {
    const r = md(j)
    assert.equal(r.error, undefined, `ไม่ควรมี error: ${JSON.stringify(j)}`)
  }
  // สุ่มอักขระจากชุดที่ยั่วยุตัวแปลง — ทุกผลลัพธ์ต้องปลอดภัยและไม่ throw
  const alphabet = ['*', '_', '[', ']', '(', ')', '`', '\\', '!', '#', '>', '-', ' ', ' ', '\n', '\n', '1', '.', 'a', 'ก', '<', '"', '&', 'h', 't', 'p', 's', ':', '/', '%']
  let seed = 12345
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  for (let n = 0; n < 3000; n++) {
    let s = ''
    const len = 1 + Math.floor(rnd() * 60)
    for (let k = 0; k < len; k++) s += alphabet[Math.floor(rnd() * alphabet.length)]
    if (n % 7 === 0) s += '[x](https://a.com)'
    if (n % 11 === 0) s = '[x](javascript:' + s + ')'
    const r = renderMarkdown(s)
    assert.equal(typeof r.html, 'string')
    assertSafeHtml(r.html, JSON.stringify(s))
    if (n % 11 === 0 && s.startsWith('[x](javascript:')) assert.ok(!/href="javascript/i.test(r.html))
  }
})

test('ชนิดอินพุตที่ไม่ใช่สตริงคืน error ไม่ throw', () => {
  for (const bad of [null, undefined, 42, {}, [], Symbol.iterator.toString() && true]) {
    const r = renderMarkdown(bad)
    assert.equal(r.html, '')
    assert.ok(r.error)
  }
})

// ---------------------------------------------------------------------------------------------
// ขีดจำกัด + ReDoS
// ---------------------------------------------------------------------------------------------
test('เกินความยาวสูงสุด => error ที่ตรวจฟอร์มได้ (html ว่าง)', () => {
  assert.equal(MAX_LENGTH, 20000)
  const ok = renderMarkdown('ก'.repeat(MAX_LENGTH))
  assert.equal(ok.error, undefined)
  const over = renderMarkdown('ก'.repeat(MAX_LENGTH + 1))
  assert.equal(over.html, '')
  assert.match(over.error, /ยาวเกิน/)
})

test('รายการซ้อนลึกเกิน 3 ชั้น => error, พอดี 3 ชั้นผ่าน', () => {
  assert.equal(MAX_LIST_DEPTH, 3)
  const ok = renderMarkdown('- a\n  - b\n    - c')
  assert.equal(ok.error, undefined)
  const deep = renderMarkdown('- a\n  - b\n    - c\n      - d')
  assert.equal(deep.html, '')
  assert.match(deep.error, /ซ้อนลึก/)
  assert.ok(renderMarkdown('- a\n' + ' '.repeat(40) + '- b').error === undefined) // เยื้องมากแต่เป็นแค่ชั้นที่ 2
  let src = ''
  for (let d = 0; d < 5000; d++) src += ' '.repeat(d * 2) + '- x\n'
  const r = renderMarkdown(src.slice(0, MAX_LENGTH))
  assert.ok(r.error)
  // ซ้อน quote หลายชั้นไม่ทำให้พัง (quote ไม่ซ้อน — เป็นข้อความ)
  const q = md('> '.repeat(5000) + 'x')
  assert.ok(q.html.startsWith('<blockquote>'))
})

function timed(label, src, limitMs = 100) {
  const t0 = performance.now()
  const r = renderMarkdown(src)
  const ms = performance.now() - t0
  assert.ok(typeof r.html === 'string')
  if (!r.error) assertSafeHtml(r.html, label)
  assert.ok(ms < limitMs, `${label} ใช้ ${ms.toFixed(1)} ms (เพดาน ${limitMs})`)
  return ms
}

test('อินพุต 200 KB ที่ซ้ำ * _ [ ( จบเร็ว (ถูกปฏิเสธที่ขนาด) และที่ขนาดสูงสุด (MAX_LENGTH) จบเร็วจริงในตัวแปลง', () => {
  const patterns = [
    '*', '_', '[', ']', '(', ')', '`', '\\', '!', '**', '[](', '](', '[x](', '[x](((', '*a ', '_a ', 'a* ', 'a_ ', '[*', '*[', '_[', '![[',
    '[a](https://a.com/', '[a](https://a.com)', '[a](javascript:', '**a**', '***', '*a**b*', '_a_b_', '`a`', '``a`', '`a``', '[`', '`[',
    '[x]( ', '\n', ' \n', '> ', '- ', '1. ', '# ', '- *', '* [', '[**', '**]', '[a](b)\n', '<', '&', '%', '[x](/',
    '[a](/%2F', '[a](/%2F)', '[a](/%252F', '[a](/&#47;', '[a](https://?', '[a](https://x@', // B2: ลิงก์ล้มเหลวซ้ำ ๆ ที่ต้องตรวจ URL ใหม่ทุกครั้ง
    '[x](https://a.com/' + 'b'.repeat(1990), '[' + 'x'.repeat(100), '*'.repeat(100) + 'a', '_'.repeat(99) + 'a ', '[*_', '*_[', '*](',
  ]
  const slow = []
  let worst = 0
  for (const p of patterns) {
    const big = p.repeat(Math.ceil(200000 / p.length)).slice(0, 200000)
    const ms200 = timed(`200KB ${JSON.stringify(p.slice(0, 20))}`, big)
    const max = p.repeat(Math.ceil(MAX_LENGTH / p.length)).slice(0, MAX_LENGTH)
    const ms50 = timed(`50KB ${JSON.stringify(p.slice(0, 20))}`, max)
    worst = Math.max(worst, ms200, ms50)
    if (ms50 > 30) slow.push(`${JSON.stringify(p.slice(0, 20))}=${ms50.toFixed(1)}ms`)
  }
  // ผสม: ตัวเปิดจำนวนมากแล้วตามด้วยตัวปิดจำนวนมาก (ชนิดต่างกัน) — จุดที่ตัวแปลงแบบ naive เป็น O(n^2)
  const mixes = [
    '_a'.repeat(12000) + 'a*'.repeat(12000),
    '*a'.repeat(12000) + 'a_'.repeat(12000),
    '[a'.repeat(12000) + ']('.repeat(12000),
    '[a]('.repeat(12000) + ')'.repeat(12000),
    '*'.repeat(25000) + 'a' + '*'.repeat(24000),
    '[' .repeat(25000) + ']'.repeat(24000),
    '[a](' + 'b'.repeat(1900) + ')',
    ('[a](/%2F'.repeat(240) + ')').repeat(10), // บล็อกละ ~1,920 ตัวอักษรที่ทุก ] เจอ ) ตัวเดียวกัน (เคส B2 ของ tester)
    ('[a](' + 'b'.repeat(900) + '\n').repeat(50),
    ('[x](https://a.com/' + 'b'.repeat(1000) + ' ').repeat(40),
    '`'.repeat(25000) + 'a' + '`'.repeat(24999),
    Array.from({ length: 2000 }, (_, k) => '`'.repeat(1 + (k % 9)) + 'a').join(' '),
    ('* ' + '*a '.repeat(10) + '\n').repeat(1000),
    ('- ' + '[a](https://a.com) **b** _c_ `d`\n').repeat(1400),
    '>'.repeat(50000), '> a\n'.repeat(12000), '#'.repeat(50000), '# a\n'.repeat(12000), '-'.repeat(50000), '- a\n'.repeat(12000),
    '1.'.repeat(25000), '1. a\n'.repeat(10000), ' '.repeat(50000), '\n'.repeat(50000), 'ก'.repeat(50000), '\u200b'.repeat(50000), '\ud83d'.repeat(50000),
    '😀'.repeat(25000), '*😀'.repeat(15000), '[😀](https://a.com)'.repeat(2500),
  ]
  for (const [k, mix] of mixes.entries()) {
    const ms = timed(`mix#${k}`, mix.slice(0, MAX_LENGTH))
    worst = Math.max(worst, ms)
    if (ms > 30) slow.push(`mix#${k}=${ms.toFixed(1)}ms`)
  }
  console.log(`# ReDoS: เคสที่ช้าที่สุด ${worst.toFixed(1)} ms${slow.length ? ' / ช้ากว่า 30 ms: ' + slow.join(', ') : ''}`)
})

test('ความเร็วบทความขนาดจริง ~20 KB: เฉลี่ยไม่เกิน 5 ms (วัดบน Node ไม่ใช่ Workers)', () => {
  const unit = SEED_ARTICLES.map((a) => a.body_markdown).join('\n\n')
    + '\n\n## ลิงก์และตัวเน้น\n\nอ่านเพิ่มเติมที่ [แหล่งข้อมูลตัวอย่าง](https://example.com/a?b=1&c=2) และ **ข้อควรระวัง** *สำคัญ* `ตัวอย่าง`\n\n> คำเตือน: ข้อมูลทั่วไปเท่านั้น\n\n1. หนึ่ง\n2. สอง\n   - ย่อย\n\n---\n'
  let article = ''
  while (article.length < 20000) article += unit + '\n\n'
  article = article.slice(0, 20000)
  for (let k = 0; k < 50; k++) renderMarkdown(article) // วอร์มอัพ JIT
  const runs = 200
  const t0 = performance.now()
  for (let k = 0; k < runs; k++) renderMarkdown(article)
  const avg = (performance.now() - t0) / runs
  console.log(`# เวลาแปลงบทความ ${article.length} ตัวอักษร (UTF-16): เฉลี่ย ${avg.toFixed(3)} ms ต่อครั้ง (Node ${process.version}, ${runs} รอบหลังวอร์มอัพ)`)
  assert.ok(avg <= 5, `ช้าเกินไป ${avg.toFixed(2)} ms`)
  assert.ok(renderMarkdown(article).html.includes('<h2>'))
})

// ---------------------------------------------------------------------------------------------
// บทความตัวอย่างจาก seed
// ---------------------------------------------------------------------------------------------
test('บทความตัวอย่างทั้ง 4 ชิ้นแปลงแล้วเป็นหัวข้อ/รายการ ไม่ใช่ข้อความดิบ', () => {
  assert.equal(SEED_ARTICLES.length, 4)
  for (const a of SEED_ARTICLES) {
    const r = md(a.body_markdown)
    assert.equal(r.error, undefined, a.slug)
    assert.ok(/<h2>[^<]+<\/h2>/.test(r.html), `${a.slug} ไม่มี h2`)
    assert.ok(r.html.includes('<p>'), `${a.slug} ไม่มี p`)
    assert.ok(!r.html.includes('##'), `${a.slug} มี ## หลงเหลือ`)
    assert.ok(!/(^|>)\s*- /.test(r.html), `${a.slug} มี "- " ดิบหลงเหลือ`)
    // จำนวนหัวข้อ/รายการตรงกับต้นฉบับ
    const mdHeads = (a.body_markdown.match(/^## /gm) || []).length
    const mdItems = (a.body_markdown.match(/^- /gm) || []).length
    assert.equal((r.html.match(/<h2>/g) || []).length, mdHeads, a.slug)
    assert.equal((r.html.match(/<li>/g) || []).length, mdItems, a.slug)
    if (mdItems > 0) assert.ok(r.html.includes('<ul>'), `${a.slug} ไม่มี ul`)
  }
})

// ---------------------------------------------------------------------------------------------
// excerptText
// ---------------------------------------------------------------------------------------------
test('excerptText: ข้อความล้วน ไม่มีสัญลักษณ์ Markdown/แท็ก และตัดตามความยาว', () => {
  assert.equal(excerptText('## หัวข้อ\n\nข้อความ **หนา** และ [ลิงก์](https://a.com) `โค้ด`\n\n- ข้อหนึ่ง\n- ข้อสอง', 200), 'หัวข้อ ข้อความ หนา และ ลิงก์ โค้ด ข้อหนึ่ง ข้อสอง')
  assert.equal(excerptText('', 50), '')
  assert.equal(excerptText(undefined, 50), '')
  assert.equal(excerptText('ก'.repeat(100), 10), 'ก'.repeat(9) + '…')
  assert.equal(Array.from(excerptText('ก'.repeat(100), 10)).length, 10)
  assert.equal(excerptText('สั้น', 10), 'สั้น')
  assert.equal(excerptText('😀'.repeat(50), 5), '😀😀😀😀…') // ไม่ตัดกลาง surrogate
  assert.equal(excerptText('คำ คำ คำ คำ คำ คำ คำ คำ', 12), 'คำ คำ คำ คำ…')
  assert.ok(!/[*#`\[\]>]/.test(excerptText('## a\n\n> **b** [c](https://x.com)\n\n- `d`', 100)))
  assert.ok(!excerptText('ก'.repeat(MAX_LENGTH * 2), 160).includes('undefined'))
  assert.ok(Array.from(excerptText('ก'.repeat(MAX_LENGTH * 2), 160)).length <= 160)
  // รายการซ้อนลึกเกินจนแปลงไม่ได้ ยังคืนข้อความ (สำรองเป็นข้อความดิบ) ไม่ throw
  assert.ok(excerptText('- a\n  - b\n    - c\n      - d', 100).length > 0)
})

test('excerptText คืนข้อความล้วน (ถอด entity แล้ว) — ผู้เรียกต้อง escape เองเมื่อลงหน้าเว็บ', () => {
  assert.equal(excerptText('a < b & c "d"', 100), 'a < b & c "d"')
  assert.equal(excerptText('<script>alert(1)</script>', 100), '<script>alert(1)</script>') // เป็นข้อความ ไม่ใช่แท็ก
})

// ---------------------------------------------------------------------------------------------
// jsonForScript
// ---------------------------------------------------------------------------------------------
test('jsonForScript: ชื่อบทความมี </script> ไม่หลุดแท็ก และ JSON.parse ได้ค่าเดิม', () => {
  const evil = '</script><script>alert(1)</script><!-- <script> & \u2028 \u2029 "q" \' \\ ก'
  const data = { '@context': 'https://schema.org', '@type': 'Article', headline: evil, nested: [evil, { a: evil }], [evil]: 1 }
  const out = jsonForScript(data)
  assert.ok(!out.includes('<'), out)
  assert.ok(!out.includes('>'), out)
  assert.ok(!out.includes('&'), out)
  assert.ok(!/[\u2028\u2029]/.test(out))
  assert.ok(!/<\/script/i.test(out))
  assert.deepEqual(JSON.parse(out), data)
  // ฝังจริงในหน้า: ต้องมี </script> ปิดแค่ตัวเดียวและมี <script> เปิดตัวเดียว
  const page = `<!doctype html><script type="application/ld+json">${out}</script><p>x</p>`
  assert.equal(page.match(/<\/script/gi).length, 1)
  assert.equal(page.match(/<script/gi).length, 1)
})

test('jsonForScript: ค่าพิเศษ', () => {
  assert.equal(jsonForScript(undefined), 'null')
  assert.equal(jsonForScript(() => 1), 'null')
  assert.equal(jsonForScript(null), 'null')
  assert.equal(jsonForScript('<'), '"\\u003c"')
  assert.equal(jsonForScript({ a: 1, b: [true, 'x'] }), '{"a":1,"b":[true,"x"]}')
  assert.equal(jsonForScript('ภาษาไทย'), '"ภาษาไทย"')
  assert.equal(JSON.parse(jsonForScript('\ud83d')), '\ud83d')
})

// ---------------------------------------------------------------------------------------------
// checkUrl
// ---------------------------------------------------------------------------------------------
test('checkUrl: ผ่านเฉพาะ http/https/mailto/path ภายใน', () => {
  assert.deepEqual(checkUrl('https://a.com/x?y=1'), { url: 'https://a.com/x?y=1', external: true })
  assert.deepEqual(checkUrl('  http://a.com  '), { url: 'http://a.com', external: true })
  assert.deepEqual(checkUrl('mailto:a@b.com'), { url: 'mailto:a@b.com', external: true })
  assert.deepEqual(checkUrl('/a/b'), { url: '/a/b', external: false })
  assert.equal(checkUrl('https://a.com/' + 'x'.repeat(3000)), null)
  assert.equal(checkUrl(null), null)
  assert.equal(checkUrl(123), null)
})
