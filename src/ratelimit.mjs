// ขั้น 6: จำกัดการเดารหัสล็อกอิน (ตาราง login_attempts) — ไม่เก็บ IP ดิบ: ip_hash = HMAC-SHA-256(IP_HMAC_KEY, IP ที่ปรับรูปแล้ว)
//
// นโยบาย (ค่าคงที่ด้านล่าง):
//  - ต่อ IP (IPv6 รวมเป็น /48): ผิดได้ 5 ครั้งใน 15 นาที ครั้งที่ 6 ได้ 429 + Retry-After จนกว่าครั้งเก่าสุดจะหลุดหน้าต่าง (ไม่ล็อกถาวร)
//  - เพดานรวมทั้งระบบ: 100 ครั้งใน 15 นาที (กันเดารหัสกระจายหลาย IP) เกินแล้ว 429 ชั่วคราวเช่นกัน
//  - IP ที่ถูกล็อกอยู่ "ไม่เขียนแถวใหม่" (คำสั่งเดียวแบบมีเงื่อนไข — เขียนเมื่อยังไม่ถึงเพดานเท่านั้น และอะตอมิกใน SQLite จึงไม่มีช่วงแข่งกันระหว่างตรวจกับเขียน)
//  - ลบแถวที่เก่ากว่า 60 นาทีทุกครั้งที่มีการพยายามล็อกอิน; ล็อกอินสำเร็จล้างแถวของ IP นั้น
//
// ข้อจำกัดที่ยอมรับ (ต้องบอกผู้ใช้): ผู้โจมตีที่มี IP จำนวนมาก (≥ 20 กลุ่ม — IPv6 ทำได้ง่ายเพราะมีหลาย /48) ทำให้เพดานรวมเต็มและ "ล็อกอินใหม่" ไม่ได้ชั่วคราวได้
// (เซสชันที่ล็อกอินอยู่แล้วไม่กระทบ) ลดผลด้วย "คุกกี้อุปกรณ์ที่เคยล็อกอินสำเร็จ" (src/auth.mjs): ข้ามเฉพาะเพดานรวม ยังโดนจำกัดต่อ IP
// อุปกรณ์ใหม่ที่ไม่มีคุกกี้ยังเข้าไม่ได้ระหว่างถูกโจมตี — ลดผลเพิ่มด้วย Cloudflare WAF/Rate Limiting/Access หน้า /admin (ดู README)
import { hmacHex } from './auth.mjs'

export const LIMITS = Object.freeze({
  windowMs: 15 * 60 * 1000,
  perIp: 5,
  global: 100,
  retentionMs: 60 * 60 * 1000,
})

// ปรับ IP เป็นรูปแบบเดียว: IPv4 ตามเดิม, IPv4-mapped IPv6 -> IPv4, IPv6 อื่น -> 48 บิตแรก (/48 — ผู้ใช้ IPv6 ทั่วไปได้ /64 ขึ้นไปและผู้โจมตีสลับ /64 ภายใน /48 เดียวได้ง่าย จึงรวมที่ /48), ไม่ได้ค่า/รูปแบบแปลก -> 'unknown' (ถังร่วมกันหมด)
export function normalizeIp(raw) {
  let s = String(raw ?? '').trim().toLowerCase().replace(/%.*$/, '')
  if (!s) return 'unknown'
  if (!s.includes(':')) {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
    return m && m.slice(1).every((n) => Number(n) <= 255) ? m.slice(1).map(Number).join('.') : 'unknown'
  }
  const tail = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  if (tail) {
    const o = tail.slice(2).map(Number)
    if (o.some((n) => n > 255)) return 'unknown'
    s = `${tail[1]}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return 'unknown'
  const head = halves[0] ? halves[0].split(':') : []
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  let groups = head
  if (halves.length === 2) {
    const fill = 8 - head.length - rest.length
    if (fill < 1) return 'unknown'
    groups = [...head, ...Array(fill).fill('0'), ...rest]
  }
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return 'unknown'
  const g = groups.map((x) => parseInt(x, 16))
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`
  return `v6:${g.slice(0, 3).map((x) => x.toString(16)).join(':')}`
}

// ใช้ CF-Connecting-IP เท่านั้น (ไม่เชื่อ X-Forwarded-For ที่ผู้โจมตีตั้งเองได้)
export const clientIpHash = (cfg, request) => hmacHex(cfg.key, `ip-v1:${normalizeIp(request.headers.get('CF-Connecting-IP'))}`)

/**
 * จองสิทธิ์พยายามล็อกอิน 1 ครั้ง (ทำก่อนตรวจรหัสเสมอ) — ลบแถวเก่า + INSERT แบบมีเงื่อนไขในธุรกรรมเดียว
 * trustedDevice: คุกกี้อุปกรณ์ที่เคยล็อกอินสำเร็จ — ข้ามเฉพาะเพดานรวม (ต่อ IP ยังใช้)
 * คืน { allowed: true } หรือ { allowed: false, retryAfter } (วินาที ≥ 1)
 * ผู้เรียกต้องเรียก clearAttempts เมื่อรหัสถูก (ครั้งที่จองไว้จะถูกลบพร้อมของ IP นั้น); ถ้ารหัสผิดไม่ต้องทำอะไร (แถวที่จองไว้นับเป็นความผิดแล้ว)
 */
export async function reserveAttempt(db, ipHash, now, { trustedDevice = false } = {}) {
  const since = now - LIMITS.windowMs
  const out = await db.batch([
    db.prepare('DELETE FROM login_attempts WHERE at < ?').bind(now - LIMITS.retentionMs),
    db.prepare(
      `INSERT INTO login_attempts (ip_hash, at)
       SELECT ?1, ?2
        WHERE (SELECT COUNT(*) FROM login_attempts WHERE ip_hash = ?1 AND at > ?3) < ?4
          AND (?6 = 1 OR (SELECT COUNT(*) FROM login_attempts WHERE at > ?3) < ?5)`,
    ).bind(ipHash, now, since, LIMITS.perIp, LIMITS.global, trustedDevice ? 1 : 0),
  ])
  if (out[1].meta.changes > 0) return { allowed: true }

  // ถูกล็อก — หาว่าถึงเมื่อไรจึงจะกลับมาต่ำกว่าเพดาน = แถวที่ "ใหม่เป็นอันดับ N" หลุดหน้าต่าง (N = เพดาน)
  const [mine, all] = await db.batch([
    db.prepare('SELECT at FROM login_attempts WHERE ip_hash = ?1 AND at > ?2 ORDER BY at DESC LIMIT 1 OFFSET ?3').bind(ipHash, since, LIMITS.perIp - 1),
    db.prepare('SELECT at FROM login_attempts WHERE at > ?1 ORDER BY at DESC LIMIT 1 OFFSET ?2').bind(since, LIMITS.global - 1),
  ])
  const unlockAt = Math.max(
    mine.results[0] ? mine.results[0].at + LIMITS.windowMs : 0,
    !trustedDevice && all.results[0] ? all.results[0].at + LIMITS.windowMs : 0,
  )
  return { allowed: false, retryAfter: Math.max(1, Math.ceil(((unlockAt || now + 60_000) - now) / 1000)) }
}

export async function clearAttempts(db, ipHash) {
  await db.prepare('DELETE FROM login_attempts WHERE ip_hash = ?').bind(ipHash).run()
}
