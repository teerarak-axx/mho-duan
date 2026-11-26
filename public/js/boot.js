/* ทำงานก่อนวาดหน้า (โหลดแบบ blocking ใน <head> เล็กมาก): บอก CSS ว่ามี JS เพื่อให้เริ่มซ่อนส่วน "เลื่อนเข้า" ได้
   ถ้า app.js ไม่ทำงานภายใน 4 วินาที (โหลดไม่ขึ้น/เกิดข้อผิดพลาด) ให้เปิดเนื้อหาทั้งหมดแทน — ไม่ปล่อยให้หน้าว่าง */
(function () {
  var root = document.documentElement
  root.classList.add('js')
  setTimeout(function () {
    if (!root.classList.contains('js-ready')) root.classList.add('js-fallback')
  }, 4000)
})()
