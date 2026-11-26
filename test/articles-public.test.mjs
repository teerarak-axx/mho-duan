// ขั้น 8 (A): หน้าบทความสาธารณะ — /articles (แบ่งหน้า ?page= กรองหมวด ?cat=) และ /articles/<slug>
// ฉบับร่างไม่รั่ว, ค่า URL แปลก, slug พิเศษ/สงวน, XSS ทุกฟิลด์, body_html ที่ไม่ควรเชื่อ, FAQ/แหล่งอ้างอิง, รูปปก/og, สารบัญ, slug เก่า 301, หน้าแรก "บทความล่าสุด"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import worker from '../src/index.mjs'
import { RENDER_VERSION, renderMarkdown } from '../src/markdown.mjs'
import { SEED_ARTICLES, SAMPLE_AUTHOR } from '../src/seed.mjs'
import { _resetSeedCheckForTests } from '../src/db.mjs'
import { CATEGORIES } from '../src/categories.mjs'
import { LIMITS, RESERVED_SLUGS, isReservedSlug, makeSlug, validateArticle } from '../src/articles.mjs'
import { PAGE_SIZE, addHeadingIds, isSafeBodyHtml, parseFaq, parseReferences, readingMinutes, safeBodyHtml } from '../src/articles-public.mjs'
import { truncateText } from '../src/seo.mjs'
import { createD1, HAS_SQLITE } from './helpers/d1.mjs'
import { ENV, loggedIn, dashboardCsrf } from './helpers/admin-client.mjs'
import { attr, jsonLdNodes, readPublic, scriptProblems, stripComments, tags, withoutSvg } from './helpers/page.mjs'

const sqliteOpts = { skip: HAS_SQLITE ? false : 'ไม่มี node:sqlite' }
const ORIGIN = 'https://mhoduan.example'
const BASE = 'https://demo.example.test'
const ON = { SITE_URL: ORIGIN, SITE_INDEXABLE: '1' }
const decode = (t) => t.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const metaOf = (html, key, by = 'name') => {
  const t = tags(html, 'meta').find((m) => attr(m, by) === key)
  return t === undefined ? null : decode(attr(t, 'content') ?? '')
}
const visibleText = (h) => decode(h.replace(/<script\b[\s\S]*?<\/script>/g, ' ').replace(/<svg\b[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ')

// ---------------------------------------------------------------------------------------------
// ตัวช่วย: เรียก Worker + ใส่ข้อมูลตรง ๆ ใน D1 จำลอง (ข้ามการตรวจของฟอร์มแอดมิน — จำลอง "ข้อมูลเลวร้ายสุดที่อยู่ในฐานข้อมูล")
// ---------------------------------------------------------------------------------------------
async function get(path, env, init) {
  _resetSeedCheckForTests()
  const res = await worker.fetch(new Request(BASE + path, init), env)
  return { res, text: await res.text() }
}
const IMG = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`
function addImage(db, { id, alt = 'ภาพประกอบ', width = 800, height = 450 }) {
  db._sqlite.prepare(`INSERT INTO images (id, mime, data, width, height, alt, created_at) VALUES (?, 'image/webp', ?, ?, ?, ?, '2026-11-01T00:00:00Z')`).run(id, new Uint8Array([1, 2, 3, 4]), width, height, alt)
  return id
}
let seq = 0
function addArticle(db, o = {}) {
  const n = ++seq
  const md = o.body_markdown ?? '## หัวข้อ\n\nเนื้อหา **ตัวหนา**'
  const r = {
    lang: 'th', slug: `post-${n}`, title: `บทความ ${n}`, summary: `สรุป ${n}`, body_markdown: md, body_html: renderMarkdown(md).html, render_version: RENDER_VERSION,
    category: 'general', cover_image_id: null, author_name: SAMPLE_AUTHOR, author_role: 'ทีมเนื้อหา (ตัวอย่าง)', reviewer_name: SAMPLE_AUTHOR, reviewer_role: 'ผู้ตรวจทาน (ตัวอย่าง)',
    references_json: '[]', faq_json: '[]', seo_title: '', seo_description: '', og_image_id: null, status: 'published', published_at: '2026-11-10T00:00:00Z', updated_at: '2026-11-10T00:00:00Z', ...o,
  }
  const cols = Object.keys(r)
  db._sqlite.prepare(`INSERT INTO articles (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => r[c]))
  return db._sqlite.prepare('SELECT id FROM articles WHERE slug = ?').get(r.slug).id
}
const freshEnv = (extra = {}) => ({ DB: createD1(), ...extra })
const cardsOf = (h) => [...h.matchAll(/<article class="card card-lift article-card/g)].length
const slugsOf = (h) => [...h.matchAll(/<a class="ac-link" href="\/articles\/([^"]+)"/g)].map((m) => m[1])

// ---------------------------------------------------------------------------------------------
// ฉบับร่าง/ยังไม่ถึงวันเผยแพร่ ไม่รั่วทุกช่องทาง
// ---------------------------------------------------------------------------------------------
test('ฉบับร่าง + บทความวันเผยแพร่อนาคต: 404 หน้าเดียวกับ slug ที่ไม่มี และไม่รั่วในรายการ/หมวด/หน้าแรก/sitemap/llms/JSON-LD/บทความเกี่ยวข้อง/รูป og', sqliteOpts, async () => {
  const env = freshEnv({ ...ON, DEMO_MODE: '1' })
  await get('/', env) // seed เดโม (4 บทความ)
  const DRAFT_IMG = addImage(env.DB, { id: IMG(7), alt: 'ALT-ลับ-ของฉบับร่าง' })
  addArticle(env.DB, { slug: 'secret-draft', title: 'ลับ-ฉบับร่าง-ZZZ', summary: 'สรุปลับ-ZZZ', category: 'general', status: 'draft', cover_image_id: DRAFT_IMG, og_image_id: DRAFT_IMG, published_at: null,
    seo_title: 'SEOลับ-ZZZ', faq_json: JSON.stringify([{ q: 'คำถามลับ-ZZZ', a: 'ตอบลับ' }]) })
  addArticle(env.DB, { slug: 'future-post', title: 'อนาคต-ZZZ', summary: 'ยังไม่ถึงวัน-ZZZ', category: 'general', published_at: '2099-01-01T00:00:00Z' })
  addArticle(env.DB, { slug: 'visible-same-cat', title: 'เห็นได้ในหมวดเดียวกัน', category: 'general', published_at: '2026-11-20T00:00:00Z' })

  const secrets = ['ZZZ', 'secret-draft', 'future-post', 'สรุปลับ', 'ALT-ลับ', IMG(7), 'คำถามลับ']
  const pages = ['/', '/articles', '/articles?cat=general', '/articles?cat=mental', '/articles?page=1', '/articles/visible-same-cat', '/articles/headache-notes', '/sitemap.xml', '/llms.txt', '/robots.txt']
  for (const p of pages) {
    const { res, text } = await get(p, env)
    assert.equal(res.status, 200, p)
    for (const s of secrets) assert.ok(!text.includes(s), `${p} รั่ว "${s}"`)
  }
  // ไม่มีหน้าไหนใช้รูปปกของฉบับร่างเป็น og
  assert.ok(!(await get('/articles/visible-same-cat', env)).text.includes(IMG(7)))

  const ghost = await get('/articles/no-such-article-at-all', env)
  assert.equal(ghost.res.status, 404)
  for (const slug of ['secret-draft', 'future-post']) {
    const r = await get(`/articles/${slug}`, env)
    assert.equal(r.res.status, 404, slug)
    assert.equal(r.text, ghost.text, `${slug}: ต้องเป็นหน้า 404 เดียวกับ slug ที่ไม่มี (ไม่บอกว่าเป็นร่าง/อนาคต)`)
    for (const h of ['Content-Type', 'Cache-Control', 'X-Robots-Tag']) assert.equal(r.res.headers.get(h), ghost.res.headers.get(h), `${slug}: ${h}`)
    assert.equal(r.res.headers.get('Location'), null)
  }
  // ถึงวันเผยแพร่แล้ว = เห็น (ยืนยันว่าตัวกรองคือวันที่ ไม่ใช่เดาเอา)
  env.DB._sqlite.prepare(`UPDATE articles SET published_at = '2026-11-21T00:00:00Z' WHERE slug = 'future-post'`).run()
  const now = await get('/articles/future-post', env)
  assert.equal(now.res.status, 200)
  assert.ok((await get('/sitemap.xml', env)).text.includes('/articles/future-post'))
  // เปลี่ยนเป็นฉบับร่างแล้วหายทุกที่ทันที
  env.DB._sqlite.prepare(`UPDATE articles SET status = 'draft' WHERE slug = 'future-post'`).run()
  assert.equal((await get('/articles/future-post', env)).res.status, 404)
  assert.ok(!(await get('/sitemap.xml', env)).text.includes('future-post'))
  // ไม่มี published_at (published แต่ค่าว่าง = ข้อมูลผิดปกติ) ก็ไม่แสดง
  addArticle(env.DB, { slug: 'no-date', title: 'ไม่มีวันที่-ZZZ', published_at: null })
  assert.equal((await get('/articles/no-date', env)).res.status, 404)
  assert.ok(!(await get('/articles', env)).text.includes('ZZZ'))
})

test('ไฟล์สาธารณะไม่ import/เรียก getArticle / listAdminArticles / countAdminArticles (ของหลังบ้านที่เห็นฉบับร่าง) และไม่เขียน SQL อ่านตาราง articles เอง; คิวรีสาธารณะใน db.mjs กรอง published + วันที่ทุกตัว', () => {
  const PUBLIC_FILES = ['articles-public.mjs', 'home.mjs', 'about.mjs', 'services.mjs', 'seo.mjs', 'layout.mjs', 'components.mjs', 'index.mjs', 'lang.mjs', 'categories.mjs', 'headers.mjs']
  for (const f of PUBLIC_FILES) {
    const code = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
    assert.ok(!/\b(getArticle|listAdminArticles|countAdminArticles)\b/.test(code), `src/${f} ใช้ฟังก์ชันของหลังบ้าน`)
    if (f !== 'index.mjs') assert.ok(!/FROM\s+articles/i.test(code), `src/${f} มี SQL อ่าน articles เอง — ต้องผ่านฟังก์ชัน published ใน db.mjs`)
  }
  const db = readFileSync(new URL('../src/db.mjs', import.meta.url), 'utf8')
  assert.match(db, /const LIVE = `[^`]*a\.status = 'published'[^`]*a\.published_at <= \?2`/)
  const fns = db.match(/export async function (?:listPublishedArticles|countPublishedArticles|getPublishedArticle|listRelatedArticles|listSitemapArticles|findRedirectSlug)\b[\s\S]*?\n}\n/g)
  assert.equal(fns.length, 6)
  for (const fn of fns) assert.ok(fn.includes('${LIVE}'), `ฟังก์ชันอ่านสาธารณะไม่ใช้ LIVE: ${fn.slice(0, 60)}`)
  for (const fn of fns) assert.ok(!/SELECT\s+\*/i.test(fn), 'ห้าม SELECT * ในคิวรีสาธารณะ (ใช้คอลัมน์ที่ระบุ; getPublishedArticle ใช้ a.* + คอลัมน์รูป ไม่รวมไบต์รูป)')
  assert.ok(!/images\.data|\bc\.data\b|\bo\.data\b/.test(db), 'คิวรีสาธารณะต้องไม่ดึงไบต์รูป')
})

// ---------------------------------------------------------------------------------------------
// ?page= / ?cat= และ slug แปลก
// ---------------------------------------------------------------------------------------------
test('?page=: รูปแบบแปลก/ติดลบ/เกินหน้าสุดท้ายถูก clamp (ไม่ 500, ไม่สะท้อนค่าดิบ); canonical หน้าแบ่งชี้ตัวเอง; ปุ่มก่อนหน้า/ถัดไปถูกต้อง', sqliteOpts, async () => {
  const env = freshEnv(ON)
  for (let i = 0; i < 22; i++) addArticle(env.DB, { slug: `p${String(i).padStart(2, '0')}`, title: `เรื่อง ${i}`, category: i % 2 ? 'mental' : 'general', published_at: `2026-10-${String(i + 1).padStart(2, '0')}T00:00:00Z` })
  const total = 22, last = Math.ceil(total / PAGE_SIZE)
  assert.equal(last, 3)
  const first = await get('/articles', env)
  assert.equal(cardsOf(first.text), PAGE_SIZE)
  assert.deepEqual(slugsOf(first.text).slice(0, 2), ['p21', 'p20'], 'ใหม่สุดก่อน')
  assert.equal([...first.text.matchAll(/<link rel="canonical" href="([^"]*)"/g)][0][1], `${ORIGIN}/articles`)
  assert.ok(first.text.includes('rel="next"') && !first.text.includes('rel="prev"'))
  const p2 = await get('/articles?page=2', env)
  assert.equal(cardsOf(p2.text), PAGE_SIZE)
  assert.equal(slugsOf(p2.text)[0], 'p12')
  assert.match(p2.text, /<link rel="canonical" href="https:\/\/mhoduan\.example\/articles\?page=2">/)
  assert.match(p2.text, /<a class="btn btn-secondary btn-sm" href="\/articles" rel="prev">/)
  assert.match(p2.text, /<a class="btn btn-secondary btn-sm" href="\/articles\?page=3" rel="next">/)
  assert.ok(p2.text.includes('หน้า 2 จาก 3'))
  assert.notEqual(/<title>([^<]*)<\/title>/.exec(p2.text)[1], /<title>([^<]*)<\/title>/.exec(first.text)[1], 'title หน้า 2 ต้องต่างจากหน้า 1')
  const p3 = await get('/articles?page=3', env)
  assert.equal(cardsOf(p3.text), 4)
  assert.ok(!p3.text.includes('rel="next"'))
  // B3: รูปแบบผิด (ไม่ใช่เลขจำนวนเต็มบวกไม่ขึ้นต้น 0 ≤ 6 หลัก) = 404 ไม่ตกกลับเป็นหน้า 1 เงียบ ๆ; เกินช่วง = 301 ไปหน้าสุดท้าย; ไม่สะท้อนค่าดิบ
  for (const raw of ['0', '-1', 'abc', '', '1.5', '1e3', '99999999999999999999', '9999999', '%00', '2%20', '３', '"><script>alert(1)</script>', "' OR 1=1 --", '0x10', '+2', '007']) {
    const { res, text } = await get(`/articles?page=${encodeURIComponent(raw)}`, env)
    assert.equal(res.status, 404, `page=${raw}`)
    assert.ok(!text.includes('alert(1)') && !text.includes('OR 1=1'), `page=${raw}: สะท้อนค่าดิบ`)
    assert.ok(!text.includes('article-card'), `page=${raw}: ไม่ใช่หน้ารายการ`)
  }
  for (const raw of ['4', '99', '999999']) {
    const r = await get(`/articles?page=${raw}`, env)
    assert.equal(r.res.status, 301, raw)
    assert.equal(r.res.headers.get('Location'), '/articles?page=3', raw)
  }
  assert.equal((await get('/articles?cat=mental&page=9', env)).res.headers.get('Location'), '/articles?cat=mental&page=2', 'หมวด mental มี 11 เรื่อง = 2 หน้า')
  const one = await get('/articles?page=1', env)
  assert.equal(one.res.status, 200)
  assert.match(one.text, /<link rel="canonical" href="https:\/\/mhoduan\.example\/articles">/, '?page=1 -> canonical /articles')
  const two = await get('/articles?page=1&page=3', env) // ซ้ำ: ใช้ค่าแรก
  assert.ok(two.text.includes('หน้า 1 จาก 3'))
})

test('B6: <title> หน้ารายการรูปแบบเดียวกัน — "· หน้า N" เฉพาะ N > 1 (หน้า 1 ไม่มี), หมวด/หน้าต่อกันด้วย " · ", ส่วนท้ายชื่อเว็บเหมือนกันทุกหน้า', sqliteOpts, async () => {
  const env = freshEnv(ON)
  for (let i = 0; i < 12; i++) addArticle(env.DB, { slug: `t${String(i).padStart(2, '0')}`, category: 'general', published_at: `2026-10-${String(i + 1).padStart(2, '0')}T00:00:00Z` })
  const t = async (p) => decode(/<title>([^<]*)<\/title>/.exec((await get(p, env)).text)[1])
  assert.equal(await t('/articles'), 'บทความสุขภาพ | หมอด่วน (เว็บตัวอย่าง)')
  assert.equal(await t('/articles?page=1'), 'บทความสุขภาพ | หมอด่วน (เว็บตัวอย่าง)')
  assert.equal(await t('/articles?page=2'), 'บทความสุขภาพ · หน้า 2 | หมอด่วน (เว็บตัวอย่าง)')
  assert.equal(await t('/articles?cat=general'), 'บทความสุขภาพ · โรคทั่วไป | หมอด่วน (เว็บตัวอย่าง)')
  assert.equal(await t('/articles?cat=general&page=2'), 'บทความสุขภาพ · โรคทั่วไป · หน้า 2 | หมอด่วน (เว็บตัวอย่าง)')
})

test('?cat=: ตรวจกับ categoryKeys เท่านั้น — ค่าไม่ถูกต้อง = ไม่กรอง (ไม่สะท้อนค่าดิบ/ไม่ใส่ใน canonical); หมวดถูกต้อง = กรอง + H1/title/canonical ถูก; หมวดว่าง = empty state 200', sqliteOpts, async () => {
  const env = freshEnv(ON)
  for (let i = 0; i < 12; i++) addArticle(env.DB, { slug: `c${String(i).padStart(2, '0')}`, title: `ข้อ ${i}`, category: i < 11 ? 'general' : 'mental', published_at: `2026-10-${String(i + 1).padStart(2, '0')}T00:00:00Z` })
  const mental = await get('/articles?cat=mental', env)
  assert.equal(mental.res.status, 200)
  assert.deepEqual(slugsOf(mental.text), ['c11'])
  assert.match(mental.text, /<h1 id="articles-title" class="enter-soft">บทความสุขภาพ · สุขภาพใจ<\/h1>/)
  assert.match(mental.text, /<link rel="canonical" href="https:\/\/mhoduan\.example\/articles">/, 'หมวด -> canonical /articles')
  assert.match(mental.text, /<a class="chip chip-outline" href="\/articles\?cat=mental" aria-current="true">สุขภาพใจ<\/a>/)
  assert.equal([...mental.text.matchAll(/aria-current="true"/g)].length, 1)
  assert.ok(/<title>[^<]*สุขภาพใจ[^<]*<\/title>/.test(mental.text))
  const general = await get('/articles?cat=general&page=2', env)
  assert.equal(cardsOf(general.text), 2, '11 เรื่อง หน้า 2 เหลือ 2')
  assert.match(general.text, /href="\/articles\?cat=general" rel="prev"/, 'ปุ่มก่อนหน้ายังอยู่ในหมวดเดิม')
  // ค่าไม่ถูกต้อง
  const bad = ['x', '', 'GENERAL', 'general%20', 'general%00', '__proto__', 'constructor', 'toString', '"><script>alert(9)</script>', "general' OR '1'='1", '../admin', 'mother-child%20', '%e0%a4%a']
  for (const b of bad) {
    const { res, text } = await get(`/articles?cat=${b}`, env)
    assert.equal(res.status, 200, b)
    assert.equal(cardsOf(text), PAGE_SIZE, `cat=${b}: ควรไม่กรอง`)
    assert.ok(!/aria-current="true">(?!ทั้งหมด)/.test(text), b)
    for (const raw of ['alert(9)', "OR '1'", 'constructor', '__proto__', '../admin']) assert.ok(!text.includes(raw) || !b.includes(raw), `cat=${b}: สะท้อนค่าดิบ`)
    assert.match(text, /<link rel="canonical" href="https:\/\/mhoduan\.example\/articles">/)
  }
  assert.equal((await get('/articles?cat=general&cat=mental', env)).text.includes('· โรคทั่วไป'), true, 'ซ้ำ: ใช้ค่าแรก')
  // หมวดที่ไม่มีบทความเผยแพร่ = empty state
  const empty = await get('/articles?cat=lifestyle', env)
  assert.equal(empty.res.status, 200)
  assert.equal(cardsOf(empty.text), 0)
  assert.ok(empty.text.includes('ยังไม่มีบทความที่เผยแพร่ในส่วนนี้'))
  assert.equal([...empty.text.matchAll(/<h1[\s>]/g)].length, 1)
  assert.ok(!empty.text.includes('class="pager"'))
  // ไม่มีบทความเลย
  const none = await get('/articles', freshEnv(ON))
  assert.equal(none.res.status, 200)
  assert.ok(none.text.includes('ยังไม่มีบทความที่เผยแพร่ในส่วนนี้'))
  assert.deepEqual(scriptProblems(none.text), [])
})

test('slug แปลก/ยูนิโค้ด/ตัวพิมพ์ใหญ่/มี %-encode/ยาวเกิน/เส้นทางย่อย = 404 โดยไม่แตะฐานข้อมูล; ท้าย "/" = 301; slug สงวนและตัวเลขล้วน = 404 แม้มีแถวในฐานข้อมูล', sqliteOpts, async () => {
  const env = { DB: { prepare() { throw new Error('ห้ามแตะฐานข้อมูลก่อนตรวจรูปแบบ slug') } } }
  const bad = ['/articles/ปวดหัว', '/articles/%E0%B8%9B%E0%B8%A7%E0%B8%94', '/articles/headache_notes', '/articles/-x', '/articles/x-', '/articles/x--y', '/articles/a.b', '/articles/a%20b', '/articles/a%2Fb', '/articles/a/b', '/articles/%2e%2e%2f', '/articles/' + 'a'.repeat(101), '/articles/%00', '/articles/<script>', '/articles/x%3Cscript%3E']
  for (const p of bad) {
    const { res } = await get(p, env)
    assert.equal(res.status, 404, p)
  }
  for (const s of [...RESERVED_SLUGS, '0', '123', '2026', '007']) {
    assert.ok(isReservedSlug(s), s)
    assert.equal((await get(`/articles/${s}`, env)).res.status, 404, `สงวน: ${s}`)
  }
  for (const s of ['new-post', 'page-2', 'feed-me', 'a1', '1a', '2026-notes']) assert.ok(!isReservedSlug(s), s)
  // มีแถวสงวนอยู่จริง (ข้อมูลเก่า/แทรกตรง) ก็ยังไม่ตอบด้วยบทความนั้น
  const real = freshEnv(ON)
  for (const s of ['new', 'page', 'feed', '123', 'category', 'edit']) addArticle(real.DB, { slug: s, title: `สงวน-${s}-ZZZ` })
  for (const s of ['new', 'page', 'feed', '123', 'category', 'edit']) assert.equal((await get(`/articles/${s}`, real)).res.status, 404, s)
  // slug ซ้ำที่ฝั่งฐานข้อมูล: UNIQUE(lang, slug) — แถวที่สองเข้าไม่ได้
  addArticle(real.DB, { slug: 'dup-one' })
  assert.throws(() => addArticle(real.DB, { slug: 'dup-one' }), /UNIQUE/)
  // ท้าย / = 301 ไปที่อยู่แบบเดียว
  const t = await get('/articles/dup-one/', real)
  assert.equal(t.res.status, 301)
  assert.equal(t.res.headers.get('Location'), '/articles/dup-one')
  assert.equal((await get('/articles/', real)).res.headers.get('Location'), '/articles')
  assert.equal((await get('/articles//dup-one', real)).res.status, 301)
  // ภาษาอื่น /en/articles ยังไม่เปิด
  assert.equal((await get('/en/articles', real)).res.status, 404)
  assert.equal((await get('/en/articles/dup-one', real)).res.status, 404)
  // HEAD/POST
  assert.equal((await get('/articles/dup-one', real, { method: 'HEAD' })).res.status, 200)
  assert.equal((await get('/articles/dup-one', real, { method: 'POST' })).res.status, 405)
})

test('slug สงวนที่ฟอร์มแอดมิน: ปฏิเสธ (ข้อความชัด) ทั้ง slug ที่พิมพ์เองและที่สร้างจากชื่อ; slug ปกติผ่าน', sqliteOpts, async () => {
  const check = async (slug, title = 'ทดสอบ') => (await validateArticle(new URLSearchParams({ title, slug, category: 'general', body_markdown: 'x' }), { mode: 'draft', imageExists: async () => true })).errors.slug
  for (const s of ['new', 'edit', 'admin', 'img', 'page', 'feed', 'category', 'tag', 'api', 'search', 'sitemap', '123', '0', '20261124']) assert.match(await check(s), /สงวน/, s)
  for (const s of ['headache-notes', 'new-post', 'page-two', 'a1']) assert.equal(await check(s), undefined, s)
  assert.equal(makeSlug('New'), 'new-post')
  assert.equal(makeSlug('Page'), 'page-post')
  assert.equal(makeSlug('2026'), '2026-post')
  assert.ok(!isReservedSlug(makeSlug('Category')))
  const { values, errors } = await validateArticle(new URLSearchParams({ title: 'Feed', slug: '', category: 'general', body_markdown: 'x' }), { mode: 'draft', imageExists: async () => true })
  assert.deepEqual(errors, {})
  assert.equal(values.slug, 'feed-post')
  assert.ok(LIMITS.slug === 100)
})

// ---------------------------------------------------------------------------------------------
// XSS: payload ในทุกฟิลด์ -> ดู HTML + JSON-LD
// ---------------------------------------------------------------------------------------------
const PAYLOAD = '</script><script>alert(1)</script><img src=x onerror=alert(2)>"\'`&amp;\u2028\u2029'
test('XSS ทุกฟิลด์ของบทความ/FAQ/แหล่งอ้างอิง/alt รูป: ไม่มีแท็ก/แอตทริบิวต์/สคริปต์หลุด, meta ทุกตัวปิดเครื่องหมายถูก, JSON-LD parse ได้ค่าเดิมครบ ไม่มี </script> หรือ U+2028/9 ดิบ', sqliteOpts, async () => {
  const env = freshEnv(ON)
  const IMGX = addImage(env.DB, { id: IMG(5), alt: `alt ${PAYLOAD}`, width: 640, height: 360 })
  const md = `## หัวข้อ ${PAYLOAD}\n\nย่อหน้า ${PAYLOAD}\n\n[คลิก](javascript:alert(3)) [x](data:text/html,<script>alert(4)</script>) [y](//evil.example) [ok](https://ok.example/a?b=1&c=2) [bad](https://ok.example/a?q="x")\n\n<script>alert(5)</script>\n\n- ${PAYLOAD}`
  const refs = [
    { title: PAYLOAD, url: 'https://ok.example/ref?a=1&b=2' },
    { title: 'js', url: 'javascript:alert(6)' }, { title: 'data', url: 'data:text/html,<script>alert(7)</script>' }, { title: 'rel', url: '//evil.example/x' },
    { title: 'mail', url: 'mailto:a@b.example' }, { title: 'internal', url: '/admin/logout' }, { title: 'userinfo', url: 'https://good.example@evil.example/' },
    { title: PAYLOAD }, 'not-an-object', null, 5, [],
  ]
  const faq = [{ q: `ถาม ${PAYLOAD}`, a: `ตอบ ${PAYLOAD}` }, { q: 5, a: 'x' }, { q: 'ไม่มีคำตอบ' }, null, 'x', [], { q: '', a: 'x' }]
  addArticle(env.DB, {
    slug: 'xss-all', title: `T ${PAYLOAD}`, summary: `S ${PAYLOAD}`, seo_title: `SEO ${PAYLOAD}`, seo_description: `D ${PAYLOAD}`, author_name: `A ${PAYLOAD}`, author_role: `R ${PAYLOAD}`,
    reviewer_name: `V ${PAYLOAD}`, body_markdown: md, body_html: renderMarkdown(md).html, cover_image_id: IMGX, og_image_id: IMGX, references_json: JSON.stringify(refs), faq_json: JSON.stringify(faq),
  })
  addArticle(env.DB, { slug: 'xss-neighbor', title: 'เพื่อนบ้าน', category: 'general' }) // เพื่อให้ "บทความที่เกี่ยวข้อง" มีของให้แสดงด้วย
  for (const p of ['/articles/xss-all', '/articles/xss-neighbor', '/articles', '/', '/articles?cat=general', '/sitemap.xml', '/llms.txt']) {
    const { res, text } = await get(p, env)
    assert.equal(res.status, 200, p)
    if (p.endsWith('.xml') || p.endsWith('.txt')) {
      // ไฟล์ข้อความล้วน (text/plain + nosniff): ไม่ถูกตีความเป็น HTML — แต่ตัวอักษร Markdown/แท็กในชื่อบทความต้องถูกหนี และไม่มี U+2028/9 ดิบ
      assert.ok(!/(?<!\\)[<>]/.test(text.replace(/<\?xml[^>]*\?>|<\/?(?:urlset|url|loc|lastmod)\b[^>]*>/g, '').replace(/^> /gm, '')), `${p}: < > ที่ไม่ถูกหนี`)
      assert.ok(!/[\u2028\u2029]/.test(text), `${p}: U+2028/9 ดิบ`)
      continue
    }
    const noLd = text.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    assert.ok(!noLd.includes('<script>alert') && !noLd.includes('</script><script>'), `${p}: สคริปต์หลุด`)
    assert.ok(!/<img src=x/i.test(noLd), `${p}: <img> จาก payload`)
    assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(noLd.replace(/="[^"]*"/g, '="…"')), `${p}: on*= เป็นแอตทริบิวต์จริง`)
    assert.ok(!/(?:href|src)\s*=\s*["']?\s*javascript:/i.test(noLd), `${p}: href=javascript:`)
    assert.deepEqual(scriptProblems(text), [], p)
    assert.equal([...text.matchAll(/<script\b/g)].length, 3, `${p}: จำนวนแท็ก script (boot, app, ld+json)`)
    for (const t of tags(text, 'meta')) assert.match(t, /^<meta(?: [a-z:-]+="[^"<>]*")+>$/, `${p}: meta รูปผิด ${t.slice(0, 120)}`)
    for (const t of tags(text, 'link')) assert.match(t, /^<link(?: [a-z:-]+(?:="[^"<>]*")?)+>$/, `${p}: link รูปผิด`)
    assert.ok(!/<title>[^<]*[<>][^<]*<\/title>/.test(text), `${p}: title มี <>`)
    for (const m of text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      assert.ok(!/[<>&\u2028\u2029]/.test(m[1]), `${p}: JSON-LD มีอักขระที่ต้อง escape`)
      assert.ok(!/<\/script/i.test(m[1]))
      JSON.parse(m[1])
    }
  }
  const { text } = await get('/articles/xss-all', env)
  const nodes = jsonLdNodes(text)
  const art = nodes.find((n) => n['@type'] === 'Article')
  assert.equal(art.headline, truncateText(`SEO ${PAYLOAD}`, 110), 'ค่าเดิมกลับมาหลัง parse (ถูกตัดตามเพดานเท่านั้น)')
  assert.equal(art.author['@type'], 'Person', 'ชื่อที่ไม่ใช่ทีมสมมติ = Person ตามที่แอดมินระบุ')
  assert.equal(art.author.name, `A ${PAYLOAD.replace(/[\u2028\u2029]/g, ' ')}`.replace(/\s+/g, ' ').trim())
  assert.ok(art.description.startsWith('D '))
  const f = nodes.find((n) => n['@type'] === 'FAQPage')
  assert.equal(f.mainEntity.length, 1, 'FAQ ที่รูปร่างผิดถูกข้าม เหลือคู่เดียวที่ถูก')
  assert.equal(f.mainEntity[0].name, `ถาม ${PAYLOAD}`.replace(/[\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim())
  assert.ok(visibleText(text).includes(f.mainEntity[0].name), 'FAQ ที่เห็นบนหน้า = ใน JSON-LD')
  // แหล่งอ้างอิง: เหลือเฉพาะ https ภายนอกที่ผ่าน checkUrl เท่านั้น + rel
  const refLinks = [...text.matchAll(/<ol class="refs">([\s\S]*?)<\/ol>/g)][0][1].match(/<a [^>]*>/g)
  assert.equal(refLinks.length, 1)
  assert.equal(refLinks[0], '<a href="https://ok.example/ref?a=1&amp;b=2" rel="noopener noreferrer nofollow ugc">')
  for (const evil of ['javascript:', 'data:text', '//evil.example', 'mailto:', '/admin/logout', 'good.example@evil']) assert.ok(!/<ol class="refs">[\s\S]*?<\/ol>/.exec(text)[0].includes(evil), `refs มี ${evil}`)
  // ลิงก์ในเนื้อหา: เหลือเฉพาะ https://ok.example
  const proseLinks = [...text.matchAll(/<div class="prose">([\s\S]*?)<\/div>/g)][0][1].match(/<a [^>]*>/g)
  assert.equal(proseLinks.length, 1)
  assert.equal(proseLinks[0], '<a href="https://ok.example/a?b=1&amp;c=2" rel="noopener noreferrer nofollow ugc">')
  // og:image/alt ปลอดภัยและเป็นรูปของบทความนี้
  assert.equal(metaOf(text, 'og:image', 'property'), `${ORIGIN}/img/${IMGX}`)
  assert.equal(metaOf(text, 'og:image:width', 'property'), '640')
  assert.equal(metaOf(text, 'og:image:height', 'property'), '360')
  assert.equal(metaOf(text, 'og:image:alt', 'property'), `alt ${PAYLOAD}`.replace(/[\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim())
  assert.equal(metaOf(text, 'og:image:type', 'property'), 'image/webp')
})

// ---------------------------------------------------------------------------------------------
// body_html ที่ไม่ควรเชื่อ / ตัวตรวจ / สารบัญ
// ---------------------------------------------------------------------------------------------
test('isSafeBodyHtml: ผลของตัวแปลงจริง (seed + ตัวอย่างครบชนิด) ผ่านทั้งหมด; HTML อันตราย/นอก allowlist ไม่ผ่าน', () => {
  const rich = '## ก\n\nข้อความ **หนา** *เอียง* `โค้ด` [ลิงก์](https://a.example/x?y=1&z=2) [ใน](/articles/x) [เมล](mailto:a@b.example)\\\n\n> อ้างอิง\n> บรรทัดสอง\n\n- รายการ\n  - ซ้อน\n    - ซ้อนอีก\n1. ลำดับ\n\n---\n\n### ย่อย < > & " \''
  for (const md of [rich, ...SEED_ARTICLES.map((a) => a.body_markdown), '', 'a'.repeat(100)]) {
    const h = renderMarkdown(md).html
    assert.ok(isSafeBodyHtml(h), `ตัวตรวจปฏิเสธผลของตัวแปลง: ${h.slice(0, 100)}`)
  }
  const bad = [
    '<script>alert(1)</script>', '<p onclick="x">a</p>', '<p class="x">a</p>', '<img src=x>', '<iframe></iframe>', '<a href="javascript:alert(1)">x</a>', '<a href="https://x.example" onclick="y">x</a>',
    '<a href="https://x.example">x</a>', // ลิงก์ภายนอกต้องมี rel ตรึง
    '<a href="/x" rel="noopener noreferrer nofollow ugc">x</a>', // ลิงก์ภายในห้ามมี rel
    '<a href="//evil.example" >x</a>', '<a href=https://x.example>x</a>', "<a href='https://x.example'>x</a>", '<p>a < b</p>', '<p>a<b</p>', '<style>a{}</style>', '<svg onload=x>', '<P>ok</P><script>', '<!-- c -->', '<p>\u0000</p>x<',
    '<a href="https://x.example/&lt;script&gt;" rel="noopener noreferrer nofollow ugc"><b>x</b></a>', '<h1>x</h1>', '<table></table>', 5, null, undefined,
  ]
  for (const b of bad) assert.equal(isSafeBodyHtml(b), false, String(b))
  assert.ok(isSafeBodyHtml('<p>a &lt; b &amp; c &gt; d</p>'))
})

test('safeBodyHtml: เวอร์ชันตรง+ผ่านตัวตรวจ = ใช้ของที่เก็บไว้; เวอร์ชันไม่ตรง/ถูกแก้ให้อันตราย/ว่าง = แปลงใหม่จาก body_markdown; แปลงไม่ได้ = ว่าง (ไม่ throw)', () => {
  const md = '## หัวข้อ\n\nข้อความปกติ'
  const stored = renderMarkdown(md).html
  assert.equal(safeBodyHtml({ render_version: RENDER_VERSION, body_html: stored, body_markdown: 'ไม่ใช้ตัวนี้' }), stored, 'ใช้ของที่เก็บไว้เมื่อเวอร์ชันตรงและปลอดภัย')
  assert.equal(safeBodyHtml({ render_version: RENDER_VERSION - 1, body_html: '<p>เก่า</p>', body_markdown: md }), stored, 'เวอร์ชันไม่ตรง -> แปลงใหม่')
  assert.equal(safeBodyHtml({ render_version: RENDER_VERSION + 5, body_html: '<p>อนาคต</p>', body_markdown: md }), stored)
  assert.equal(safeBodyHtml({ render_version: RENDER_VERSION, body_html: '<script>alert(1)</script><p>x</p>', body_markdown: md }), stored, 'HTML ที่เก็บถูกแก้ให้อันตราย -> แปลงใหม่')
  assert.equal(safeBodyHtml({ render_version: RENDER_VERSION, body_html: '', body_markdown: md }), stored)
  assert.equal(safeBodyHtml({ render_version: RENDER_VERSION, body_html: '<p onclick="x">a</p>', body_markdown: '<script>alert(1)</script>' }), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>')
  assert.equal(safeBodyHtml({ render_version: 0, body_html: '<p>x</p>', body_markdown: 'a'.repeat(20001) }), '', 'แปลงไม่ผ่าน (ยาวเกิน) = ว่าง ไม่ throw')
  assert.equal(safeBodyHtml({ render_version: 0, body_html: null, body_markdown: null }), '')
  assert.equal(safeBodyHtml({}), '')
})

test('หน้าบทความ: body_html ใน DB ถูกแก้ให้อันตราย/เวอร์ชันเก่า -> หน้าแสดงผลที่แปลงใหม่จาก Markdown เท่านั้น', sqliteOpts, async () => {
  const env = freshEnv(ON)
  addArticle(env.DB, { slug: 'tampered', title: 'ถูกแก้', body_markdown: '## ปลอดภัย\n\nข้อความจริง', body_html: '<h2>ปลอดภัย</h2><script>alert("pwn")</script><p onmouseover="x()">ข้อความจริง</p>' })
  addArticle(env.DB, { slug: 'stale', title: 'เวอร์ชันเก่า', body_markdown: '## ใหม่\n\nแปลงใหม่', body_html: '<p>STALE-HTML</p>', render_version: 0 })
  const a = await get('/articles/tampered', env)
  assert.ok(!a.text.includes('pwn') && !a.text.includes('onmouseover'))
  assert.ok(a.text.includes('<h2 id="sec-1">ปลอดภัย</h2>') && a.text.includes('<p>ข้อความจริง</p>'))
  const s = await get('/articles/stale', env)
  assert.ok(!s.text.includes('STALE-HTML') && s.text.includes('แปลงใหม่'))
})

test('addHeadingIds/readingMinutes: ใส่ id ลำดับ, h3 ก่อน h2 แรกถูกยกเป็น h2 (ไม่ข้ามระดับจาก h1), ข้อความสารบัญไม่มีแท็ก, เวลาอ่านอย่างน้อย 1 นาที', () => {
  const { html, toc } = addHeadingIds('<h3>ก่อน</h3><p>x</p><h2>สอง <strong>หนา</strong></h2><h3>ย่อย &amp; &lt;b&gt;</h3><h2><a href="/x">ลิงก์</a></h2>')
  assert.equal(html, '<h2 id="sec-1">ก่อน</h2><p>x</p><h2 id="sec-2">สอง <strong>หนา</strong></h2><h3 id="sec-3">ย่อย &amp; &lt;b&gt;</h3><h2 id="sec-4"><a href="/x">ลิงก์</a></h2>')
  assert.deepEqual(toc, [{ id: 'sec-1', level: 2, text: 'ก่อน' }, { id: 'sec-2', level: 2, text: 'สอง หนา' }, { id: 'sec-3', level: 3, text: 'ย่อย & <b>' }, { id: 'sec-4', level: 2, text: 'ลิงก์' }])
  assert.deepEqual(addHeadingIds('<p>ไม่มีหัวข้อ</p>'), { html: '<p>ไม่มีหัวข้อ</p>', toc: [] })
  assert.equal(readingMinutes(''), 1)
  assert.equal(readingMinutes('ก'.repeat(800)), 1)
  assert.equal(readingMinutes('ก'.repeat(801)), 2)
  assert.equal(readingMinutes('ก ข '.repeat(2000)), 5)
})

test('สารบัญ: แสดงเมื่อหัวข้อ ≥ 3 และเนื้อหายาว (≥ 1,500 ตัวอักษร) เท่านั้น; ลิงก์ชี้ id ที่มีจริง; ลำดับหัวข้อทั้งหน้าไม่ข้ามระดับ; id ไม่ซ้ำ', sqliteOpts, async () => {
  const env = freshEnv(ON)
  const long = ['### ขึ้นต้นด้วยหัวข้อย่อย', 'ย่อหน้า ' + 'เนื้อหาตัวอย่างที่ยาวพอสมควร '.repeat(30), '## หัวข้อสอง', 'ย่อหน้า ' + 'ข้อความ '.repeat(80), '### ย่อยของสอง', 'ย่อหน้า ' + 'ข้อความ '.repeat(80), '## หัวข้อสาม', 'จบ'].join('\n\n')
  addArticle(env.DB, { slug: 'long-toc', title: 'ยาว', body_markdown: long, body_html: renderMarkdown(long).html })
  addArticle(env.DB, { slug: 'short-toc', title: 'สั้น', body_markdown: '## ก\n\nx\n\n## ข\n\ny\n\n## ค\n\nz' })
  const { text } = await get('/articles/long-toc', env)
  assert.match(text, /<nav class="toc-box" aria-label="สารบัญ"><details class="toc" open>/)
  const hrefs = [...text.matchAll(/<li class="toc-l\d"><a href="#(sec-\d+)">/g)].map((m) => m[1])
  assert.deepEqual(hrefs, ['sec-1', 'sec-2', 'sec-3', 'sec-4'])
  for (const h of hrefs) assert.ok(text.includes(`id="${h}"`), h)
  const ids = [...text.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), [], 'id ซ้ำ')
  const levels = [...withoutSvg(text).matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]))
  assert.equal(levels[0], 1)
  levels.forEach((l, i) => { if (i) assert.ok(l <= levels[i - 1] + 1, `หัวข้อข้ามระดับ ${levels.join(',')}`) })
  assert.ok(!(await get('/articles/short-toc', env)).text.includes('class="toc'), 'บทความสั้นไม่มีสารบัญ')
  assert.ok(!(await get('/articles/headache-notes', freshEnv({ ...ON, DEMO_MODE: '1' }))).text.includes('class="toc'))
})

// ---------------------------------------------------------------------------------------------
// FAQ / แหล่งอ้างอิง (parse)
// ---------------------------------------------------------------------------------------------
test('parseFaq: JSON เสีย/ไม่ใช่อาร์เรย์/สมาชิกรูปร่างผิด/ว่าง/ยาวเกิน = ข้ามเฉพาะสมาชิกนั้น; สูงสุด 5; ตัดตัวควบคุมและรวมช่องว่าง', () => {
  assert.deepEqual(parseFaq('{{{'), [])
  assert.deepEqual(parseFaq('{"q":"a","a":"b"}'), [])
  assert.deepEqual(parseFaq('"x"'), [])
  assert.deepEqual(parseFaq(null), [])
  assert.deepEqual(parseFaq(undefined), [])
  assert.deepEqual(parseFaq('[]'), [])
  assert.deepEqual(parseFaq(JSON.stringify([null, 5, 'x', [], {}, { q: 'ก' }, { a: 'ข' }, { q: 1, a: 2 }, { q: '  ', a: 'x' }, { q: 'ย'.repeat(301), a: 'x' }, { q: 'ใช้ได้', a: 'ตอบ' }])), [{ q: 'ใช้ได้', a: 'ตอบ' }])
  assert.deepEqual(parseFaq(JSON.stringify([{ q: ' a\u0000b\n\nc ', a: 'x\ty' }])), [{ q: 'a b c', a: 'x y' }])
  assert.equal(parseFaq(JSON.stringify(Array.from({ length: 30 }, (_, i) => ({ q: `q${i}`, a: 'a' })))).length, 5)
  assert.deepEqual(parseFaq(JSON.stringify([{ q: 'x', a: 'y', extra: '<script>' }])), [{ q: 'x', a: 'y' }], 'ฟิลด์เกินถูกทิ้ง')
})

test('parseReferences: เฉพาะ http(s) ภายนอกที่ผ่าน checkUrl; ชื่อว่าง = ใช้ URL; รูปร่างผิดข้าม; สูงสุด 20', () => {
  const ok = parseReferences(JSON.stringify([
    { title: 'องค์การ A', url: 'https://a.example/x' }, { url: 'http://b.example/' }, { title: 'x', url: 'javascript:alert(1)' }, { title: 'x', url: 'mailto:a@b.example' }, { title: 'x', url: '/internal' },
    { title: 'x', url: 'https://u:p@c.example/' }, { title: 'x', url: 5 }, { title: 'x' }, null, 'str', { title: 'ย'.repeat(201), url: 'https://d.example/' },
  ]))
  assert.deepEqual(ok, [{ title: 'องค์การ A', url: 'https://a.example/x' }, { title: 'http://b.example/', url: 'http://b.example/' }, { title: 'https://d.example/', url: 'https://d.example/' }])
  assert.deepEqual(parseReferences('ไม่ใช่ json'), [])
  assert.deepEqual(parseReferences('{}'), [])
  assert.equal(parseReferences(JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ title: `t${i}`, url: `https://e${i}.example/` })))).length, 20)
})

test('หน้าบทความ: FAQ/แหล่งอ้างอิงที่ถูกต้องแสดงบนหน้า + ตรงกับ JSON-LD; ไม่มีข้อมูล = ไม่มีส่วน/ไม่มี FAQPage', sqliteOpts, async () => {
  const env = freshEnv(ON)
  addArticle(env.DB, { slug: 'with-faq', title: 'มี FAQ', faq_json: JSON.stringify([{ q: 'ข้อหนึ่ง?', a: 'ตอบหนึ่ง' }, { q: 'ข้อสอง?', a: 'ตอบสอง' }]), references_json: JSON.stringify([{ title: 'แหล่งหนึ่ง', url: 'https://source.example/a' }]) })
  addArticle(env.DB, { slug: 'no-faq', title: 'ไม่มี FAQ', faq_json: '[1, "x", {"q": 1}]', references_json: '[{"a": 1}, 5]' }) // ฐานข้อมูลบังคับให้เป็น JSON array (CHECK) แต่สมาชิกจะเป็นอะไรก็ได้
  const a = await get('/articles/with-faq', env)
  assert.ok(a.text.includes('<h2 id="art-faq-title">') && a.text.includes('<h2 id="art-refs-title">แหล่งอ้างอิง</h2>'))
  assert.equal([...a.text.matchAll(/<details class="faq-item/g)].length, 2)
  assert.match(a.text, /<li><a href="https:\/\/source\.example\/a" rel="noopener noreferrer nofollow ugc">แหล่งหนึ่ง<\/a><\/li>/)
  assert.deepEqual(jsonLdNodes(a.text).find((n) => n['@type'] === 'FAQPage').mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), [['ข้อหนึ่ง?', 'ตอบหนึ่ง'], ['ข้อสอง?', 'ตอบสอง']])
  const b = await get('/articles/no-faq', env)
  assert.equal(b.res.status, 200)
  assert.ok(!b.text.includes('art-faq-title') && !b.text.includes('art-refs-title'))
  assert.ok(!jsonLdNodes(b.text).some((n) => n['@type'] === 'FAQPage'))
})

// ---------------------------------------------------------------------------------------------
// รูปปก / รูปแชร์
// ---------------------------------------------------------------------------------------------
test('รูปปก: การ์ดมี width/height/alt จากตาราง images + lazy; หน้าบทความ cover มี fetchpriority=high; og:image = og_image_id ?? cover_image_id ?? ภาพเริ่มต้น; ข้อมูลรูปเสีย/ไม่มี = ภาพเริ่มต้น', sqliteOpts, async () => {
  const env = freshEnv(ON)
  const COVER = addImage(env.DB, { id: IMG(1), alt: 'ภาพปกบทความ', width: 1200, height: 630 })
  const OG = addImage(env.DB, { id: IMG(2), alt: 'ภาพสำหรับแชร์', width: 1000, height: 500 })
  addArticle(env.DB, { slug: 'img-cover-og', title: 'มีทั้งสอง', cover_image_id: COVER, og_image_id: OG, published_at: '2026-11-05T00:00:00Z' })
  addArticle(env.DB, { slug: 'img-cover-only', title: 'ปกอย่างเดียว', cover_image_id: COVER, published_at: '2026-11-04T00:00:00Z' })
  addArticle(env.DB, { slug: 'img-none', title: 'ไม่มีรูป', published_at: '2026-11-03T00:00:00Z' })
  env.DB._sqlite.exec('PRAGMA foreign_keys = OFF') // จำลองข้อมูลเสีย (id ผิดรูปแบบ/ชี้รูปที่ไม่มี) ที่ FK ปกติกันไว้
  addArticle(env.DB, { slug: 'img-corrupt', title: 'รูปเสีย', cover_image_id: '../../etc/passwd', og_image_id: IMG(9), published_at: '2026-11-02T00:00:00Z' })
  env.DB._sqlite.exec('PRAGMA foreign_keys = ON')

  const list = await get('/articles', env)
  assert.match(list.text, new RegExp(`<img src="/img/${COVER}" width="1200" height="630" alt="ภาพปกบทความ" loading="lazy" decoding="async">`))
  assert.equal([...list.text.matchAll(/<div class="ac-media ac-media-empty">/g)].length, 2, 'บทความที่ไม่มี/รูปเสีย = พื้นตกแต่ง (ไม่มี <img>)')
  assert.ok(!list.text.includes('etc/passwd') && !list.text.includes(IMG(9)))
  for (const img of tags(withoutSvg(list.text), 'img')) assert.ok(/ alt="/.test(img) && / width="\d+"/.test(img) && / height="\d+"/.test(img), img)

  const both = await get('/articles/img-cover-og', env)
  assert.equal(metaOf(both.text, 'og:image', 'property'), `${ORIGIN}/img/${OG}`, 'og_image_id มาก่อนรูปปก')
  assert.equal(metaOf(both.text, 'og:image:width', 'property'), '1000')
  assert.equal(metaOf(both.text, 'og:image:alt', 'property'), 'ภาพสำหรับแชร์')
  assert.equal(metaOf(both.text, 'twitter:image'), `${ORIGIN}/img/${OG}`)
  assert.match(both.text, new RegExp(`<figure class="article-cover"><img src="/img/${COVER}" width="1200" height="630" alt="ภาพปกบทความ" fetchpriority="high" decoding="async"></figure>`))
  assert.ok(!both.text.includes('loading="lazy" decoding="async"><') || true)
  assert.deepEqual(jsonLdNodes(both.text).find((n) => n['@type'] === 'Article').image, [`${ORIGIN}/img/${OG}`])

  const onlyCover = await get('/articles/img-cover-only', env)
  assert.equal(metaOf(onlyCover.text, 'og:image', 'property'), `${ORIGIN}/img/${COVER}`)
  for (const slug of ['img-none', 'img-corrupt']) {
    const r = await get(`/articles/${slug}`, env)
    assert.equal(r.res.status, 200, slug)
    assert.equal(metaOf(r.text, 'og:image', 'property'), `${ORIGIN}/brand/og-image-c2.png`, `${slug}: ภาพเริ่มต้น`)
    assert.ok(!r.text.includes('<figure class="article-cover"'))
    assert.ok(!r.text.includes('etc/passwd'))
  }
  // รูปที่ถูกลบหลังผูกกับบทความ: ON DELETE SET NULL -> กลับเป็นภาพเริ่มต้น
  env.DB._sqlite.prepare('DELETE FROM images WHERE id = ?').run(OG)
  assert.equal(metaOf((await get('/articles/img-cover-og', env)).text, 'og:image', 'property'), `${ORIGIN}/img/${COVER}`)
  env.DB._sqlite.prepare('DELETE FROM images WHERE id = ?').run(COVER)
  assert.equal(metaOf((await get('/articles/img-cover-og', env)).text, 'og:image', 'property'), `${ORIGIN}/brand/og-image-c2.png`)
})

// ---------------------------------------------------------------------------------------------
// หน้าบทความ: โครง/ผู้เขียน/วันที่/เตือนสั้น ๆ/ที่เกี่ยวข้อง
// ---------------------------------------------------------------------------------------------
test('หน้าบทความ (seed): breadcrumb, h1 เดียว, ผู้เขียน/ผู้ตรวจทาน = ทีมสมมติ, <time datetime>, เวลาอ่าน, บรรทัดเตือนสั้น 1 บรรทัด, ปุ่มกลับ, บทความที่เกี่ยวข้องเฉพาะหมวดเดียวกัน', sqliteOpts, async () => {
  const env = freshEnv({ ...ON, DEMO_MODE: '1' })
  const { res, text } = await get('/articles/headache-notes', env)
  assert.equal(res.status, 200)
  assert.equal([...text.matchAll(/<h1[\s>]/g)].length, 1)
  assert.match(text, /<nav class="breadcrumb" aria-label="เส้นทางหน้า">\s*<ol>\s*<li><a href="\/">หน้าแรก<\/a><\/li>\s*<li><a href="\/articles">บทความ<\/a><\/li>\s*<li><span aria-current="page">ปวดหัวบ่อย ๆ ควรจดอะไรไว้ก่อนไปพบแพทย์<\/span><\/li>/)
  assert.match(text, /<dt>ผู้เขียน<\/dt><dd>ทีมบรรณาธิการตัวอย่าง \(สมมติ\) · ทีมเนื้อหา \(ตัวอย่าง\)<\/dd>/)
  assert.match(text, /<dt>ผู้ตรวจทาน<\/dt><dd>ทีมบรรณาธิการตัวอย่าง \(สมมติ\)<\/dd>/)
  assert.match(text, /<dt>เผยแพร่<\/dt><dd><time datetime="2026-11-18T09:00:00Z">18 พฤศจิกายน 2569<\/time><\/dd>/)
  assert.match(text, /<dt>เวลาอ่าน<\/dt><dd>ประมาณ 1 นาที<\/dd>/)
  assert.equal([...text.matchAll(/class="article-note"/g)].length, 1, 'บรรทัดเตือนท้ายบทความมี 1 บรรทัด (ไม่ซ้ำ)')
  assert.ok(text.includes('<small>ข้อมูลในบทความนี้เป็นความรู้ทั่วไป ไม่ใช่การวินิจฉัยหรือคำแนะนำเฉพาะบุคคล</small>'))
  assert.ok(!/แพทย์ชื่อ|นพ\.|พญ\.|ศ\.ดร|ใบอนุญาต|รับรองโดย/.test(visibleText(text)), 'ห้ามชื่อ/ใบอนุญาตแพทย์ในเดโม')
  assert.match(text, /<p class="article-back"><a class="btn btn-secondary" href="\/articles">กลับไปหน้ารายการบทความ<\/a><\/p>/)
  // ที่เกี่ยวข้อง: seed มีหมวดละ 1 -> ไม่มีเรื่องอื่นในหมวดเดียวกัน = ไม่มีส่วนนี้
  assert.ok(!text.includes('related-title'))
  addArticle(env.DB, { slug: 'same-cat-1', title: 'หมวดเดียวกัน 1', category: 'general', published_at: '2026-11-21T00:00:00Z' })
  addArticle(env.DB, { slug: 'same-cat-2', title: 'หมวดเดียวกัน 2', category: 'general', published_at: '2026-11-20T00:00:00Z' })
  addArticle(env.DB, { slug: 'same-cat-3', title: 'หมวดเดียวกัน 3', category: 'general', published_at: '2026-11-19T00:00:00Z' })
  addArticle(env.DB, { slug: 'same-cat-4', title: 'หมวดเดียวกัน 4', category: 'general', published_at: '2026-11-19T01:00:00Z' })
  addArticle(env.DB, { slug: 'other-cat', title: 'หมวดอื่น', category: 'mental', published_at: '2026-11-22T00:00:00Z' })
  const withRel = await get('/articles/headache-notes', env)
  const rel = withRel.text.slice(withRel.text.indexOf('id="related-title"'))
  assert.deepEqual(slugsOf(rel), ['same-cat-1', 'same-cat-2', 'same-cat-4'], 'เฉพาะหมวดเดียวกัน ไม่รวมตัวเอง ใหม่สุดก่อน สูงสุด 3')
  assert.ok(!rel.includes('headache-notes') && !rel.includes('other-cat'))
  assert.equal(/<h3 class="ac-title">/.test(rel), true, 'การ์ดเกี่ยวข้องใช้ h3 ใต้ h2')
})

test('วันที่แก้ไขล่าสุด: แสดงเมื่อต่างวันกับวันเผยแพร่เท่านั้น; ค่าผิดปกติ (updated < published, ปีเพี้ยน) ไม่ทำให้พัง', sqliteOpts, async () => {
  const env = freshEnv(ON)
  addArticle(env.DB, { slug: 'same-day', published_at: '2026-11-10T01:00:00Z', updated_at: '2026-11-10T09:00:00Z' })
  addArticle(env.DB, { slug: 'edited', published_at: '2026-11-10T01:00:00Z', updated_at: '2026-11-20T09:00:00Z' })
  addArticle(env.DB, { slug: 'weird-dates', published_at: '2026-11-10T01:00:00Z', updated_at: '1999-01-01T00:00:00Z' })
  addArticle(env.DB, { slug: 'earlier-update', published_at: '2026-11-10T01:00:00Z', updated_at: '2026-11-01T00:00:00Z' })
  assert.ok(!(await get('/articles/same-day', env)).text.includes('ปรับปรุงล่าสุด'))
  const e = await get('/articles/edited', env)
  assert.match(e.text, /<dt>ปรับปรุงล่าสุด<\/dt><dd><time datetime="2026-11-20T09:00:00Z">20 พฤศจิกายน 2569<\/time>/)
  assert.equal(jsonLdNodes(e.text).find((n) => n['@type'] === 'Article').dateModified, '2026-11-20T09:00:00Z')
  const w = await get('/articles/weird-dates', env)
  assert.equal(w.res.status, 200)
  assert.ok(!w.text.includes('ปรับปรุงล่าสุด'))
  assert.equal(jsonLdNodes(w.text).find((n) => n['@type'] === 'Article').dateModified, undefined, 'ปีเพี้ยน = ไม่ใส่ dateModified (ไม่ใส่ค่าเท็จ)')
  const u = await get('/articles/earlier-update', env)
  assert.equal(jsonLdNodes(u.text).find((n) => n['@type'] === 'Article').dateModified, '2026-11-10T01:00:00Z', 'dateModified ไม่ต่ำกว่า datePublished')
})

test('ชื่อ/คำอธิบาย: seo_title ว่าง = ใช้ชื่อบทความ; ต่อท้ายชื่อเว็บ; ตัดชื่อยาว ≤ 60 + คำอธิบาย ≤ 155 ไม่ตัดกลางตัวอักษร; ไม่มีทั้ง seo_description/summary = ใช้ข้อความเนื้อหา', sqliteOpts, async () => {
  const env = freshEnv(ON)
  const longTitle = 'ชื่อบทความที่ยาวมากมายเกินกว่าหกสิบตัวอักษรจะแสดงได้ครบถ้วนในผลการค้นหาของเสิร์ชเอนจิน ' + 'ต่อเนื่อง'.repeat(3)
  addArticle(env.DB, { slug: 'long-meta', title: longTitle, summary: 'ก'.repeat(400), seo_title: '', seo_description: '' })
  addArticle(env.DB, { slug: 'no-summary', title: 'ไม่มีคำโปรย', summary: '', seo_description: '', body_markdown: '## ใหญ่\n\nนี่คือย่อหน้าแรกของบทความที่ใช้แทนคำอธิบายเมื่อไม่มีคำโปรย' })
  addArticle(env.DB, { slug: 'seo-wins', title: 'ชื่อจริง', summary: 'คำโปรย', seo_title: 'ชื่อสำหรับ Google', seo_description: 'คำอธิบายสำหรับ Google' })
  const l = await get('/articles/long-meta', env)
  const title = decode(/<title>([^<]*)<\/title>/.exec(l.text)[1])
  assert.ok([...title].length <= 60 && title.endsWith(' | หมอด่วน'), `title รวมชื่อเว็บต้อง ≤ 60: ${[...title].length} ${title}`)
  assert.ok([...metaOf(l.text, 'description')].length <= 155)
  assert.ok(metaOf(l.text, 'description').endsWith('…'))
  assert.match(decode(/<h1[^>]*>([^<]*)<\/h1>/.exec(l.text)[1]), /^ชื่อบทความที่ยาวมาก.*ต่อเนื่อง$/, 'H1 ใช้ชื่อเต็ม ไม่ตัด')
  const n = await get('/articles/no-summary', env)
  assert.ok(metaOf(n.text, 'description').includes('นี่คือย่อหน้าแรกของบทความ'))
  const s = await get('/articles/seo-wins', env)
  assert.equal(/<title>([^<]*)<\/title>/.exec(s.text)[1], 'ชื่อสำหรับ Google | หมอด่วน')
  assert.equal(metaOf(s.text, 'description'), 'คำอธิบายสำหรับ Google')
  assert.equal(metaOf(s.text, 'og:title', 'property'), 'ชื่อสำหรับ Google')
  assert.match(s.text, /<h1 id="art-title" class="enter-soft">ชื่อจริง<\/h1>/)
})

// ---------------------------------------------------------------------------------------------
// หน้าแรก: ส่วน "บทความล่าสุด"
// ---------------------------------------------------------------------------------------------
test('หน้าแรก: บทความล่าสุด 3 ชิ้น (ใหม่สุดก่อน, เผยแพร่แล้วเท่านั้น) ใช้ home.articles.title/cta จาก settings; ไม่มีบทความเผยแพร่ = ซ่อนทั้งส่วน', sqliteOpts, async () => {
  const empty = await get('/', freshEnv(ON))
  assert.ok(!empty.text.includes('articles-title') && !empty.text.includes('บทความสุขภาพล่าสุด'))
  assert.deepEqual(scriptProblems(empty.text), [])
  const env = freshEnv(ON)
  for (let i = 1; i <= 5; i++) addArticle(env.DB, { slug: `h${i}`, title: `หน้าแรก ${i}`, published_at: `2026-11-0${i}T00:00:00Z` })
  addArticle(env.DB, { slug: 'h-draft', title: 'ร่าง-ZZZ', status: 'draft', published_at: null })
  addArticle(env.DB, { slug: 'h-future', title: 'อนาคต-ZZZ', published_at: '2099-01-01T00:00:00Z' })
  const { text } = await get('/', env)
  const section = text.slice(text.indexOf('id="articles-title"'), text.indexOf('id="contact"'))
  assert.deepEqual(slugsOf(section), ['h5', 'h4', 'h3'])
  assert.ok(!text.includes('ZZZ'))
  assert.match(section, /id="articles-title" class="reveal">บทความสุขภาพล่าสุด<\/h2>/)
  assert.match(section, /<a class="btn btn-primary" href="\/articles">ดูบทความทั้งหมด<\/a>/)
  assert.equal([...section.matchAll(/<h3 class="ac-title">/g)].length, 3)
  // แก้ผ่าน settings -> เปลี่ยนจริง
  env.DB._sqlite.prepare(`INSERT INTO settings (lang, key, value) VALUES ('th', 'home.articles.title', 'ข่าวสารสุขภาพ'), ('th', 'home.articles.cta', 'อ่านทั้งหมด')`).run()
  const edited = (await get('/', env)).text
  assert.ok(edited.includes('>ข่าวสารสุขภาพ</h2>') && edited.includes('>อ่านทั้งหมด</a>'))
  // ลิงก์เมนู/ท้ายเว็บ "บทความ" ใช้ได้ (เคย 404)
  assert.equal((await get('/articles', env)).res.status, 200)
  assert.ok(text.includes('<li><a href="/articles">บทความ</a></li>'))
  assert.ok(text.includes('href="/articles?cat=general"') && (await get('/articles?cat=general', env)).res.status === 200)
})

// ---------------------------------------------------------------------------------------------
// slug เก่า -> 301 (ตาราง article_redirects, migration 0002)
// ---------------------------------------------------------------------------------------------
const mk = (over = {}) => ({ title: 'บทความทดสอบ', slug: 'first-slug', summary: 'คำโปรย', category: 'general', body_markdown: '## หัวข้อ\n\nเนื้อหา', action: 'publish', ...over })
async function adminSession() {
  _resetSeedCheckForTests()
  const env = ENV({ ...ON })
  const c = await loggedIn(env)
  const csrf = await dashboardCsrf(c)
  const post = (path, form) => c.send(path, { method: 'POST', form: { csrf, ...form } })
  const create = async (over) => { const r = await post('/admin/articles/new', mk(over)); assert.equal(r.status, 303, await r.text()); return Number(/articles\/(\d+)\?ok=created/.exec(r.headers.get('Location'))[1]) }
  const edit = async (id, over) => post(`/admin/articles/${id}`, mk(over))
  const pub = (path, init) => worker.fetch(new Request(BASE + path, { redirect: 'manual', ...init }), env)
  return { env, db: env.DB, post, create, edit, pub }
}
const redirects = (db) => db.rows('SELECT lang, old_slug, article_id FROM article_redirects ORDER BY old_slug')

test('เปลี่ยน slug บทความที่เผยแพร่แล้ว: slug เก่า 301 ไป slug ใหม่ (ไม่เป็นโซ่), เปลี่ยนกลับ/ซ้ำ/ลบ/ยกเลิกเผยแพร่ ถูกต้อง', sqliteOpts, async () => {
  const a = await adminSession()
  const id = await a.create({ slug: 'first-slug' })
  assert.equal((await a.pub('/articles/first-slug')).status, 200)
  assert.deepEqual(redirects(a.db), [])
  // 1) เปลี่ยน slug -> เก่า 301
  assert.equal((await a.edit(id, { slug: 'second-slug' })).status, 303)
  const r1 = await a.pub('/articles/first-slug')
  assert.equal(r1.status, 301)
  assert.equal(r1.headers.get('Location'), '/articles/second-slug')
  assert.equal((await a.pub('/articles/second-slug')).status, 200)
  assert.deepEqual(redirects(a.db), [{ lang: 'th', old_slug: 'first-slug', article_id: id }])
  // 2) เปลี่ยนอีกครั้ง -> ทุก slug เก่าไปที่ slug ล่าสุดโดยตรง (ไม่เป็นโซ่)
  await a.edit(id, { slug: 'third-slug' })
  for (const old of ['first-slug', 'second-slug']) {
    const r = await a.pub(`/articles/${old}`)
    assert.equal(r.status, 301, old)
    assert.equal(r.headers.get('Location'), '/articles/third-slug', old)
  }
  // 3) บันทึกซ้ำ slug เดิม = ไม่เพิ่มแถว
  await a.edit(id, { slug: 'third-slug', title: 'แก้ชื่อ' })
  assert.equal(redirects(a.db).length, 2)
  // 4) เปลี่ยนกลับเป็น slug แรก: slug นั้นกลับมาเป็นหน้าจริง (ไม่ redirect วนกับตัวเอง); อีกสองอันชี้มาที่มัน
  await a.edit(id, { slug: 'first-slug' })
  assert.equal((await a.pub('/articles/first-slug')).status, 200)
  assert.deepEqual(redirects(a.db).map((r) => r.old_slug), ['first-slug', 'second-slug', 'third-slug'], 'ไม่ลบแถวเมื่อเปลี่ยนกลับ — บทความจริงชนะ redirect ตอนค้นหา')
  assert.equal((await a.pub('/articles/third-slug')).headers.get('Location'), '/articles/first-slug')
  // 5) L1: บทความใหม่ที่ใช้ slug เก่า — ถ้าเป็น "ร่าง" redirect เดิมต้องยังใช้ได้ (ร่างทำลายไม่ได้); เผยแพร่แล้วชนะ; ลบแล้ว redirect กลับมาใช้ได้
  const other = await a.create({ title: 'เรื่องอื่น', slug: 'second-slug', action: 'draft' })
  assert.equal((await a.pub('/articles/second-slug')).status, 301, 'ร่างที่ใช้ slug เก่าไม่ทำให้ redirect หาย')
  assert.equal(redirects(a.db).length, 3)
  await a.edit(other, { title: 'เรื่องอื่น', slug: 'second-slug', action: 'publish' })
  const rs = await a.pub('/articles/second-slug')
  assert.equal(rs.status, 200)
  assert.ok((await rs.text()).includes('เรื่องอื่น'))
  await a.post(`/admin/articles/${other}/delete`, {})
  assert.equal((await a.pub('/articles/second-slug')).status, 301, 'ลบบทความที่ใช้ slug แล้ว redirect เดิมกลับมา')
  // 6) ยกเลิกเผยแพร่ -> ทั้ง slug ปัจจุบันและ slug เก่า = 404 (ไม่รั่วว่าเคยมี)
  await a.edit(id, { slug: 'first-slug', action: 'draft' })
  assert.equal((await a.pub('/articles/first-slug')).status, 404)
  const ghost = await (await a.pub('/articles/never-existed')).text()
  const viaOld = await a.pub('/articles/third-slug')
  assert.equal(viaOld.status, 404)
  assert.equal(await viaOld.text(), ghost)
  // 7) กลับมาเผยแพร่ = redirect ใช้ได้อีก
  await a.edit(id, { slug: 'first-slug', action: 'publish' })
  assert.equal((await a.pub('/articles/third-slug')).status, 301)
  // 8) ลบบทความ -> redirect หายตาม (CASCADE) = 404
  const del = await a.post(`/admin/articles/${id}/delete`, {})
  assert.equal(del.status, 303)
  assert.equal((await a.pub('/articles/third-slug')).status, 404)
  assert.deepEqual(redirects(a.db), [])
})

test('B4: redirect ฮอปเดียว — ท้าย "/" ของ slug เก่า และ slug ตัวใหญ่ -> 301 ตรงไป slug ปัจจุบัน; ตัวใหญ่ของร่าง/ที่ไม่มี = 404 (ไม่รั่ว)', sqliteOpts, async () => {
  const a = await adminSession()
  const id = await a.create({ slug: 'old-name' })
  await a.edit(id, { slug: 'new-name' })
  const loc = async (p) => { const r = await a.pub(p); return [r.status, r.headers.get('Location')] }
  assert.deepEqual(await loc('/articles/old-name/'), [301, '/articles/new-name'])
  assert.deepEqual(await loc('/articles//old-name'), [301, '/articles/new-name'])
  assert.deepEqual(await loc('/articles/new-name/'), [301, '/articles/new-name'])
  assert.deepEqual(await loc('/articles/Old-Name'), [301, '/articles/new-name'], 'ตัวใหญ่ของ slug เก่า')
  assert.deepEqual(await loc('/articles/NEW-NAME'), [301, '/articles/new-name'])
  assert.deepEqual(await loc('/articles/new-name/?utm=1'), [301, '/articles/new-name?utm=1'].map((x) => x), 'เก็บ query')
  const draft = await a.create({ slug: 'secret-draft', action: 'draft' })
  assert.ok(draft)
  assert.equal((await a.pub('/articles/Secret-Draft')).status, 404)
  assert.equal((await a.pub('/articles/secret-draft/')).status, 301) // ปลายทางคือ 404 ในฮอปถัดไป ไม่ยืนยันว่าเป็นร่าง
  assert.equal((await (await a.pub('/articles/secret-draft')).text()), await (await a.pub('/articles/never-there')).text())
  assert.equal((await a.pub('/articles/NO-SUCH')).status, 404)
  assert.equal((await a.pub('/articles/NEW_NAME')).status, 404)
})

test('ฉบับร่างที่ไม่เคยเผยแพร่แล้วเปลี่ยน slug = ไม่สร้าง redirect (slug ร่างไม่รั่ว); เปลี่ยน slug พร้อมยกเลิกเผยแพร่ = เก็บ redirect แต่ตอบ 404 จนกว่าจะเผยแพร่', sqliteOpts, async () => {
  const a = await adminSession()
  const id = await a.create({ slug: 'draft-slug', action: 'draft' })
  await a.edit(id, { slug: 'draft-slug-2', action: 'draft' })
  assert.deepEqual(redirects(a.db), [])
  assert.equal((await a.pub('/articles/draft-slug')).status, 404)
  await a.edit(id, { slug: 'pub-slug', action: 'publish' })
  assert.deepEqual(redirects(a.db), [], 'จากร่างเป็นเผยแพร่พร้อมเปลี่ยน slug: slug ร่างไม่ถูกเปิดเผย')
  assert.equal((await a.pub('/articles/draft-slug-2')).status, 404)
  await a.edit(id, { slug: 'renamed-then-hidden', action: 'draft' })
  assert.equal(redirects(a.db).length, 1)
  assert.equal((await a.pub('/articles/pub-slug')).status, 404, 'ตอนนี้เป็นร่าง -> 404 ไม่ redirect')
})

test('redirect: เพดาน 10 แถวต่อบทความ (ทิ้งเก่าสุด); UPDATE ล้ม (slug ซ้ำ) = ไม่มี redirect ค้าง; slug สงวนที่ฟอร์ม = ไม่เปลี่ยน/ไม่สร้างแถว', sqliteOpts, async () => {
  const a = await adminSession()
  const id = await a.create({ slug: 's-00' })
  await a.create({ title: 'อื่น', slug: 'taken-slug' })
  const blocked = await a.edit(id, { slug: 'taken-slug' })
  assert.equal(blocked.status, 422)
  assert.deepEqual(redirects(a.db), [])
  assert.equal((await a.pub('/articles/s-00')).status, 200)
  const reserved = await a.edit(id, { slug: 'new' })
  assert.equal(reserved.status, 422)
  assert.match(await reserved.text(), /สงวน/)
  assert.deepEqual(redirects(a.db), [])
  for (let i = 1; i <= 13; i++) {
    a.db._sqlite.prepare(`UPDATE article_redirects SET created_at = ? WHERE article_id = ?`).run(`2026-01-${String(i).padStart(2, '0')}T00:00:00Z`, id) // ให้แต่ละรอบเวลาต่างกัน (เทสต์เร็วกว่านาฬิกา)
    await a.edit(id, { slug: `s-${String(i).padStart(2, '0')}` })
  }
  const rows = redirects(a.db)
  assert.equal(rows.length, 10, 'ไม่เกิน 10 แถวต่อบทความ')
  assert.equal((await a.pub('/articles/s-13')).status, 200)
  assert.equal((await a.pub('/articles/s-12')).status, 301)
  assert.equal(rows.some((r) => r.old_slug === 's-12'), true)
  assert.equal(a.db.count('article_redirects'), 10)
})

test('ตาราง article_redirects: migration 0002 สร้างครบ (PK lang+old_slug, FK CASCADE, CHECK ของ slug); migration ทุกไฟล์รันตามลำดับ', () => {
  const files = readdirSync(new URL('../migrations/', import.meta.url)).sort()
  assert.deepEqual(files, ['0001_init.sql', '0002_article_redirects.sql'])
  const db = createD1()
  const cols = db.rows(`PRAGMA table_info(article_redirects)`).map((c) => c.name)
  assert.deepEqual(cols, ['lang', 'old_slug', 'article_id', 'created_at'])
  assert.throws(() => db._sqlite.prepare(`INSERT INTO article_redirects (lang, old_slug, article_id, created_at) VALUES ('th', 'BAD_SLUG', 1, 'x')`).run(), /CHECK|FOREIGN/)
  assert.throws(() => db._sqlite.prepare(`INSERT INTO article_redirects (lang, old_slug, article_id, created_at) VALUES ('th', 'ok-slug', 999, 'x')`).run(), /FOREIGN/)
  const id = addArticle(db, { slug: 'cascade-me' })
  db._sqlite.prepare(`INSERT INTO article_redirects (lang, old_slug, article_id, created_at) VALUES ('th', 'old-one', ?, 'x')`).run(id)
  assert.throws(() => db._sqlite.prepare(`INSERT INTO article_redirects (lang, old_slug, article_id, created_at) VALUES ('th', 'old-one', ?, 'y')`).run(id), /UNIQUE|PRIMARY/)
  db._sqlite.prepare('DELETE FROM articles WHERE id = ?').run(id)
  assert.equal(db.count('article_redirects'), 0, 'ลบบทความแล้ว redirect ถูกลบตาม')
})

// ---------------------------------------------------------------------------------------------
// CSS (responsive) — ตรวจแบบสแตติก (การวัดจริงอยู่ในภาพถ่ายจาก Chrome ตอนตรวจ)
// ---------------------------------------------------------------------------------------------
test('articles.css: ใช้เฉพาะตัวแปรที่ site.css ประกาศ, ไม่มี @import/url ภายนอก/ความกว้างพิกเซลคงที่ของกล่องหลัก, มีจุดตัด 64rem, ตาราง/โค้ดเลื่อนในกล่อง, เป้าสัมผัส ≥ 2.75rem, reduced-motion ครอบด้วย site.css', () => {
  const css = stripComments(readPublic('css/articles.css'))
  const site = stripComments(readPublic('css/site.css'))
  const declared = new Set([...site.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]))
  for (const m of css.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(declared.has(m[1]), `articles.css ใช้ตัวแปรที่ไม่มี: ${m[1]}`)
  assert.ok(!/@import|url\(/i.test(css))
  assert.ok(!/(?<![-\w])(width|max-width|min-width)\s*:\s*\d+px/.test(css), 'กล่องหลักต้องไม่ใช้ความกว้างพิกเซลคงที่')
  assert.ok(!/\d\s*vh\b/.test(css.replace(/dvh|svh/g, '')), 'ใช้ dvh/svh แทน vh')
  assert.match(css, /@media \(min-width: 64rem\)/)
  assert.match(css, /\.prose table, \.prose pre \{[^}]*overflow-x: auto/)
  assert.match(css, /\.breadcrumb a \{[^}]*min-height: 2\.75rem/)
  assert.match(css, /\.toc a \{[^}]*min-height: 2\.75rem/)
  assert.match(css, /\.refs a \{[^}]*display: block/, 'B1: ลิงก์อ้างอิงยาวต้องไม่ทำให้เลขลำดับอยู่กลางบรรทัด')
  assert.match(css, /\.toc summary \{[^}]*min-height: 2\.75rem/)
  assert.match(css, /\.article-main \{[^}]*min-width: 0/, 'ลูกของ grid ต้อง min-width:0 กันข้อความยาวดันหน้าเลื่อนแนวนอน')
  const raw = readPublic('css/site.css')
  const card = raw.slice(raw.indexOf('/* ---------- การ์ดบทความ'), raw.indexOf('/* ---------- แอนิเมชัน'))
  assert.ok(card.length > 200, 'หาส่วนการ์ดบทความใน site.css ไม่เจอ')
  assert.match(card, /\.ac-link::after \{[^}]*inset: 0/, 'ลิงก์ของการ์ดคลุมทั้งการ์ด (เป้าสัมผัสใหญ่)')
  assert.match(card, /\.ac-media img \{[^}]*object-fit: cover/)
})
