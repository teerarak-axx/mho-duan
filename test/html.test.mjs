import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, raw, escapeHtml } from '../src/html.mjs'

test('escapeHtml แปลงอักขระพิเศษทั้ง 5 ตัว', () => {
  assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;')
  assert.equal(escapeHtml('"'), '&quot;')
  assert.equal(escapeHtml("'"), '&#39;')
  assert.equal(escapeHtml('a & b'), 'a &amp; b')
  assert.equal(escapeHtml('&lt;'), '&amp;lt;') // ไม่ escape ซ้ำแบบข้าม: & ถูกแปลงก่อนเสมอ
})

test('html`` escape ค่าที่แทรกโดยอัตโนมัติ', () => {
  const evil = '<script>alert(1)</script>" onmouseover=\'x\' &'
  const out = String(html`<p title="${evil}">${evil}</p>`)
  assert.ok(!out.includes('<script>'))
  assert.ok(!out.includes('" onmouseover'))
  assert.ok(out.includes('&lt;script&gt;'))
  assert.ok(out.includes('&quot;'))
  assert.ok(out.includes('&#39;'))
  assert.ok(out.includes('&amp;'))
})

test('html`` ซ้อนกันได้โดยไม่ escape ซ้ำ และรองรับอาร์เรย์', () => {
  const li = (x) => html`<li>${x}</li>`
  const out = String(html`<ul>${['a<b', 'c'].map(li)}</ul>`)
  assert.equal(out, '<ul><li>a&lt;b</li><li>c</li></ul>')
})

test('null / undefined / false ไม่แสดงอะไร แต่ 0 แสดง', () => {
  assert.equal(String(html`[${null}${undefined}${false}${0}]`), '[0]')
})

test('raw() ผ่านโดยไม่ escape (ใช้กับ HTML ที่เชื่อถือได้เท่านั้น)', () => {
  assert.equal(String(html`${raw('<b>x</b>')}`), '<b>x</b>')
  // สตริงธรรมดาที่หน้าตาเหมือน HTML ยังถูก escape
  assert.equal(String(html`${'<b>x</b>'}`), '&lt;b&gt;x&lt;/b&gt;')
})
