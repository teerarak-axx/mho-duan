// ตัวแปลง Markdown ชุดจำกัดที่ปลอดภัย (เขียนเอง ไม่มี dependency) — ขั้น 3 ของแผน (ข้อ 8)
//
// ใช้ตอน "บันทึกบทความ" เท่านั้น แล้วเก็บผลลัพธ์ไว้ใน articles.body_html
// (ไม่แปลงทุกครั้งที่มีคนเปิดหน้า เพราะงบ CPU ของ Workers ฟรีจำกัด)
//
// หลักความปลอดภัย (อ่านก่อนแก้โค้ดไฟล์นี้):
//  1. ไม่มีทางที่ข้อความต้นทางจะกลายเป็นแท็ก/แอตทริบิวต์ได้เอง: ข้อความทุกส่วนผ่าน escapeHtml()
//     ก่อนลงผลลัพธ์ ส่วนแท็ก HTML ทั้งหมดถูกสร้างจากสตริงคงที่ในไฟล์นี้เท่านั้น
//  2. แท็กที่เป็นไปได้มีแค่: a p h2 h3 strong em ul ol li blockquote hr code br
//  3. แอตทริบิวต์ที่เป็นไปได้มีแค่ href และ rel ของ <a> (href ผ่านการตรวจ scheme แบบ allowlist + escape)
//  4. ไม่ใช้ regex ที่ซ้อน quantifier (เสี่ยง ReDoS) — ตัวแปลงอินไลน์เป็นการไล่อ่านครั้งเดียว
//     ใช้ stack ของตัวคั่น (delimiter) แบบเวลาเชิงเส้น ไม่มีการย้อนกลับ (backtrack)
//  5. จำกัดขนาดอินพุตและความลึกของรายการ เกินแล้วคืน { error } แทนที่จะแปลงต่อ
//
// รูปแบบที่ "ไม่รองรับ" (แสดงเป็นข้อความธรรมดา): รูป ![](), ตาราง, HTML ดิบ, footnote, code block ```,
// ลิงก์ที่มี title, ลิงก์อัตโนมัติ (<http://..> / URL เปล่า ๆ), หัวข้อ/รายการซ้อนใน quote,
// URL ที่มีวงเล็บ ( ) (ลิงก์ถูกตัดที่ ")" ตัวแรก — ให้เขียนเป็น %28 %29), URL แบบ user:pass@host

import { escapeHtml } from './html.mjs'

// เวอร์ชันของตัวแปลง — เขียนลงคอลัมน์ articles.render_version ตอนสร้าง body_html
// เมื่อแก้ตัวแปลงจนผลลัพธ์เปลี่ยน (หรืออุดช่องโหว่) ให้ +1 แล้วแปลงบทความที่ render_version ต่ำกว่าใหม่ทั้งหมด
export const RENDER_VERSION = 1

// ความยาวสูงสุดของต้นฉบับ นับเป็นหน่วย UTF-16 (String.length) — ตรงกับที่เก็บใน body_markdown และที่ตรวจฟอร์ม
// (อีโมจิ 1 ตัวนับเป็น 2 หน่วย) ตามแผน ≤ 20,000 และเพื่อให้เคสร้ายสุดจบในไม่กี่ ms (เพดาน CPU 10 ms ของ Workers ฟรี)
export const MAX_LENGTH = 20000
export const MAX_LIST_DEPTH = 3 // จำนวนชั้นของรายการ
const MAX_URL_LENGTH = 2000
// งบรวมของ "ความยาว URL ที่ลองแล้วไม่ผ่าน" ต่อหนึ่งบทความ (หนึ่งการเรียก renderMarkdown) — กัน [a](/%2F[a](/%2F... ซ้ำ ๆ ที่ทุก ] ต้องตรวจ
// URL ยาวเกือบ 2,000 ตัวใหม่ทั้งหมด (O(n * 2000)) ลิงก์ที่ผ่านไม่นับ (ความยาวรวมถูกจำกัดด้วย n อยู่แล้ว)
// ใช้หมดแล้ว "[x](" ที่เหลือทั้งบทความแสดงเป็นข้อความธรรมดา — บทความปกติไม่มีทางถึงเพดานนี้
const MAX_FAILED_URL_CHARS = 4 * MAX_URL_LENGTH
export const LINK_REL = 'noopener noreferrer nofollow ugc'

// ---------------------------------------------------------------------------------------------
// ตัวช่วยทั่วไป
// ---------------------------------------------------------------------------------------------

// ใช้ใน attribute: escapeHtml + backtick (กัน parser เก่าบางตัวที่ถือ ` เป็นตัวปิดค่าแอตทริบิวต์)
const escapeAttr = (value) => escapeHtml(value).replace(/`/g, '&#96;')

// ตัวควบคุม C0 (ยกเว้น \n \t), DEL, C1 (U+0080–U+009F ทั้งช่วง), ตัวควบคุมทิศทางข้อความ (bidi override/isolate), BOM
// คลาสอักขระล้วน ๆ ไม่มี quantifier ซ้อน => เวลาเชิงเส้น
// หมายเหตุ: ไม่แตะ zero-width space/joiner เพราะภาษาไทยและอีโมจิใช้จริง — ใน URL ถูกปฏิเสธแยกต่างหาก (BAD_URL_CHAR)
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\uFEFF]/g
export const REPLACEMENT_CHAR = '\uFFFD'

// ตัดสินใจ: "แทนที่" ด้วย U+FFFD ไม่ "ตัดทิ้ง" — ถ้าตัดทิ้ง https://a.com<NUL>javascript:x จะต่อกันเป็น URL อื่นที่ผ่านตรวจ
// ได้ (หรือเปลี่ยนความหมายของ ** / ] ที่คั่นอยู่) แต่ถ้าแทนด้วย U+FFFD แล้ว BAD_URL_CHAR จะปฏิเสธลิงก์ทั้งอัน
// ในข้อความธรรมดาจะเห็นเป็นอักขระแทน (replacement character) ให้แอดมินรู้ว่ามีตัวแปลกปลอม (ความยาวไม่เปลี่ยน: 1 หน่วย UTF-16 ต่อ 1 ตัว)
function normalizeSource(src) {
  return src
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2028\u2029]/g, '\n')
    .replace(CONTROL_CHARS, REPLACEMENT_CHAR)
    .replace(/\t/g, '    ')
}

const ASCII_PUNCT = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'

// ตารางอักขระพิเศษของตัวแปลงอินไลน์ (รหัส ASCII) — ตัวอื่นข้ามเร็ว ๆ ได้เลย
const SPECIAL = new Uint8Array(128)
for (const ch of '\\`*_[]\n') SPECIAL[ch.charCodeAt(0)] = 1

const WS_RE = /^\s$/u
const PUNCT_RE = /^[\p{P}\p{S}]$/u

// อักขระก่อน/หลังตำแหน่ง (นับเป็น code point) สำหรับกฎ flanking ของ * และ _
function charBefore(s, i) {
  if (i <= 0) return ''
  const lo = s.charCodeAt(i - 1)
  if (lo >= 0xdc00 && lo <= 0xdfff && i >= 2) {
    const hi = s.charCodeAt(i - 2)
    if (hi >= 0xd800 && hi <= 0xdbff) return s.slice(i - 2, i)
  }
  return s[i - 1]
}
function charAfter(s, i) {
  if (i >= s.length) return ''
  const hi = s.charCodeAt(i)
  if (hi >= 0xd800 && hi <= 0xdbff && i + 1 < s.length) return s.slice(i, i + 2)
  return s[i]
}
const isWs = (c) => c === '' || WS_RE.test(c) // ต้น/ท้ายข้อความนับเป็นช่องว่าง
const isPunct = (c) => c !== '' && PUNCT_RE.test(c)

// ---------------------------------------------------------------------------------------------
// ตรวจ URL (allowlist) — ส่งออกให้ที่อื่นใช้ได้ (เช่น og tag / ลิงก์ในหน้าแอดมิน)
// ---------------------------------------------------------------------------------------------

// ห้ามมีใน URL ดิบเลย: ช่องว่าง/ตัวควบคุม/อักขระรูปแบบ (Cf เช่น zero-width, bidi)/ " ' ` < > \
// และ U+FFFD (ตัวแทนของตัวควบคุมที่ normalizeSource แทนให้ — ลิงก์ที่เคยมี NUL ถูกปฏิเสธทั้งอัน)
const BAD_URL_CHAR = /[\s\u0000-\u001F\u007F-\u009F\uFFFD\p{Cf}<>"'`\\]/u

const NAMED_ENTITIES = {
  colon: ':', tab: '\t', newline: '\n', sol: '/', bsol: '\\', amp: '&', lt: '<', gt: '>',
  quot: '"', apos: "'", period: '.', lpar: '(', rpar: ')', num: '#',
}

// ถอดรหัส entity + percent-encoding + ตัดช่องว่าง/ตัวควบคุม/Cf แล้วทำเป็นตัวพิมพ์เล็ก
// ใช้ตรวจซ้ำเป็นชั้นที่สอง (defense in depth) — ค่าที่ลงใน href ยังเป็นค่าดิบที่ผ่านการ allowlist แล้ว
function decodeForCheck(value) {
  let v = value
  for (let round = 0; round < 3; round++) {
    const before = v
    v = v.replace(/&(#x[0-9a-f]{1,8}|#[0-9]{1,9}|[a-z]{2,10});?/gi, (m, body) => {
      if (body[0] === '#') {
        const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
      }
      const named = NAMED_ENTITIES[body.toLowerCase()]
      return named === undefined ? m : named
    })
    v = v.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    v = v.replace(/[\s\u0000-\u001F\u007F-\u009F\p{Cf}]/gu, '')
    if (v === before) break
  }
  return v.toLowerCase()
}

/**
 * ตรวจ URL ที่จะใส่ href — คืน { url, external } ถ้าปลอดภัย หรือ null ถ้าไม่ผ่าน
 * อนุญาต: http://  https://  mailto:  และ path ภายในที่ขึ้นต้น "/" ตัวเดียว (ไม่ใช่ "//" หรือ "/\")
 * external = true สำหรับ http/https/mailto (ต้องใส่ rel)
 *
 * ข้อควรระวังตอนใช้ (L6):
 *  - ไม่รองรับ tel: — ฟิลด์เบอร์โทร/ติดต่อในหลังบ้านต้องใช้ตัวตรวจแยกที่ตรวจรูปแบบเบอร์เอง ห้ามเอามาตรวจด้วยฟังก์ชันนี้
 *  - path ภายในที่ขึ้นต้น "/" "ผ่านทุกอัน" (เช่น /admin/logout, /admin/reset) ฟังก์ชันนี้ไม่รู้ว่าเส้นทางไหนเปลี่ยนสถานะ
 *    ดังนั้นเส้นทางที่เปลี่ยนสถานะต้องเป็น POST + CSRF เท่านั้น (ห้ามให้ GET ลบ/ออกจากระบบได้ เพราะบทความฝังลิงก์ไปหาได้)
 *  - http/https ต้องมี host จริง และห้ามมี userinfo (user:pass@host) — "https://good.com@evil.com" ถูกปฏิเสธเพราะหลอกคลิก
 *  - ทุกฟิลด์ที่กลายเป็น URL ต้องตรวจทั้งตอนบันทึกและตอนแสดง
 */
export function checkUrl(input) {
  if (typeof input !== 'string') return null
  const dest = input.trim()
  if (dest.length === 0 || dest.length > MAX_URL_LENGTH) return null
  if (BAD_URL_CHAR.test(dest)) return null // ไม่ "ตัด" แล้วปล่อยผ่าน — ปฏิเสธทั้งลิงก์เลย (java\tscript: ฯลฯ)

  const lower = dest.toLowerCase()
  let kind
  if (lower.startsWith('https://') && dest.length > 8) kind = 'https://'
  else if (lower.startsWith('http://') && dest.length > 7) kind = 'http://'
  else if (lower.startsWith('mailto:') && dest.length > 7) kind = 'mailto:'
  else if (dest[0] === '/' && dest[1] !== '/') kind = '/'
  else return null

  if (kind === 'https://' || kind === 'http://') {
    // authority = ส่วนหลัง :// ถึง / ? # ตัวแรก — ต้องไม่ว่าง (https://?  https://#  https://) และห้ามมี @ (userinfo หลอกคลิก)
    const rest = dest.slice(kind.length)
    let end = 0
    while (end < rest.length && rest[end] !== '/' && rest[end] !== '?' && rest[end] !== '#') end++
    const authority = rest.slice(0, end)
    if (authority === '' || authority.includes('@') || authority[0] === ':') return null
  }

  // ชั้นที่สอง: ถอดรหัสแล้วต้องยังตรงชนิดเดิม (เช่น /%2Fevil.com ถอดแล้วเป็น //evil.com => ปฏิเสธ)
  const decoded = decodeForCheck(dest)
  if (kind === '/') {
    if (decoded[0] !== '/' || decoded[1] === '/' || decoded[1] === '\\') return null
  } else if (!decoded.startsWith(kind)) {
    return null
  }
  return { url: dest, external: kind !== '/' }
}

// ---------------------------------------------------------------------------------------------
// อินไลน์: **หนา** *เอียง* _เอียง_ `โค้ด` [ลิงก์](url) \อักขระ  และขึ้นบรรทัดใหม่ => <br>
// ---------------------------------------------------------------------------------------------
//
// ไล่อ่านครั้งเดียว เก็บผลลัพธ์เป็นชิ้น (tokens) ใน out[] แล้ว join ตอนท้าย
// stack เก็บ "ตัวเปิด" ที่ยังไม่จับคู่ (* _ [) — ตัวปิดมองหาตัวเปิดชนิดเดียวกันบนสุดด้วย last[] ในเวลา O(1)
// เมื่อจับคู่แล้ว ตัวเปิดที่ค้างอยู่เหนือมันถูกทิ้ง (กลายเป็นข้อความธรรมดา) => แท็กซ้อนกันถูกต้องเสมอ
// ตัวเปิดที่ไม่ได้จับคู่ไม่เคยกลายเป็นแท็ก — ออกเป็นข้อความ * _ [ ตามเดิม

const K_STAR = 0
const K_UNDER = 1
const K_BRACKET = 2

function renderInline(s, ctx) {
  const n = s.length
  const out = []
  const stack = []
  let last = [-1, -1, -1] // ดัชนีบนสุดใน stack ของ [*, _, []
  let blockBelow = 0 // ตัวเปิด [ ที่ดัชนี < ค่านี้ทำลิงก์ไม่ได้แล้ว (ห้ามลิงก์ซ้อนลิงก์)
  let textStart = 0
  let i = 0

  // --- ตัวช่วยของ stack ---
  const pushDelim = (entry) => {
    entry.snap = last.slice()
    stack.push(entry)
    last[entry.kind] = stack.length - 1
  }
  const truncateTo = (len) => { // ทิ้งตัวคั่นที่ดัชนี >= len
    if (stack.length > len) {
      last = stack[len].snap
      stack.length = len
    }
    if (blockBelow > len) blockBelow = len
  }
  const flush = (end) => {
    if (end > textStart) out.push(escapeHtml(s.slice(textStart, end)))
  }

  // --- โค้ดอินไลน์: หาตัวปิด (จำนวน ` เท่ากัน) ด้วยตัวชี้ที่เดินหน้าอย่างเดียว => เชิงเส้น ---
  let backtickRuns = null // Map<ความยาว, ตำแหน่งเริ่มของแต่ละ run[]>
  const runPtr = new Map()
  const buildRuns = () => {
    backtickRuns = new Map()
    let p = 0
    while (p < n) {
      const ch = s.charCodeAt(p)
      // ต้องเดินให้ตรงกับตัวไล่หลัก: \ + เครื่องหมายวรรคตอน = ตัวอักษรตรง ๆ ข้ามทั้งคู่ (รวม \` ที่ไม่นับเป็น run)
      // ถ้าไม่ข้าม ความยาว run ที่นี่จะไม่ตรงกับที่ตัวไล่หลักเห็น (\``` = หนีหนึ่งตัว + run 2 ตัว) แล้ว get(len) ได้ undefined
      if (ch === 92 && p + 1 < n && ASCII_PUNCT.includes(s[p + 1])) { p += 2; continue }
      if (ch !== 96) { p++; continue }
      let q = p
      while (q < n && s.charCodeAt(q) === 96) q++
      const list = backtickRuns.get(q - p)
      if (list) list.push(p)
      else backtickRuns.set(q - p, [p])
      p = q
    }
  }

  // --- หา ")" ถัดไป โดยเก็บแคชไว้ไม่ให้ไล่ซ้ำ (from ต้องเพิ่มขึ้นเสมอ) ---
  let parenCache = -2 // -2 = ยังไม่เคยหา, -1 = ไม่มี ")" เหลือแล้ว
  const nextParen = (from) => {
    if (parenCache === -1) return -1
    if (parenCache >= from) return parenCache
    parenCache = s.indexOf(')', from)
    return parenCache
  }

  while (i < n) {
    const c = s.charCodeAt(i)
    if (c >= 128 || SPECIAL[c] === 0) { i++; continue }

    if (c === 10) { // ขึ้นบรรทัดใหม่ในย่อหน้า
      flush(i)
      out.push('<br>')
      i++
      textStart = i
      continue
    }

    if (c === 92) { // \ + เครื่องหมายวรรคตอน ASCII = ตัวอักษรนั้นตรง ๆ
      const next = s[i + 1]
      if (next !== undefined && ASCII_PUNCT.includes(next)) {
        flush(i)
        out.push(escapeHtml(next))
        i += 2
        textStart = i
      } else {
        i++
      }
      continue
    }

    if (c === 96) { // `โค้ด`
      let end = i
      while (end < n && s.charCodeAt(end) === 96) end++
      const len = end - i
      if (!backtickRuns) buildRuns()
      const list = backtickRuns.get(len)
      let ptr = list ? runPtr.get(len) || 0 : 0 // list เป็น undefined ไม่ควรเกิด (กันไว้ ไม่ให้ throw)
      while (list && ptr < list.length && list[ptr] < end) ptr++
      runPtr.set(len, ptr)
      if (list && ptr < list.length) {
        const close = list[ptr]
        const code = s.slice(end, close).replace(/\n/g, ' ').trim()
        if (code !== '') {
          flush(i)
          out.push('<code>' + escapeHtml(code) + '</code>')
          i = close + len
          textStart = i
          runPtr.set(len, ptr + 1)
          continue
        }
      }
      i = end // ไม่มีตัวปิด (หรือว่าง) => ข้อความธรรมดา
      continue
    }

    if (c === 42 || c === 95) { // * หรือ _
      let end = i
      while (end < n && s.charCodeAt(end) === c) end++
      const ch = c === 42 ? '*' : '_'
      const kind = c === 42 ? K_STAR : K_UNDER
      const prev = charBefore(s, i)
      const next = charAfter(s, end)
      const wsPrev = isWs(prev), wsNext = isWs(next)
      const puPrev = isPunct(prev), puNext = isPunct(next)
      const left = !wsNext && (!puNext || wsPrev || puPrev)
      const right = !wsPrev && (!puPrev || wsNext || puNext)
      // _ ห้ามเปิด/ปิดกลางคำ (snake_case) — * ใช้ติดกับตัวอักษรไทยได้
      const canOpen = kind === K_STAR ? left : left && (!right || puPrev)
      const canClose = kind === K_STAR ? right : right && (!left || puNext)

      flush(i)
      let remaining = end - i
      while (remaining > 0 && canClose && last[kind] >= 0) {
        const idx = last[kind]
        const op = stack[idx]
        const use = remaining >= 2 && op.len >= 2 ? 2 : 1
        truncateTo(idx + 1) // ทิ้งตัวเปิดที่ค้างอยู่ระหว่างคู่นี้
        op.len -= use
        op.tags = (use === 2 ? '<strong>' : '<em>') + op.tags // คู่ที่จับทีหลังอยู่ด้านนอก
        out[op.tok] = ch.repeat(op.len) + op.tags
        out.push(use === 2 ? '</strong>' : '</em>')
        remaining -= use
        if (op.len === 0) truncateTo(idx)
      }
      if (remaining > 0) {
        const tok = out.push(ch.repeat(remaining)) - 1
        if (canOpen) pushDelim({ kind, len: remaining, tok, tags: '', noLink: false })
      }
      i = end
      textStart = i
      continue
    }

    if (c === 91) { // [
      flush(i)
      const tok = out.push('[') - 1
      // "![" = รูป ซึ่งไม่รองรับ: ไม่ให้กลายเป็นลิงก์ ออกมาเป็นข้อความตรง ๆ
      pushDelim({ kind: K_BRACKET, len: 1, tok, tags: '', noLink: i > 0 && s.charCodeAt(i - 1) === 33 })
      i++
      textStart = i
      continue
    }

    // c === 93 : ]
    flush(i)
    i++
    textStart = i
    const idx = last[K_BRACKET]
    if (idx < 0) { out.push(']'); continue }
    const op = stack[idx]
    let linked = false
    if (!op.noLink && idx >= blockBelow && s.charCodeAt(i) === 40 && out.length > op.tok + 1) {
      const close = nextParen(i + 1)
      if (close !== -1 && close - (i + 1) <= MAX_URL_LENGTH && ctx.failedUrlChars <= MAX_FAILED_URL_CHARS) {
        const checked = checkUrl(s.slice(i + 1, close))
        if (!checked) ctx.failedUrlChars += close - (i + 1) + 1
        if (checked) {
          truncateTo(idx) // ทิ้ง [ นี้และตัวเปิดที่ค้างอยู่ในข้อความลิงก์
          out[op.tok] = `<a href="${escapeAttr(checked.url)}"${checked.external ? ` rel="${LINK_REL}"` : ''}>`
          out.push('</a>')
          blockBelow = stack.length // [ ที่อยู่ก่อนหน้าทั้งหมดทำลิงก์ซ้อนไม่ได้อีก
          i = close + 1
          textStart = i
          linked = true
        }
      }
    }
    if (!linked) {
      truncateTo(idx)
      out.push(']')
    }
  }
  flush(n)
  return out.join('')
}

// ---------------------------------------------------------------------------------------------
// บล็อก: ย่อหน้า หัวข้อ รายการ quote เส้นคั่น (ไล่ทีละบรรทัด เวลาเชิงเส้น)
// ---------------------------------------------------------------------------------------------

const isBlank = (line) => line.trim() === ''

function headingOf(trimmed) {
  if (trimmed.charCodeAt(0) !== 35) return null
  let k = 0
  while (k < trimmed.length && trimmed.charCodeAt(k) === 35) k++
  if (k > 6 || trimmed[k] !== ' ') return null
  const text = trimmed.slice(k).trim()
  if (text === '') return null
  // ตัดสินใจ: H1 เป็นของชื่อบทความ => "#" และ "##" เป็น <h2>, "###" ขึ้นไปเป็น <h3>
  return { level: k <= 2 ? 2 : 3, text }
}

const isHr = (trimmed) => trimmed.length >= 3 && /^-+$/.test(trimmed)

function listItemOf(line) {
  let indent = 0
  while (indent < line.length && line.charCodeAt(indent) === 32) indent++
  const c = line.charCodeAt(indent)
  if ((c === 45 || c === 42) && line.charCodeAt(indent + 1) === 32) { // "- " หรือ "* "
    const text = line.slice(indent + 2).trim()
    return text === '' ? null : { type: 'ul', indent, text }
  }
  if (c >= 48 && c <= 57) { // "1. "
    let d = indent
    while (d < line.length && d - indent < 9 && line.charCodeAt(d) >= 48 && line.charCodeAt(d) <= 57) d++
    if (line.charCodeAt(d) === 46 && line.charCodeAt(d + 1) === 32) {
      const text = line.slice(d + 2).trim()
      return text === '' ? null : { type: 'ol', indent, text }
    }
  }
  return null
}

const isQuote = (trimmed) => trimmed.charCodeAt(0) === 62

// บรรทัดที่เริ่มบล็อกใหม่ได้ (ตัดย่อหน้าที่กำลังรวบรวมอยู่)
function startsBlock(line) {
  const t = line.trim()
  return isHr(t) || headingOf(t) !== null || isQuote(t) || listItemOf(line) !== null
}

/**
 * แปลง Markdown (ชุดจำกัด) เป็น HTML ที่ปลอดภัย — เรียกตอนบันทึกบทความ เก็บผลลัพธ์ใน body_html
 * คืน { html } เมื่อสำเร็จ หรือ { html: '', error: 'ข้อความภาษาไทยบอกเหตุผล' } เมื่ออินพุตเกินเพดาน
 * ไม่ throw กับอินพุตที่เป็นสตริงใด ๆ และ html ที่คืนมาเป็นข้อความที่ escape แล้วเสมอ
 */
export function renderMarkdown(src) {
  if (typeof src !== 'string') return { html: '', error: 'เนื้อหาบทความต้องเป็นข้อความ' }
  if (src.length > MAX_LENGTH) {
    return { html: '', error: `เนื้อหายาวเกินกำหนด (สูงสุด ${MAX_LENGTH} ตัวอักษร ตอนนี้ ${src.length} ตัวอักษร)` }
  }

  const lines = normalizeSource(src).split('\n')
  const out = []
  const ctx = { failedUrlChars: 0 } // งบ MAX_FAILED_URL_CHARS ใช้ร่วมกันทั้งบทความ (ไม่ใช่ต่อย่อหน้า — ไม่งั้นแบ่งย่อหน้าเล็ก ๆ เลี่ยงงบได้)
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (isBlank(line)) { i++; continue }
    const trimmed = line.trim()

    if (isHr(trimmed)) { out.push('<hr>'); i++; continue }

    const heading = headingOf(trimmed)
    if (heading) {
      out.push(`<h${heading.level}>${renderInline(heading.text, ctx)}</h${heading.level}>`)
      i++
      continue
    }

    if (isQuote(trimmed)) {
      const paragraphs = []
      let current = []
      while (i < lines.length && isQuote(lines[i].trim())) {
        const inner = lines[i].trim().slice(1).trim()
        if (inner === '') {
          if (current.length) paragraphs.push(current)
          current = []
        } else {
          current.push(inner)
        }
        i++
      }
      if (current.length) paragraphs.push(current)
      if (paragraphs.length) {
        out.push('<blockquote>' + paragraphs.map((p) => `<p>${renderInline(p.join('\n'), ctx)}</p>`).join('') + '</blockquote>')
      }
      continue
    }

    if (listItemOf(line)) {
      const result = renderList(lines, i, out, ctx)
      if (result.error) return { html: '', error: result.error }
      i = result.next
      continue
    }

    // ย่อหน้า: รวมบรรทัดต่อเนื่องจนเจอบรรทัดว่างหรือบล็อกอื่น (ขึ้นบรรทัดใหม่ในย่อหน้า = <br>)
    const para = [trimmed]
    i++
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i])) {
      para.push(lines[i].trim())
      i++
    }
    out.push(`<p>${renderInline(para.join('\n'), ctx)}</p>`)
  }

  return { html: out.join('\n') }
}

// รายการ (ซ้อนได้สูงสุด MAX_LIST_DEPTH ชั้น): ชั้นในต้องเยื้องเพิ่มอย่างน้อย 2 ช่องจากรายการแม่
// ตัวเลขของ "1." ไม่ถูกใช้ — เบราว์เซอร์นับเอง (เริ่ม 1 เสมอ)
function renderList(lines, start, out, ctx) {
  const buf = [] // ต่อเป็นสตริงเดียวไม่มีบรรทัดคั่น (ไม่ให้เกิดช่องว่างเกินใน <li>)
  const stack = [] // { type, indent, liOpen }
  let pending = null // บรรทัดข้อความของรายการที่กำลังเปิดอยู่ (ยังไม่แปลงอินไลน์)
  let i = start

  const flushPending = () => {
    if (pending) buf.push(renderInline(pending.join('\n'), ctx))
    pending = null
  }
  const closeTop = () => {
    const top = stack.pop()
    if (top.liOpen) buf.push('</li>')
    buf.push(`</${top.type}>`)
  }

  while (i < lines.length) {
    const line = lines[i]

    if (isBlank(line)) { // บรรทัดว่างคั่นรายการได้ ถ้าบรรทัดถัดไปที่ไม่ว่างยังเป็นรายการ
      let j = i + 1
      while (j < lines.length && isBlank(lines[j])) j++
      if (j < lines.length && listItemOf(lines[j])) { i = j; continue }
      break
    }

    const item = listItemOf(line)
    if (item) {
      flushPending()
      while (stack.length && item.indent < stack[stack.length - 1].indent) closeTop()
      const top = stack[stack.length - 1]
      let openNewList = true
      if (top && item.indent < top.indent + 2) { // ชั้นเดียวกับรายการบนสุด
        if (top.type === item.type) {
          buf.push('</li>')
          top.liOpen = false
          openNewList = false
        } else {
          closeTop() // เปลี่ยนชนิด (ul <-> ol) ที่ชั้นเดิม => ปิดรายการเก่า เปิดรายการใหม่
        }
      }
      if (openNewList) {
        if (stack.length >= MAX_LIST_DEPTH) {
          return { error: `รายการซ้อนลึกเกินไป (สูงสุด ${MAX_LIST_DEPTH} ชั้น)` }
        }
        buf.push(`<${item.type}>`)
        stack.push({ type: item.type, indent: item.indent, liOpen: false })
      }
      buf.push('<li>')
      stack[stack.length - 1].liOpen = true
      pending = [item.text]
      i++
      continue
    }

    // บรรทัดต่อของรายการเดิม (เยื้อง ไม่ใช่บล็อกใหม่) — ขึ้นบรรทัดใหม่ด้วย <br>
    if (pending && line.charCodeAt(0) === 32 && !startsBlock(line)) {
      pending.push(line.trim())
      i++
      continue
    }
    break // ข้อความไม่เยื้อง/บล็อกอื่น: จบรายการ
  }

  flushPending()
  while (stack.length) closeTop()
  out.push(buf.join(''))
  return { next: i }
}

// ---------------------------------------------------------------------------------------------
// ตัวช่วยสำหรับขั้น 8 (SEO) และหน้าแสดงบทความ
// ---------------------------------------------------------------------------------------------

const ENTITY_BACK = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#96;': '`' }

/**
 * ตัดสรุปเป็น "ข้อความล้วน" จาก Markdown (ไม่มีแท็ก ไม่มีสัญลักษณ์ Markdown) ยาวไม่เกิน n ตัวอักษร (นับ code point)
 * ตัดท้ายด้วย "…" ถ้ามีการตัด พยายามตัดตรงช่องว่างถ้ามีในช่วงท้าย (ภาษาไทยไม่มีช่องว่างคั่นคำ จึงอาจตัดกลางคำได้)
 *
 * ⚠ คำเตือน (L6): ผลลัพธ์คือ "ข้อความที่ถอด entity แล้ว" — อาจมี < > & " ' จริง ๆ เช่น "<script>"
 *   ปลายทางที่เป็น HTML ต้อง escape เสมอ: ใส่ผ่าน html`${excerptText(x)}` (escape อัตโนมัติ) หรือ escapeHtml()
 *   ห้ามส่งเข้า raw() เด็ดขาด (มีเทสต์ grep ตรวจ) ชื่อ "Text" ตั้งใจเตือนว่าไม่ใช่ HTML
 *   ใช้กับ meta description/og:description ก็ต้องผ่าน html`` ที่ escape แอตทริบิวต์เช่นกัน
 * หน้าเว็บ (src/articles-public.mjs) เรียกผ่าน try/catch แล้ว — ถ้าล้มใช้ข้อความอื่นแทน ไม่ให้หน้าสาธารณะ 500 เพราะสรุป
 */
export function excerptText(src, n = 160) {
  const limit = Math.max(1, Math.floor(Number(n)) || 160)
  let text = typeof src === 'string' ? src.slice(0, limit * 8 + 400) : '' // ไม่ต้องแปลงทั้งบทความ
  const rendered = renderMarkdown(text)
  if (rendered.error) {
    text = text.replace(/\s+/g, ' ').trim() // สำรอง: ข้อความดิบ
  } else {
    text = rendered.html
      .replace(/<\/(?:p|h2|h3|li|blockquote)>|<br>|<hr>/g, ' ') // ขอบเขตบล็อก = ช่องว่าง
      .replace(/<[^>]*>/g, '') // ผลลัพธ์ของเราไม่มี "<" ที่ไม่ใช่แท็ก (escape เป็น &lt; หมด) จึงตัดแท็กแบบนี้ได้
      .replace(/&(?:amp|lt|gt|quot|#39|#96);/g, (m) => ENTITY_BACK[m])
      .replace(/\s+/g, ' ')
      .trim()
  }
  const chars = Array.from(text)
  if (chars.length <= limit) return text
  let cut = chars.slice(0, Math.max(1, limit - 1))
  const space = cut.lastIndexOf(' ')
  if (chars[cut.length] !== ' ' && space > cut.length * 0.7) cut = cut.slice(0, space) // ไม่ตัดกลางคำถ้าเลี่ยงได้
  return cut.join('').trimEnd() + '…'
}

/**
 * JSON สำหรับฝังใน <script type="application/ld+json">…</script> อย่างปลอดภัย
 *
 * ⚠ (L6) ใช้ได้เฉพาะเป็นเนื้อหาของ <script type="application/ld+json"> ผ่าน raw() เท่านั้น
 *   ห้ามใช้ในแอตทริบิวต์ (data-*, content=) หรือใน <script> ชนิดอื่น/inline JS — \uXXXX กันแค่การปิดแท็ก script ไม่ได้ escape
 *   เครื่องหมายคำพูดสำหรับแอตทริบิวต์ และ CSP script-src 'self' ไม่รัน inline script อยู่แล้ว (ld+json ไม่ใช่สคริปต์ที่รัน)
 * JSON.stringify ไม่ escape "<" ทำให้ชื่อบทความที่มี "</script>" ปิดแท็กก่อนเวลาได้ — จึงแทน < > & และ
 * U+2028/U+2029 ด้วย \uXXXX (ยังเป็น JSON ที่ถูกต้อง ค่าเดิมหลัง JSON.parse ไม่เปลี่ยน)
 */
export function jsonForScript(value) {
  const json = JSON.stringify(value)
  if (json === undefined) return 'null'
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}
