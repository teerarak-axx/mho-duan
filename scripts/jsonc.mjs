// อ่านไฟล์ JSONC (wrangler.jsonc): ตัดคอมเมนต์ // และ /* */ (ไม่แตะข้างในสตริง) และ comma ท้ายรายการ — ไม่เพิ่ม dependency
export function parseJsonc(text) {
  let out = ''
  let i = 0
  let inStr = false
  while (i < text.length) {
    const c = text[i]
    const n = text[i + 1]
    if (inStr) {
      out += c
      if (c === '\\') { out += n; i += 2; continue }
      if (c === '"') inStr = false
      i++
    } else if (c === '"') { inStr = true; out += c; i++ }
    else if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++ }
    else if (c === '/' && n === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i += 2 }
    else { out += c; i++ }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'))
}
