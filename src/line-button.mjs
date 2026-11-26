// ปุ่มแชท LINE ลอยบนหน้าสาธารณะ (ขั้น 9+) — ไอคอนฟองแชตวาดเองใน CSS (ไม่ใช้โลโก้/สีของ LINE ทางการ: ใช้ทีลของเว็บ), ลิงก์ที่ปุ่มใช้แอดมินแก้ได้ (contact.line.url)
// ความปลอดภัย: ลิงก์ผ่าน allowlist เข้มทั้งตอนบันทึก (validateLineUrl ใน settings-meta) และตอนเรนเดอร์ (safeLineUrl) — ไม่ผ่าน = ไม่แสดงปุ่ม (fail-safe ไม่ใช่แสดงลิงก์แปลก)
import { html } from './html.mjs'

// https เท่านั้น; โฮสต์ต้องตรงชื่อเป๊ะ (ถัดจากโฮสต์ต้องเป็น / ? # หรือจบ — กัน line.me@evil, line.me:8080, line.me.evil.com, line.me\evil);
// ส่วนที่เหลือเป็น ASCII ที่ปลอดภัยเท่านั้น (ไม่มีช่องว่าง/ตัวควบคุม/เครื่องหมายคำพูด/< > \ ` ^ { | } และไม่มีตัวอักษรนอก ASCII)
export const LINE_URL_RE = /^https:\/\/(?:line\.me|lin\.ee|page\.line\.me)(?:[/?#][A-Za-z0-9\-._~:/?#@!$&()*+,;=%]*)?$/
export const LINE_URL_MAX = 300
export const LINE_DEFAULT_URL = 'https://line.me/R/' // หน้าเปิดแอป LINE ทั่วไป — ไม่ชี้ไปบัญชีของใคร (เดโม); ลูกค้าจริงต้องเปลี่ยนเป็นลิงก์ LINE Official Account ของตัวเอง

/** ทำ scheme + โฮสต์เป็นตัวพิมพ์เล็ก (HTTPS://LINE.ME/x -> https://line.me/x) — path/query คงเดิม; ใช้ทั้งตอนบันทึกและตอนเรนเดอร์ */
export function normalizeLineUrl(value) {
  if (typeof value !== 'string') return value
  return value.replace(/^([A-Za-z][A-Za-z0-9+.-]*:\/\/)([^/?#]*)/, (_, scheme, host) => scheme.toLowerCase() + host.toLowerCase())
}

/** คืนลิงก์ (ที่ทำเป็นตัวพิมพ์เล็กส่วน scheme/โฮสต์แล้ว) ที่ผ่านการตรวจ หรือ null */
export function safeLineUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > LINE_URL_MAX) return null
  const v = normalizeLineUrl(value)
  return LINE_URL_RE.test(v) ? v : null
}

export const lineEnabled = (value) => String(value ?? '').trim().toLowerCase() === 'on'

/** ปุ่มลอย (หรือ '' ถ้าปิด/ลิงก์ไม่ผ่านการตรวจ) — s = settings ทั้งหมด */
export function lineButton(s) {
  const url = lineEnabled(s['contact.line.enabled']) ? safeLineUrl(s['contact.line.url']) : null
  if (!url) return ''
  return html`<a class="line-fab" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="แชท LINE กับเรา (เปิดในแท็บใหม่)"><span class="line-fab-icon" aria-hidden="true"></span><span class="line-fab-text">แชท LINE</span></a>`
}
