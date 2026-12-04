// M3/M4/L1: header ต่อประเภทหน้า, CSP ไม่ผ่อน, public/_headers ตรงกับ Worker, ไม่มี style=/<style, เส้นทางดีบัก
// เรียก fetch handler ของ Worker ตรง ๆ ด้วย env จำลอง (ไม่ต้องรัน wrangler)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import worker, { STATIC_DIRS } from '../src/index.mjs'
import { CSP, SHARED_SECURITY_HEADERS, respond, applyCachePolicy, CACHE_NONE, CACHE_IMMUTABLE } from '../src/headers.mjs'
import { createD1, HAS_SQLITE } from './helpers/d1.mjs'
import { _resetSeedCheckForTests } from '../src/db.mjs'

const BASE = 'https://demo.example.test'
const get = (path, env, init) => worker.fetch(new Request(BASE + path, init), env)
const sqliteOpts = { skip: HAS_SQLITE ? false : 'ไม่มี node:sqlite' }
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')

// เรียกโดยปิด console.error ชั่วคราว (หน้า 500 ตั้งใจ log ข้อผิดพลาด ไม่ให้รกผลเทสต์)
async function quietly(fn) {
  const orig = console.error
  console.error = () => {}
  try { return await fn() } finally { console.error = orig }
}

// DB ที่ล้มเสมอ (ไว้ทดสอบหน้า 500)
const brokenDb = { prepare() { throw new Error('db down') } }

function assertSecurityHeaders(res, label) {
  const h = res.headers
  const csp = h.get('Content-Security-Policy')
  assert.ok(csp, `${label}: ไม่มี CSP`)
  const directives = Object.fromEntries(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
    const [name, ...vals] = d.split(/\s+/)
    return [name, vals]
  }))
  assert.deepEqual(directives['default-src'], ["'self'"], label)
  assert.deepEqual(directives['script-src'], ["'self'"], label)
  assert.deepEqual(directives['style-src'], ["'self'"], label)
  assert.deepEqual(directives['object-src'], ["'none'"], label)
  assert.deepEqual(directives['base-uri'], ["'none'"], label)
  assert.deepEqual(directives['form-action'], ["'self'"], label)
  assert.deepEqual(directives['frame-ancestors'], ["'none'"], label)
  assert.ok(!/unsafe-inline|unsafe-eval|\*|https?:/.test(csp), `${label}: CSP ถูกผ่อน: ${csp}`)
  assert.equal(h.get('X-Content-Type-Options'), 'nosniff', label)
  assert.equal(h.get('X-Frame-Options'), 'DENY', label)
  assert.equal(h.get('Referrer-Policy'), 'strict-origin-when-cross-origin', label)
  assert.match(h.get('Strict-Transport-Security'), /^max-age=(\d+)/, label)
  assert.ok(Number(/max-age=(\d+)/.exec(h.get('Strict-Transport-Security'))[1]) >= 31536000, label)
  const pp = h.get('Permissions-Policy')
  for (const f of ['camera=()', 'microphone=()', 'geolocation=()', 'payment=()', 'usb=()']) assert.ok(pp.includes(f), `${label}: Permissions-Policy ขาด ${f}`)
  // Chrome ไม่รู้จัก bluetooth (ขึ้น warning ทุกหน้า) — ห้ามกลับมา; ฟีเจอร์ที่เหลือลองกับ Chrome จริงแล้วไม่ฟ้อง
  assert.ok(!/bluetooth/.test(pp), `${label}: Permissions-Policy มี bluetooth`)
}

test('header ครบทุกประเภทคำตอบ: หน้าแรก, 404, healthz, 405, 500, /admin, /img/*, /en', sqliteOpts, async () => {
  _resetSeedCheckForTests()
  const env = { DB: createD1() }
  const cases = [
    ['หน้าแรก 200', await get('/', env), 200, 'text/html; charset=utf-8'],
    ['404 หน้า', await get('/no-such-page', env), 404, 'text/html; charset=utf-8'],
    ['healthz', await get('/healthz', env), 200, 'text/plain; charset=utf-8'],
    ['405', await get('/', env, { method: 'POST' }), 405, 'text/plain; charset=utf-8'],
    ['/admin (ไม่ล็อกอิน = redirect ไปหน้าล็อกอิน)', await get('/admin', env), 302, 'text/plain; charset=utf-8'],
    ['/admin/x (default-deny)', await get('/admin/anything', env), 302, 'text/plain; charset=utf-8'],
    ['/admin/login (ฟอร์ม)', await get('/admin/login', { ...env, ADMIN_PASSWORD: 'test-only-password-9F3k', IP_HMAC_KEY: 'test-only-hmac-key-0123456789abcdef' }), 200, 'text/html; charset=utf-8'],
    ['/img/x', await get('/img/abc', env), 404, 'text/html; charset=utf-8'],
    ['/en', await get('/en', env), 404, 'text/html; charset=utf-8'],
    ['500', await quietly(() => get('/', { DB: brokenDb })), 500, 'text/plain; charset=utf-8'],
  ]
  for (const [label, res, status, type] of cases) {
    assert.equal(res.status, status, label)
    assert.equal(res.headers.get('Content-Type'), type, label)
    assert.equal(res.headers.get('Cache-Control'), 'no-store', `${label}: ต้อง no-store`)
    assertSecurityHeaders(res, label)
    assert.equal(res.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${label}: ไม่ตั้ง SITE_INDEXABLE ต้อง noindex`)
  }
  const bodyOf500 = await cases.at(-1)[1].text()
  assert.ok(!bodyOf500.includes('db down'), 'หน้า 500 ต้องไม่รั่วข้อความผิดพลาดภายใน')
})

test('SITE_INDEXABLE=1 เท่านั้นที่ไม่ติด noindex (ทั้ง header และ meta); ค่าอื่นเช่น "true" ยัง noindex', sqliteOpts, async () => {
  _resetSeedCheckForTests()
  const db = createD1()
  const on = await get('/', { DB: db, SITE_INDEXABLE: '1', SITE_URL: 'https://x.example' })
  assert.equal(on.headers.get('X-Robots-Tag'), null)
  assert.ok(!(await on.text()).includes('noindex'))
  for (const v of [undefined, '', '0', 'true', 'yes']) {
    const r = await get('/', { DB: db, SITE_INDEXABLE: v })
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', String(v))
    assert.ok((await r.text()).includes('<meta name="robots" content="noindex, nofollow">'))
  }
  // L3 fail-safe: SITE_INDEXABLE=1 แต่ไม่มี SITE_URL ที่ใช้ได้ = noindex ทั้ง header/meta/robots.txt (ไม่เปิดทำดัชนีโดยไม่มี canonical)
  for (const url of [undefined, '', 'not a url', 'javascript:alert(1)', 'https://u:p@x.example']) {
    const r = await get('/', { DB: db, SITE_INDEXABLE: '1', SITE_URL: url })
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', String(url))
    assert.ok((await r.text()).includes('<meta name="robots" content="noindex, nofollow">'), String(url))
    assert.equal(await (await get('/robots.txt', { DB: db, SITE_INDEXABLE: '1', SITE_URL: url })).text(), 'User-agent: *\nDisallow: /\n', String(url))
    assert.equal((await get('/llms.txt', { DB: db, SITE_INDEXABLE: '1', SITE_URL: url })).status, 404)
  }
})

test('B2: หน้า 404 noindex เสมอ (header + meta) และไม่มี og:image/canonical แม้ SITE_INDEXABLE=1 + SITE_URL', async () => {
  const env = { DB: createD1(), SITE_INDEXABLE: '1', SITE_URL: 'https://x.example' }
  for (const p of ['/no-such-page', '/articles/no-such-article', '/img/not-an-id']) {
    const r = await get(p, env)
    const t = await r.text()
    assert.equal(r.status, 404, p)
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', p)
    assert.ok(t.includes('<meta name="robots" content="noindex, nofollow">'), p)
    assert.ok(!t.includes('og:image') && !t.includes('rel="canonical"') && !t.includes('og:url'), p)
  }
})

test('M4: respond รับ override Cache-Control ต่อเส้นทาง; แอดมิน/Set-Cookie ห้ามแคชได้เสมอ; immutable เฉพาะ /img/*', () => {
  const env = {}
  assert.equal(respond(env, 'x').headers.get('Cache-Control'), CACHE_NONE)
  const imm = () => respond(env, 'x', { cache: 'immutable', type: 'image/webp' })
  assert.equal(imm().headers.get('Cache-Control'), 'public, max-age=31536000, immutable')
  assert.equal(CACHE_IMMUTABLE, 'public, max-age=31536000, immutable')
  // ผ่านด่านสุดท้าย
  assert.equal(applyCachePolicy('/img/abc', imm()).headers.get('Cache-Control'), CACHE_IMMUTABLE)
  for (const p of ['/', '/articles/x', '/admin', '/admin/', '/admin/articles', '/admin/login', '/healthz', '/robots.txt']) {
    assert.equal(applyCachePolicy(p, imm()).headers.get('Cache-Control'), CACHE_NONE, `${p} ต้องไม่ถูกแคชแม้โค้ดขอ immutable`)
  }
  // คำตอบที่ตั้ง cookie ห้ามแคชแม้ในเส้นทาง /img/
  const withCookie = respond(env, 'x', { cache: 'immutable', headers: { 'Set-Cookie': '__Host-s=1; Path=/; Secure; HttpOnly' } })
  assert.equal(applyCachePolicy('/img/abc', withCookie).headers.get('Cache-Control'), CACHE_NONE)
  // header ความปลอดภัยยังอยู่เมื่อ override
  assertSecurityHeaders(imm(), 'immutable')
  // ค่า cache ที่ไม่รู้จักถือเป็น no-store (ปลอดภัยไว้ก่อน)
  assert.equal(respond(env, 'x', { cache: 'forever' }).headers.get('Cache-Control'), CACHE_NONE)
})

// อ่าน public/_headers เป็น [{ path, headers }] (บรรทัดไม่ย่อหน้า = path; บรรทัดย่อหน้า = header)
function parseHeadersFile(text) {
  const rules = []
  for (const l of text.split('\n')) {
    if (!l.trim() || l.trim().startsWith('#')) continue
    if (!/^\s/.test(l)) { rules.push({ path: l.trim(), headers: {} }); continue }
    assert.match(l, /^\s{2,}[A-Za-z][A-Za-z-]*: .+$/, `ต้องเป็น header ที่ย่อหน้า: ${l}`)
    const i = l.indexOf(':')
    const name = l.slice(0, i).trim()
    assert.ok(!(name in rules.at(-1).headers), `header ซ้ำในกฎเดียวกัน: ${name}`)
    rules.at(-1).headers[name] = l.slice(i + 1).trim()
  }
  return rules
}

test('M4: public/_headers — กฎ /* ตรงกับ header ความปลอดภัยของ Worker ทุกตัว (ไม่มี X-Robots-Tag/Cache-Control); กฎแคชต่อโฟลเดอร์ไม่ซ้ำ header กับ /*', () => {
  const text = read('public/_headers')
  assert.ok(text.split('\n').every((l) => l.length <= 2000), 'บรรทัดยาวเกิน 2,000 ตัว (เพดานของ Static Assets)')
  const rules = parseHeadersFile(text)
  assert.equal(rules[0].path, '/*', 'กฎแรกต้องเป็น path /*')
  assert.deepEqual(rules[0].headers, SHARED_SECURITY_HEADERS, 'กฎ /* ต้องตรงกับ SHARED_SECURITY_HEADERS ใน src/headers.mjs')
  assert.equal(rules[0].headers['Content-Security-Policy'], CSP)
  assert.ok(!('X-Robots-Tag' in rules[0].headers), 'ห้ามใส่ X-Robots-Tag ใน _headers (ขึ้นกับ SITE_INDEXABLE)')
  assert.ok(!('Cache-Control' in rules[0].headers), 'กฎ /* ไม่ตั้ง Cache-Control (ใช้ค่าเริ่มต้นของ Static Assets กับไฟล์นอกโฟลเดอร์ที่ระบุ)')
  assert.ok(rules.length - 1 <= 100)
  const paths = rules.map((r) => r.path)
  assert.equal(new Set(paths).size, paths.length, 'path ซ้ำ')
  for (const r of rules.slice(1)) {
    // กฎหลายข้อที่ตรง path เดียวกันจะ "ต่อ" ค่า header เข้าด้วยกัน — ห้ามซ้ำกับกฎ /* เด็ดขาด (CSP จะถูกต่อซ้ำ)
    assert.deepEqual(Object.keys(r.headers), ['Cache-Control'], `${r.path}: กฎต่อโฟลเดอร์มีได้เฉพาะ Cache-Control`)
  }
  const cc = Object.fromEntries(rules.slice(1).map((r) => [r.path, r.headers['Cache-Control']]))
  for (const p of ['/fonts/*', '/css/*', '/js/*']) assert.equal(cc[p], CACHE_IMMUTABLE, `${p} ต้อง immutable ยาว 1 ปี`)
  for (const p of ['/brand/*', '/icons/*']) assert.match(cc[p], /^public, max-age=\d{1,6}$/, `${p} แคชสั้นกว่า (ไฟล์ชื่อไม่มีแฮช)`)
  assert.ok(!('/img/*' in cc), '/img/* เป็นของ Worker (รูปจาก D1 ขั้น 7) ห้ามให้ _headers ของไฟล์สถิตย์ไปยุ่ง')
})

test('public/ ไม่มีไฟล์ .html (จะถูกเสิร์ฟข้าม Worker โดยไม่มี noindex) และไม่มีไฟล์ลับ', () => {
  const walk = (dir) => readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]))
  for (const f of walk('public')) {
    assert.ok(!/\.html?$/i.test(f), `${f} ห้ามอยู่ใน public/`)
    assert.ok(!/\.(env|vars|sql|dump|pem|key)$/i.test(f) && !/\.dev\.vars/.test(f), `${f} ดูเหมือนไฟล์ลับ`)
  }
})

// ---------------------------------------------------------------------------------------------
// M3: ห้าม style= และ <style ในหน้าที่เรนเดอร์ (CSP style-src 'self' ไม่ผ่อน)
// ---------------------------------------------------------------------------------------------
function assertNoInlineStyleOrScript(body, label) {
  assert.ok(!/<style\b/i.test(body), `${label}: มี <style`)
  assert.ok(!/\sstyle\s*=/i.test(body), `${label}: มี style=`)
  assert.ok(!/\son[a-z]+\s*=/i.test(body), `${label}: มี on*=`)
  assert.ok(!/javascript:/i.test(body), `${label}: มี javascript:`)
  for (const m of body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    // อนุญาตเฉพาะ ld+json (ข้อมูลล้วน ไม่ใช่สคริปต์ที่รัน) หรือ <script src="..."> ภายนอกที่ไม่มีโค้ดข้างใน
    const isJsonLd = /type="application\/ld\+json"/.test(m[1])
    assert.ok(isJsonLd || (/\ssrc="\//.test(m[1]) && m[2].trim() === ''), `${label}: มี inline script ${m[0].slice(0, 80)}`)
  }
}

test('M3: หน้าที่ Worker เรนเดอร์ทุกหน้า (ปกติ/เดโม/404/405) ไม่มี style=, <style, on*=, inline script', sqliteOpts, async () => {
  for (const env of [{}, { SITE_INDEXABLE: '1' }, { DEMO_MODE: '1' }]) {
    _resetSeedCheckForTests()
    const e = { DB: createD1(), ...env }
    for (const path of ['/', '/none', '/en', '/admin', '/img/x']) {
      const res = await get(path, e)
      assertNoInlineStyleOrScript(await res.text(), `${path} ${JSON.stringify(env)}`)
    }
  }
  // ตัวตรวจต้องจับได้จริง (ไม่ใช่เทสต์ที่ผ่านเสมอ)
  assert.throws(() => assertNoInlineStyleOrScript('<p style="--d:1s">x</p>', 't'), /style=/)
  assert.throws(() => assertNoInlineStyleOrScript('<STYLE>a{}</STYLE>', 't'), /<style/)
  assert.throws(() => assertNoInlineStyleOrScript('<p\nstyle = "x">', 't'), /style=/)
  assert.throws(() => assertNoInlineStyleOrScript('<script>alert(1)</script>', 't'), /inline script/)
  assert.throws(() => assertNoInlineStyleOrScript('<a onclick="x">', 't'), /on\*=/)
})

test('M3: โค้ดใน src/ ไม่มีสตริงเทมเพลตที่ใส่ style= หรือ <style (นอกคอมเมนต์)', () => {
  for (const f of readdirSync(new URL('../src/', import.meta.url)).filter((x) => x.endsWith('.mjs'))) {
    read(`src/${f}`).split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
      const code = line.replace(/\/\/.*$/, '')
      assert.ok(!/<style\b|\sstyle\s*=/i.test(code), `src/${f}:${i + 1} ใส่ style=/<style ในหน้า — ใช้คลาส CSS หรือ CSSOM แทน: ${line.trim()}`)
    })
  }
})

test('DEMO_MODE ไม่เกี่ยวกับการแสดงรหัสแอดมิน: ไม่ว่าเปิดหรือปิด ไม่มีคำตอบใดมีค่า ADMIN_PASSWORD/IP_HMAC_KEY', sqliteOpts, async () => {
  const secret = 'S3cret-Value-Never-Shown-xyz'
  for (const demo of [undefined, '1']) {
    _resetSeedCheckForTests()
    const env = { DB: createD1(), DEMO_MODE: demo, ADMIN_PASSWORD: secret, IP_HMAC_KEY: secret + '2' }
    for (const path of ['/', '/none', '/healthz', '/admin']) {
      const res = await get(path, env)
      const text = await res.text()
      assert.ok(!text.includes(secret), `${path} demo=${demo} รั่วรหัส`)
      for (const [k, v] of res.headers) assert.ok(!v.includes(secret), `${k} รั่วรหัส`)
    }
  }
})

// ---------------------------------------------------------------------------------------------
// ขั้น 9: ไม่มีเส้นทางดีบัก/หน้าตัวอย่างดีไซน์ในโค้ดส่งมอบ (ลบ src/debug.mjs, public/css/design.css และ DEBUG_ROUTES แล้ว)
// ---------------------------------------------------------------------------------------------
test('ขั้น 9: ไม่มี debug.mjs / _debug / DEBUG_ROUTES / design.css เหลือใน src/ public/ wrangler.jsonc .dev.vars.example; /_debug/* และ /design = 404 แม้ตั้ง DEBUG_ROUTES=1 บน localhost', sqliteOpts, async () => {
  assert.ok(!existsSync(new URL('../src/debug.mjs', import.meta.url)))
  assert.ok(!existsSync(new URL('../public/css/design.css', import.meta.url)))
  for (const f of readdirSync(new URL('../src/', import.meta.url)).filter((x) => x.endsWith('.mjs'))) {
    const t = read(`src/${f}`)
    assert.ok(!t.includes('_debug') && !t.includes('debug.mjs') && !t.includes('debugRoute') && !t.includes('DEBUG_ROUTES'), `src/${f} ยังมีของดีบัก`)
  }
  for (const f of ['wrangler.jsonc', '.dev.vars.example', 'package.json']) assert.ok(!read(f).includes('DEBUG_ROUTES'), f)
  for (const base of ['http://localhost:8787', 'https://demo.example.test']) {
    for (const p of ['/_debug/db', '/_debug/reset', '/design', '/css/design.css']) {
      assert.equal((await worker.fetch(new Request(base + p), { DB: createD1(), DEBUG_ROUTES: '1' })).status, 404, `${base}${p}`)
    }
  }
})

// security-reports ข้อ 1: หน้าสาธารณะต้องถูกพาไป https ทุกเส้นทางของ Worker รวมถึงกรณีที่ request.url เป็น https แต่ CF-Visitor บอกว่าไคลเอนต์มาทาง http
test('ข้อ 1 (security-reports): http ที่ไม่ใช่ localhost และ CF-Visitor=http ถูกพาไป https (308, path+query คงเดิม); https จริงและ localhost ไม่กระทบ', async () => {
  const env = {}
  const via = await worker.fetch(new Request(BASE + '/healthz?x=1', { headers: { 'CF-Visitor': '{"scheme":"http"}' } }), env)
  assert.equal(via.status, 308)
  assert.equal(via.headers.get('Location'), BASE + '/healthz?x=1')
  assert.equal((await worker.fetch(new Request(BASE + '/healthz', { headers: { 'CF-Visitor': '{"scheme":"https"}' } }), env)).status, 200)
  assert.equal((await worker.fetch(new Request('http://example.com/healthz'), env)).status, 308)
  assert.equal((await worker.fetch(new Request('http://localhost:8787/healthz'), env)).status, 200)
})

// security-reports ข้อ 6: COOP/CORP/X-Permitted-Cross-Domain-Policies ต้องอยู่ในทุกคำตอบของ Worker (และใน _headers ตาม test ด้านบน)
test('ข้อ 6 (security-reports): ทุกคำตอบของ Worker มี COOP/CORP same-origin และ X-Permitted-Cross-Domain-Policies none', async () => {
  const res = await worker.fetch(new Request(BASE + '/healthz'), {})
  assert.equal(res.headers.get('Cross-Origin-Opener-Policy'), 'same-origin')
  assert.equal(res.headers.get('Cross-Origin-Resource-Policy'), 'same-origin')
  assert.equal(res.headers.get('X-Permitted-Cross-Domain-Policies'), 'none')
  assert.ok(!res.headers.has('Cross-Origin-Embedder-Policy'), 'ไม่ใส่ COEP (เสี่ยงทำของพัง)')
})

test('หน้าแรก: โหมดปกติบน DB ว่างไม่ seed ขึ้นด้วยค่าเริ่มต้นในโค้ด; โหมด demo seed และมี marker', sqliteOpts, async () => {
  _resetSeedCheckForTests()
  const db = createD1()
  const res = await get('/', { DB: db })
  assert.equal(res.status, 200)
  const body = await res.text()
  assert.ok(body.includes('หมอด่วน'))
  assert.ok(body.includes('ฉุกเฉินโทร 1669'))
  assert.equal(db.count('settings') + db.count('articles'), 0, 'โหมดปกติต้องไม่เขียน DB')
  _resetSeedCheckForTests()
  const d = createD1()
  assert.equal((await get('/', { DB: d, DEMO_MODE: '1' })).status, 200)
  assert.equal(d.count('articles'), 4)
  assert.equal(d.count('demo_state'), 1)
  assert.equal(d.rows(`SELECT COUNT(*) AS n FROM settings WHERE key='site.demo_seeded_at'`)[0].n, 0, 'marker ไม่อยู่ใน settings อีกแล้ว (N2)')
})

// ---------------------------------------------------------------------------------------------
// N1: Response ที่แก้ header ไม่ได้ (redirect / คำตอบจาก env.ASSETS.fetch) ต้องไม่ทำให้ 500
// ---------------------------------------------------------------------------------------------
import { finalize, redirect, methodNotAllowed } from '../src/headers.mjs'
import { splitLang } from '../src/lang.mjs'
import { assertImmutable, fakeAssets, immutableFetchResponse, immutableRedirect } from './helpers/assets.mjs'

test('N1: ตัวอย่างที่ใช้ทดสอบ (Response.redirect / fetch) แก้ header ไม่ได้จริง', async () => {
  await assertImmutable(immutableRedirect(), assert)
  await assertImmutable(await immutableFetchResponse(), assert)
})

test('N1: finalize รับ Response ที่ header แก้ไม่ได้ได้ — ได้ header ครบ ไม่โยน และไม่แก้ต้นฉบับ', async () => {
  for (const [label, make] of [['Response.redirect', immutableRedirect], ['fetch()', immutableFetchResponse]]) {
    for (const env of [{}, { SITE_INDEXABLE: '1', SITE_URL: 'https://x.example' }]) {
      const src = await make()
      const res = finalize(env, src, '/anything')
      assertSecurityHeaders(res, label)
      assert.equal(res.headers.get('Cache-Control'), CACHE_NONE, `${label}: ไม่มี Cache-Control เดิม = no-store`)
      assert.equal(res.headers.get('X-Robots-Tag'), env.SITE_INDEXABLE === '1' ? null : 'noindex, nofollow')
      assert.equal(res.status, src.status)
      assert.equal(src.headers.get('Content-Security-Policy'), null, 'ต้นฉบับไม่ถูกแก้')
    }
  }
  // applyCachePolicy เดี่ยว ๆ ก็ต้องรับได้
  assert.equal(applyCachePolicy('/admin/x', immutableRedirect()).headers.get('Cache-Control'), CACHE_NONE)
  // ใส่ cookie ไม่ได้บนต้นฉบับ แต่คำตอบที่คัดลอกแล้วต้องถูกบังคับ no-store เมื่อมี Set-Cookie
  const cookied = new Response(null, { status: 302, headers: { Location: '/', 'Set-Cookie': 'a=1', 'Cache-Control': CACHE_IMMUTABLE } })
  assert.equal(finalize({}, cookied, '/img/x').headers.get('Cache-Control'), CACHE_NONE)
})

test('N1: worker.fetch กับ ASSETS ที่คืน Response แก้ไม่ได้ (200 และ redirect) — ไม่ 500 header ครบ', sqliteOpts, async () => {
  const assets = fakeAssets({
    '/brand/favicon-c2-32.png': () => immutableFetchResponse(),
  })
  const env = { DB: createD1(), ASSETS: assets }
  const ok = await get('/favicon.ico', env)
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('Content-Type'), 'image/png')
  assertSecurityHeaders(ok, '/favicon.ico')
  assert.equal(ok.headers.get('X-Robots-Tag'), 'noindex, nofollow')
  assert.ok((await ok.arrayBuffer()).byteLength > 0)
  assert.deepEqual(assets.calls, ['GET /brand/favicon-c2-32.png'])

  const head = await get('/favicon.ico', env, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assertSecurityHeaders(head, 'HEAD /favicon.ico')

  // ASSETS ตอบ redirect (Response.redirect — header แก้ไม่ได้): ส่งต่อได้ ไม่ 500
  const redirecting = { ASSETS: fakeAssets({ '/brand/favicon-c2-32.png': () => immutableRedirect('https://assets.test/new.png') }), DB: createD1() }
  const red = await get('/favicon.ico', redirecting)
  assert.equal(red.status, 302)
  assert.equal(red.headers.get('Location'), 'https://assets.test/new.png')
  assertSecurityHeaders(red, 'assets redirect')
  assert.equal(red.headers.get('Cache-Control'), CACHE_NONE)

  // ไม่มีไฟล์ใน ASSETS = 404 หน้าเว็บ (ไม่ใช่ 500); ไม่มี binding ASSETS เลย = 404 เช่นกัน
  const missing = await get('/favicon.ico', { DB: createD1(), ASSETS: fakeAssets({}) })
  assert.equal(missing.status, 404)
  assertSecurityHeaders(missing, '404')
  assert.equal((await get('/favicon.ico', { DB: createD1() })).status, 404)
})

// security-reports รอบ 2 ข้อ 2: ไฟล์สถิตย์ผ่าน Worker (run_worker_first "/*") — http ได้ 308 ก่อนถึง ASSETS; https ส่งต่อ ASSETS
// โดยคง Cache-Control/ETag/304 ของ ASSETS; ไม่มีไฟล์ = หน้า 404; เมธอดอื่น 405 ไม่แตะ ASSETS; /en/<โฟลเดอร์> ไม่ส่งต่อ
test('รอบ 2 ข้อ 2: ไฟล์สถิตย์ — http 308 ไม่แตะ ASSETS, https ส่งต่อพร้อมแคชเดิม, 304/404/405, ด่านหลังบ้านยังมาก่อน', sqliteOpts, async () => {
  const asset = (cache, status = 200) => () => new Response(status === 304 ? null : 'x', { status, headers: { 'Content-Type': 'text/css', 'Cache-Control': cache, ETag: '"e1"' } })
  const assets = fakeAssets({
    '/css/site.css': asset('public, max-age=31536000, immutable'),
    '/brand/logo-c2.svg': asset('public, max-age=86400'),
    '/js/app.js': asset('public, max-age=31536000, immutable', 304),
  })
  const env = { DB: createD1(), ASSETS: assets }
  for (const d of STATIC_DIRS) {
    const r = await worker.fetch(new Request(`http://demo.example.com/${d}/x.svg?v=1`), env)
    assert.equal(r.status, 308, `http /${d}/`)
    assert.equal(r.headers.get('Location'), `https://demo.example.com/${d}/x.svg?v=1`)
  }
  assert.deepEqual(assets.calls, [], 'http ต้องไม่ถึง ASSETS')

  const css = await get('/css/site.css', env)
  assert.equal(css.status, 200)
  assert.equal(css.headers.get('Cache-Control'), 'public, max-age=31536000, immutable')
  assert.equal(css.headers.get('ETag'), '"e1"')
  assertSecurityHeaders(css, '/css/site.css')
  assert.equal((await get('/brand/logo-c2.svg', env)).headers.get('Cache-Control'), 'public, max-age=86400', '/brand ไม่ถูกเปลี่ยนเป็น no-store/immutable')
  assert.equal((await get('/js/app.js', env)).status, 304)
  assert.equal((await get('/css/site.css', env, { method: 'HEAD' })).status, 200)

  const missing = await get('/css/nope.css', env)
  assert.equal(missing.status, 404)
  assert.match(missing.headers.get('Content-Type'), /text\/html/)
  assert.equal((await get('/css/site.css', { DB: createD1() })).status, 404, 'ไม่มี binding ASSETS = 404 ไม่ใช่ 500')

  assets.calls.length = 0
  assert.equal((await get('/css/site.css', env, { method: 'POST' })).status, 405)
  assert.equal((await get('/en/css/site.css', env)).status, 404)
  assert.equal((await get('/cssx/site.css', env)).status, 404)
  assert.deepEqual(assets.calls, [], 'POST, /en/ และชื่อที่แค่ขึ้นต้นเหมือนกันต้องไม่ถึง ASSETS')
})

test('N1: redirect ผ่าน respond() (ไม่ใช้ Response.redirect) — /about/ -> /about 301 เก็บ query, ยุบ // กัน open redirect, header ครบ', sqliteOpts, async () => {
  const env = { DB: createD1() }
  const r = await get('/about/?a=1&b=2', env)
  assert.equal(r.status, 301)
  assert.equal(r.headers.get('Location'), '/about?a=1&b=2')
  assertSecurityHeaders(r, 'redirect')
  assert.equal(r.headers.get('Cache-Control'), CACHE_NONE)
  assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow')
  for (const [path, loc] of [['//evil.com/', '/evil.com'], ['///evil.com//x/', '/evil.com/x'], ['/a//b/', '/a/b']]) {
    const x = await get(path, env)
    assert.equal(x.status, 301, path)
    assert.equal(x.headers.get('Location'), loc, path)
    assert.ok(!x.headers.get('Location').startsWith('//'), path)
  }
  assert.equal((await get('/admin/', env)).headers.get('Cache-Control'), CACHE_NONE)
  assert.equal((await get('/', env)).status, 200, 'ราก "/" ไม่ถูก redirect')
  assert.equal((await get('/about', env)).status, 200, 'ไม่มี redirect วนซ้ำ (ที่อยู่แบบเดียวแล้ว)')
  // POST ไปที่มี / ท้าย ไม่ถูก redirect (เปลี่ยนเมธอดเป็น GET ไม่ได้) = 405
  assert.equal((await get('/about/', env, { method: 'POST' })).status, 405)
})

test('N1: redirect() ปฏิเสธปลายทางที่ไม่ใช่พาธภายใน (กัน open redirect / header injection)', () => {
  for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', 'evil', '', null, undefined, '/a\r\nSet-Cookie: x=1', '/a\nb', '/a\u0000']) {
    assert.throws(() => redirect({}, bad), /redirect/, JSON.stringify(bad))
  }
  const ok = redirect({}, '/ok?x=1#y', 302)
  assert.equal(ok.status, 302)
  assert.equal(ok.headers.get('Location'), '/ok?x=1#y')
})

test('L-1: 405 มี Allow: GET, HEAD ทุกเส้นทาง/ทุกเมธอดที่ไม่รองรับ; HEAD ใช้ได้', sqliteOpts, async () => {
  const env = { DB: createD1() }
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    for (const path of ['/', '/healthz', '/anything']) {   // /admin* มีเทสต์ของตัวเองใน test/admin.test.mjs (ไม่ล็อกอิน = 401)
      const r = await get(path, env, { method })
      assert.equal(r.status, 405, `${method} ${path}`)
      assert.equal(r.headers.get('Allow'), 'GET, HEAD', `${method} ${path}`)
      assertSecurityHeaders(r, `${method} ${path}`)
    }
  }
  assert.equal(methodNotAllowed({}, 'POST').headers.get('Allow'), 'POST')
  const h = await get('/', env, { method: 'HEAD' })
  assert.equal(h.status, 200)
  assert.equal(h.headers.get('Allow'), null, '200 ไม่ต้องมี Allow')
})

test('L-2: นโยบายแคชใช้ path หลังตัดคำนำหน้าภาษา (/en/admin/x = /admin/x) และ /admin* ห้ามแคชแม้ขอ Cache-Control: public โดยไม่มี cookie', () => {
  assert.deepEqual(splitLang('/en/admin/x'), { lang: 'en', path: '/admin/x' })
  assert.deepEqual(splitLang('/en'), { lang: 'en', path: '/' })
  assert.deepEqual(splitLang('/english'), { lang: 'th', path: '/english' })
  assert.deepEqual(splitLang('/admin'), { lang: 'th', path: '/admin' })
  const publicCc = () => respond({}, 'x', { headers: { 'Cache-Control': 'public, max-age=3600' } })
  for (const p of ['/admin', '/admin/', '/admin/x', '/admin/articles/1', splitLang('/en/admin/x').path]) {
    assert.equal(finalize({}, publicCc(), p).headers.get('Cache-Control'), CACHE_NONE, p)
    assert.equal(finalize({}, respond({}, 'x', { cache: 'immutable' }), p).headers.get('Cache-Control'), CACHE_NONE, p)
  }
  // เส้นทางสาธารณะที่ตั้งใจแคช (ไม่มี cookie) คงค่าเดิม; immutable ได้เฉพาะโฟลเดอร์ที่ชื่อเปลี่ยนตามเนื้อหา
  assert.equal(finalize({}, publicCc(), '/robots.txt').headers.get('Cache-Control'), 'public, max-age=3600')
  for (const p of ['/img/abc', '/fonts/x.woff2', '/css/site.css', '/js/app.js']) assert.equal(finalize({}, respond({}, 'x', { cache: 'immutable' }), p).headers.get('Cache-Control'), CACHE_IMMUTABLE, p)
  for (const p of ['/', '/about', '/articles/x', '/imgx/abc', '/brand/x.png']) assert.equal(finalize({}, respond({}, 'x', { cache: 'immutable' }), p).headers.get('Cache-Control'), CACHE_NONE, p)
})

test('/en/* ตอบ 404 หน้าเว็บ (ยังไม่เปิดภาษาอังกฤษ) พร้อม header ครบและ no-store', sqliteOpts, async () => {
  for (const p of ['/en', '/en/', '/en/img/x']) {   // /en/admin/* ผ่านด่านหลังบ้านก่อน (default-deny) — ดู test/admin.test.mjs
    const r = await get(p, { DB: createD1() })
    assert.equal(r.status, 404, p)
    assert.equal(r.headers.get('Cache-Control'), CACHE_NONE, p)
    assertSecurityHeaders(r, p)
  }
})
