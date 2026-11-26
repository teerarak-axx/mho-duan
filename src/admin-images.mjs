// หลังบ้าน: รูปภาพ (ขั้น 7) — อัปโหลด (ไบต์ WebP ดิบ ผ่าน fetch + X-CSRF-Token), รายการ, ลบ (ยืนยันก่อน)
// ลำดับตรวจของด่าน (src/admin.mjs): เซสชัน -> Origin/Sec-Fetch-Site -> Content-Length <= เพดาน -> โทเคน CSRF ทางหัว -> อ่านไบต์ -> handler ข้างล่างตรวจเนื้อไฟล์จริง
// ฝั่งเบราว์เซอร์ (public/js/admin.js) ย่อรูป + แปลงเป็น WebP ด้วย canvas ก่อนส่ง; ฝั่งนี้ไม่เชื่อ Content-Type/ชื่อไฟล์ ตรวจ magic bytes + โครงสร้าง WebP เอง
import { html } from './html.mjs'
import { respond } from './headers.mjs'
import { route } from './admin.mjs'
import { adminShell, backBar, csrfField, flashFromRequest, formatBytes, formatDate } from './admin-ui.mjs'
import {
  IMAGE_ID_RE, MAX_ALT_LENGTH, MAX_IMAGE_BYTES, deleteImage, getImageInfo, imageLimits, imageStats, insertImage, listImages, parseWebp, validateAlt,
} from './images.mjs'
import { redirect } from './headers.mjs'

const json = (env, status, obj) => respond(env, JSON.stringify(obj), { status, type: 'application/json; charset=utf-8' })

// อัปโหลด: POST /admin/images?alt=<คำอธิบาย> ตัวคำขอ = ไบต์ WebP ดิบ (Content-Type: image/webp) ไม่เกิน MAX_IMAGE_BYTES
route('POST', '/admin/images', async (ctx) => {
  const { env, db, request, bytes } = ctx
  // Content-Type ต้องเป็น image/webp (ตรวจเป็นด่านแรกเพื่อกันการใช้ผิดทาง — แต่ "ไม่เชื่อ" มันว่าเนื้อไฟล์เป็นอะไร: ข้างล่างตรวจไบต์จริง)
  if ((request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase() !== 'image/webp') {
    return json(env, 415, { error: 'ต้องส่งรูปเป็น WebP (เบราว์เซอร์แปลงให้อัตโนมัติ — ถ้าเบราว์เซอร์ไม่รองรับ ให้ใช้เบราว์เซอร์รุ่นใหม่)' })
  }
  const altResult = validateAlt(new URL(request.url).searchParams.get('alt'))
  if (altResult.error) return json(env, 422, { error: altResult.error })
  const parsed = parseWebp(bytes)
  if (parsed.error) return json(env, 422, { error: parsed.error })
  const saved = await insertImage(db, { bytes: parsed.bytes, width: parsed.width, height: parsed.height, alt: altResult.alt, limits: imageLimits(env) })
  if (saved.full) return json(env, 409, { error: 'จำนวนหรือขนาดรวมของรูปเต็มเพดานแล้ว — ลบรูปที่ไม่ใช้ก่อนอัปโหลดเพิ่ม' })
  return json(env, 201, { id: saved.id })
}, { body: 'binary', maxBytes: MAX_IMAGE_BYTES })

route('GET', '/admin/images', async (ctx) => {
  const { env, db, request } = ctx
  const [images, stats] = await Promise.all([listImages(db), imageStats(db)])
  const limits = imageLimits(env)
  const full = stats.count >= limits.count || stats.bytes >= limits.totalBytes
  return adminShell(ctx, {
    title: 'รูปภาพ',
    current: 'images',
    flash: flashFromRequest(request),
    body: html`${backBar('/admin', 'กลับไปภาพรวม')}
<h1 id="admin-title">รูปภาพ</h1>
<p class="lead">รูปปกและรูปแชร์ของบทความ · ใช้ได้เฉพาะรูป JPEG, PNG หรือ WebP — ระบบย่อและแปลงเป็น WebP ในเบราว์เซอร์ก่อนส่ง (ไม่เกิน ${formatBytes(MAX_IMAGE_BYTES)} ต่อรูป)</p>
<p class="muted">รูปที่อัปโหลดจะถูกย่อให้ไม่เกิน ${formatBytes(MAX_IMAGE_BYTES)} (ด้านยาวสุด ≤ 1,600 พิกเซล) ภาพที่ละเอียดมากจะเบลอลงเล็กน้อย — ใช้ภาพที่ไม่ซับซ้อนเกินไปจะได้ผลคมชัดกว่า</p>
<p class="muted">ใช้ไป ${stats.count} จาก ${limits.count} รูป · ${formatBytes(stats.bytes)} จาก ${formatBytes(limits.totalBytes)}${env.DEMO_MODE === '1' ? ' (โหมดเดโม: เพดานต่ำกว่าปกติ)' : ''}</p>
<form class="card admin-card" method="post" action="/admin/images" data-upload${full ? html` data-full` : ''} data-max-bytes="${MAX_IMAGE_BYTES}" data-max-dimension="1600" enctype="application/x-www-form-urlencoded">
${csrfField(ctx)}
<h2>อัปโหลดรูปใหม่</h2>
<noscript><p class="notice-inline" role="alert">ต้องเปิดใช้ JavaScript เพื่อย่อและแปลงรูปเป็น WebP ก่อนอัปโหลด — ปุ่มอัปโหลดจึงใช้ไม่ได้เมื่อปิด JavaScript</p></noscript>
${full ? html`<p class="notice-inline" role="alert">เต็มเพดานแล้ว — ลบรูปที่ไม่ใช้ก่อนอัปโหลดเพิ่ม</p>` : ''}
<div class="field">
<label for="upload-file">เลือกไฟล์รูป (JPEG, PNG หรือ WebP)</label>
<input class="input" id="upload-file" type="file" accept="image/jpeg,image/png,image/webp" data-upload-file>
</div>
<div class="field">
<label for="upload-alt">คำอธิบายรูป (alt) — จำเป็น</label>
<input class="input" id="upload-alt" type="text" maxlength="${MAX_ALT_LENGTH}" data-maxlength="${MAX_ALT_LENGTH}" data-upload-alt aria-describedby="upload-alt-help">
<p class="help" id="upload-alt-help">บอกว่าในรูปมีอะไร สั้น ๆ สำหรับผู้ใช้โปรแกรมอ่านหน้าจอ · สูงสุด ${MAX_ALT_LENGTH} ตัวอักษร <span class="count" data-count-for="upload-alt"></span></p>
</div>
<button class="btn btn-primary" type="submit" disabled>อัปโหลด</button>
<p class="upload-status" role="status" aria-live="polite" data-upload-status></p>
</form>
<section class="admin-group" aria-labelledby="g-images">
<div class="group-head"><h2 id="g-images">รูปทั้งหมด</h2><p class="muted">${stats.count} รูป</p></div>
${images.length === 0 ? html`<p class="muted">ยังไม่มีรูป (0 KB)</p>` : html`<ul class="image-grid">
${images.map((im) => html`<li class="card image-card">
<img src="/img/${im.id}" width="${im.width}" height="${im.height}" alt="${im.alt}" loading="lazy" decoding="async">
<p class="image-alt">${im.alt}</p>
<p class="muted image-meta">${im.width}×${im.height} · ${formatBytes(im.size)} · ${formatDate(im.created_at)}${im.used ? html` · ใช้ใน ${im.used} บทความ` : ''}</p>
<a class="btn btn-danger btn-sm" href="/admin/images/${im.id}/delete">ลบรูปนี้</a>
</li>`)}
</ul>`}
</section>`,
  })
})

// ยืนยันก่อนลบ: GET แสดงหน้ายืนยัน (ไม่เปลี่ยนสถานะ) -> POST ลบจริง
const validId = (ctx) => (IMAGE_ID_RE.test(ctx.params.id) ? ctx.params.id : null)

route('GET', '/admin/images/:id/delete', async (ctx) => {
  const id = validId(ctx)
  const info = id ? await getImageInfo(ctx.db, id) : null
  if (!info) return null
  return adminShell(ctx, {
    title: 'ลบรูป',
    current: 'images',
    body: html`${backBar('/admin/images', 'กลับไปรายการรูปภาพ')}
<h1 id="admin-title">ลบรูปนี้?</h1>
<div class="card admin-card">
<img class="image-confirm" src="/img/${info.id}" width="${info.width}" height="${info.height}" alt="${info.alt}">
<p>${info.alt}</p>
<p class="muted">บทความที่ใช้รูปนี้เป็นรูปปกหรือรูปแชร์จะกลายเป็นไม่มีรูป · ย้อนกลับไม่ได้</p>
<form method="post" action="/admin/images/${info.id}/delete">
${csrfField(ctx)}
<div class="btn-group">
<button class="btn btn-danger" type="submit">ลบรูป</button>
<a class="btn btn-secondary" href="/admin/images">ยกเลิก</a>
</div>
</form>
</div>`,
  })
})

route('POST', '/admin/images/:id/delete', async (ctx) => {
  const id = validId(ctx)
  if (!id) return null
  const removed = await deleteImage(ctx.db, id)
  if (!removed) return null
  return redirect(ctx.env, '/admin/images?ok=deleted', 303)
})

