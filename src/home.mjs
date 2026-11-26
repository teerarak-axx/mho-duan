import { html, raw } from './html.mjs'
import { HERO_1_SVG } from './generated.mjs'
import { CATEGORIES } from './categories.mjs'
import { REVIEW_BADGE, articleCard, ctaBand, decor, faqList, range, stagger, stepsList } from './components.mjs'

// หน้าแรก ตามแผนข้อ 3: Hero → จุดเด่น 3 → ฟีเจอร์ 6 → ขั้นตอน 5 → รีวิวตัวอย่าง (carousel) → คำถามที่พบบ่อย 4 → บทความล่าสุด 3 (ซ่อนถ้าไม่มีบทความเผยแพร่) → ติดต่อ → CTA
// ข้อความทุกตัวมาจาก settings (s) ผ่าน html`` ที่ escape ให้ ยกเว้น HERO_1_SVG ซึ่งเป็นไฟล์ของเราเอง (ตรวจตอน build — ห้ามฝังสตริงจากผู้ใช้)

// ไอคอน 6 ชิ้นของ design/ จับคู่กับฟีเจอร์ 6 ข้อใน settings (home.features.N.*)
const FEATURE_ICONS = ['icon-1-schedule', 'icon-4-channel', 'icon-2-chat', 'icon-5-records', 'icon-6-coverage', 'icon-3-search']
const HIGHLIGHT_LINKS = ['/services', '/services', '/articles']
const STEP_COUNT = 5
const REVIEW_COUNT = 4
const FAQ_COUNT = 4

// อีเมลตัวอย่างทำเป็น mailto: ได้ก็ต่อเมื่อรูปแบบถูกต้องจริง (เบอร์/LINE ตัวอย่างไม่ทำเป็นลิงก์ เพราะไม่ใช่ของจริง)
// ตรวจแบบเข้ม: ส่วนหน้า @ ใช้ได้เฉพาะ a-z 0-9 . _ + - ; โดเมนต้องมีจุดและเป็น a-z 0-9 - (กัน backtick/วงเล็บ/อักขระแปลกที่ไปอยู่ใน mailto:)
const EMAIL_RE = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/
const emailItem = (email) => (EMAIL_RE.test(email)
  ? html`<li>อีเมล: <a href="mailto:${email}">${email}</a></li>`
  : html`<li>อีเมล: ${email}</li>`)

/** articles = ผลของ listPublishedArticles (บทความล่าสุดที่เผยแพร่แล้ว สูงสุด 3) — ว่าง/ไม่ส่ง = ไม่แสดงส่วนบทความ */
export function homeBody(s, articles = []) {
  return html`
<section class="hero" aria-labelledby="hero-title">
<div class="container hero-grid">
<div class="hero-text">
<h1 id="hero-title" class="hero-title enter-soft">${s['home.hero.title']} <span class="mark">${s['home.hero.title_mark']}</span></h1>
<p class="hero-sub enter-soft d1">${s['home.hero.subtitle']}</p>
<div class="btn-group enter d2">
<a class="btn btn-primary" href="#contact">${s['home.hero.cta']}</a>
<a class="btn btn-secondary" href="/services">${s['home.hero.cta_secondary']}</a>
</div>
</div>
<div class="hero-art-wrap enter d1">${raw(HERO_1_SVG)}</div>
</div>
</section>

<section class="section has-deco" aria-labelledby="highlights-title">
${decor('b')}
<div class="container">
<div class="section-head"><h2 id="highlights-title" class="reveal">${s['home.highlights.title']}</h2></div>
<div class="card-grid">
${range(3).map((n) => html`<article class="card card-lift reveal ${stagger(n - 1)}">
<h3>${s[`home.highlights.${n}.title`]}</h3>
<p>${s[`home.highlights.${n}.text`]}</p>
<a class="card-link" href="${HIGHLIGHT_LINKS[n - 1]}">${s[`home.highlights.${n}.link`]}</a>
</article>`)}
</div>
</div>
</section>

<section class="section section-mint has-deco" aria-labelledby="features-title">
${decor('c')}
<div class="container">
<div class="section-head">
<h2 id="features-title" class="reveal">${s['home.features.title']}</h2>
<nav class="reveal d1" aria-label="หมวดบทความ"><ul class="chip-list" role="list">${CATEGORIES.map((c) => html`<li><a class="chip chip-outline" href="/articles?cat=${c.key}">${c.label}</a></li>`)}</ul></nav>
</div>
<div class="card-grid card-grid-wide">
${range(6).map((n) => html`<article class="card card-lift feature reveal ${stagger(n - 1)}">
<img class="card-icon" src="/icons/${FEATURE_ICONS[n - 1]}.svg" width="160" height="160" alt="" loading="lazy" decoding="async">
<div>
<h3>${s[`home.features.${n}.title`]}</h3>
<p>${s[`home.features.${n}.text`]}</p>
</div>
</article>`)}
</div>
</div>
</section>

<section class="section" aria-labelledby="steps-title">
<div class="container">
<div class="section-head">
<h2 id="steps-title" class="reveal">${s['home.steps.title']}</h2>
<p class="lead reveal d1">${s['home.steps.lead']}</p>
</div>
${stepsList(s, 'home.steps', STEP_COUNT)}
</div>
</section>

<section class="section section-mint has-deco" aria-labelledby="reviews-title">
${decor('a', { parallax: 'fast' })}
<div class="container">
<div class="section-head">
<h2 id="reviews-title" class="reveal">${s['home.reviews.title']}</h2>
<p class="lead reveal d1">${s['home.reviews.lead']}</p>
</div>
<div class="carousel reveal d2" data-carousel data-dot-label="ไปยังรีวิวที่" data-pause-label="หยุดเลื่อนอัตโนมัติ" data-play-label="เลื่อนอัตโนมัติ">
<ul class="carousel-track" role="list" tabindex="0" aria-label="รีวิวตัวอย่าง เลื่อนซ้ายขวาเพื่อดูใบอื่น">
${range(REVIEW_COUNT).map((n) => html`<li class="slide">
<figure class="card review">
<span class="chip chip-amber">${REVIEW_BADGE}</span>
<blockquote><p>${s[`home.reviews.${n}.text`]}</p></blockquote>
<figcaption>${s[`home.reviews.${n}.name`]}</figcaption>
</figure>
</li>`)}
</ul>
<div class="carousel-ui" role="group" aria-label="ปุ่มควบคุมรีวิว">
<button type="button" class="car-btn car-prev" data-car-prev aria-label="รีวิวก่อนหน้า"></button>
<div class="car-dots" data-car-dots></div>
<button type="button" class="car-btn car-next" data-car-next aria-label="รีวิวถัดไป"></button>
<button type="button" class="btn btn-secondary btn-sm car-toggle" data-car-toggle>หยุดเลื่อนอัตโนมัติ</button>
</div>
</div>
</div>
</section>

<section class="section" aria-labelledby="faq-title">
<div class="container">
<div class="section-head"><h2 id="faq-title" class="reveal">${s['home.faq.title']}</h2></div>
${faqList(s, 'home.faq', FAQ_COUNT)}
</div>
</section>

${articles.length ? html`<section class="section section-mint has-deco" aria-labelledby="articles-title">
${decor('b')}
<div class="container">
<div class="section-head"><h2 id="articles-title" class="reveal">${s['home.articles.title']}</h2></div>
<div class="card-grid article-grid">
${articles.map((a, i) => articleCard(a, { level: 3, index: i }))}
</div>
<p class="section-cta reveal"><a class="btn btn-primary" href="/articles">${s['home.articles.cta']}</a></p>
</div>
</section>` : ''}

<section id="contact" class="section" aria-labelledby="contact-title">
<div class="container">
<div class="card card-dark on-dark contact-band reveal">
<div>
<h2 id="contact-title">${s['home.contact.title']}</h2>
<p>${s['home.contact.text']}</p>
</div>
<ul class="contact-list">
<li>LINE: ${s['contact.line']}</li>
<li>โทร: ${s['contact.phone']}</li>
${emailItem(s['contact.email'])}
</ul>
</div>
</div>
</section>

${ctaBand({ id: 'cta-title', title: s['home.cta.title'], text: s['home.cta.text'], href: '/services', label: s['home.cta.button'] })}`
}
