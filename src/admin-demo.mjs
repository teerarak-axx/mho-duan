// หลังบ้าน: รีเซ็ตข้อมูลเป็นค่าเดโม (ขั้น 7) — เฉพาะ DEMO_MODE=1 (ปิดอยู่ = 404 ทั้ง GET/POST เหมือนไม่มีเส้นทางนี้)
// POST + CSRF (ด่านกลางตรวจให้) + ต้องพิมพ์คำยืนยัน + resetDemo ตรวจ marker (M1) — ฐานข้อมูลที่ไม่มี marker ถูกปฏิเสธโดยไม่ลบอะไร
// ไม่แตะ sessions/login_attempts (แอดมินไม่ถูกเด้งออก); ข้อความผิดพลาดไม่บอกรายละเอียดภายใน
import { html } from './html.mjs'
import { redirect } from './headers.mjs'
import { route } from './admin.mjs'
import { adminShell, backBar, csrfField, errorBox, flashFromRequest } from './admin-ui.mjs'
import { DemoResetRefused, DemoResetTooSoon, resetDemo } from './db.mjs'

// หน่วงขั้นต่ำระหว่างรีเซ็ต 60 วินาที (นับจากเวลารีเซ็ตครั้งล่าสุดที่ระบบบันทึกไว้ — resetDemo เป็นตัวอ่าน)
export const RESET_MIN_INTERVAL_MS = 60 * 1000

export const RESET_CONFIRM_TEXT = 'รีเซ็ต'

const page = (ctx, { status = 200, notice = null, headers } = {}) => adminShell(ctx, {
  headers,
  title: 'รีเซ็ตเดโม',
  current: 'demo',
  status,
  flash: status === 200 ? flashFromRequest(ctx.request) : null,
  body: html`${backBar('/admin', 'กลับไปภาพรวม')}
<h1 id="admin-title">รีเซ็ตข้อมูลเดโม</h1>
<p class="lead">ล้างข้อความที่แก้ไว้ บทความ และรูปทั้งหมด แล้วกลับไปใช้ข้อมูลตัวอย่างตั้งต้น (ใช้ได้เฉพาะโหมดเดโม)</p>
${notice ? errorBox(notice) : ''}
<form class="card admin-card" method="post" action="/admin/demo/reset">
${csrfField(ctx)}
<div class="field">
<label for="reset-confirm">พิมพ์คำว่า <strong>${RESET_CONFIRM_TEXT}</strong> เพื่อยืนยัน</label>
<input class="input" id="reset-confirm" name="confirm" type="text" autocomplete="off" required maxlength="20">
</div>
<div class="btn-group"><button class="btn btn-primary" type="submit">รีเซ็ตเป็นค่าเดโม</button><a class="btn btn-secondary admin-back-btn" href="/admin"><span aria-hidden="true">←</span> กลับไปภาพรวม</a></div>
</form>`,
})

route('GET', '/admin/demo', (ctx) => (ctx.env.DEMO_MODE === '1' ? page(ctx) : null))

route('POST', '/admin/demo/reset', async (ctx) => {
  if (ctx.env.DEMO_MODE !== '1') return null
  if ((ctx.form.get('confirm') ?? '').trim() !== RESET_CONFIRM_TEXT) return page(ctx, { status: 422, notice: `พิมพ์คำว่า “${RESET_CONFIRM_TEXT}” ให้ถูกต้องเพื่อยืนยัน` })
  try {
    await resetDemo(ctx.db, ctx.env, { minIntervalMs: RESET_MIN_INTERVAL_MS })
  } catch (err) {
    if (err instanceof DemoResetTooSoon) return page(ctx, { status: 429, notice: `เพิ่งรีเซ็ตไป — รออีกประมาณ ${err.retryAfter} วินาทีแล้วลองใหม่`, headers: { 'Retry-After': String(err.retryAfter) } })
    if (err instanceof DemoResetRefused) return page(ctx, { status: 409, notice: 'ไม่สามารถรีเซ็ตได้ — ฐานข้อมูลนี้ไม่ใช่ข้อมูลเดโมที่ระบบสร้างเอง จึงไม่ลบอะไร' })
    throw err
  }
  return redirect(ctx.env, '/admin/demo?ok=demo_reset', 303)
})
