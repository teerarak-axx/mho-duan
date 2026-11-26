-- ขั้น 8: เก็บ slug เก่าของบทความที่ "เคยเผยแพร่แล้วถูกเปลี่ยน slug" เพื่อ 301 ไป slug ใหม่ (ลิงก์/ผลค้นหาเดิมไม่ตาย)
-- เพิ่มไฟล์นี้เป็น migration ใหม่ (ไม่แก้ 0001) — ฐานข้อมูลที่สร้างจาก 0001 แล้วรัน `npm run db:migrate` ต่อได้เลย
--  - แถวผูกกับ articles.id (ไม่ผูกกับ slug ปลายทาง) -> เปลี่ยน slug ซ้ำหลายครั้งไม่เกิดโซ่ redirect: ทุก slug เก่าชี้บทความเดียวกันแล้วค้นหา slug ปัจจุบันเอง
--  - ลบบทความ = ลบแถวพร้อมกัน (ON DELETE CASCADE; D1 เปิด foreign_keys ไว้เสมอ)
--  - หน้าสาธารณะใช้ slug เก่าได้เมื่อ "ไม่มีบทความที่ใช้ slug นั้นอยู่" และบทความปลายทางเผยแพร่อยู่เท่านั้น (ฉบับร่าง = 404 ไม่รั่ว)
--  - โค้ดจำกัดไม่เกิน 10 แถวต่อบทความ (ทิ้งแถวเก่าสุด) กันตารางโตไม่จำกัดจากการเปลี่ยน slug รัว ๆ
CREATE TABLE article_redirects (
  lang       TEXT NOT NULL DEFAULT 'th',
  old_slug   TEXT NOT NULL CHECK (
               typeof(old_slug) = 'text'
               AND length(old_slug) BETWEEN 1 AND 100
               AND length(CAST(old_slug AS BLOB)) = length(old_slug)
               AND old_slug NOT GLOB '*[^a-z0-9-]*'
               AND old_slug NOT GLOB '-*' AND old_slug NOT GLOB '*-' AND old_slug NOT GLOB '*--*'),
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (lang, old_slug)
) WITHOUT ROWID;
CREATE INDEX idx_article_redirects_article ON article_redirects (article_id, created_at);
