import { html } from './html.mjs'
import { ensureSeeded, getSettings, listPublishedArticles, listSitemapArticles } from './db.mjs'
import { IMAGE_CSP, finalize, isAdminPath, methodNotAllowed, redirect, respond } from './headers.mjs'
import { NAV, layout } from './layout.mjs'
import { decor, settingsFaq } from './components.mjs'
import { homeBody } from './home.mjs'
import { articleView, articlesIndexView, resolveArticleSlug, validSlug } from './articles-public.mjs'
import { isIndexable, llmsTxt, pageGraph, robotsTxt, siteOrigin, sitemapXml } from './seo.mjs'
import { aboutBody } from './about.mjs'
import { servicesBody } from './services.mjs'
import { splitLang } from './lang.mjs'
import { DEFAULT_SETTINGS } from './seed.mjs'
import { adminRoute, insecureTransport } from './admin.mjs'
import { isInsecureRemote } from './auth.mjs'
import { getImage, hasImage, IMAGE_ID_RE } from './images.mjs'
// หน้าหลังบ้านของขั้น 7: นำเข้าเพื่อให้ลงทะเบียนเส้นทางกับ adminRoute (ลืม import = เส้นทางไม่มีอยู่ = 404 ไม่ใช่ช่องโหว่)
import './admin-images.mjs'
import './admin-content.mjs'
import './admin-articles.mjs'
import './admin-demo.mjs'
import './admin-account.mjs'

// Worker: หน้าสาธารณะ (หน้าแรก, /about, /services, /articles, /articles/<slug>) + เลย์เอาต์กลาง + SEO (robots.txt, sitemap.xml, llms.txt) + ระบบล็อกอิน/หลังบ้าน (src/admin.mjs)
// header ความปลอดภัย/CSP/แคช อยู่ใน src/headers.mjs (ห้ามใส่ style= หรือ <style ในหน้า — ดูคอมเมนต์ที่นั่น)

// หน้าสาธารณะทุกหน้าผ่านตัวนี้ = มีปุ่มแชท LINE ลอย (floatingLine) — หลังบ้านใช้ adminPage ใน src/admin.mjs ซึ่งไม่ส่งค่านี้
const page = (env, s, opts, status = 200) => respond(env, String(layout(env, s, { floatingLine: true, ...opts })), { status })

// หน้า 404 ต้องไม่พึ่งฐานข้อมูล (ถ้า D1 ล่มก็ยังตอบ 404 สวย ๆ ได้) จึงใช้ค่าเริ่มต้นในโค้ด
// ไม่ส่ง path = ไม่มีเมนูไหนถูกไฮไลต์/aria-current (หน้านี้ไม่ใช่หน้าใดในเมนู); description ของตัวเองเพื่อไม่ซ้ำกับหน้าอื่น
// 404 ต้อง noindex เสมอ (meta ที่นี่ + header ใน finalize) และไม่มี og:image/canonical (ogImage: null) แม้ SITE_INDEXABLE=1
const notFound = (env) => page({ ...env, SITE_INDEXABLE: undefined }, DEFAULT_SETTINGS, {
  title: `ไม่พบหน้านี้ | ${DEFAULT_SETTINGS['site.name']}`,
  description: 'ไม่พบหน้าที่ต้องการ หน้านี้อาจถูกย้ายหรือพิมพ์ที่อยู่ไม่ถูกต้อง กลับไปที่หน้าแรกของหมอด่วน (เว็บตัวอย่าง) ได้',
  body: html`<section class="section has-deco not-found" aria-labelledby="nf-title">
${decor('c')}
<div class="container page-narrow">
<img class="not-found-mark enter" src="/brand/favicon-c2.svg" width="96" height="96" alt="">
<h1 id="nf-title" class="enter-soft">ไม่พบหน้านี้</h1>
<p class="lead enter-soft d1">หน้าที่คุณเปิดอาจถูกย้ายหรือพิมพ์ที่อยู่ไม่ถูกต้อง ลองกลับไปที่หน้าแรก หรือดูบริการของเรา</p>
<div class="btn-group enter d2">
<a class="btn btn-primary" href="/">กลับหน้าแรก</a>
<a class="btn btn-secondary" href="/services">ดูบริการ</a>
</div>
</div></section>`,
  seo: { ogImage: null },
  floatingLine: false, // 404 ไม่แตะฐานข้อมูล (ใช้ค่าเริ่มต้น) — ไม่ใส่ปุ่มแชท LINE เพื่อไม่ให้ขัดกับค่าที่แอดมินตั้ง (ปิด/ลิงก์ของลูกค้า)
}, 404)

// ทางลัด: เบราว์เซอร์/เครื่องมือบางตัวขอ /favicon.ico เองโดยไม่อ่าน <link> — ตอบด้วยไฟล์ PNG 32px จาก Static Assets
// (ผ่าน env.ASSETS.fetch ซึ่งได้ Response ที่แก้ header ไม่ได้ — finalize คัดลอกให้ก่อนใส่ header)
async function favicon(request, env) {
  if (!env.ASSETS) return null
  const res = await env.ASSETS.fetch(new Request(new URL('/brand/favicon-c2-32.png', request.url), { method: request.method }))
  return res.status >= 400 ? null : res
}

// หน้าสาธารณะที่ดึงข้อความจาก settings: path -> { seo: คำนำหน้าคีย์ seo.<seo>.title/description, body(s, extra), load(db) -> extra (ไม่บังคับ),
//   kind: ชนิดหน้าใน JSON-LD, faq: [คำนำหน้าคีย์ FAQ, จำนวน] (เฉพาะหน้าที่แสดง FAQ จริง), crumb: ป้ายใน BreadcrumbList }
// (Map ไม่ใช่ออบเจ็กต์ธรรมดา: path อย่าง /__proto__ จะไม่ชนคุณสมบัติของ Object)
const navLabel = (href) => NAV.find((n) => n.href === href)?.label
const PUBLIC_PAGES = new Map([
  ['/', { seo: 'home', body: homeBody, kind: 'home', faq: ['home.faq', 4], load: (env) => listPublishedArticles(env.DB, { limit: 3 }) }],
  ['/about', { seo: 'about', body: aboutBody, kind: 'about', crumb: navLabel('/about') }],
  ['/services', { seo: 'services', body: servicesBody, kind: 'services', faq: ['services.faq', 5], crumb: navLabel('/services') }],
])

// โฟลเดอร์ใน public/ ที่ Worker ส่งต่อให้ ASSETS (ต้องครบทุกโฟลเดอร์ — test/config.test.mjs เทียบกับ public/ ให้)
export const STATIC_DIRS = Object.freeze(['brand', 'css', 'fonts', 'icons', 'illustrations', 'js'])

const TEXT_CACHE = 'public, max-age=600'
const XML_CACHE = 'public, max-age=300'

async function route(request, env, path, lang) {
  // http:// บนโฮสต์ที่ไม่ใช่ localhost: GET/HEAD พาไป https (308), เมธอดอื่น 403 — ทุกหน้า ไม่ใช่แค่หลังบ้าน
  // ไม่พึ่ง "Always Use HTTPS" ของ Cloudflare เพราะ *.workers.dev ตั้งไม่ได้ — ครอบคลุมไฟล์สถิตย์ด้วย (STATIC_DIRS ข้างล่าง)
  // ต้องคู่กับ run_worker_first "/*" ใน wrangler.jsonc: คำขอที่ตกมาจาก Static Assets เห็น request.url เป็น https เสมอ (security-reports ข้อ 1)
  if (isInsecureRemote(request)) return insecureTransport(env, request)

  // หลังบ้าน: ด่านเดียว default-deny (ดู src/admin.mjs) — ต้องมาก่อนทุกอย่าง (ก่อนตรวจภาษา/เมธอด/redirect ที่อยู่แบบเดียว)
  // ทุก /admin*, /api/admin*, /_admin* ทุกเมธอด ทุกภาษา ผ่านที่นี่ ไม่มีทางอ้อม; null = ล็อกอินแล้วแต่ไม่มีเส้นทางนี้ -> 404 หน้าเว็บ
  // (404 ของหลังบ้านตัด SITE_INDEXABLE ออกเพื่อให้มี <meta robots noindex> เสมอ — header ถูกบังคับที่ finalize อยู่แล้ว)
  if (isAdminPath(path)) return (await adminRoute(request, env, path, lang)) ?? notFound(env)

  if (lang !== 'th') return notFound(env) // TODO(ขยาย /en): ยังไม่เปิดภาษาอังกฤษ

  if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed(env)

  // ไฟล์สถิตย์ใน public/: มาถึงที่นี่หลังด่าน https และด่านหลังบ้านแล้ว จึงส่งต่อให้ ASSETS ตามเดิม (header/แคชจาก public/_headers;
  // finalize ใส่ header ความปลอดภัยซ้ำ) — ไม่ตรงไฟล์ = หน้า 404 ของเว็บ (เหมือนก่อนที่ไฟล์จะผ่าน Worker)
  if (STATIC_DIRS.some((d) => path.startsWith(`/${d}/`))) {
    const res = env.ASSETS ? await env.ASSETS.fetch(request) : null
    return res && res.status !== 404 ? res : notFound(env)
  }

  // ที่อยู่แบบเดียว (canonical) ต่อหน้า: ตัด "/" ท้าย และยุบ "//" ซ้ำ (ที่อยู่ "//evil.com/" -> "/evil.com" ไม่ใช่โฮสต์อื่น)
  const clean = path.replace(/\/{2,}/g, '/')
  const canonical = clean.length > 1 ? clean.replace(/\/+$/, '') : clean
  if (canonical !== path) {
    // /articles/x/ หรือ //: ถ้า x เป็น slug เก่า ไปที่ slug ปัจจุบันเลย (301 ฮอปเดียว)
    const to = canonical.startsWith('/articles/') ? ((await resolveArticleSlug(env, canonical.slice(10))) ?? canonical) : canonical
    return redirect(env, to + new URL(request.url).search, 301)
  }

  if (path === '/healthz') return respond(env, 'ok', { type: 'text/plain; charset=utf-8' })

  // รูปจากฐานข้อมูล: /img/<uuid> เท่านั้น (รูปแบบผิด = 404 ก่อนยิง D1) — ไบต์ที่เสิร์ฟต้องเป็น WebP ที่ผ่านการตรวจตอนอัปโหลด
  const imgMatch = path.startsWith('/img/') ? path.slice(5) : null
  if (imgMatch !== null) {
    if (!IMAGE_ID_RE.test(imgMatch)) return notFound(env)
    // ETag = id (id สุ่มต่อรูปและเนื้อหาของ id เดียวกันไม่เคยเปลี่ยน): ถ้าเบราว์เซอร์ส่ง If-None-Match ที่ตรง ตอบ 304 โดยไม่อ่าน D1 (ประหยัด CPU/โควตา)
    // ผลข้างเคียงที่ยอมรับ: รูปที่ลบแล้วอาจยังค้างในแคชของเบราว์เซอร์ที่เคยโหลดไว้ (ดู README); คิวรีตรวจ 304 ไม่อ่านไบต์ของรูป
    const etag = `"${imgMatch}"`
    const imageHeaders = { 'Content-Security-Policy': IMAGE_CSP, ETag: etag }
    // ตอบ 304 เฉพาะรูปที่มีอยู่จริง (SELECT 1 ไม่อ่านไบต์) — id ที่ไม่มี/ถูกลบ + `*` ต้องไม่ได้ 304
    if (request.headers.get('If-None-Match')?.split(',').some((t) => t.trim() === etag || t.trim() === `W/${etag}` || t.trim() === '*') && await hasImage(env.DB, imgMatch)) {
      return respond(env, null, { status: 304, type: 'image/webp', cache: 'immutable', headers: imageHeaders })
    }
    const bytes = await getImage(env.DB, imgMatch)
    if (!bytes) return notFound(env)
    // Content-Type คงที่ image/webp (ไม่ขึ้นกับข้อมูลในฐานข้อมูล), nosniff จาก header มาตรฐาน, CSP เข้ม + sandbox, id สุ่มและเนื้อหาไม่เปลี่ยน = immutable
    return respond(env, bytes, { type: 'image/webp', cache: 'immutable', headers: { ...imageHeaders, 'Content-Disposition': 'inline' } })
  }

  if (path === '/favicon.ico') return (await favicon(request, env)) ?? notFound(env)

  // ===== SEO: robots.txt / sitemap.xml / llms.txt (ไม่แตะบทความฉบับร่างเลย — ใช้ listSitemapArticles ที่กรองเผยแพร่แล้ว) =====
  if (path === '/robots.txt') return respond(env, robotsTxt(env), { type: 'text/plain; charset=utf-8', headers: { 'Cache-Control': TEXT_CACHE } })
  if (path === '/sitemap.xml' || path === '/llms.txt') {
    // llms.txt: ยังไม่เปิดทำดัชนี = 404 (ข้อ 8.1); sitemap ตอบได้แม้ยังไม่เปิดทำดัชนี (ไว้ตรวจ — ไม่ประกาศใน robots.txt และคำตอบมี X-Robots-Tag: noindex)
    // ทั้งสองต้องมี SITE_URL (ลิงก์เป็น URL เต็ม ไม่เดา) — ไม่มี = 404
    if ((path === '/llms.txt' && !isIndexable(env)) || !siteOrigin(env)) return notFound(env)
    await ensureSeeded(env.DB, env)
    const articles = await listSitemapArticles(env.DB)
    if (path === '/sitemap.xml') {
      const xml = sitemapXml(env, articles)
      return xml === null ? notFound(env) : respond(env, xml, { type: 'application/xml; charset=utf-8', headers: { 'Cache-Control': XML_CACHE } })
    }
    const text = llmsTxt(env, await getSettings(env.DB, lang), articles)
    return text === null ? notFound(env) : respond(env, text, { type: 'text/plain; charset=utf-8', headers: { 'Cache-Control': XML_CACHE } })
  }

  // ===== บทความ =====
  if (path === '/articles') {
    const view = await articlesIndexView(env, new URL(request.url).searchParams)
    if (!view) return notFound(env)
    if (view.redirect) return redirect(env, view.redirect, 301)
    return page(env, view.s, view.opts)
  }
  if (path.startsWith('/articles/')) {
    const slug = path.slice('/articles/'.length)
    // slug ต้องรูปแบบ a-z0-9 และขีด ไม่สงวน — ยูนิโค้ด/มีเครื่องหมายอื่น/เส้นทางย่อย = 404 โดยไม่แตะฐานข้อมูล
    // ตัวพิมพ์ใหญ่: ถ้าตัวพิมพ์เล็กมีบทความเผยแพร่ (หรือเป็น slug เก่าที่ใช้ได้) -> 301 ไปที่นั่น (ไม่รั่วฉบับร่าง: resolveArticleSlug กรองเผยแพร่)
    if (!validSlug(slug)) {
      const lower = slug.toLowerCase()
      const to = lower !== slug ? await resolveArticleSlug(env, lower) : null
      return to ? redirect(env, to, 301) : notFound(env)
    }
    const view = await articleView(env, slug)
    if (!view) return notFound(env)
    if (view.redirect) return redirect(env, view.redirect, 301)
    return page(env, view.s, view.opts)
  }

  const def = PUBLIC_PAGES.get(path)
  if (def) {
    await ensureSeeded(env.DB, env) // ทำเฉพาะ DEMO_MODE=1 และฐานข้อมูลว่าง; โหมดปกติไม่แตะฐานข้อมูลเพื่อ seed
    const [s, extra] = await Promise.all([getSettings(env.DB, lang), def.load ? def.load(env) : undefined])
    const title = s[`seo.${def.seo}.title`]
    const description = s[`seo.${def.seo}.description`]
    return page(env, s, {
      title,
      description,
      path,
      body: def.body(s, extra),
      seo: {
        canonical: path,
        jsonLd: pageGraph(env, s, {
          kind: def.kind, canonicalPath: path, title, description,
          crumbs: def.crumb ? [{ name: 'หน้าแรก', path: '/' }, { name: def.crumb, path }] : [],
          faq: def.faq ? settingsFaq(s, def.faq[0], def.faq[1]) : [],
        }),
      },
    })
  }

  return notFound(env)
}

export default {
  async fetch(request, env) {
    const { lang, path } = splitLang(new URL(request.url).pathname)
    let response
    try {
      response = await route(request, env, path, lang)
    } catch (err) {
      console.error('คำขอล้มเหลว:', err) // รายละเอียดอยู่ใน log เท่านั้น ไม่ส่งให้ผู้ใช้
      response = respond(env, 'เกิดข้อผิดพลาดบนเซิร์ฟเวอร์', { status: 500, type: 'text/plain; charset=utf-8' })
    }
    // ด่านเดียวของทุกคำตอบ (รวม redirect และคำตอบจาก ASSETS ที่แก้ header ไม่ได้): คัดลอก + header มาตรฐาน + นโยบายแคช
    // ใช้ path หลังตัดคำนำหน้าภาษา (/en/admin/x ต้องถูกมองเป็น /admin/x)
    return finalize(env, response, path)
  },
}
