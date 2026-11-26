import { html } from './html.mjs'
import { categoryLabel } from './categories.mjs'
import { IMAGE_ID_RE } from './images.mjs'
import { thaiDate, validIso } from './seo.mjs'

// ชิ้นส่วนหน้าเว็บที่ใช้ซ้ำหลายหน้า (หน้าแรก / เกี่ยวกับเรา / บริการ)
// กฎ CSP เดิม: ไม่มี style= / on*= / inline script — ตำแหน่งฟองกำหนดด้วยคลาส (deco-a…d) ใน public/css/site.css, ส่วนพารัลแลกซ์ตั้งค่าโดย app.js ผ่าน CSSOM
// ข้อความทุกตัวผ่าน html`` (escape อัตโนมัติ)

export const range = (n) => Array.from({ length: n }, (_, i) => i + 1)

// ป้ายรีวิวตัวอย่าง "ล็อกในโค้ด" แอดมินแก้/ลบไม่ได้ (CLAUDE.md: รีวิวต้องติดป้ายตัวอย่างเสมอ)
export const REVIEW_BADGE = 'รีวิวตัวอย่าง (สมมติ)'

// หน่วงตามคอลัมน์ในแถว (d1–d3): การ์ดในแถวเดียวกันเข้าทีละใบห่างกัน ~0.2 วินาที
export const stagger = (i) => `d${(i % 3) + 1}`

/**
 * ฟองลอย + ลวดลายจุดเป็นพื้นหลังตกแต่งของ "ส่วน" (ต้องวางเป็นลูกตรงของ <section class="has-deco">)
 * variant a–d = ตำแหน่งต่างกัน (คลาส), parallax = ระดับ data-parallax (app.js เลื่อนผ่าน CSSOM; ปิดบนจอ ≤ 48rem และ reduced-motion)
 * dark = ใช้บนพื้นเข้ม (วงแหวนจาง ไม่ถมสี เพื่อไม่ลดคอนทราสต์ของตัวอักษร)
 */
export const decor = (variant = 'a', { parallax = 'slow', dark = false } = {}) =>
  html`<span class="deco deco-${variant}${dark ? ' deco-dark' : ''}" data-parallax="${parallax}" aria-hidden="true"><span class="bub"></span><span class="bub"></span><span class="bub"></span><span class="bub"></span></span>`

/** คำถามที่พบบ่อยจาก settings (<prefix>.1.q/.a ...) เป็นรายการ [{q, a}] — ใช้เรนเดอร์และสร้าง JSON-LD จากข้อความชุดเดียวกัน (ต้องตรงกับที่ผู้ใช้เห็น) */
export const settingsFaq = (s, prefix, n) => range(n).map((i) => ({ q: s[`${prefix}.${i}.q`], a: s[`${prefix}.${i}.a`] }))

/** คำถามที่พบบ่อย: <details><summary> ไม่ใช้ JS — คำตอบอยู่ใน DOM เสมอ ค้นหา/อ่านได้แม้พับอยู่ */
export const faqItems = (items) => html`<div class="faq-list">
${items.map(({ q, a }) => html`<details class="faq-item reveal">
<summary>${q}</summary>
<div class="faq-a"><p>${a}</p></div>
</details>`)}
</div>`
export const faqList = (s, prefix, n) => faqItems(settingsFaq(s, prefix, n))

/**
 * การ์ดบทความ (รายการ /articles, หน้าแรก, บทความที่เกี่ยวข้อง): ลิงก์เดียวต่อการ์ด (ชื่อเรื่อง — ขยายคลุมทั้งการ์ดด้วย CSS ::after) ไม่ซ้ำลิงก์ภาพ/ปุ่ม; ข้อความ "อ่านต่อ" เป็นเนื้อหาตกแต่งจาก CSS (content ... / "")
 * a = แถวจาก listPublishedArticles (มี cover_width/height/alt จาก JOIN images) — รูปแสดงเมื่อมีจริงในฐานข้อมูล+id รูปแบบถูกต้อง ไม่งั้นแสดงพื้นตกแต่ง
 * level = ระดับหัวข้อของชื่อเรื่อง (รายการ = 2, ส่วนในหน้าแรก/เกี่ยวข้อง = 3)
 */
export const articleCard = (a, { level = 2, index = 0 } = {}) => {
  const H = `h${level}`
  const cat = categoryLabel(a.category)
  const hasImg = typeof a.cover_image_id === 'string' && IMAGE_ID_RE.test(a.cover_image_id) && a.cover_width > 0 && a.cover_height > 0
  const iso = validIso(a.published_at, new Date(8640000000000000 - 86400000))
  return html`<article class="card card-lift article-card reveal ${stagger(index)}">
<div class="ac-media${hasImg ? '' : ' ac-media-empty'}">${hasImg ? html`<img src="/img/${a.cover_image_id}" width="${a.cover_width}" height="${a.cover_height}" alt="${a.cover_alt ?? ''}" loading="lazy" decoding="async">` : ''}</div>
<div class="ac-body">
<p class="ac-meta">${cat ? html`<span class="chip">${cat}</span>` : ''}${iso ? html`<time datetime="${iso}">${thaiDate(iso)}</time>` : ''}</p>
<${H} class="ac-title"><a class="ac-link" href="/articles/${a.slug}">${a.title}</a></${H}>
<p class="ac-sum">${a.summary}</p>
</div>
</article>`
}

/**
 * ขั้นตอนใช้งาน (ol) + เส้นเชื่อมที่ "วาด" ตามการเลื่อน: app.js ตั้งตัวแปร --draw (0–1) ที่ <li> ผ่าน CSSOM
 * CSS ใช้ transform: scaleY/scaleX (ไม่ใช่ layout property) — ปิด JS/reduced-motion = เห็นเส้นเต็มและทุกขั้น
 * เลข 1–5 = ลำดับขั้น (aria-hidden เพราะ <ol> บอกลำดับให้โปรแกรมอ่านหน้าจออยู่แล้ว)
 */
export const stepsList = (s, prefix, n) => html`<div class="steps-wrap" data-steps>
<ol class="steps" role="list">
${range(n).map((i) => html`<li class="step reveal d${Math.min(i, 8)}">
<span class="step-num" aria-hidden="true">${i}</span>
<div class="step-body"><h3>${s[`${prefix}.${i}.title`]}</h3><p>${s[`${prefix}.${i}.text`]}</p></div>
</li>`)}
</ol>
</div>`

/** แถบเรียกร้องให้ปรึกษา (พื้นเข้ม) ก่อนท้ายเว็บ — id = ของหัวข้อ (ต้องไม่ซ้ำในหน้า) */
export const ctaBand = ({ id, title, text, href, label }) => html`<section class="section cta-section" aria-labelledby="${id}">
<div class="container">
<div class="card card-dark on-dark cta-band reveal">
${decor('d', { dark: true })}
<div class="cta-text"><h2 id="${id}">${title}</h2><p>${text}</p></div>
<a class="btn btn-amber" href="${href}">${label}</a>
</div>
</div>
</section>`

/** หัวหน้าเพจ (h1 + คำโปรย) ของหน้าใน — ใช้ enter-soft (เลื่อนเล็กน้อยโดยไม่ซ่อนข้อความ) เพื่อไม่หน่วง LCP */
export const pageHead = ({ id, title, subtitle }) => html`<section class="page-head has-deco" aria-labelledby="${id}">
${decor('a')}
<div class="container">
<h1 id="${id}" class="enter-soft">${title}</h1>
<p class="lead enter-soft d1">${subtitle}</p>
</div>
</section>`

/** กล่องข้อความสำคัญ (ขอบเขตบริการ/ข้อควรทราบ) */
export const notice = ({ id, title, text, level = 2 }) => {
  const H = `h${level}`
  return html`<div class="notice reveal" role="note" aria-labelledby="${id}"><${H} id="${id}">${title}</${H}><p>${text}</p></div>`
}
