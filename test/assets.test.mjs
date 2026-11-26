// ไฟล์สถิตย์ใน public/ (CSS/JS/ฟอนต์/รูป) + ไฟล์ที่สร้างจาก design/ (src/generated.mjs): สแกนด้วยข้อความล้วน ไม่ต้องใช้เบราว์เซอร์
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { ASSET_VERSION, HERO_1_SVG } from '../src/generated.mjs'
import { COPY_LIST, computeAssetVersion, generatedSource, prepareHeroSvg } from '../scripts/build-assets.mjs'
import { PUBLIC_DIR, readPublic, stripComments, publicExists } from './helpers/page.mjs'

const DESIGN = new URL('../design/', import.meta.url).pathname
const hasDesign = existsSync(DESIGN)
const walk = (dir) => readdirSync(join(PUBLIC_DIR, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`.replace(/^\//, '')]))
const allFiles = () => walk('')
const css = readPublic('css/site.css')
const cssCode = stripComments(css)

// ---------------------------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------------------------
test('ฟอนต์: ชื่อที่ส่งมอบไม่ใช้ "IBM Plex"/"Plex" (ชื่อไฟล์/family/CSS/JS/ฟอนต์) — เครดิต IBM อยู่ใน OFL และ README เท่านั้น (ตาม OFL ข้อ 3)', () => {
  const bad = /IBM Plex|ibm-plex|\bPlex\b/i // \b กันชนคำว่า duplex
  for (const f of allFiles().filter((x) => x.startsWith('fonts/') && !x.endsWith('OFL-MhoThaiSans.txt'))) assert.ok(!bad.test(f), f)
  for (const f of ['css/site.css', 'css/articles.css', 'css/admin.css', 'js/app.js', 'js/boot.js', 'js/admin.js', '_headers']) assert.ok(!bad.test(readPublic(f)), `public/${f} อ้างชื่อ Plex`)
  for (const f of ['layout.mjs', 'components.mjs', 'home.mjs', 'index.mjs', 'seo.mjs']) assert.ok(!bad.test(readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')), `src/${f} อ้างชื่อ Plex`)
})

test('CSS: ทุก @font-face มี font-display: swap, ชี้ไฟล์ woff2 ในเครื่องที่มีจริง; ไม่มี @import / url(http / url(//', () => {
  const faces = [...cssCode.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1])
  assert.equal(faces.length, 3, 'Mho Thai Sans 400/600/700 (ตัด 500 ออกแล้ว — ลิงก์เมนูใช้ 600)')
  const weights = []
  for (const f of faces) {
    assert.match(f, /font-display:\s*swap\s*;/)
    assert.match(f, /font-family:\s*"Mho Thai Sans"/)
    const url = /url\("(\/fonts\/[^"]+\.woff2)"\)\s*format\("woff2"\)/.exec(f)?.[1]
    assert.ok(url && publicExists(url.slice(1)), `ไฟล์ฟอนต์ไม่มี: ${url}`)
    assert.match(url, /\.v\d+\.woff2$/, 'ชื่อไฟล์ต้องมีเวอร์ชัน (.v1) เพื่อแคชยาวได้')
    weights.push(Number(/font-weight:\s*(\d+)/.exec(f)[1]))
  }
  assert.deepEqual(weights.sort(), [400, 600, 700])
  assert.ok(!/font-weight:\s*500/.test(cssCode), 'ไม่มีน้ำหนัก 500 (ไม่มีไฟล์ฟอนต์ ตัวอักษรจะเพี้ยน)')
  assert.ok(!/@import/i.test(cssCode), 'ห้าม @import')
  assert.ok(!/url\(\s*["']?(https?:)?\/\//i.test(cssCode), 'ห้ามทรัพยากรภายนอก')
  assert.ok(!/fonts\.(googleapis|gstatic)/.test(css))
  for (const m of cssCode.matchAll(/url\(\s*["']?([^"')]+)/g)) assert.ok(m[1].startsWith('/fonts/') || m[1].startsWith('data:'), `url() ที่ไม่ใช่ฟอนต์ในเครื่อง: ${m[1]}`)
})

test('CSS: ไม่มีความสูงเต็มจอแบบ vh (ใช้ dvh/svh), ไม่มี vw ที่ทำให้เลื่อนแนวนอน, ไม่มี !important นอก reduced-motion/pause', () => {
  assert.ok(!/\b\d+(\.\d+)?vh\b/.test(cssCode), 'ห้ามใช้ vh — ใช้ dvh/svh (แถบที่อยู่ของมือถือ)')
  assert.ok(/\ddvh/.test(cssCode) && /\dsvh/.test(cssCode))
  assert.ok(!/\b100vw\b/.test(cssCode), '100vw รวมความกว้างแถบเลื่อน ทำให้เลื่อนแนวนอน')
  const important = cssCode.split('\n').filter((l) => l.includes('!important'))
  for (const l of important) assert.ok(/animation|transition|opacity|transform|translate/.test(l) || /^\[hidden\]\s*\{\s*display:\s*none\s*!important/.test(l.trim()), `!important ที่ไม่เกี่ยวกับแอนิเมชัน: ${l.trim()}`)
  // แม้ในคอมเมนต์ก็ไม่ควรมีคำว่า 100vh (กัน grep เจอแล้วสับสน)
  assert.ok(!/100vh/.test(css))
})

test('CSS: มี prefers-reduced-motion, คลาส .d1–.d8, color-scheme: light, safe-area insets, :focus-visible, forced-colors, prefers-contrast', () => {
  assert.match(cssCode, /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?animation:\s*none\s*!important[\s\S]*?transition:\s*none\s*!important/)
  for (let i = 1; i <= 8; i++) assert.match(cssCode, new RegExp(`\\.d${i}\\s*\\{[^}]*transition-delay:\\s*[\\d.]+s`), `.d${i}`)
  assert.match(cssCode, /:root\s*\{\s*color-scheme:\s*light\s*;/)
  assert.match(cssCode, /env\(safe-area-inset-left\)/)
  assert.match(cssCode, /env\(safe-area-inset-right\)/)
  assert.match(cssCode, /env\(safe-area-inset-bottom\)/)
  assert.match(cssCode, /env\(safe-area-inset-top\)/)
  assert.match(cssCode, /:focus-visible\s*\{[^}]*outline:\s*3px solid/)
  assert.match(cssCode, /@media \(forced-colors: active\)/)
  assert.match(cssCode, /@media \(prefers-contrast: more\)/)
  // ไม่มีโหมดมืด = ไม่มี prefers-color-scheme: dark ใน CSS (ตั้ง color-scheme: light ชัดเจนแทน)
  assert.ok(!/prefers-color-scheme/.test(cssCode))
  // ลำดับหน่วง ~0.2 วินาที/ขั้น
  const delays = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => Number(new RegExp(`\\.d${i}\\s*\\{[^}]*transition-delay:\\s*([\\d.]+)s`).exec(cssCode)[1]))
  delays.forEach((d, i) => assert.ok(Math.abs(d - 0.2 * (i + 1)) < 1e-9, `.d${i + 1} = ${d}`))
})

test('CSS: ไม่มีความกว้างคงที่เป็นพิกเซลเกิน 480 (width/min-width) บนกล่อง — หน่วยยืดหยุ่น rem/%/clamp/min()', () => {
  for (const m of cssCode.matchAll(/(?<![-\w])(width|min-width|flex-basis)\s*:\s*([^;}]+)/g)) {
    for (const px of m[2].matchAll(/(\d+(?:\.\d+)?)px/g)) assert.ok(Number(px[1]) <= 480, `${m[1]}: ${m[2].trim()} เกิน 480px`)
  }
  // max-width ที่เป็น px ก็ไม่ควรมี (คอนเทนเนอร์ใช้ rem)
  for (const m of cssCode.matchAll(/max-width\s*:\s*(\d+)px/g)) assert.fail(`max-width เป็น px: ${m[0]}`)
  // media query ใช้ rem/em (ปรับตามขนาดฟอนต์ของผู้ใช้) — ไม่ใช้ px
  for (const m of cssCode.matchAll(/@media[^{]*\((?:min|max)-width:\s*([^)]+)\)/g)) assert.ok(/rem|em/.test(m[1]), `@media ใช้หน่วยที่ไม่ปรับตามฟอนต์: ${m[1]}`)
  assert.match(cssCode, /--container:\s*78rem/)
  assert.match(cssCode, /\.container\s*\{[^}]*max-width:\s*var\(--container\)/)
})

test('CSS: เป้าสัมผัส — ปุ่ม/เมนู/ลิงก์/ชิปลิงก์/ช่องกรอก สูงอย่างน้อย 2.75rem (44px)', () => {
  const minHeight = (selector) => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const m = new RegExp(`(?:^|\\n|\\})\\s*${esc}\\s*\\{([^}]*)\\}`).exec(cssCode)
    assert.ok(m, `ไม่พบกฎ ${selector}`)
    const v = /min-height:\s*([\d.]+)rem/.exec(m[1])
    assert.ok(v, `${selector} ไม่มี min-height เป็น rem`)
    return Number(v[1])
  }
  for (const sel of ['.btn', '.btn-sm', '.nav-link', '.brand', '.nav-btn-face', '.card-link', '.footer-list a', '.check', '.skip-link']) assert.ok(minHeight(sel) >= 2.75, `${sel} เตี้ยกว่า 44px`)
  assert.ok(minHeight('.input, .select, .textarea') >= 3)
  assert.match(cssCode, /a\.chip, button\.chip\s*\{[^}]*min-height:\s*2\.75rem/)
  assert.match(cssCode, /\.nav-toggle\s*\{[^}]*width:\s*5\.5rem;\s*height:\s*2\.75rem/)
})

test('CSS: แอนิเมชันใช้ transform/opacity เท่านั้น (keyframes ไม่แตะ layout) และมีจังหวะ 4–6 วินาทีสำหรับฟองลอย', () => {
  const frames = [...cssCode.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^}]*\})+)\s*\}/g)]
  assert.ok(frames.length >= 8)
  for (const [, name, body] of frames) {
    for (const decl of body.matchAll(/\{([^}]*)\}/g)) {
      for (const prop of decl[1].split(';').map((d) => d.split(':')[0].trim()).filter(Boolean)) {
        assert.ok(['transform', 'opacity'].includes(prop), `@keyframes ${name} แตะ ${prop}`)
      }
    }
  }
  for (const i of [1, 2, 3, 4, 5, 6, 7]) {
    const m = new RegExp(`#h1-bubble-${i}\\s*\\{\\s*animation:\\s*bob\\s+([\\d.]+)s`).exec(cssCode)
    assert.ok(m && Number(m[1]) >= 4 && Number(m[1]) <= 6, `#h1-bubble-${i}`)
  }
  assert.match(cssCode, /@keyframes bob\s*\{\s*from\s*\{\s*transform:\s*translateY\(0\);\s*\}\s*to\s*\{\s*transform:\s*translateY\(-20px\);/)
  // เนื้อหาซ่อนได้เฉพาะเมื่อมี .js (ปิด JS = เห็นทั้งหมด) และมีทางหนี js-fallback
  assert.match(cssCode, /\.js:not\(\.js-fallback\) \.reveal\s*\{\s*opacity:\s*0/)
  assert.ok(!/(^|\n)\s*\.reveal\s*\{[^}]*opacity:\s*0/.test(cssCode), '.reveal ต้องไม่ซ่อนเองโดยไม่มี .js')
  // พารัลแลกซ์ปิดบนจอเล็กและ reduced-motion
  assert.match(cssCode, /@media \(max-width: 48rem\)\s*\{\s*\[data-parallax\]\s*\{\s*translate:\s*none/)
})

// งบน้ำหนัก (ขั้น 5 ตั้งเอง): CSS ทั้งโฟลเดอร์ gzip ≤ 16 KB, ไฟล์ site.css ดิบ ≤ 64 KB
test('CSS: ไม่มี style ที่เกี่ยวกับ iframe/ภายนอก และขนาดไฟล์อยู่ในงบ (site.css gzip ≤ 16 KB, ดิบ ≤ 64 KB)', () => {
  assert.ok(statSync(join(PUBLIC_DIR, 'css/site.css')).size <= 64 * 1024)
  assert.ok(gzipSync(readFileSync(join(PUBLIC_DIR, 'css/site.css'))).length <= 16 * 1024, 'site.css gzip เกิน 16 KB')
  for (const f of readdirSync(join(PUBLIC_DIR, 'css'))) {
    const t = stripComments(readPublic(`css/${f}`))
    assert.ok(!/@import|url\(\s*["']?https?:|expression\(|(?<![-\w])behavior:|-moz-binding/i.test(t), f)
  }
})

// ---------------------------------------------------------------------------------------------
// JS
// ---------------------------------------------------------------------------------------------
test('JS: ไม่มี innerHTML/outerHTML/insertAdjacentHTML/eval/new Function/document.write/setAttribute("style")/cssText/ข้อความเป็นอาร์กิวเมนต์ของ setTimeout', () => {
  for (const f of readdirSync(join(PUBLIC_DIR, 'js'))) {
    const code = readPublic(`js/${f}`).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
    for (const bad of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new\s+Function/, /document\.write/, /setAttribute\(\s*['"]style/, /cssText/, /\.srcdoc/, /import\s*\(/, f === 'admin.js' ? /XMLHttpRequest/ : /XMLHttpRequest|\bfetch\s*\(/, /https?:\/\//, /localStorage|sessionStorage|document\.cookie/, /setTimeout\(\s*['"`]/, /setInterval\(\s*['"`]/]) {
      assert.ok(!bad.test(code), `js/${f} มี ${bad}`)
    }
    assert.ok(!/\.style\.(?!setProperty|removeProperty)/.test(code), `js/${f}: เขียน style ด้วย CSSOM ผ่าน setProperty/removeProperty เท่านั้น`)
  }
  // ตัวตรวจต้องจับได้จริง
  assert.ok(/innerHTML/.test('el.innerHTML = x'))
})

test('JS: app.js — IntersectionObserver, reduced-motion, จอเล็ก ≤ 48rem, data-parallax, หยุดเมื่อแท็บซ่อน; boot.js ตั้งคลาส js + ทางหนี js-fallback; ทั้งคู่ไม่ใหญ่', () => {
  const app = readPublic('js/app.js')
  for (const needle of ["IntersectionObserver", "prefers-reduced-motion: reduce", "(max-width: 48rem)", "data-parallax", "visibilitychange", "document.hidden", "js-ready", "setProperty('--py'", "requestAnimationFrame"]) {
    assert.ok(app.includes(needle), `app.js ไม่มี ${needle}`)
  }
  assert.ok(!app.includes('.style.top') && !app.includes('.style.transform'), 'ไม่เขียน style ตรง ๆ — ใช้ตัวแปร CSS')
  // งบ JS (ขั้น 5 ตั้งเอง): app.js + boot.js รวมกัน gzip ≤ 6 KB, app.js ดิบ ≤ 16 KB (ไม่ minify)
  assert.ok(statSync(join(PUBLIC_DIR, 'js/app.js')).size <= 16 * 1024)
  assert.ok(gzipSync(Buffer.concat([readFileSync(join(PUBLIC_DIR, 'js/app.js')), readFileSync(join(PUBLIC_DIR, 'js/boot.js'))])).length <= 6 * 1024, 'JS gzip รวมเกิน 6 KB')
  for (const needle of ['[data-carousel]', 'scrollTo', "'Enter'", 'aria-expanded', 'data-steps', "setProperty('--draw'", 'is-stuck']) assert.ok(app.includes(needle), `app.js ไม่มี ${needle}`)
  const boot = readPublic('js/boot.js')
  assert.ok(boot.includes("classList.add('js')") && boot.includes('js-fallback') && boot.includes('js-ready'))
  assert.ok(statSync(join(PUBLIC_DIR, 'js/boot.js')).size <= 800)
  assert.deepEqual(readdirSync(join(PUBLIC_DIR, 'js')).sort(), ['admin.js', 'app.js', 'boot.js'])   // admin.js โหลดเฉพาะหน้าหลังบ้าน (pageshow/bfcache)
})

// ---------------------------------------------------------------------------------------------
// public/ ทั้งโฟลเดอร์
// ---------------------------------------------------------------------------------------------
test('public/: ไม่มี .html, ไม่มีไฟล์เกินงบ (woff2 ≤ 30 KB, svg ≤ 20 KB, png ≤ 450 KB), นามสกุลที่อนุญาต, มีใบอนุญาต OFL ของฟอนต์, ฟอนต์ 3 น้ำหนัก', () => {
  const files = allFiles()
  const ALLOWED = /\.(css|js|woff2|svg|png|txt)$/
  for (const f of files) {
    if (['_headers', '.assetsignore'].includes(f)) continue
    assert.ok(!/\.html?$/i.test(f), `${f}: ห้ามมี .html ใน public/`)
    assert.match(f, ALLOWED, `${f}: นามสกุลที่ไม่คาดไว้`)
    const size = statSync(join(PUBLIC_DIR, f)).size
    if (f.endsWith('.woff2')) assert.ok(size <= 30 * 1024, `${f} ${size}`)
    if (f.endsWith('.svg')) assert.ok(size <= 20 * 1024, `${f} ${size}`)
    if (f.endsWith('.png')) assert.ok(size <= 450 * 1024, `${f} ${size}`)
  }
  for (const w of [400, 600, 700]) assert.ok(files.includes(`fonts/mho-thai-sans-${w}.v1.woff2`), `ขาดฟอนต์ ${w}`)
  assert.ok(!files.includes('fonts/mho-thai-sans-500.v1.woff2'), 'ฟอนต์ 500 ไม่ใช้แล้ว ต้องไม่ค้างใน public/')
  assert.ok(files.includes('fonts/OFL-MhoThaiSans.txt'))
  assert.match(readPublic('fonts/OFL-MhoThaiSans.txt'), /SIL OPEN FONT LICENSE Version 1\.1/i)
  // woff2 จริง (magic "wOF2")
  for (const w of [400, 600, 700]) assert.equal(readFileSync(join(PUBLIC_DIR, `fonts/mho-thai-sans-${w}.v1.woff2`)).subarray(0, 4).toString('latin1'), 'wOF2')
  // คัดลอกเฉพาะโลโก้ C2 — ไม่มีไฟล์ A/B/C เดิมใน public/
  for (const f of files.filter((x) => x.startsWith('brand/'))) assert.match(f, /-c2[-.]/, `${f}: ไม่ใช่ไฟล์ C2`)
  assert.equal(files.filter((x) => x.startsWith('icons/')).length, 12, 'ไอคอนฟีเจอร์ 6 + ไอคอนบริการ 6')
  // SVG ในโฟลเดอร์ public ไม่มีสคริปต์/ข้อมูลภายนอก
  for (const f of files.filter((x) => x.endsWith('.svg'))) {
    const t = readPublic(f)
    assert.ok(!/<script|<style|<foreignObject|\son[a-z]+\s*=|href\s*=|<image/i.test(t), `${f}: มีองค์ประกอบที่ไม่ปลอดภัย`)
  }
})

// ---------------------------------------------------------------------------------------------
// ไฟล์ที่สร้างจาก design/ — ต้องตรงกับต้นฉบับและแฮชเวอร์ชันต้องทันสมัย
// ---------------------------------------------------------------------------------------------
test('ASSET_VERSION ตรงกับแฮชของ public/css + public/js ปัจจุบัน (ถ้าล้ม: รัน npm run build:assets)', () => {
  assert.equal(ASSET_VERSION, computeAssetVersion(), 'แก้ CSS/JS แล้วลืมรัน `npm run build:assets` — ลิงก์ ?v= จะค้างของเก่าในแคช immutable')
  assert.match(ASSET_VERSION, /^[0-9a-f]{10}$/)
})

test('src/generated.mjs ตรงกับ design/illustrations/hero-1-c2.svg และไฟล์ที่คัดลอกไป public/ ตรงกับต้นฉบับใน design/ ทุกไบต์', { skip: hasDesign ? false : 'ไม่มีโฟลเดอร์ design/' }, () => {
  const src = readFileSync(join(DESIGN, 'illustrations/hero-1-c2.svg'), 'utf8')
  assert.equal(HERO_1_SVG, prepareHeroSvg(src))
  for (const [from, to] of COPY_LIST) {
    assert.ok(readFileSync(join(DESIGN, from)).equals(readFileSync(join(PUBLIC_DIR, to))), `${to} ไม่ตรงกับ design/${from} (รัน npm run build:assets)`)
  }
  assert.equal(readFileSync(new URL('../src/generated.mjs', import.meta.url), 'utf8'), generatedSource(src, computeAssetVersion()))
})

test('prepareHeroSvg ปฏิเสธ SVG ที่ไม่ปลอดภัยหรือโครงผิด (style/script/href/id ซ้ำ/id ผิด prefix/ขาด data-parallax)', () => {
  const good = readFileSync(join(DESIGN, 'illustrations/hero-1-c2.svg'), 'utf8')
  if (!hasDesign) return
  assert.doesNotThrow(() => prepareHeroSvg(good))
  const inject = (frag) => good.replace('</svg>', `${frag}</svg>`)
  for (const [label, bad] of [
    ['style', inject('<style>a{}</style>')], ['script', inject('<script>alert(1)</script>')], ['onload', inject('<g onclick="x()"/>')],
    ['style attr', inject('<g style="fill:red"/>')], ['href', inject('<a href="https://x.example"><g/></a>')], ['image', inject('<image/>')],
    ['id ซ้ำ', inject('<g id="h1-phone"/>')], ['id ผิด prefix', inject('<g id="logo-title"/>')],
    ['ขาด parallax', good.replace(' data-parallax="slow"', '')],
  ]) assert.throws(() => prepareHeroSvg(bad), /hero svg/, label)
})

test('workflow: package.json มีสคริปต์ build:assets และ README อธิบายลำดับ (แก้ CSS/JS -> build:assets -> test)', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.scripts['build:assets'], 'node scripts/build-assets.mjs')
  assert.ok(readFileSync(new URL('../README.md', import.meta.url), 'utf8').includes('npm run build:assets'))
})
