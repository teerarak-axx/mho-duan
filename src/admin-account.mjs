// หลังบ้าน: หน้า "ยืนยันออกจากระบบ" — กดปุ่มออกจากระบบ (ลิงก์ท้ายหน้า) ครั้งแรกมาที่นี่ ไม่ออกทันที
// GET หน้านี้ไม่เปลี่ยนสถานะอะไร (ลงทะเบียนผ่าน route() = ต้องล็อกอิน เหมือนหน้าหลังบ้านอื่น) ส่วนการออกจากระบบจริงยังเป็นเส้นทาง POST /admin/logout เดิมใน src/admin.mjs
// (ต้องมีเซสชัน + Origin + โทเคน CSRF) — เรียกตรงด้วย POST ได้เหมือนเดิม; ปุ่มที่โฟกัสเริ่มต้น (autofocus) คือ "กลับ" ไม่ใช่ "ยืนยัน" ไม่พึ่ง JS ไม่ใช้ confirm() ของเบราว์เซอร์
import { html } from './html.mjs'
import { route } from './admin.mjs'
import { adminShell, csrfField } from './admin-ui.mjs'

route('GET', '/admin/logout/confirm', (ctx) => adminShell(ctx, {
  title: 'ยืนยันออกจากระบบ',
  account: false,
  body: html`<h1 id="admin-title">ออกจากระบบหรือไม่?</h1>
<div class="card admin-card">
<p>เมื่อออกจากระบบ ต้องใส่รหัสผ่านอีกครั้งจึงจะเข้าหลังบ้านได้ · ข้อความที่ยังพิมพ์ค้างอยู่ในหน้าอื่นจะไม่ถูกบันทึก</p>
<div class="btn-group admin-confirm-actions">
<a class="btn btn-primary" href="/admin" autofocus><span aria-hidden="true">←</span> กลับไปหลังบ้าน (ยังไม่ออก)</a>
<form class="admin-inline-form" method="post" action="/admin/logout">
${csrfField(ctx)}
<button class="btn btn-secondary" type="submit">ยืนยันออกจากระบบ</button>
</form>
</div>
</div>`,
}))
