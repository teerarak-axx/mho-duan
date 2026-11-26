import { html } from './html.mjs'
import { ctaBand, decor, faqList, notice, pageHead, range, stagger, stepsList } from './components.mjs'

// หน้าบริการ (/services): ภาพรวม → การ์ดบริการ 6 (ไอคอน) → ช่องทางปรึกษา 3 → ขั้นตอน (ย่อ) → ราคา (ไม่ใส่ตัวเลข) → FAQ 5 → ขอบเขต + CTA
// ทั้งหมดเป็นคำอธิบายทั่วไปของ "รูปแบบบริการ" ในเว็บตัวอย่าง ไม่อ้างความสามารถรักษา ไม่มีแพทย์/สาขา/ตัวเลข

// ไอคอนเฉพาะของการ์ดบริการ 6 ใบ (design/icons/) ตามลำดับ services.1–6 — ตกแต่งอย่างเดียว alt ว่าง (หัวข้อการ์ดบอกความหมายอยู่แล้ว)
const SERVICE_ICONS = ['icon-svc-1-general', 'icon-svc-2-mind', 'icon-svc-3-family', 'icon-svc-4-lifestyle', 'icon-svc-5-followup', 'icon-svc-6-lab']

export function servicesBody(s) {
  return html`
${pageHead({ id: 'services-title', title: s['services.hero.title'], subtitle: s['services.intro'] })}

<!-- ส่วนแรกใต้หัวหน้าเพจ: ไม่ใช้ reveal กับข้อความ เพื่อไม่ให้ LCP ถูกหน่วงด้วยแอนิเมชัน -->
<section class="section" aria-labelledby="overview-title">
<div class="container">
<div class="section-head">
<h2 id="overview-title">${s['services.overview.title']}</h2>
<p class="lead">${s['services.overview.text']}</p>
</div>
</div>
</section>

<section class="section section-tight has-deco" aria-labelledby="list-title">
${decor('b')}
<div class="container">
<div class="section-head"><h2 id="list-title" class="reveal">${s['services.list.title']}</h2></div>
<div class="card-grid card-grid-wide">
${range(6).map((n) => html`<article class="card card-lift service reveal ${stagger(n - 1)}">
<img class="card-icon" src="/icons/${SERVICE_ICONS[n - 1]}.svg" width="160" height="160" alt="" loading="lazy" decoding="async">
<h3>${s[`services.${n}.title`]}</h3>
<p>${s[`services.${n}.text`]}</p>
<p class="service-for">${s[`services.${n}.for`]}</p>
</article>`)}
</div>
</div>
</section>

<section class="section section-mint has-deco" aria-labelledby="channels-title">
${decor('c')}
<div class="container">
<div class="section-head"><h2 id="channels-title" class="reveal">${s['services.channels.title']}</h2></div>
<div class="card-grid">
${range(3).map((n) => html`<article class="card card-lift reveal ${stagger(n - 1)}">
<h3>${s[`services.channels.${n}.title`]}</h3>
<p>${s[`services.channels.${n}.text`]}</p>
<p class="service-for">${s[`services.channels.${n}.for`]}</p>
</article>`)}
</div>
</div>
</section>

<section class="section" aria-labelledby="svc-steps-title">
<div class="container">
<div class="section-head"><h2 id="svc-steps-title" class="reveal">${s['services.steps.title']}</h2></div>
${stepsList(s, 'services.steps', 4)}
</div>
</section>

<section class="section section-mint" aria-labelledby="price-title">
<div class="container">
<div class="card price-box reveal">
<h2 id="price-title">${s['services.price.title']}</h2>
<p>${s['services.price.text']}</p>
</div>
</div>
</section>

<section class="section" aria-labelledby="svc-faq-title">
<div class="container">
<div class="section-head"><h2 id="svc-faq-title" class="reveal">${s['services.faq.title']}</h2></div>
${faqList(s, 'services.faq', 5)}
</div>
</section>

<section class="section section-tight" aria-labelledby="svc-scope-title">
<div class="container">
${notice({ id: 'svc-scope-title', title: s['services.scope.title'], text: s['services.scope.text'] })}
</div>
</section>

${ctaBand({ id: 'svc-cta-title', title: s['services.cta.title'], text: s['services.cta.text'], href: '/#contact', label: s['services.cta.button'] })}`
}
