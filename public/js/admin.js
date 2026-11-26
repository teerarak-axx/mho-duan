/* หมอด่วน — สคริปต์เฉพาะหน้าหลังบ้าน (/admin*) · ไม่ inline ไม่มี dependency · ไม่ใช้ innerHTML/eval (แสดงข้อความด้วย textContent เท่านั้น)
   1) กดปุ่ม "ย้อนกลับ" หลังออกจากระบบ: เบราว์เซอร์อาจกู้หน้าแดชบอร์ดเก่าจาก back/forward cache (แม้ Cache-Control: no-store)
      หน้าที่ถูกกู้คืนมา (persisted) ให้โหลดใหม่จากเซิร์ฟเวอร์ — ถ้าเซสชันหมดแล้วจะถูกพาไปหน้าล็อกอิน
   2) ตัวนับตัวอักษรของช่องที่มี data-maxlength
   3) อัปโหลดรูป (หน้า /admin/images): ตรวจชนิดไฟล์จากไบต์จริง (JPEG/PNG/WebP) -> ย่อ + แปลงเป็น WebP ด้วย canvas ให้ไม่เกินเพดาน -> ส่งไบต์ดิบด้วย fetch
      พร้อมหัว X-CSRF-Token (เซิร์ฟเวอร์ตรวจซ้ำทั้งหมด: ไม่เชื่อชนิด/ขนาดจากฝั่งนี้) */
window.addEventListener('pageshow', function (e) {
  if (e.persisted) location.reload()
});

(function () {
  'use strict'

  // ---- 2) ตัวนับตัวอักษร ----
  Array.prototype.slice.call(document.querySelectorAll('[data-maxlength]')).forEach(function (el) {
    var out = document.querySelector('[data-count-for="' + el.id + '"]')
    if (!out) return
    var max = el.getAttribute('data-maxlength')
    function update() { out.textContent = '(' + el.value.length + '/' + max + ')' }
    el.addEventListener('input', update)
    update()
  })

  // ---- 3) อัปโหลดรูป ----
  var form = document.querySelector('[data-upload]')
  if (!form) return
  var fileInput = form.querySelector('[data-upload-file]')
  var altInput = form.querySelector('[data-upload-alt]')
  var statusEl = form.querySelector('[data-upload-status]')
  var csrf = form.querySelector('input[name="csrf"]')
  var maxBytes = Number(form.getAttribute('data-max-bytes'))
  var maxDim = Number(form.getAttribute('data-max-dimension'))
  var submit = form.querySelector('button[type="submit"]')
  // ปุ่มเริ่มต้นเป็น disabled (ไม่มี JS = อัปโหลดไม่ได้ และมีข้อความ noscript บอก) — เปิดใช้เมื่อ JS ทำงาน เว้นแต่เพดานเต็ม
  if (!form.hasAttribute('data-full')) submit.disabled = false

  function say(text) { statusEl.textContent = text }

  function startsWith(bytes, sig) {
    for (var i = 0; i < sig.length; i++) if (bytes[i] !== sig[i]) return false
    return true
  }
  // ชนิดจากไบต์จริง ไม่ใช่นามสกุล/Content-Type
  function sniff(bytes) {
    if (startsWith(bytes, [0xFF, 0xD8, 0xFF])) return 'jpeg'
    if (startsWith(bytes, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return 'png'
    if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp'
    return null
  }
  function toWebp(canvas, quality) {
    return new Promise(function (resolve) { canvas.toBlob(resolve, 'image/webp', quality) })
  }

  async function convert(file) {
    if (typeof createImageBitmap !== 'function') throw new Error('เบราว์เซอร์นี้ไม่รองรับการย่อรูป กรุณาใช้เบราว์เซอร์รุ่นใหม่ (Chrome, Edge, Firefox, Safari)')
    var head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
    if (!sniff(head)) throw new Error('ไฟล์นี้ไม่ใช่รูป JPEG, PNG หรือ WebP')
    var bitmap
    try { bitmap = await createImageBitmap(file) } catch (e) { throw new Error('เปิดรูปนี้ไม่ได้ (ไฟล์อาจเสียหาย)') }
    var scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
    for (var round = 0; round < 6; round++) {
      var w = Math.max(1, Math.round(bitmap.width * scale))
      var h = Math.max(1, Math.round(bitmap.height * scale))
      var canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h)
      for (var q = 0.85; q >= 0.4; q -= 0.15) {
        var blob = await toWebp(canvas, q)
        if (!blob || blob.type !== 'image/webp') throw new Error('เบราว์เซอร์นี้แปลงรูปเป็น WebP ไม่ได้ กรุณาใช้เบราว์เซอร์รุ่นใหม่ (Chrome, Edge, Firefox, Safari 17 ขึ้นไป)')
        if (blob.size <= maxBytes) { bitmap.close && bitmap.close(); return blob }
      }
      scale = scale * 0.75
    }
    bitmap.close && bitmap.close()
    throw new Error('ย่อรูปแล้วยังใหญ่เกินกำหนด ลองใช้รูปที่เล็กลงหรือเรียบง่ายกว่านี้')
  }

  form.addEventListener('submit', async function (ev) {
    ev.preventDefault()
    var file = fileInput.files && fileInput.files[0]
    if (!file) { say('กรุณาเลือกไฟล์รูป'); return }
    if (!altInput.value.trim()) { say('กรุณาใส่คำอธิบายรูป (alt)'); altInput.focus(); return }
    submit.disabled = true
    say('กำลังย่อและแปลงรูป…')
    try {
      var blob = await convert(file)
      say('กำลังอัปโหลด…')
      var res = await fetch('/admin/images?alt=' + encodeURIComponent(altInput.value.trim()), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'image/webp', 'X-CSRF-Token': csrf.value },
        body: blob,
      })
      var data = null
      try { data = await res.json() } catch (e) { data = null }
      if (res.status === 413) throw new Error('ไฟล์ใหญ่เกินกำหนด ลองใช้รูปที่เล็กลง')
      if (res.status === 403) throw new Error('เซสชันหมดอายุหรือคำขอไม่ถูกต้อง กรุณาโหลดหน้านี้ใหม่แล้วลองอีกครั้ง')
      if (!res.ok) throw new Error((data && data.error) || 'อัปโหลดไม่สำเร็จ (' + res.status + ')')
      location.href = '/admin/images?ok=saved'
    } catch (err) {
      say(err && err.message ? err.message : 'อัปโหลดไม่สำเร็จ')
      submit.disabled = false
    }
  })
})()
