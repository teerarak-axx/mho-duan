// ตัวสร้าง HTML ที่ escape อัตโนมัติ (ปรับจากต้นแบบ web-simple1/src/html.mjs ให้เป็นโค้ดของโปรเจกต์นี้)
// ทุกค่าที่แทรกใน html`` จะถูก escape เว้นแต่ค่านั้นมาจาก html`` อื่นหรือ raw()

class Safe {
  constructor(value) { this.value = value }
  toString() { return this.value }
}

// raw() = ยืนยันว่าสตริงนี้ปลอดภัยแล้ว (ใช้กับ HTML ที่แปลงตอนบันทึกเท่านั้น ห้ามใช้กับข้อความจากผู้ใช้โดยตรง)
export const raw = (value) => new Safe(String(value))

export const isSafe = (value) => value instanceof Safe

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function render(value) {
  if (value instanceof Safe) return value.value
  if (Array.isArray(value)) return value.map(render).join('')
  if (value === null || value === undefined || value === false) return ''
  return escapeHtml(value)
}

export function html(strings, ...values) {
  return new Safe(strings.reduce((out, text, i) => out + text + (i < values.length ? render(values[i]) : ''), ''))
}
