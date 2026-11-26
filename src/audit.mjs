// ช่องทางเดียวที่หลังบ้านเขียน log เหตุการณ์ล็อกอิน (ขั้น 6): ชนิดเหตุการณ์ + เวลา + ip_hash ย่อ 12 ตัวแรก เท่านั้น
// ห้ามส่งรหัสผ่าน/โทเคน/คุกกี้/IP ดิบ/เนื้อหาฟอร์มเข้ามาที่นี่ — ฟังก์ชันรับแค่ "ชนิด" ที่อยู่ในรายการ และแฮช IP แบบ hex 64 ตัวเท่านั้น (อย่างอื่นถูกทิ้ง)
// ไฟล์อื่นในหลังบ้านห้ามเรียก console.* เอง (มีเทสต์สแกน)
const EVENTS = new Set(['login_success', 'login_failed', 'login_locked', 'logout', 'unconfigured'])

export function logAuthEvent(type, ipHash) {
  if (!EVENTS.has(type)) return
  const ip = typeof ipHash === 'string' && /^[0-9a-f]{64}$/.test(ipHash) ? ipHash.slice(0, 12) : undefined
  console.log(JSON.stringify({ event: type, at: new Date().toISOString(), ip }))
}
