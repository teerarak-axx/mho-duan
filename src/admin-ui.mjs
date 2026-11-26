// ชิ้นส่วนหน้าตาของหลังบ้านที่ใช้ร่วมกัน (ขั้น 7): กรอบหน้า + เมนู + ข้อความแจ้งผล + ตัวช่วยฟอร์ม
// กฎ: ข้อความ/ค่าที่มาจากผู้ใช้หรือฐานข้อมูลแทรกผ่าน html`` เท่านั้น (escape อัตโนมัติ) — ห้าม raw() กับค่าเหล่านั้น (มีเทสต์สแกนไฟล์ admin-*.mjs)
//  ไม่มี style= / <style / on*= (CSP ไม่ผ่อน) — จัดหน้าด้วยคลาสใน public/css/admin.css
import { html } from './html.mjs'
import { adminPage } from './admin.mjs'

const NAV = [
  { key: 'dashboard', href: '/admin', label: 'ภาพรวม' },
  { key: 'content', href: '/admin/content', label: 'ข้อความหน้าเว็บ' },
  { key: 'articles', href: '/admin/articles', label: 'บทความ' },
  { key: 'images', href: '/admin/images', label: 'รูปภาพ' },
]

// ข้อความแจ้งผลหลังบันทึก: รับเฉพาะคีย์ใน allowlist นี้จาก ?ok= (ไม่สะท้อนค่าที่ส่งมาเลย)
const FLASH = {
  saved: 'บันทึกเรียบร้อยแล้ว',
  created: 'สร้างบทความเรียบร้อยแล้ว',
  deleted: 'ลบเรียบร้อยแล้ว',
  reset: 'คืนค่าเริ่มต้นเรียบร้อยแล้ว',
  published: 'เผยแพร่บทความเรียบร้อยแล้ว',
  drafted: 'บันทึกเป็นฉบับร่างเรียบร้อยแล้ว',
  demo_reset: 'รีเซ็ตข้อมูลเดโมเรียบร้อยแล้ว',
}
export function flashFromRequest(request) {
  const key = new URL(request.url).searchParams.get('ok')
  return typeof key === 'string' && Object.hasOwn(FLASH, key) ? FLASH[key] : null // hasOwn: ?ok=__proto__ / constructor ไม่ใช่คีย์
}

export const csrfField = (ctx) => html`<input type="hidden" name="csrf" value="${ctx.session.csrf}">`

export const flashBox = (text) => (text ? html`<div class="notice notice-ok" role="status"><p>${text}</p></div>` : '')
export const errorBox = (title, items = []) => html`<div class="notice notice-error" role="alert" tabindex="-1" autofocus><h2>${title}</h2>${items.length ? html`<ul>${items.map((t) => html`<li>${t}</li>`)}</ul>` : ''}</div>`

// ไอคอนการ์ดหลังบ้าน: SVG วาดเอง (เส้นเดี่ยว ไม่มีไฟล์ภายนอก) — ข้อความคงที่ในโค้ด ไม่มีค่าจากผู้ใช้
const svg = (inner) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`
const ICONS = {
  content: svg(html`<path d="M5 4h10l4 4v12H5z"/><path d="M14 4v5h5"/><path d="M8 13h8M8 17h5"/>`),
  articles: svg(html`<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>`),
  images: svg(html`<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-5 4 4 3-3 4 4"/>`),
  demo: svg(html`<path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4v5h-5"/>`),
}
export const adminIcon = (name) => ICONS[name] ?? ''

/** ปุ่มย้อนกลับ (ลิงก์ GET ธรรมดา — ไม่ส่งฟอร์ม) เป้าสัมผัส ≥ 44px: วางด้านบนของหน้าและด้านล่างฟอร์มของหน้าลึก */
export const backBar = (href, label) => html`<p class="admin-back"><a class="btn btn-secondary admin-back-btn" href="${href}"><span aria-hidden="true">←</span> ${label}</a></p>`

/** การ์ดหัวข้อในฟอร์ม/หน้าลึก: หัวข้อ (h2) + คำอธิบายสั้น + เนื้อหา — id ใช้ผูก aria-labelledby (ต้องไม่ซ้ำในหน้า) */
export const sectionCard = ({ id, title, desc = null, body }) => html`<section class="card admin-card admin-block" aria-labelledby="${id}">
<h2 id="${id}" class="admin-block-title">${title}</h2>
${desc ? html`<p class="muted admin-block-desc">${desc}</p>` : ''}
${body}
</section>`

// กล่องบัญชีแอดมิน (ท้ายหน้า แยกจากเมนู): ปุ่มออกจากระบบเป็นปุ่มรอง (กรอบเทา ไม่ใช่สีหลัก) ไปหน้า "ยืนยันออกจากระบบ" ก่อนเสมอ — ไม่มีฟอร์ม POST ในหน้านี้ กดพลาดก็ยังไม่ออก
const accountBox = () => html`<aside class="admin-account" aria-labelledby="admin-account-title">
<p id="admin-account-title" class="admin-account-title">บัญชีแอดมิน</p>
<p class="muted admin-account-text">เสร็จงานแล้วค่อยออกจากระบบ — จะมีหน้ายืนยันก่อน ไม่ออกทันที</p>
<a class="btn btn-quiet btn-sm" href="/admin/logout/confirm">ออกจากระบบ…</a>
</aside>`

/**
 * กรอบหน้าหลังบ้านทุกหน้า: เมนูหลัก (aria-current) + เนื้อหา + กล่องบัญชีแอดมินท้ายหน้า (ลิงก์ไปหน้ายืนยันออกจากระบบ)
 * current: key ของเมนูที่กำลังอยู่ · demo: true เมื่อ DEMO_MODE (แสดงเมนูรีเซ็ต) · account: false = ไม่แสดงกล่องบัญชี (หน้ายืนยันออกจากระบบเอง)
 */
export function adminShell(ctx, { title, current = null, body, status = 200, headers, flash = null, account = true }) {
  const demo = ctx.env.DEMO_MODE === '1'
  const items = [...NAV, ...(demo ? [{ key: 'demo', href: '/admin/demo', label: 'รีเซ็ตเดโม' }] : [])]
  return adminPage(ctx.env, {
    title,
    status,
    headers,
    body: html`<section class="section admin-section" aria-labelledby="admin-title">
<div class="container admin-wide">
<nav class="admin-nav" aria-label="เมนูหลังบ้าน">
<ul class="admin-nav-list">
${items.map((n) => html`<li><a class="admin-nav-link" href="${n.href}"${n.key === current ? html` aria-current="page"` : ''}>${n.label}</a></li>`)}
</ul>
</nav>
${flashBox(flash)}
${body}
${account ? accountBox() : ''}
</div></section>`,
  })
}

// ฟิลด์ข้อความ: label + input/textarea + ตัวนับ (admin.js ใส่ตัวเลขสด; ไม่มี JS ก็เห็นเพดานจากข้อความช่วย) + ข้อความผิดพลาดของฟิลด์
export function textField({ id, name, label, value = '', max, multiline = false, rows = 4, error = null, help = null, required = false, placeholder = null }) {
  const describedBy = `${id}-help${error ? ` ${id}-err` : ''}`
  const control = multiline
    ? html`<textarea class="textarea" id="${id}" name="${name}" rows="${rows}" maxlength="${max}" data-maxlength="${max}" aria-describedby="${describedBy}"${error ? html` aria-invalid="true"` : ''}${required ? html` required` : ''}>${value}</textarea>`
    : html`<input class="input" id="${id}" name="${name}" type="text" value="${value}" maxlength="${max}" data-maxlength="${max}" aria-describedby="${describedBy}"${error ? html` aria-invalid="true"` : ''}${required ? html` required` : ''}${placeholder ? html` placeholder="${placeholder}"` : ''}>`
  return html`<div class="field">
<label for="${id}">${label}</label>
${control}
<p class="help" id="${id}-help">${help ? html`${help} · ` : ''}สูงสุด ${max} ตัวอักษร <span class="count" data-count-for="${id}"></span></p>
${error ? html`<p class="field-error" id="${id}-err">${error}</p>` : ''}
</div>`
}

export const formatDate = (iso) => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : '-')
export const formatBytes = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : n <= 0 ? '0 KB' : `${Math.max(1, Math.round(n / 1024))} KB`)
