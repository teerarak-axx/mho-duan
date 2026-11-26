// ขั้น 8: SEO / AEO / GEO — ตัวช่วยใน src/seo.mjs + ทุกหน้าสาธารณะ × สองสถานะ (SITE_INDEXABLE ไม่ตั้ง / =1) × (มี/ไม่มี SITE_URL)
// + robots.txt / sitemap.xml / llms.txt + JSON-LD (parse ได้ ฟิลด์ที่ schema.org ต้องการครบ ไม่มีข้อมูลแต่ง) + header/CSP ของหน้าใหม่ + ภาพ og
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import worker from '../src/index.mjs'
import { CSP, SHARED_SECURITY_HEADERS } from '../src/headers.mjs'
import { _resetSeedCheckForTests } from '../src/db.mjs'
import { DEFAULT_SETTINGS } from '../src/seed.mjs'
import { COPY_LIST } from '../scripts/build-assets.mjs'
import {
  AI_TRAINING_BOTS, DEFAULT_OG_IMAGE, absUrl, alternateLinks, bangkokDay, llmsTxt, oneLine, robotsTxt, siteOrigin, sitemapXml, thaiDate, truncateText, validIso, xmlEscape,
} from '../src/seo.mjs'
import { ENABLED_LANGS } from '../src/lang.mjs'
import { createD1, HAS_SQLITE } from './helpers/d1.mjs'
import { attr, jsonLdNodes, publicExists, readPublic, scriptProblems, tags } from './helpers/page.mjs'

const sqliteOpts = { skip: HAS_SQLITE ? false : 'ไม่มี node:sqlite' }
const ORIGIN = 'https://mhoduan.example'
const BASE = 'https://demo.example.test'
const decode = (t) => t.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const metaOf = (html, key, by = 'name') => {
  const t = tags(html, 'meta').find((m) => attr(m, by) === key)
  return t === undefined ? null : decode(attr(t, 'content') ?? '')
}
const linkOf = (html, rel) => tags(html, 'link').filter((l) => attr(l, 'rel') === rel)

async function fetchPage(path, extra = {}, db = createD1()) {
  _resetSeedCheckForTests()
  const res = await worker.fetch(new Request(BASE + path), { DB: db, DEMO_MODE: '1', ...extra })
  return { res, text: await res.text() }
}

// ---------------------------------------------------------------------------------------------
// ตัวช่วยล้วน ๆ
// ---------------------------------------------------------------------------------------------
test('siteOrigin/absUrl: ใช้ SITE_URL เท่านั้น; ค่าแปลก = null; พาธต้องขึ้นต้น "/" ตัวเดียวและไม่มีตัวอักษรอันตราย', () => {
  assert.equal(siteOrigin({ SITE_URL: 'https://x.example/path?q=1#h' }), 'https://x.example')
  for (const bad of [undefined, '', 'x', 'javascript:alert(1)', 'ftp://x', 'https://u:p@x.example', '//x.example', 123, null]) assert.equal(siteOrigin({ SITE_URL: bad }), null, String(bad))
  assert.equal(absUrl({ SITE_URL: ORIGIN }, '/articles/x'), `${ORIGIN}/articles/x`)
  assert.equal(absUrl({}, '/articles/x'), null, 'ไม่ตั้ง SITE_URL = ไม่มี URL เต็ม')
  for (const bad of ['articles', '//evil.example', '/\\evil', '/a b', '/a"b', '/a<b', '/a\nb', 5, null, undefined]) assert.equal(absUrl({ SITE_URL: ORIGIN }, bad), null, JSON.stringify(bad))
})

test('L3: SITE_URL ต้อง https (ยกเว้น localhost/127.0.0.1/[::1]) — http ของโดเมนจริง = ไม่ valid = noindex ทั้งเว็บ; AI_TRAINING ไม่สนตัวพิมพ์/ช่องว่าง', () => {
  for (const bad of ['http://www.example.com', 'http://example.com:8080', 'http://localhost.evil.example', 'http://192.168.1.5']) assert.equal(siteOrigin({ SITE_URL: bad }), null, bad)
  for (const ok of ['https://www.example.com', 'http://localhost:8787', 'http://127.0.0.1:8787', 'http://[::1]:8787']) assert.ok(siteOrigin({ SITE_URL: ok }), ok)
  assert.equal(robotsTxt({ SITE_INDEXABLE: '1', SITE_URL: 'http://www.example.com' }), 'User-agent: *\nDisallow: /\n', 'SITE_URL เป็น http = ไม่เปิดทำดัชนี')
  for (const v of ['block', 'Block', ' BLOCK ', 'block\n']) assert.match(robotsTxt({ SITE_INDEXABLE: '1', SITE_URL: ORIGIN, AI_TRAINING: v }), /User-agent: GPTBot\nDisallow: \//, JSON.stringify(v))
  for (const v of ['allow', 'no', '', undefined]) assert.ok(!/GPTBot/.test(robotsTxt({ SITE_INDEXABLE: '1', SITE_URL: ORIGIN, AI_TRAINING: v })), String(v))
})

test('truncateText: ไม่ตัดกลางตัวอักษรประกอบภาษาไทย (วรรณยุกต์/สระบน-ล่าง/ำ) ทั้งแบบมีและไม่มี Intl.Segmenter; ไม่เกินเพดานรวม …', () => {
  const thai = 'ปรึกษาแพทย์ออนไลน์สะดวกเข้าใจง่ายสำหรับผู้ใช้ทุกวัยที่ต้องการข้อมูลสุขภาพทั่วไปที่น่าเชื่อถือและอ่านเข้าใจได้โดยไม่ต้องเดินทางไปสถานพยาบาลก่อน'.repeat(3)
  const seg = new Intl.Segmenter('th', { granularity: 'grapheme' })
  const graphemes = (s) => [...seg.segment(s)].map((x) => x.segment)
  for (const useSeg of [true, false]) {
    for (let max = 5; max <= 200; max += 3) {
      const out = truncateText(thai, max, { segmenter: useSeg })
      assert.ok([...out].length <= max, `max=${max} seg=${useSeg}: ยาว ${[...out].length}`)
      assert.ok(out.endsWith('…'), `${max}`)
      const body = out.slice(0, -1)
      // ตัวที่เหลือต้องเป็น "กลุ่มตัวอักษรเต็ม" ที่ขึ้นต้นข้อความเดิมพอดี (ไม่มีตัวประกอบขาดหัว)
      assert.ok(thai.startsWith(body), `${max}: ไม่ใช่คำนำหน้าของข้อความเดิม`)
      const g = graphemes(thai)
      const used = graphemes(body).length
      assert.equal(g.slice(0, used).join(''), body, `max=${max} seg=${useSeg}: ตัดกลางกลุ่มตัวอักษร`)
      assert.ok(!/^[\p{M}ะำๅ]/u.test(thai.slice(body.length)) || false, `max=${max} seg=${useSeg}: ตัดก่อนตัวประกอบ "${thai.slice(body.length, body.length + 2)}"`)
      assert.ok(!/[เแโใไ]$/.test(body), `max=${max} seg=${useSeg}: ลงท้ายด้วยสระหน้า`)
    }
  }
  assert.equal(truncateText('สั้นพอ', 155), 'สั้นพอ')
  assert.equal(truncateText('  a \n\t b  ', 155), 'a b', 'รวมช่องว่าง')
  assert.equal(truncateText('x'.repeat(300), 155).length, 155)
  assert.equal(truncateText(null), '')
  assert.equal(truncateText('a\u0000b\u2028c', 155), 'a b c', 'ตัวควบคุม/ตัวขึ้นบรรทัดใหม่แทนด้วยช่องว่าง')
  // คำแรกยาวเกินงบ (URL ยาว) ยังตัดได้และไม่ว่าง
  assert.ok(truncateText('https://example.com/' + 'a'.repeat(400), 50).length <= 50)
  // อีโมจิ (surrogate pair) ไม่ถูกตัดครึ่ง
  const emo = truncateText('😀'.repeat(200), 21, { segmenter: false })
  assert.equal([...emo].length, 21)
  assert.ok(!/[\ud800-\udbff]$/.test(emo.slice(0, -1)))
})

test('validIso/thaiDate/bangkokDay: ค่าผิดปกติ (ปีก่อน 2000, อนาคตไกล, ไม่ใช่วันที่) = ไม่ผ่าน; วันที่ไทย พ.ศ. เขต +7', () => {
  const now = new Date('2026-11-24T05:00:00Z')
  assert.equal(validIso('2026-11-18T09:00:00Z', now), '2026-11-18T09:00:00Z')
  assert.equal(validIso('2026-11-18T09:00:00.123Z', now), '2026-11-18T09:00:00Z')
  for (const bad of ['1999-12-31T00:00:00Z', '2030-01-01T00:00:00Z', 'ไม่ใช่วันที่', '', null, undefined, 5, '2026-13-45', '0001-01-01']) assert.equal(validIso(bad, now), null, String(bad))
  assert.equal(thaiDate('2026-11-18T09:00:00Z'), '18 พฤศจิกายน 2569')
  assert.equal(thaiDate('2026-11-18T18:30:00Z'), '19 พฤศจิกายน 2569', 'หลัง 17:00 UTC = วันถัดไปที่กรุงเทพ')
  assert.equal(thaiDate('x'), '')
  assert.equal(bangkokDay('2026-11-18T18:30:00Z'), '2026-11-19')
  assert.equal(oneLine('a\r\nb\u2028c  d'), 'a b c d')
})

test('xmlEscape: & < > " \' และตัวควบคุมที่ XML ไม่รับ', () => {
  assert.equal(xmlEscape(`a&b<c>"d"'e'`), 'a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;')
  assert.equal(xmlEscape('a\u0000b\u0008c￾d'), 'abcd')
  assert.equal(xmlEscape('ไทย\n\t'), 'ไทย\n\t')
})

// ---------------------------------------------------------------------------------------------
// robots.txt / sitemap.xml / llms.txt — ตัวสร้างล้วน ๆ
// ---------------------------------------------------------------------------------------------
test('robotsTxt: ไม่ตั้ง SITE_INDEXABLE = Disallow ทั้งเว็บ ไม่มี Sitemap; =1 = Allow + Disallow หลังบ้าน/API + Sitemap (เฉพาะเมื่อมี SITE_URL); ไม่ Disallow /img/', () => {
  for (const env of [{}, { SITE_URL: ORIGIN }, { SITE_INDEXABLE: '0', SITE_URL: ORIGIN }, { SITE_INDEXABLE: 'true', SITE_URL: ORIGIN }]) {
    assert.equal(robotsTxt(env), 'User-agent: *\nDisallow: /\n')
  }
  const on = robotsTxt({ SITE_INDEXABLE: '1', SITE_URL: ORIGIN })
  assert.match(on, /^User-agent: \*\nAllow: \/\nDisallow: \/admin\nDisallow: \/api\/\nDisallow: \/_admin\n/)
  assert.ok(on.includes(`Sitemap: ${ORIGIN}/sitemap.xml`))
  assert.ok(!/Disallow: \/img/.test(on) && !/Disallow: \/\s*$/m.test(on), 'ต้องไม่บล็อก /img/ (Google Images / พรีวิวลิงก์) และไม่ปิดทั้งเว็บ')
  const noUrl = robotsTxt({ SITE_INDEXABLE: '1' })
  assert.ok(!noUrl.includes('Sitemap'), 'ไม่มี SITE_URL = ไม่ใส่ Sitemap (ไม่ใส่ URL เท็จ)')
  assert.ok(!/AI_TRAINING|GPTBot/.test(on), 'ค่าเริ่มต้น allow (ข้อ 11)')
  const block = robotsTxt({ SITE_INDEXABLE: '1', SITE_URL: ORIGIN, AI_TRAINING: 'block' })
  for (const bot of AI_TRAINING_BOTS) assert.match(block, new RegExp(`User-agent: ${bot}\\nDisallow: /\\n`))
  assert.ok(block.indexOf('Sitemap:') > block.indexOf('GPTBot'), 'บรรทัด Sitemap อยู่ท้าย')
  assert.ok(!/GPTBot/.test(robotsTxt({ SITE_INDEXABLE: '1', AI_TRAINING: 'allow' })))
})

test('sitemapXml: เฉพาะหน้าสาธารณะ + บทความที่ส่งเข้ามา; ไม่มี SITE_URL = null; lastmod ผ่านช่วงปกติเท่านั้น; escape XML; slug ผิดรูปแบบถูกข้าม', () => {
  const now = new Date('2026-11-24T05:00:00Z')
  const arts = [
    { slug: 'ok-one', published_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-20T10:00:00.500Z' },
    { slug: 'bad-date', published_at: '2026-10-01T00:00:00Z', updated_at: '1999-01-01T00:00:00Z' },
    { slug: 'future-date', published_at: null, updated_at: '2099-01-01T00:00:00Z' },
    { slug: 'A&B<script>', published_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-02T00:00:00Z' },
  ]
  assert.equal(sitemapXml({}, arts, now), null)
  const xml = sitemapXml({ SITE_URL: ORIGIN }, arts, now)
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'))
  const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])
  assert.deepEqual(locs, [`${ORIGIN}/`, `${ORIGIN}/about`, `${ORIGIN}/services`, `${ORIGIN}/articles`, `${ORIGIN}/articles/ok-one`, `${ORIGIN}/articles/bad-date`, `${ORIGIN}/articles/future-date`])
  assert.ok(!xml.includes('script') && !xml.includes('A&B'), 'slug ผิดรูปแบบต้องถูกข้าม')
  assert.ok(xml.includes('<loc>https://mhoduan.example/articles/ok-one</loc><lastmod>2026-11-20T10:00:00Z</lastmod>'))
  assert.ok(xml.includes('<loc>https://mhoduan.example/articles/bad-date</loc><lastmod>2026-10-01T00:00:00Z</lastmod>'), 'updated_at เพี้ยน -> ใช้ published_at')
  assert.ok(xml.includes('<loc>https://mhoduan.example/articles/future-date</loc></url>'), 'ทั้งคู่เพี้ยน = ไม่ใส่ lastmod')
  assert.ok(xml.includes('<loc>https://mhoduan.example/articles</loc><lastmod>2026-11-20T10:00:00Z</lastmod>'), '/articles ใช้ lastmod ล่าสุดของบทความ')
  assert.ok(!/<loc>[^<]*\/(?:admin|api|img)/.test(xml))
  assert.match(sitemapXml({ SITE_URL: ORIGIN }, [], now), /<loc>https:\/\/mhoduan\.example\/articles<\/loc><\/url>/)
})

test('llmsTxt: ไม่มี SITE_URL = null; หัวข้อบทความที่ฝังลิงก์/ขึ้นบรรทัดใหม่ถูกหนี/รวมบรรทัด (ไม่สร้างลิงก์หรือหัวข้อปลอม)', () => {
  assert.equal(llmsTxt({}, DEFAULT_SETTINGS, []), null)
  const evil = '](https://evil.example) [x\n# หัวข้อปลอม\n- [y](https://evil2.example)'
  const txt = llmsTxt({ SITE_URL: ORIGIN }, DEFAULT_SETTINGS, [{ slug: 'a-b', title: evil, summary: evil }])
  assert.ok(txt.startsWith('# หมอด่วน (Mho Duan)\n'))
  assert.ok(!/^# หัวข้อปลอม/m.test(txt) && !/^- \[y\]/m.test(txt))
  // ลิงก์ Markdown จริง = "](" ที่ "]" ไม่ถูกหนี — ทุกอันต้องเป็นของเว็บเรา
  const links = [...txt.matchAll(/(?<!\\)\]\((https?:\/\/[^)]+)\)/g)].map((m) => m[1])
  assert.ok(links.length >= 5)
  assert.ok(links.every((u) => u.startsWith(ORIGIN)), `ลิงก์ที่ไม่ใช่ของเรา: ${links.filter((u) => !u.startsWith(ORIGIN))}`)
  assert.match(txt, /\(https:\/\/mhoduan\.example\/articles\/a-b\)/)
})

test('alternateLinks: เปิดไทยภาษาเดียว = th + x-default ชี้หน้าเดียวกัน; ถ้าเปิด en จะได้ครบทุกภาษา (โครงเตรียมไว้)', () => {
  assert.deepEqual(ENABLED_LANGS, ['th'])
  assert.deepEqual(alternateLinks({ SITE_URL: ORIGIN }, '/articles'), [{ hreflang: 'th', href: `${ORIGIN}/articles` }, { hreflang: 'x-default', href: `${ORIGIN}/articles` }])
  assert.deepEqual(alternateLinks({ SITE_URL: ORIGIN }, '/articles', ['th', 'en']), [
    { hreflang: 'th', href: `${ORIGIN}/articles` }, { hreflang: 'en', href: `${ORIGIN}/en/articles` }, { hreflang: 'x-default', href: `${ORIGIN}/articles` },
  ])
  assert.deepEqual(alternateLinks({}, '/articles'), [], 'ไม่มี SITE_URL = ไม่มี hreflang')
  assert.equal(robotsTxt({ SITE_INDEXABLE: '1' }), 'User-agent: *\nDisallow: /\n', 'L3: เปิดทำดัชนีแต่ไม่มี SITE_URL = ปิดทั้งเว็บ')
})

// ---------------------------------------------------------------------------------------------
// หน้าสาธารณะทุกหน้า × สถานะ
// ---------------------------------------------------------------------------------------------
const PUBLIC = ['/', '/about', '/services', '/articles', '/articles/headache-notes']
const STATES = [
  ['ไม่ตั้ง SITE_INDEXABLE/ไม่ตั้ง SITE_URL', {}],
  ['ไม่ตั้ง SITE_INDEXABLE/ตั้ง SITE_URL', { SITE_URL: ORIGIN }],
  ['SITE_INDEXABLE=1/ไม่ตั้ง SITE_URL', { SITE_INDEXABLE: '1' }],
  ['SITE_INDEXABLE=1/ตั้ง SITE_URL', { SITE_INDEXABLE: '1', SITE_URL: ORIGIN }],
]

test('ทุกหน้า × ทุกสถานะ: X-Robots-Tag + meta robots ตรงกัน; canonical/og:url/hreflang/JSON-LD URL ประกอบจาก SITE_URL เท่านั้น (ไม่มี Host); h1 เดียว', sqliteOpts, async () => {
  for (const [label, extra] of STATES) {
    const indexable = extra.SITE_INDEXABLE === '1' && Boolean(extra.SITE_URL) // L3: ไม่มี SITE_URL = noindex (fail-safe)
    for (const path of [...PUBLIC, '/no-such-page']) {
      const { res, text } = await fetchPage(path, extra)
      const tag = `${label} ${path}`
      const robots = metaOf(text, 'robots')
      const is404 = path === '/no-such-page' // B2: 404 noindex เสมอ ไม่มี og:image/og:url
      assert.equal(res.headers.get('X-Robots-Tag'), indexable && !is404 ? null : 'noindex, nofollow', tag)
      assert.equal(robots, indexable && !is404 ? 'index, follow, max-image-preview:large' : 'noindex, nofollow', tag)
      if (is404) { assert.equal(metaOf(text, 'og:image', 'property'), null, tag); assert.equal(metaOf(text, 'og:url', 'property'), null, tag) }
      assert.ok(!text.includes('demo.example.test'), `${tag}: Host ของคำขอหลุดเข้าหน้า`)
      assert.equal([...text.matchAll(/<h1[\s>]/g)].length, 1, `${tag}: h1`)
      assert.match(text, /<html lang="th">/)
      if (path === '/no-such-page') { assert.equal(linkOf(text, 'canonical').length, 0, tag); assert.deepEqual(jsonLdNodes(text), [], `${tag}: 404 ไม่มี JSON-LD`); continue }
      const canonical = linkOf(text, 'canonical')
      if (extra.SITE_URL) {
        assert.equal(canonical.length, 1, tag)
        assert.equal(attr(canonical[0], 'href'), ORIGIN + path, tag)
        assert.equal(metaOf(text, 'og:url', 'property'), ORIGIN + path, tag)
        assert.deepEqual(linkOf(text, 'alternate').map((l) => [attr(l, 'hreflang'), attr(l, 'href')]), [['th', ORIGIN + path], ['x-default', ORIGIN + path]], tag)
        assert.equal(metaOf(text, 'og:image', 'property'), path === '/articles/headache-notes' ? `${ORIGIN}${DEFAULT_OG_IMAGE.path}` : `${ORIGIN}${DEFAULT_OG_IMAGE.path}`, tag)
        for (const u of text.match(/https?:\/\/[^"'\\\s<>]+/g) ?? []) assert.ok(u.startsWith(ORIGIN) || u.startsWith('https://schema.org') || u.startsWith('http://www.w3.org') || u === 'https://line.me/R/' /* ปุ่มแชท LINE ลอย (ลิงก์เริ่มต้น) */, `${tag}: URL เต็มที่ไม่ใช่ของเรา ${u}`)
      } else {
        assert.equal(canonical.length, 0, `${tag}: ไม่มี SITE_URL ต้องไม่มี canonical`)
        assert.equal(metaOf(text, 'og:url', 'property'), null, tag)
        assert.equal(metaOf(text, 'og:image', 'property'), null, tag)
        assert.equal(linkOf(text, 'alternate').length, 0, tag)
        // JSON-LD ที่ไม่มี SITE_URL: ไม่มี URL เต็มเลย (ไม่เดา) แต่ยัง parse ได้
        for (const m of text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
          const body = m[1].replace('"@context":"https://schema.org"', '')
          assert.ok(!/https?:\/\//.test(body), `${tag}: JSON-LD มี URL เต็มทั้งที่ไม่ตั้ง SITE_URL`)
        }
      }
    }
  }
})

test('JSON-LD ทุกหน้า: parse ได้, ไม่มี < > & ดิบ, ชนิด/ฟิลด์ที่ schema.org ต้องการครบ, @id ที่อ้างถึงมีอยู่จริงในกราฟ', sqliteOpts, async () => {
  const REQUIRED = {
    Organization: ['name', 'url', 'logo'],
    WebSite: ['name', 'url', 'inLanguage'],
    WebPage: ['name', 'url', 'inLanguage'],
    AboutPage: ['name', 'url', 'inLanguage'],
    CollectionPage: ['name', 'url', 'inLanguage'],
    Article: ['headline', 'datePublished', 'dateModified', 'author', 'publisher', 'image', 'mainEntityOfPage', 'inLanguage'],
    BreadcrumbList: ['itemListElement'],
    FAQPage: ['mainEntity'],
  }
  const expectTypes = {
    '/': ['Organization', 'WebSite', 'WebPage', 'FAQPage'],
    '/about': ['Organization', 'AboutPage', 'BreadcrumbList'],
    '/services': ['Organization', 'WebPage', 'BreadcrumbList', 'FAQPage'],
    '/articles': ['Organization', 'CollectionPage', 'BreadcrumbList'],
    '/articles/headache-notes': ['Organization', 'Article', 'BreadcrumbList', 'FAQPage'],
  }
  for (const path of PUBLIC) {
    const { text } = await fetchPage(path, { SITE_URL: ORIGIN, SITE_INDEXABLE: '1' })
    assert.deepEqual(scriptProblems(text), [], path)
    const nodes = jsonLdNodes(text)
    assert.deepEqual(nodes.map((n) => n['@type']), expectTypes[path], `${path}: ชนิดโหนด`)
    const ids = new Set(nodes.map((n) => n['@id']).filter(Boolean))
    // B5: ทุกการอ้าง {"@id": ...} (วัตถุที่มีแค่ @id) ต้องมีโหนดที่นิยาม @id นั้นในหน้าเดียวกัน (โหนดระดับบนหรือวัตถุฝังที่มี @type)
    const defined = new Set()
    const refs = []
    const walk = (v) => {
      if (Array.isArray(v)) return v.forEach(walk)
      if (v && typeof v === 'object') {
        const keys = Object.keys(v)
        if (v['@id'] && keys.length === 1) refs.push(v['@id'])
        else if (v['@id'] && v['@type']) defined.add(v['@id'])
        keys.forEach((k) => walk(v[k]))
      }
    }
    nodes.forEach(walk)
    for (const r of refs) assert.ok(defined.has(r), `${path}: อ้าง @id ที่ไม่มีโหนด: ${r}`)
    for (const n of nodes) {
      for (const f of REQUIRED[n['@type']]) assert.ok(n[f] !== undefined && n[f] !== '' && n[f] !== null, `${path}: ${n['@type']} ขาด ${f}`)
      // ทุก {"@id": ...} ที่อ้างอิงต้องมีโหนดจริงในกราฟ (ยกเว้นตัวหน้าเอง/WebSite ที่หน้าอื่นไม่มี — ตรวจเฉพาะที่ชี้ Organization ของเรา)
      const refs = JSON.stringify(n).match(/"@id":"[^"]+"/g) ?? []
      for (const r of refs) {
        const id = JSON.parse(`{${r}}`)['@id']
        if (id.endsWith('/#organization')) assert.ok(ids.has(id), `${path}: อ้าง ${id} แต่ไม่มีโหนด`)
      }
    }
    // Organization: ไม่แต่งข้อมูล — ไม่มีที่อยู่/โทร/อีเมล/sameAs/รีวิว/คะแนน
    const org = nodes.find((n) => n['@type'] === 'Organization')
    assert.equal(org.name, 'หมอด่วน')
    assert.equal(org.alternateName, 'Mho Duan')
    for (const f of ['address', 'telephone', 'email', 'sameAs', 'aggregateRating', 'review', 'contactPoint', 'taxID', 'foundingDate']) assert.ok(!(f in org), `Organization ไม่ควรมี ${f}`)
    assert.equal(org.logo.url, `${ORIGIN}/brand/apple-touch-c2-180.png`)
    assert.ok(publicExists('brand/apple-touch-c2-180.png'))
    assert.ok(!/MedicalWebPage|MedicalOrganization|Physician|"Review"|AggregateRating|SearchAction|"Person"|reviewedBy|lastReviewed/.test(text.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g).join('')), `${path}: มี markup ที่ไม่ควรมีในเดโม`)
    // BreadcrumbList: ลำดับ 1..n ต่อเนื่อง ทุกรายการมีชื่อและ URL ของเรา
    for (const bc of nodes.filter((n) => n['@type'] === 'BreadcrumbList')) {
      bc.itemListElement.forEach((it, i) => {
        assert.equal(it.position, i + 1)
        assert.ok(it.name && it.item.startsWith(ORIGIN + '/') || it.item === ORIGIN + '/')
      })
      assert.equal(bc.itemListElement.at(-1).item, ORIGIN + (path === '/' ? '/' : path), `${path}: รายการสุดท้ายของ breadcrumb = หน้านี้`)
    }
  }
})

test('JSON-LD: Article ตรงกับที่เห็นบนหน้า (headline/วันที่/ผู้เขียน/รูป) และ FAQPage ใช้ข้อความ FAQ ที่แสดงจริงเท่านั้น (หน้าแรก/บริการ/บทความ)', sqliteOpts, async () => {
  const visible = (h) => decode(h.replace(/<script\b[\s\S]*?<\/script>/g, ' ').replace(/<svg\b[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ')
  for (const [path, nQuestions] of [['/', 4], ['/services', 5], ['/articles/headache-notes', 2]]) {
    const { text } = await fetchPage(path, { SITE_URL: ORIGIN, SITE_INDEXABLE: '1' })
    const faq = jsonLdNodes(text).find((n) => n['@type'] === 'FAQPage')
    assert.equal(faq.mainEntity.length, nQuestions, path)
    assert.equal([...text.matchAll(/<details class="faq-item/g)].length, nQuestions, `${path}: จำนวนคำถามบนหน้า = ใน JSON-LD`)
    const seen = visible(text)
    for (const q of faq.mainEntity) {
      assert.equal(q['@type'], 'Question')
      assert.equal(q.acceptedAnswer['@type'], 'Answer')
      assert.ok(seen.includes(q.name), `${path}: คำถามใน JSON-LD ไม่อยู่บนหน้า: ${q.name}`)
      assert.ok(seen.includes(q.acceptedAnswer.text), `${path}: คำตอบใน JSON-LD ไม่อยู่บนหน้า`)
    }
  }
  const { text } = await fetchPage('/articles/headache-notes', { SITE_URL: ORIGIN })
  const art = jsonLdNodes(text).find((n) => n['@type'] === 'Article')
  assert.equal(art.headline, decode(/<h1[^>]*>([^<]*)<\/h1>/.exec(text)[1]))
  assert.equal(art.author['@type'], 'Organization')
  assert.equal(art.author.name, 'ทีมบรรณาธิการตัวอย่าง (สมมติ)', 'ผู้เขียนเดโม = ทีมสมมติ ไม่ใช่คนจริง')
  assert.equal(art.datePublished, '2026-11-18T09:00:00Z')
  assert.ok(art.dateModified >= art.datePublished)
  assert.match(text, /<time datetime="2026-11-18T09:00:00Z">18 พฤศจิกายน 2569<\/time>/)
  assert.deepEqual(art.image, [`${ORIGIN}${DEFAULT_OG_IMAGE.path}`], 'ไม่มีรูปปก = ภาพเริ่มต้นของเว็บ')
  assert.equal(art.mainEntityOfPage['@id'], `${ORIGIN}/articles/headache-notes`)
  assert.equal(metaOf(text, 'article:published_time', 'property'), art.datePublished)
  assert.equal(metaOf(text, 'article:section', 'property'), art.articleSection)
})

test('meta/OG/Twitter ครบทุกหน้า: title/description ไม่ว่างและไม่เกินเพดาน, og:type ถูกชนิด, twitter:card, og:site_name, locale th_TH', sqliteOpts, async () => {
  for (const path of PUBLIC) {
    const { text } = await fetchPage(path, { SITE_URL: ORIGIN })
    const title = decode(/<title>([^<]*)<\/title>/.exec(text)[1])
    const desc = metaOf(text, 'description')
    assert.ok(title && [...title].length <= 70, `${path}: title ${title}`)
    assert.ok(desc && [...desc].length >= 20 && [...desc].length <= 160, `${path}: description ${[...desc].length}`)
    assert.equal(metaOf(text, 'og:description', 'property'), desc)
    assert.equal(metaOf(text, 'twitter:description'), desc)
    assert.equal(metaOf(text, 'og:type', 'property'), path.startsWith('/articles/') ? 'article' : 'website', path)
    assert.equal(metaOf(text, 'og:locale', 'property'), 'th_TH')
    assert.equal(metaOf(text, 'og:site_name', 'property'), 'หมอด่วน')
    assert.equal(metaOf(text, 'twitter:card'), 'summary_large_image')
    assert.equal(metaOf(text, 'og:image:width', 'property'), '1200')
    assert.equal(metaOf(text, 'og:image:height', 'property'), '630')
    assert.ok(metaOf(text, 'og:image:alt', 'property'))
  }
  // titles/descriptions ไม่ซ้ำกันข้ามหน้า
  const titles = [], descs = []
  for (const path of PUBLIC) {
    const { text } = await fetchPage(path, { SITE_URL: ORIGIN })
    titles.push(/<title>([^<]*)<\/title>/.exec(text)[1]); descs.push(metaOf(text, 'description'))
  }
  assert.equal(new Set(titles).size, titles.length)
  assert.equal(new Set(descs).size, descs.length)
  // ไม่มี SITE_URL: ยังมี description/og:title แต่ไม่มีรูป/URL; twitter:card = summary
  const { text } = await fetchPage('/', {})
  assert.equal(metaOf(text, 'twitter:card'), 'summary')
  assert.ok(metaOf(text, 'og:title', 'property'))
})

// ---------------------------------------------------------------------------------------------
// /robots.txt /sitemap.xml /llms.txt ผ่าน Worker
// ---------------------------------------------------------------------------------------------
test('GET /robots.txt: ทุกสถานะตอบ 200 text/plain แคชสั้น + header ความปลอดภัยครบ; เนื้อหาตามสถานะ', sqliteOpts, async () => {
  for (const [label, extra] of STATES) {
    const { res, text } = await fetchPage('/robots.txt', extra)
    assert.equal(res.status, 200, label)
    assert.equal(res.headers.get('Content-Type'), 'text/plain; charset=utf-8')
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=600', 'แคชสั้น (เปลี่ยน SITE_INDEXABLE แล้วไม่ค้างนาน)')
    assert.equal(res.headers.get('X-Robots-Tag'), extra.SITE_INDEXABLE === '1' && extra.SITE_URL ? null : 'noindex, nofollow', label)
    for (const [k, v] of Object.entries(SHARED_SECURITY_HEADERS)) assert.equal(res.headers.get(k), v, `${label}: ${k}`)
    assert.equal(text, robotsTxt(extra), label)
  }
  assert.equal((await fetchPage('/robots.txt', {}, createD1())).text, 'User-agent: *\nDisallow: /\n')
  const head = await worker.fetch(new Request(BASE + '/robots.txt', { method: 'HEAD' }), { DB: createD1() })
  assert.equal(head.status, 200)
  assert.equal((await worker.fetch(new Request(BASE + '/robots.txt', { method: 'POST' }), { DB: createD1() })).status, 405)
})

test('GET /sitemap.xml: ต้องมี SITE_URL; ไม่ตั้ง SITE_INDEXABLE ตอบได้แต่ noindex; มีเฉพาะหน้าสาธารณะ+บทความเผยแพร่; แคชสั้น', sqliteOpts, async () => {
  for (const [label, extra] of STATES) {
    const { res, text } = await fetchPage('/sitemap.xml', extra)
    if (!extra.SITE_URL) { assert.equal(res.status, 404, `${label}: ไม่มี SITE_URL = 404 (ไม่เดา URL)`); assert.ok(!text.includes('<urlset')); continue }
    assert.equal(res.status, 200, label)
    assert.equal(res.headers.get('Content-Type'), 'application/xml; charset=utf-8')
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300')
    assert.equal(res.headers.get('X-Robots-Tag'), extra.SITE_INDEXABLE === '1' ? null : 'noindex, nofollow', label)
    assert.equal([...text.matchAll(/<url>/g)].length, 4 + 4, label)
    assert.ok(!/admin|api|draft|img/.test(text.replace('https://www.sitemaps.org/schemas/sitemap/0.9', '').replace('http://www.sitemaps.org/schemas/sitemap/0.9', '')), label)
    for (const loc of text.matchAll(/<loc>([^<]+)<\/loc>/g)) assert.ok(loc[1].startsWith(ORIGIN + '/'), loc[1])
  }
})

test('GET /llms.txt: ยังไม่เปิดทำดัชนี = 404 (ข้อ 8.1); เปิดแล้วต้องมี SITE_URL; เนื้อหาเป็นข้อความล้วนแคชสั้น', sqliteOpts, async () => {
  for (const [label, extra] of STATES) {
    const { res, text } = await fetchPage('/llms.txt', extra)
    if (extra.SITE_INDEXABLE !== '1' || !extra.SITE_URL) {
      assert.equal(res.status, 404, label)
      assert.ok(!text.includes('## บทความ'))
      continue
    }
    assert.equal(res.status, 200, label)
    assert.equal(res.headers.get('Content-Type'), 'text/plain; charset=utf-8')
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300')
    assert.ok(text.includes('## บทความ') && text.includes(`${ORIGIN}/articles/headache-notes`))
    assert.equal([...text.matchAll(/\]\(https:\/\/mhoduan\.example\/articles\//g)].length, 4)
  }
})

// ---------------------------------------------------------------------------------------------
// หน้าใหม่: header/CSP, ไม่มี inline style/script, assets/ภาพ og
// ---------------------------------------------------------------------------------------------
test('หน้าใหม่ (/articles, /articles/<slug>, robots/sitemap/llms): header ความปลอดภัยครบ CSP ไม่ผ่อน; no-store สำหรับ HTML; ไม่มี style=/<style/on*=/inline script (ld+json ได้)', sqliteOpts, async () => {
  const extra = { SITE_URL: ORIGIN, SITE_INDEXABLE: '1' }
  for (const path of ['/articles', '/articles?cat=general&page=1', '/articles/headache-notes', '/robots.txt', '/sitemap.xml', '/llms.txt']) {
    const { res, text } = await fetchPage(path, extra)
    assert.equal(res.status, 200, path)
    for (const [k, v] of Object.entries(SHARED_SECURITY_HEADERS)) assert.equal(res.headers.get(k), v, `${path}: ${k}`)
    const csp = res.headers.get('Content-Security-Policy')
    assert.equal(csp, CSP)
    assert.ok(!/unsafe-inline|unsafe-eval|\*|https?:/.test(csp), `${path}: CSP ถูกผ่อน`)
    if (res.headers.get('Content-Type').startsWith('text/html')) {
      assert.equal(res.headers.get('Cache-Control'), 'no-store', path)
      assert.ok(!/<style\b/i.test(text) && !/\sstyle\s*=/i.test(text), `${path}: style`)
      assert.ok(!/\son[a-z]+\s*=/i.test(text.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')) && !/javascript:/i.test(text), `${path}: handler`)
      assert.deepEqual(scriptProblems(text), [], path)
      assert.match(text, /<link rel="stylesheet" href="\/css\/articles\.css\?v=[0-9a-f]{10}">/, `${path}: ลิงก์ articles.css`)
      // CSP script-src 'self': ld+json ไม่ใช่สคริปต์ที่รัน — ยืนยันว่าเป็นข้อมูลล้วนด้วย type ที่ไม่ใช่ JavaScript
      for (const m of text.matchAll(/<script\b([^>]*)>/g)) assert.ok(/type="application\/ld\+json"/.test(m[1]) || /\ssrc="\/js\//.test(m[1]), m[0])
    }
  }
  // หน้าแรก/เกี่ยวกับ/บริการ ก็ไม่ผ่อน CSP และมี ld+json ได้
  const home = await fetchPage('/', extra)
  assert.equal(home.res.headers.get('Content-Security-Policy'), CSP)
  assert.deepEqual(scriptProblems(home.text), [])
})

test('ภาพ og เริ่มต้น: design/og-image-c2.png -> public/brand/og-image-c2.png ผ่าน build:assets, เป็น PNG 1200x630 ขนาดพอเหมาะ, เสิร์ฟจริง และตรงกับค่าคงที่ใน seo.mjs', () => {
  assert.ok(COPY_LIST.some(([from, to]) => from === 'og-image-c2.png' && to === 'brand/og-image-c2.png'))
  assert.ok(publicExists('brand/og-image-c2.png'))
  const buf = readFileSync(new URL('../public/brand/og-image-c2.png', import.meta.url))
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature')
  assert.equal(buf.readUInt32BE(16), DEFAULT_OG_IMAGE.width)
  assert.equal(buf.readUInt32BE(20), DEFAULT_OG_IMAGE.height)
  assert.ok(buf.length < 300 * 1024, `ภาพ og ใหญ่ ${buf.length} ไบต์ (ควร < 300 KB — แพลตฟอร์มแชร์บางแห่งตัดภาพใหญ่)`)
  assert.deepEqual(readFileSync(new URL('../design/og-image-c2.png', import.meta.url)), buf, 'public/ ต้องตรงกับต้นฉบับใน design/ (รัน npm run build:assets)')
  assert.ok(statSync(new URL('../public/brand/og-image-c2.png', import.meta.url)).isFile())
  assert.ok(readPublic('_headers').includes('/brand/*'), 'ไฟล์ใต้ /brand/ มีกฎแคชใน _headers')
})
