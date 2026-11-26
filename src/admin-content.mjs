// หลังบ้าน: แก้ข้อความหน้าเว็บ (ขั้น 7) — หน้าแรก / เกี่ยวกับเรา / บริการ / ติดต่อ / SEO / แบนเนอร์ / ท้ายเว็บ
// แบ่งเป็น "ส่วน" ย่อย (ฟอร์มสั้น ๆ อ่านง่ายบนมือถือ) — คีย์ทั้งหมดมาจาก DEFAULT_SETTINGS (whitelist) ผ่าน src/settings-meta.mjs
// กติกา: ค่าว่าง = กลับไปใช้ค่าเริ่มต้นในโค้ด (ลบแถวใน settings), ค่าที่เท่าค่าเริ่มต้นไม่เก็บ, ฟิลด์ที่ไม่อยู่ในส่วนนี้ถูกเมิน, ทุกช่องตรวจความยาว/ชนิดที่ฝั่งเซิร์ฟเวอร์
// ป้าย "รีวิวตัวอย่าง (สมมติ)" ล็อกในโค้ดหน้าเว็บ (REVIEW_BADGE) — ไม่อยู่ใน settings จึงแก้จากที่นี่ไม่ได้
import { html } from './html.mjs'
import { redirect } from './headers.mjs'
import { route } from './admin.mjs'
import { adminIcon, adminShell, backBar, csrfField, errorBox, flashFromRequest, textField } from './admin-ui.mjs'
import { getSettings, writeSettings } from './db.mjs'
import { countAdminArticles } from './articles.mjs'
import { imageStats } from './images.mjs'
import { DEFAULT_LANG, DEFAULT_SETTINGS } from './seed.mjs'
import { GROUPS, SECTIONS, helpOf, labelOf, ruleFor, sectionBySlug, validateSetting } from './settings-meta.mjs'

const SECTION_MAX_BYTES = 200 * 1024
const PUBLIC_PATH = { home: '/', about: '/about', services: '/services' }

// แดชบอร์ด: การ์ดใหญ่ต่อเครื่องมือ (ไอคอน ชื่อ คำอธิบายบรรทัดเดียว ตัวเลขย่อ ปุ่มหลัก 1 ปุ่ม) — ตัวเลขดึงจาก D1 แบบเบา (3 คิวรี COUNT ขนานกัน)
const dashCard = ({ icon, title, desc, num, label, href, cta }) => html`<li class="card dash-card">
<span class="dash-icon">${adminIcon(icon)}</span>
<h2 class="dash-title">${title}</h2>
<p class="dash-desc">${desc}</p>
<p class="dash-num"><strong>${num}</strong> ${label}</p>
<a class="btn btn-primary" href="${href}">${cta}</a>
</li>`

route('GET', '/admin', async (ctx) => {
  const [articles, images, edited] = await Promise.all([
    countAdminArticles(ctx.db),
    imageStats(ctx.db),
    ctx.db.prepare('SELECT key, value FROM settings WHERE lang = ?').bind(DEFAULT_LANG).all(),
  ])
  // นับเฉพาะช่องที่ค่าต่างจากค่าเริ่มต้นในโค้ดจริง (แถวที่ค่าเท่าค่าเริ่มต้นไม่นับ; ฐานข้อมูล seed แล้วจึงไม่ขึ้นเลขหลอก)
  const editedCount = (edited?.results ?? []).filter((r) => Object.hasOwn(DEFAULT_SETTINGS, r.key) && r.value !== DEFAULT_SETTINGS[r.key]).length
  return adminShell(ctx, {
    title: 'หลังบ้าน',
    current: 'dashboard',
    body: html`<p class="chip chip-amber">หลังบ้าน · เว็บตัวอย่าง</p>
<h1 id="admin-title">เข้าสู่ระบบแล้ว</h1>
<p class="lead">เลือกสิ่งที่ต้องการจัดการ</p>
<ul class="dash-grid" role="list">
${dashCard({ icon: 'content', title: 'ข้อความหน้าเว็บ', desc: 'หน้าแรก เกี่ยวกับเรา บริการ ติดต่อ SEO แบนเนอร์ ท้ายเว็บ', num: editedCount, label: 'ข้อความที่แก้ไขแล้ว', href: '/admin/content', cta: 'แก้ข้อความ' })}
${dashCard({ icon: 'articles', title: 'บทความ', desc: 'เขียน แก้ไข เผยแพร่ ซ่อน และลบบทความ', num: articles.published, label: `เผยแพร่แล้ว · ฉบับร่าง ${articles.drafts}`, href: '/admin/articles', cta: 'จัดการบทความ' })}
${dashCard({ icon: 'images', title: 'รูปภาพ', desc: 'อัปโหลดและลบรูปปกบทความ', num: images.count, label: 'รูปที่อัปโหลดไว้', href: '/admin/images', cta: 'จัดการรูป' })}
${ctx.env.DEMO_MODE === '1' ? dashCard({ icon: 'demo', title: 'รีเซ็ตเดโม', desc: 'กลับไปใช้ข้อมูลตัวอย่างตั้งต้น', num: 'เดโม', label: 'ใช้ได้เฉพาะโหมดเดโม', href: '/admin/demo', cta: 'ไปหน้ารีเซ็ต' }) : ''}
</ul>`,
  })
})

route('GET', '/admin/content', (ctx) => adminShell(ctx, {
  title: 'ข้อความหน้าเว็บ',
  current: 'content',
  flash: flashFromRequest(ctx.request),
  body: html`${backBar('/admin', 'กลับไปภาพรวม')}
<h1 id="admin-title">ข้อความหน้าเว็บ</h1>
<p class="lead">เลือกส่วนที่ต้องการแก้ไข · เว้นช่องว่างไว้ = ใช้ข้อความเริ่มต้น</p>
${GROUPS.map((g) => html`<section class="admin-group" aria-labelledby="g-${g.id}">
<div class="group-head"><h2 id="g-${g.id}">${g.label}</h2><p class="muted">${SECTIONS.filter((s) => s.group === g.id).length} ส่วน</p></div>
<ul class="card-grid content-list">
${SECTIONS.filter((s) => s.group === g.id).map((s) => html`<li class="card admin-tile"><h3 class="admin-tile-title">${s.title}</h3><p class="muted">${s.keys.length} ช่อง</p><a class="btn btn-primary btn-sm content-link" href="/admin/content/${s.slug}">แก้ไขส่วนนี้ <span aria-hidden="true">→</span></a></li>`)}
</ul>
</section>`)}`,
}))

function sectionForm(ctx, section, { values, errors = {}, status = 200 }) {
  const publicPath = PUBLIC_PATH[section.group]
  const errorList = Object.keys(errors).map((k) => `${labelOf(k)}: ${errors[k]}`)
  return adminShell(ctx, {
    title: section.title,
    current: 'content',
    status,
    flash: status === 200 ? flashFromRequest(ctx.request) : null,
    body: html`${backBar('/admin/content', 'กลับไปรายการข้อความ')}
<p class="crumbs"><a href="/admin/content">ข้อความหน้าเว็บ</a> › ${GROUPS.find((g) => g.id === section.group).label}</p>
<h1 id="admin-title">${section.title}</h1>
${publicPath ? html`<p><a class="btn btn-secondary btn-sm" href="${publicPath}" target="_blank" rel="noopener">เปิดดูหน้าเว็บ (แท็บใหม่)</a></p>` : ''}
${errorList.length ? errorBox('บันทึกไม่สำเร็จ — กรุณาแก้ช่องที่มีปัญหา', errorList) : ''}
<form class="card admin-card" method="post" action="/admin/content/${section.slug}">
${csrfField(ctx)}
<h2 class="admin-block-title">ข้อความในส่วนนี้</h2>
<p class="muted admin-block-desc">แก้แล้วกด "บันทึก" หน้าเว็บเปลี่ยนทันที · เว้นช่องว่าง = ใช้ข้อความเริ่มต้น</p>
${section.keys.map((key, i) => {
    const { max, multiline } = ruleFor(key)
    return textField({ id: `f${i}`, name: `s.${key}`, label: labelOf(key), value: values[key], max, multiline, rows: 3, error: errors[key] ?? null, help: helpOf(key) })
  })}
<div class="btn-group"><button class="btn btn-primary" type="submit">บันทึก</button><a class="btn btn-secondary admin-back-btn" href="/admin/content"><span aria-hidden="true">←</span> กลับไปรายการข้อความ</a></div>
</form>
<form class="card card-mint admin-card" method="post" action="/admin/content/${section.slug}/reset">
${csrfField(ctx)}
<h2>คืนค่าเริ่มต้น</h2>
<p>ล้างข้อความที่แก้ไว้ในส่วนนี้ทั้งหมดและกลับไปใช้ข้อความเริ่มต้น (ย้อนกลับไม่ได้)</p>
<button class="btn btn-secondary" type="submit">คืนค่าเริ่มต้นของส่วนนี้</button>
</form>`,
  })
}

route('GET', '/admin/content/:section', async (ctx) => {
  const section = sectionBySlug(ctx.params.section)
  if (!section) return null
  return sectionForm(ctx, section, { values: await getSettings(ctx.db, DEFAULT_LANG) })
})

route('POST', '/admin/content/:section', async (ctx) => {
  const section = sectionBySlug(ctx.params.section)
  if (!section) return null
  const current = await getSettings(ctx.db, DEFAULT_LANG)
  const values = {}
  const errors = {}
  const upserts = []
  const deletes = []
  for (const key of section.keys) { // เฉพาะคีย์ของส่วนนี้ — ฟิลด์อื่นที่ส่งมาถูกเมิน
    const raw = ctx.form.get(`s.${key}`)
    if (raw === null) { values[key] = current[key]; continue }
    const r = validateSetting(key, raw)
    if (r.error) { errors[key] = r.error; values[key] = raw; continue }
    values[key] = r.value
    if (r.value === current[key]) continue
    if (r.value === DEFAULT_SETTINGS[key]) deletes.push(key)
    else upserts.push([key, r.value])
  }
  if (Object.keys(errors).length) return sectionForm(ctx, section, { values, errors, status: 422 })
  await writeSettings(ctx.db, DEFAULT_LANG, upserts, deletes)
  return redirect(ctx.env, `/admin/content/${section.slug}?ok=saved`, 303)
}, { maxBytes: SECTION_MAX_BYTES })

route('POST', '/admin/content/:section/reset', async (ctx) => {
  const section = sectionBySlug(ctx.params.section)
  if (!section) return null
  await writeSettings(ctx.db, DEFAULT_LANG, [], section.keys)
  return redirect(ctx.env, `/admin/content/${section.slug}?ok=reset`, 303)
})
