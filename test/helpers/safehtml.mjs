// ตัวตรวจ HTML ที่ตัวแปลง Markdown สร้าง — เขียนแยกอิสระจากตัวแปลง (ไม่ import อะไรจาก src/ ยกเว้นไม่ใช้เลย)
// ตรวจ: แท็ก/แอตทริบิวต์อยู่ใน allowlist, ข้อความมี < > & หลุดไม่ได้ (& ต้องเป็น entity ที่ escape เอง),
//       แท็กซ้อนถูกโครงสร้าง (content model), href อยู่ใน allowlist, rel ตรงสตริงจริงที่ตรึงไว้ (ไม่ import LINK_REL)

export const EXPECTED_REL = 'noopener noreferrer nofollow ugc' // ตั้งใจเขียนซ้ำ ไม่ import จากโค้ด: ถ้าโค้ดถอด rel เทสต์ต้องแดง

const VOID = new Set(['br', 'hr'])
const INLINE = new Set(['a', 'strong', 'em', 'code', 'br'])
const TAG_RE = /<(\/?)([a-zA-Z0-9]+)((?:\s+[a-zA-Z-]+="[^"<>]*")*)\s*>/g
const ENTITY_OK = /&(?:amp|lt|gt|quot|#39|#96);/g

// แท็กลูกที่อนุญาตของแต่ละแท็กแม่ ('' = ระดับบนสุด)
const CHILDREN = {
  '': new Set(['p', 'h2', 'h3', 'ul', 'ol', 'blockquote', 'hr']),
  blockquote: new Set(['p']),
  ul: new Set(['li']),
  ol: new Set(['li']),
  li: new Set([...INLINE, 'ul', 'ol']),
  p: INLINE, h2: INLINE, h3: INLINE,
  strong: INLINE, em: INLINE, a: new Set(['strong', 'em', 'code', 'br']),
  code: new Set(),
}
const TEXT_OK = new Set(['li', 'p', 'h2', 'h3', 'strong', 'em', 'a', 'code'])

function decodeAttr(v) {
  return v.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#96;/g, '`')
}

// คืน null ถ้าปลอดภัย หรือข้อความบอกเหตุผล
export function validateHtml(h) {
  const stack = []
  let pos = 0
  TAG_RE.lastIndex = 0
  const checkText = (text) => {
    if (text === '') return null
    if (/[<>]/.test(text)) return `stray angle in text: ${JSON.stringify(text.slice(0, 60))}`
    const rest = text.replace(ENTITY_OK, '')
    if (rest.includes('&')) return `unescaped & in text: ${JSON.stringify(text.slice(0, 60))}`
    if (/["']/.test(rest)) return `unescaped quote in text: ${JSON.stringify(text.slice(0, 60))}`
    const parent = stack.length ? stack[stack.length - 1] : ''
    if (!TEXT_OK.has(parent) && text.trim() !== '') return `text directly in <${parent || 'root'}>: ${JSON.stringify(text.slice(0, 40))}`
    if (!TEXT_OK.has(parent) && !/^\n*$/.test(text)) return `non-newline whitespace in <${parent || 'root'}>`
    return null
  }
  let m
  while ((m = TAG_RE.exec(h))) {
    const t = checkText(h.slice(pos, m.index))
    if (t) return t
    pos = TAG_RE.lastIndex
    const [, closing, name, attrs] = m
    if (!(name in CHILDREN) && !VOID.has(name)) return `tag not allowed <${name}>`
    if (name !== 'a' && attrs) return `attributes on <${name}>: ${attrs}`
    if (closing) {
      if (VOID.has(name)) return `closing void </${name}>`
      if (stack.pop() !== name) return `unbalanced </${name}>`
      continue
    }
    const parent = stack.length ? stack[stack.length - 1] : ''
    if (!CHILDREN[parent]?.has(name) && !(VOID.has(name) && CHILDREN[parent]?.has(name))) return `<${name}> not allowed inside <${parent || 'root'}>`
    if (stack.includes('a') && name === 'a') return 'nested <a>'
    if (name === 'a') {
      const am = /^ href="([^"<>]*)"(?: rel="([^"]*)")?$/.exec(attrs)
      if (!am) return `bad <a> attrs: ${attrs}`
      const href = decodeAttr(am[1])
      if (/[\s\u0000-\u001F\u007F-\u009F\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\ufffd<>"'`\\]/.test(href)) return `forbidden char in href: ${JSON.stringify(href)}`
      const ext = /^(?:https?:\/\/|mailto:)/i.exec(href)
      if (ext) {
        if (am[2] !== EXPECTED_REL) return `external link rel is ${JSON.stringify(am[2])}`
        if (/^https?:\/\//i.test(href)) {
          const authority = href.replace(/^https?:\/\//i, '').split(/[/?#]/)[0]
          if (authority === '' || authority.includes('@')) return `bad authority in href: ${href}`
        } else if (href.length <= 7) return `empty mailto: ${href}`
      } else if (/^\/(?![/\\])/.test(href)) {
        if (am[2] !== undefined) return `internal link has rel: ${href}`
      } else return `href not in allowlist: ${JSON.stringify(href)}`
    }
    if (!VOID.has(name)) stack.push(name)
  }
  const t = checkText(h.slice(pos))
  if (t) return t
  if (stack.length) return `unclosed: ${stack.join(',')}`
  return null
}
