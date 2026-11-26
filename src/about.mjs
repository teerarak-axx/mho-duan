import { html } from './html.mjs'
import { decor, faqList, pageHead, range, stagger } from './components.mjs'

// หน้าเกี่ยวกับเรา (/about): แนะนำ → ค่านิยม 3 → วิธีจัดเนื้อหา (+ทีมสมมติ) → FAQ 3 → CTA พร้อมภาพประกอบ
// กล่องขอบเขตบริการ/ข้อควรทราบ (ฉุกเฉิน 1669) อยู่ที่หน้า /services ที่เดียว — ไม่ซ้ำที่นี่
// เนื้อหาเป็นเรื่องสมมติทั้งหมด: ไม่อ้างปีก่อตั้ง/จำนวนผู้ใช้/รางวัล/ชื่อแพทย์จริง

export function aboutBody(s) {
  return html`
${pageHead({ id: 'about-title', title: s['about.hero.title'], subtitle: s['about.hero.subtitle'] })}

<section class="section" aria-labelledby="story-title">
<!-- ส่วนแรกใต้หัวหน้าเพจ: ไม่ใช้ reveal กับข้อความ เพื่อไม่ให้ LCP ถูกหน่วงด้วยแอนิเมชัน (ข้อความอยู่ในจอแรกของจอใหญ่) -->
<div class="container split">
<div>
<h2 id="story-title">${s['about.intro.title']}</h2>
<p>${s['about.intro.text']}</p>
</div>
<div class="card card-mint reveal d2">
<h3>${s['about.mission.title']}</h3>
<p>${s['about.mission.text']}</p>
</div>
</div>
</section>

<section class="section section-mint has-deco" aria-labelledby="values-title">
${decor('b')}
<div class="container">
<div class="section-head"><h2 id="values-title" class="reveal">${s['about.values.title']}</h2></div>
<div class="card-grid">
${range(3).map((n) => html`<article class="card card-lift card-accent reveal ${stagger(n - 1)}">
<h3>${s[`about.values.${n}.title`]}</h3>
<p>${s[`about.values.${n}.text`]}</p>
</article>`)}
</div>
</div>
</section>

<section class="section" aria-labelledby="how-title">
<div class="container">
<div class="section-head">
<h2 id="how-title" class="reveal">${s['about.how.title']}</h2>
<p class="lead reveal d1">${s['about.how.text']}</p>
</div>
<div class="split">
<div class="reveal">
<h3>${s['about.review.title']}</h3>
<ul class="check-list" role="list">
${range(4).map((n) => html`<li>${s[`about.review.${n}`]}</li>`)}
</ul>
</div>
<div class="reveal d1">
<h3>${s['about.team.title']}</h3>
<ul class="team-list" role="list">
${range(3).map((n) => html`<li><span class="team-name">${s[`about.team.${n}.name`]}</span><span class="muted">${s[`about.team.${n}.role`]}</span></li>`)}
</ul>
</div>
</div>
</div>
</section>

<section class="section section-mint" aria-labelledby="about-faq-title">
<div class="container">
<div class="section-head"><h2 id="about-faq-title" class="reveal">${s['about.faq.title']}</h2></div>
${faqList(s, 'about.faq', 3)}
</div>
</section>

<section class="section has-deco" aria-labelledby="about-cta-title">
${decor('c')}
<div class="container cta-split">
<div class="cta-art reveal"><img src="/illustrations/hero-2-c2.svg" width="640" height="600" alt="${s['about.cta.image_alt']}" loading="lazy" decoding="async"></div>
<div class="cta-text reveal d1">
<h2 id="about-cta-title">${s['about.cta.title']}</h2>
<p>${s['about.cta.text']}</p>
<a class="btn btn-primary" href="/services">${s['about.cta.button']}</a>
</div>
</div>
</section>`
}
