// สคีมา D1 (migrations/0001_init.sql), seed/reset ที่ผูก marker ใน DB (M1/L2), ensureSeeded — ทดสอบด้วย SQLite จริงผ่าน node:sqlite
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createD1, HAS_SQLITE } from './helpers/d1.mjs'
import { DEFAULT_SETTINGS, SEED_ARTICLES, DemoResetRefused, EDITABLE_SETTING_KEYS, isEditableSettingKey, renderSeedBody, resetDemo, seedIfEmpty } from '../src/seed.mjs'
import { ensureSeeded, getSettings, listPublishedArticles, getPublishedArticle, countPublishedArticles, _resetSeedCheckForTests } from '../src/db.mjs'
import { RENDER_VERSION } from '../src/markdown.mjs'

const opts = { skip: HAS_SQLITE ? false : 'ไม่มี node:sqlite (ต้อง Node 22.5+)' }
const DEMO = { DEMO_MODE: '1' }
const now = () => new Date().toISOString()

function insertArticle(db, over = {}) {
  const a = { slug: 'ok-slug', refs: '[]', faq: '[]', ...over }
  return db.prepare(
    `INSERT INTO articles (slug, title, category, references_json, faq_json, updated_at) VALUES (?, 't', 'general', ?, ?, ?)`,
  ).bind(a.slug, a.refs, a.faq, now()).run()
}
const insertImage = (db, mime, data, id = 'i1') =>
  db.prepare('INSERT INTO images (id, mime, data, created_at) VALUES (?, ?, ?, ?)').bind(id, mime, data, now()).run()
const rejects = (p, re = /CHECK|constraint/i) => assert.rejects(p, re)

// ---------------------------------------------------------------------------------------------
test('สคีมา L3: sessions มี created_at/last_used/csrf_hash; login_attempts เก็บ ip_hash ไม่มีคอลัมน์ ip ดิบ', opts, () => {
  const db = createD1()
  const cols = (t) => db.rows(`PRAGMA table_info(${t})`).map((c) => c.name)
  assert.deepEqual(cols('sessions').sort(), ['created_at', 'csrf_hash', 'expires_at', 'last_used', 'token_hash'])
  assert.deepEqual(cols('login_attempts').sort(), ['at', 'ip_hash'])
  assert.ok(!cols('login_attempts').includes('ip'))
  assert.ok(cols('articles').includes('render_version'))
  const idx = db.rows(`SELECT name FROM sqlite_master WHERE type='index'`).map((r) => r.name)
  assert.ok(idx.includes('idx_login_attempts_at'), 'ต้องมี index ตาม at ไว้ลบแถวเก่า')
})

test('สคีมา L3: images รับเฉพาะ image/webp และ BLOB 1 ไบต์ ถึง 409,600', opts, async () => {
  const db = createD1()
  await insertImage(db, 'image/webp', new Uint8Array(10), 'a')
  await insertImage(db, 'image/webp', new Uint8Array(409600), 'b')
  await rejects(insertImage(db, 'image/webp', new Uint8Array(409601), 'c'))
  await rejects(insertImage(db, 'image/webp', new Uint8Array(0), 'd'))
  await rejects(insertImage(db, 'image/svg+xml', new Uint8Array(10), 'e'))
  await rejects(insertImage(db, 'image/png', new Uint8Array(10), 'f'))
  await rejects(insertImage(db, 'IMAGE/WEBP', new Uint8Array(10), 'g'))
  await rejects(insertImage(db, 'image/webp', 'ข้อความไม่ใช่ blob', 'h')) // typeof(data) ต้องเป็น blob
  assert.equal(db.count('images'), 2)
})

test('สคีมา L3: slug ต้องเป็น ^[a-z0-9]+(-[a-z0-9]+)*$ ยาว 1-100 (GLOB)', opts, async () => {
  const db = createD1()
  for (const slug of ['a', 'abc', 'a-b', 'a1-b2-c3', '123', 'x'.repeat(100)]) await insertArticle(db, { slug })
  const bad = ['', 'A', 'Abc', 'a_b', 'a b', '-a', 'a-', 'a--b', 'ก', 'a/b', 'a.b', 'a%20b', 'x'.repeat(101), "a'b", 'a\nb',
    'a\0b', 'a\0', '\0a', '\0', 'abc\0-def', 'ok\0../etc', 'a\u200bb', 'a\tb']
  for (const slug of bad) await rejects(insertArticle(db, { slug }), /CHECK|constraint/i)
  // UNIQUE(lang, slug) ยังทำงาน
  await rejects(insertArticle(db, { slug: 'abc' }), /UNIQUE|constraint/i)
})

test('สคีมา L3: references_json / faq_json ต้องเป็น JSON array ที่ถูกต้อง; render_version ค่าเริ่มต้น 1', opts, async () => {
  const db = createD1()
  await insertArticle(db, { slug: 'ok1', refs: '[]', faq: '[{"q":"a?","a":"b"}]' })
  for (const [k, v] of [['refs', '{bad'], ['refs', ''], ['refs', '{}'], ['refs', '"x"'], ['faq', 'nope'], ['faq', '{"a":1}'], ['faq', 'null']]) {
    await rejects(insertArticle(db, { slug: 'x' + Math.random().toString(36).slice(2, 6), [k]: v }), /CHECK|constraint|malformed/i)
  }
  assert.equal(db.rows(`SELECT render_version AS v FROM articles WHERE slug='ok1'`)[0].v, 1)
})

// ---------------------------------------------------------------------------------------------
test('โหมดปกติ (ไม่ตั้ง DEMO_MODE): ensureSeeded ไม่ seed ไม่แตะ DB และหน้าใช้ค่าเริ่มต้นในโค้ด', opts, async () => {
  _resetSeedCheckForTests()
  const db = createD1()
  assert.equal(await ensureSeeded(db, {}), false)
  assert.equal(await ensureSeeded(db, { DEMO_MODE: '0' }), false)
  assert.equal(await ensureSeeded(db, { DEMO_MODE: 'true' }), false) // ต้องเป็น '1' เท่านั้น
  assert.equal(db._log.prepared.length, 0, 'ไม่ควรมีคิวรีใด ๆ เมื่อไม่ใช่ DEMO_MODE')
  assert.equal(db.count('settings') + db.count('articles') + db.count('images'), 0)
  const s = await getSettings(db)
  assert.equal(s['site.name'], DEFAULT_SETTINGS['site.name'])
  assert.equal(s['site.demo_seeded_at'], undefined)
  assert.equal(db.count('demo_state'), 0)
  await assert.rejects(resetDemo(db, {}), DemoResetRefused)
  await assert.rejects(resetDemo(db, { DEMO_MODE: '0' }), DemoResetRefused)
  assert.equal(await seedIfEmpty(db, {}), false)
})

test('DEMO_MODE=1 + DB ว่าง: seed ครบ มี marker (ISO) บทความ 4 ชิ้น render_version ตรงตัวแปลง body_html ตรงกับ renderSeedBody', opts, async () => {
  _resetSeedCheckForTests()
  const db = createD1()
  assert.equal(await ensureSeeded(db, DEMO), true)
  assert.equal(db.count('articles'), SEED_ARTICLES.length)
  assert.equal(db.count('settings'), Object.keys(DEFAULT_SETTINGS).length, 'settings มีเฉพาะข้อความของเว็บ ไม่มี marker ปนอยู่')
  const marker = db.rows('SELECT id, seeded_at FROM demo_state')
  assert.equal(marker.length, 1)
  assert.equal(marker[0].id, 1)
  assert.ok(!Number.isNaN(Date.parse(marker[0].seeded_at)) && /^\d{4}-\d\d-\d\dT/.test(marker[0].seeded_at), marker[0].seeded_at)
  for (const row of db.rows('SELECT slug, body_markdown, body_html, render_version FROM articles')) {
    assert.equal(row.render_version, RENDER_VERSION)
    assert.equal(row.body_html, renderSeedBody(row.body_markdown))
  }
  // ครั้งที่สอง = ไม่ทำอะไร
  assert.equal(await ensureSeeded(db, DEMO), true) // ค่าที่แคชไว้ในรอบเดิม (ไม่ยิง DB ซ้ำ)
  _resetSeedCheckForTests()
  assert.equal(await ensureSeeded(db, DEMO), false) // ตรวจใหม่: DB ไม่ว่างแล้ว
  assert.equal(db.count('articles'), SEED_ARTICLES.length)
})

test('L2: seed ซ้อนกัน (พร้อมกัน) — ได้ข้อมูลชุดเดียว ไม่ซ้ำ ไม่พัง', opts, async () => {
  const db = createD1()
  const results = await Promise.all([seedIfEmpty(db, DEMO), seedIfEmpty(db, DEMO), seedIfEmpty(db, DEMO)])
  assert.equal(results.filter(Boolean).length, 1, JSON.stringify(results))
  assert.equal(db.count('articles'), SEED_ARTICLES.length)
  assert.equal(db.count('settings'), Object.keys(DEFAULT_SETTINGS).length)
  assert.equal(db.count('demo_state'), 1)
})

test('M1: DB มีเนื้อหาแต่ไม่มี marker — ensureSeeded ไม่ทำอะไร และ resetDemo ปฏิเสธโดยไม่ลบอะไรเลย (ทุกตารางเนื้อหา)', opts, async () => {
  const cases = {
    'settings (ข้อความของลูกค้า)': (db) => db.prepare(`INSERT INTO settings (lang, key, value) VALUES ('th', 'site.name', 'ร้านจริงของลูกค้า')`).run(),
    'articles (บทความของลูกค้า)': (db) => insertArticle(db, { slug: 'real-customer-post' }),
    'images (รูปของลูกค้า)': (db) => insertImage(db, 'image/webp', new Uint8Array(100), 'real'),
  }
  for (const [name, setup] of Object.entries(cases)) {
    _resetSeedCheckForTests()
    const db = createD1()
    await setup(db)
    const snap = () => JSON.stringify([db.rows('SELECT * FROM settings'), db.rows('SELECT slug, title FROM articles'), db.rows('SELECT id FROM images'), db.rows('SELECT * FROM demo_state'), db.rows('SELECT * FROM sqlite_sequence WHERE seq > 0')]) // แถว seq=0 เกิดเองเมื่อ SQLite เตรียม INSERT เข้าตาราง AUTOINCREMENT (ไม่ใช่การรีเซ็ต)
    const before = snap()
    assert.equal(await ensureSeeded(db, DEMO), false, name)
    await assert.rejects(resetDemo(db, DEMO), (e) => e instanceof DemoResetRefused && /marker/.test(e.message), name)
    assert.equal(await seedIfEmpty(db, DEMO), false, name)
    assert.equal(snap(), before, `${name}: ข้อมูลต้องไม่เปลี่ยน (รวม demo_state และ sqlite_sequence)`)
  }
})

test('N2: marker ปลอมในตาราง settings (คีย์เดิมหรือคีย์ใกล้เคียง ทุกภาษา) ไม่ช่วยให้ resetDemo ลบอะไรได้', opts, async () => {
  const db = createD1()
  for (const [lang, key] of [['th', 'site.demo_seeded_at'], ['en', 'site.demo_seeded_at'], ['th', 'site.demo_seeded'], ['th', 'demo_state']]) {
    await db.prepare(`INSERT INTO settings (lang, key, value) VALUES (?, ?, ?)`).bind(lang, key, new Date().toISOString()).run()
  }
  await assert.rejects(resetDemo(db, DEMO), DemoResetRefused)
  assert.equal(await seedIfEmpty(db, DEMO), false)
  assert.equal(db.count('settings'), 4)
  assert.equal(db.count('demo_state'), 0)
})

test('N2: getSettings ทิ้งคีย์นอก whitelist (รวม site.demo_seeded_at ที่ใครเขียนลง settings) และค่าที่แอดมินแก้ในคีย์ที่อนุญาตชนะค่าเริ่มต้น', opts, async () => {
  const db = createD1()
  await db.prepare(`INSERT INTO settings (lang, key, value) VALUES ('th', 'site.demo_seeded_at', '2000-01-01T00:00:00Z'), ('th', 'evil.key', 'x'), ('th', '__proto__', 'x'), ('th', 'site.name', 'ชื่อที่แอดมินแก้')`).run()
  const s = await getSettings(db)
  assert.equal(s['site.name'], 'ชื่อที่แอดมินแก้', 'ค่าใน DB ต้องชนะค่าเริ่มต้น')
  assert.equal(s['site.tagline'], DEFAULT_SETTINGS['site.tagline'], 'คีย์ที่ไม่มีใน DB ใช้ค่าเริ่มต้น')
  assert.equal(s['site.demo_seeded_at'], undefined)
  assert.equal(s['evil.key'], undefined)
  assert.equal(Object.keys(s).length, Object.keys(DEFAULT_SETTINGS).length)
  assert.equal(Object.getPrototypeOf(s), Object.prototype)
  // whitelist: ทุกคีย์ของค่าเริ่มต้น และไม่มีอย่างอื่น
  assert.deepEqual([...EDITABLE_SETTING_KEYS].sort(), Object.keys(DEFAULT_SETTINGS).sort())
  assert.equal(isEditableSettingKey('site.name'), true)
  for (const k of ['site.demo_seeded_at', 'demo_state', '__proto__', '', undefined, null, 5]) assert.equal(isEditableSettingKey(k), false, String(k))
})

test('N2: มีแต่ src/seed.mjs ที่อ้างถึงตาราง demo_state (โค้ดแอดมิน/หน้าเว็บเขียน marker ไม่ได้) และ migration ไม่มีแถวข้อมูลใน demo_state', () => {
  for (const f of readdirSync(new URL('../src/', import.meta.url)).filter((x) => x.endsWith('.mjs'))) {
    if (f === 'seed.mjs') continue
    assert.ok(!readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').includes('demo_state'), `src/${f} อ้างถึง demo_state`)
  }
  assert.ok(!/INSERT INTO demo_state/i.test(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8')))
})

test('N2: seed แล้ว marker อยู่ที่ demo_state เท่านั้น และตารางมีได้แถวเดียว (CHECK id=1)', opts, async () => {
  const db = createD1()
  await resetDemo(db, DEMO)
  await rejects(db.prepare(`INSERT INTO demo_state (id, seeded_at) VALUES (2, 'x')`).run(), /CHECK|constraint/i)
  await rejects(db.prepare(`INSERT INTO demo_state (id, seeded_at) VALUES (1, 'x')`).run(), /UNIQUE|PRIMARY|constraint/i)
  assert.equal(db.rows(`SELECT COUNT(*) AS n FROM settings WHERE key LIKE '%demo%'`)[0].n, 0)
})

test('resetDemo: ล้างและใส่ใหม่ได้ซ้ำ (idempotent) ต่ออายุ marker, id บทความเริ่มใหม่, ไม่แตะ sessions/login_attempts', opts, async () => {
  const db = createD1()
  await resetDemo(db, DEMO) // DB ว่าง = อนุญาต
  assert.equal(db.count('articles'), SEED_ARTICLES.length)
  // แอดมินแก้ข้อมูล + มีรูป + มีเซสชัน
  await db.prepare(`UPDATE articles SET title = 'แก้แล้ว'`).run()
  await db.prepare(`UPDATE settings SET value = 'แก้' WHERE key = 'site.name'`).run()
  await db.prepare(`INSERT INTO settings (lang, key, value) VALUES ('th', 'extra.key', 'v')`).run()
  await insertImage(db, 'image/webp', new Uint8Array(50), 'img1')
  await db.prepare(`INSERT INTO sessions (token_hash, csrf_hash, created_at, last_used, expires_at) VALUES ('h', 'c', 1, 1, 9999999999999)`).run()
  await db.prepare(`INSERT INTO login_attempts (ip_hash, at) VALUES ('ip', 1)`).run()
  const markerBefore = db.rows('SELECT seeded_at FROM demo_state')[0].seeded_at
  await new Promise((r) => setTimeout(r, 5))
  await resetDemo(db, DEMO)
  await resetDemo(db, DEMO) // ซ้ำได้
  assert.equal(db.count('articles'), SEED_ARTICLES.length)
  assert.equal(db.count('images'), 0)
  assert.equal(db.count('settings'), Object.keys(DEFAULT_SETTINGS).length)
  assert.equal(db.rows(`SELECT COUNT(*) AS n FROM settings WHERE key='extra.key'`)[0].n, 0)
  assert.equal(db.rows(`SELECT value FROM settings WHERE key='site.name'`)[0].value, DEFAULT_SETTINGS['site.name'])
  assert.deepEqual(db.rows('SELECT DISTINCT title FROM articles ORDER BY title').map((r) => r.title).includes('แก้แล้ว'), false)
  assert.deepEqual(db.rows('SELECT id FROM articles ORDER BY id').map((r) => r.id), [1, 2, 3, 4])
  const markerAfter = db.rows('SELECT seeded_at FROM demo_state')[0].seeded_at
  assert.ok(markerAfter > markerBefore, 'marker ต้องถูกต่ออายุ')
  assert.equal(db.count('sessions'), 1)
  assert.equal(db.count('login_attempts'), 1)
})

test('resetDemo ล้มกลางทาง = rollback ทั้งชุด (ไม่ทิ้งข้อมูลครึ่ง ๆ กลาง ๆ)', opts, async () => {
  const db = createD1()
  await resetDemo(db, DEMO)
  await db.prepare(`UPDATE articles SET title = 'ของเดิม' WHERE id = 1`).run()
  // จำลองคำสั่งล้มกลางชุด: ครอบ batch ให้คำสั่งสุดท้ายล้ม
  const realBatch = db.batch.bind(db)
  db.batch = (stmts) => realBatch([...stmts, db.prepare('INSERT INTO no_such_table VALUES (1)')])
  await assert.rejects(resetDemo(db, DEMO))
  db.batch = realBatch
  assert.equal(db.rows('SELECT title FROM articles WHERE id = 1')[0].title, 'ของเดิม')
  assert.equal(db.count('articles'), SEED_ARTICLES.length)
})

test('คำสั่งที่ seed/reset ส่งไปใช้พารามิเตอร์ไม่เกิน 100 ตัวต่อคำสั่ง และไม่ต่อสตริง SQL ด้วยข้อมูลบทความ', opts, async () => {
  const db = createD1() // createD1 โยน error เองถ้าเกิน 100
  await resetDemo(db, DEMO)
  const allSql = db._log.batches.flat().join('\n')
  for (const a of SEED_ARTICLES) assert.ok(!allSql.includes(a.title), 'SQL ต้องไม่มีข้อความบทความฝังอยู่ (ต้อง bind)')
})

// ---------------------------------------------------------------------------------------------
// N3: slug ที่มี NUL (length() ของ TEXT หยุดที่ NUL — GLOB เห็นแค่ส่วนก่อน NUL) ต้องถูก CHECK ปฏิเสธ
// ---------------------------------------------------------------------------------------------
test('N3: slug ที่มี NUL ถูกปฏิเสธทุกตำแหน่ง, slug ที่ไม่ใช่ TEXT (BLOB/ตัวเลข) ถูกปฏิเสธ, slug ปกติยังผ่าน', opts, async () => {
  const db = createD1()
  for (const slug of ['a\0', 'a\0b', '\0', 'abc\0evil', 'valid-slug\0']) await rejects(insertArticle(db, { slug }), /CHECK|constraint/i)
  await rejects(insertArticle(db, { slug: new Uint8Array([97, 98]) }), /CHECK|constraint/i) // BLOB 'ab'
  await insertArticle(db, { slug: 'valid-slug' })
  assert.equal(db.count('articles'), 1)
  assert.equal(db.rows('SELECT slug FROM articles')[0].slug, 'valid-slug')
})

// ---------------------------------------------------------------------------------------------
// สคีมา (ช่องโหว่ของเทสต์ที่ tester ระบุ ข้อ 7)
// ---------------------------------------------------------------------------------------------
test('สคีมา: CHECK status รับเฉพาะ draft/published (ค่าเริ่มต้น draft)', opts, async () => {
  const db = createD1()
  await insertArticle(db, { slug: 'a1' })
  assert.equal(db.rows(`SELECT status FROM articles WHERE slug='a1'`)[0].status, 'draft')
  for (const bad of ['Published', 'PUBLISHED', 'archived', '', 'draft ', 'publish']) {
    await rejects(db.prepare(`UPDATE articles SET status = ? WHERE slug = 'a1'`).bind(bad).run(), /CHECK|constraint/i)
  }
  await db.prepare(`UPDATE articles SET status = 'published' WHERE slug = 'a1'`).run()
  assert.equal(db.rows(`SELECT status FROM articles WHERE slug='a1'`)[0].status, 'published')
})

test('สคีมา: ลบรูปแล้ว cover_image_id/og_image_id ของบทความเป็น NULL (ON DELETE SET NULL) และบทความไม่หาย; อ้างรูปที่ไม่มีไม่ได้', opts, async () => {
  const db = createD1()
  await insertImage(db, 'image/webp', new Uint8Array(10), 'img-a')
  await insertImage(db, 'image/webp', new Uint8Array(10), 'img-b')
  await insertArticle(db, { slug: 'with-img' })
  await db.prepare(`UPDATE articles SET cover_image_id = 'img-a', og_image_id = 'img-b' WHERE slug = 'with-img'`).run()
  await db.prepare(`DELETE FROM images WHERE id = 'img-a'`).run()
  let row = db.rows(`SELECT cover_image_id, og_image_id FROM articles WHERE slug='with-img'`)[0]
  assert.deepEqual(row, { cover_image_id: null, og_image_id: 'img-b' })
  await db.prepare(`DELETE FROM images WHERE id = 'img-b'`).run()
  row = db.rows(`SELECT cover_image_id, og_image_id FROM articles WHERE slug='with-img'`)[0]
  assert.deepEqual(row, { cover_image_id: null, og_image_id: null })
  assert.equal(db.count('articles'), 1)
  await rejects(db.prepare(`UPDATE articles SET cover_image_id = 'no-such' WHERE slug = 'with-img'`).run(), /FOREIGN KEY|constraint/i)
})

test('สคีมา: UNIQUE(lang, slug) — slug ซ้ำได้ข้ามภาษา แต่ไม่ได้ในภาษาเดียวกัน; PK (lang, key) ของ settings', opts, async () => {
  const db = createD1()
  await insertArticle(db, { slug: 'same' })
  await db.prepare(`INSERT INTO articles (lang, slug, title, category, updated_at) VALUES ('en', 'same', 't', 'general', ?)`).bind(now()).run()
  assert.equal(db.count('articles'), 2)
  await rejects(db.prepare(`INSERT INTO articles (lang, slug, title, category, updated_at) VALUES ('en', 'same', 't', 'general', ?)`).bind(now()).run(), /UNIQUE|constraint/i)
  const put = (lang, key) => db.prepare('INSERT INTO settings (lang, key, value) VALUES (?, ?, ?)').bind(lang, key, 'v').run()
  await put('th', 'k')
  await put('en', 'k') // ภาษาต่างกัน = คนละแถว
  await rejects(put('th', 'k'), /UNIQUE|PRIMARY|constraint/i)
  assert.equal(db.count('settings'), 2)
})

// ---------------------------------------------------------------------------------------------
// อ่านบทความ: ฉบับร่างไม่รั่ว + clampInt ของ limit/offset (ข้อ 1)
// ---------------------------------------------------------------------------------------------
async function addArticle(db, { slug, status, cat = 'general', lang = 'th', at }) {
  await db.prepare(
    `INSERT INTO articles (lang, slug, title, summary, category, status, published_at, updated_at) VALUES (?, ?, ?, 's', ?, ?, ?, ?)`,
  ).bind(lang, slug, `เรื่อง ${slug}`, cat, status, status === 'published' ? at : null, now()).run()
}

test('listPublishedArticles/getPublishedArticle/countPublishedArticles: ฉบับร่างและภาษาอื่นไม่รั่ว เรียงใหม่สุดก่อน กรองหมวดได้', opts, async () => {
  const db = createD1()
  await addArticle(db, { slug: 'old', status: 'published', at: '2026-01-01T00:00:00Z' })
  await addArticle(db, { slug: 'new', status: 'published', at: '2026-03-01T00:00:00Z', cat: 'mental' })
  await addArticle(db, { slug: 'secret-draft', status: 'draft' })
  await addArticle(db, { slug: 'secret-draft-mental', status: 'draft', cat: 'mental' })
  await addArticle(db, { slug: 'english', status: 'published', at: '2026-04-01T00:00:00Z', lang: 'en' })
  const all = await listPublishedArticles(db)
  assert.deepEqual(all.map((a) => a.slug), ['new', 'old'])
  assert.ok(!JSON.stringify(all).includes('secret-draft'))
  assert.ok(!('body_markdown' in all[0]) && !('body_html' in all[0]), 'รายการต้องไม่ดึงเนื้อหาเต็ม')
  assert.deepEqual((await listPublishedArticles(db, { category: 'mental' })).map((a) => a.slug), ['new'])
  assert.deepEqual((await listPublishedArticles(db, { lang: 'en' })).map((a) => a.slug), ['english'])
  assert.equal(await countPublishedArticles(db), 2)
  assert.equal(await countPublishedArticles(db, { category: 'mental' }), 1)
  assert.equal(await countPublishedArticles(db, { category: 'lifestyle' }), 0)
  assert.equal(await countPublishedArticles(db, { lang: 'en' }), 1)
  assert.equal(await getPublishedArticle(db, 'secret-draft'), null, 'ฉบับร่างเปิดตรงด้วย slug ไม่ได้')
  assert.equal((await getPublishedArticle(db, 'old')).slug, 'old')
  assert.equal(await getPublishedArticle(db, 'old', 'en'), null, 'ภาษาไม่ตรง = ไม่พบ')
  assert.equal(await getPublishedArticle(db, 'no-such'), null)
  assert.equal(await getPublishedArticle(db, "x' OR '1'='1"), null)
  // เปลี่ยนเป็นฉบับร่างแล้วหายจากทุกที่
  await db.prepare(`UPDATE articles SET status='draft' WHERE slug='new'`).run()
  assert.equal(await countPublishedArticles(db), 1)
  assert.equal(await getPublishedArticle(db, 'new'), null)
})

test('clampInt (ผ่าน limit/offset): ต่ำกว่า 1 = 1, เกิน 100 = 100, ไม่ใช่จำนวนเต็ม/สตริง = ค่าเริ่มต้น 9; offset ติดลบ = 0, เพดาน 100000', opts, async () => {
  const db = createD1()
  for (let i = 0; i < 120; i++) await addArticle(db, { slug: `a${String(i).padStart(3, '0')}`, status: 'published', at: `2026-01-01T00:${String(i % 60).padStart(2, '0')}:${String(Math.floor(i / 60)).padStart(2, '0')}Z` })
  const n = async (opt) => (await listPublishedArticles(db, opt)).length
  assert.equal(await n({}), 9)
  assert.equal(await n({ limit: 0 }), 1)
  assert.equal(await n({ limit: -5 }), 1)
  assert.equal(await n({ limit: 1 }), 1)
  assert.equal(await n({ limit: 50 }), 50)
  assert.equal(await n({ limit: 100 }), 100)
  assert.equal(await n({ limit: 1000 }), 100)
  assert.equal(await n({ limit: Number.MAX_SAFE_INTEGER }), 100)
  for (const bad of ['5', '5; DROP TABLE articles', NaN, Infinity, 2.5, null, {}, []]) assert.equal(await n({ limit: bad }), 9, `limit=${String(bad)}`)
  const first = (await listPublishedArticles(db, { limit: 1 }))[0].slug
  assert.equal((await listPublishedArticles(db, { limit: 1, offset: -10 }))[0].slug, first, 'offset ติดลบ = 0')
  assert.equal((await listPublishedArticles(db, { limit: 1, offset: '3' }))[0].slug, first, 'offset สตริง = 0')
  assert.equal((await listPublishedArticles(db, { limit: 1, offset: 2.5 }))[0].slug, first)
  assert.notEqual((await listPublishedArticles(db, { limit: 1, offset: 5 }))[0].slug, first)
  assert.equal(await n({ limit: 100, offset: 100 }), 20)
  assert.equal(await n({ limit: 10, offset: 1e9 }), 0, 'offset เกินเพดานถูกลดเป็น 100000 — ไม่มีแถว')
  assert.equal(db.count('articles'), 120, 'ไม่มีอะไรถูกลบจากการส่งค่าแปลก ๆ')
})

// ---------------------------------------------------------------------------------------------
// seed/reset (ข้อ 3, 4, 5)
// ---------------------------------------------------------------------------------------------
test('seed บทความตัวอย่างเป็น published ทั้ง 4 ชิ้น (มี published_at) และ listPublishedArticles เห็นครบ', opts, async () => {
  const db = createD1()
  await resetDemo(db, DEMO)
  assert.deepEqual(db.rows('SELECT DISTINCT status FROM articles'), [{ status: 'published' }])
  assert.equal(db.rows('SELECT COUNT(*) AS n FROM articles WHERE published_at IS NULL')[0].n, 0)
  assert.equal(await countPublishedArticles(db), 4)
  assert.equal((await listPublishedArticles(db)).length, 4)
  for (const a of SEED_ARTICLES) assert.equal((await getPublishedArticle(db, a.slug)).slug, a.slug)
})

test('seedIfEmpty บน DB ที่มี marker + ข้อมูลที่แอดมินแก้: ไม่ลบทับ ไม่แก้ marker (ผูก value = ?)', opts, async () => {
  const db = createD1()
  await resetDemo(db, DEMO)
  await db.prepare(`UPDATE articles SET title = 'แอดมินแก้ชื่อ' WHERE id = 1`).run()
  await db.prepare(`UPDATE settings SET value = 'ชื่อใหม่' WHERE key = 'site.name'`).run()
  const markerBefore = db.rows('SELECT seeded_at FROM demo_state')[0].seeded_at
  assert.equal(await seedIfEmpty(db, DEMO), false)
  _resetSeedCheckForTests()
  assert.equal(await ensureSeeded(db, DEMO), false)
  assert.equal(db.rows('SELECT title FROM articles WHERE id = 1')[0].title, 'แอดมินแก้ชื่อ')
  assert.equal(db.rows(`SELECT value FROM settings WHERE key = 'site.name'`)[0].value, 'ชื่อใหม่')
  assert.equal(db.rows('SELECT seeded_at FROM demo_state')[0].seeded_at, markerBefore)
  assert.equal(db.count('articles'), SEED_ARTICLES.length)
  // ทุกคำสั่งลบ/เพิ่มที่ส่งไปต้องผูกเงื่อนไข "ถือสิทธิ์" ไว้ (ผูก seeded_at = ?)
  const risky = db._log.batches.flat().filter((q) => /^(DELETE|INSERT INTO (settings|articles))/.test(q))
  assert.ok(risky.length > 0)
  for (const q of risky) assert.match(q, /seeded_at = \?/, q.slice(0, 80))
})

test('seedIfEmpty บน DB ที่มี marker แต่แอดมินลบเนื้อหาหมดแล้ว: ไม่ seed ใหม่ทับ (เจตนาของแอดมินชนะ)', opts, async () => {
  const db = createD1()
  await resetDemo(db, DEMO)
  await db.prepare('DELETE FROM articles').run()
  await db.prepare('DELETE FROM settings').run()
  assert.equal(await seedIfEmpty(db, DEMO), false)
  assert.equal(db.count('articles') + db.count('settings'), 0)
})

test('reset ที่ถูกปฏิเสธ (DB มีเนื้อหาไม่มี marker) ไม่แตะ sqlite_sequence แม้ id บทความไม่ใช่ค่าเริ่มต้น', opts, async () => {
  const db = createD1()
  await insertArticle(db, { slug: 'customer-1' })
  await insertArticle(db, { slug: 'customer-2' })
  const seq = () => db.rows(`SELECT name, seq FROM sqlite_sequence WHERE name = 'articles'`)
  assert.deepEqual(seq(), [{ name: 'articles', seq: 2 }])
  await assert.rejects(resetDemo(db, DEMO), DemoResetRefused)
  assert.deepEqual(seq(), [{ name: 'articles', seq: 2 }], 'ตัวนับ id ต้องไม่ถูกรีเซ็ต')
  assert.equal(await seedIfEmpty(db, DEMO), false)
  assert.deepEqual(seq(), [{ name: 'articles', seq: 2 }])
  assert.equal(db.count('articles'), 2)
  // ส่วน reset ที่สำเร็จ = id เริ่มใหม่
  const fresh = createD1()
  await resetDemo(fresh, DEMO)
  await resetDemo(fresh, DEMO)
  assert.deepEqual(fresh.rows(`SELECT seq FROM sqlite_sequence WHERE name = 'articles'`), [{ seq: SEED_ARTICLES.length }])
})
