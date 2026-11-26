-- หมอด่วน — โครงตาราง D1 (สร้างตารางอย่างเดียว ไม่มีข้อมูล; ข้อมูลเริ่มต้นอยู่ใน src/seed.mjs -> resetDemo())
-- เวลาเก็บเป็นข้อความ ISO 8601 (UTC) ยกเว้น sessions/login_attempts เก็บเป็น epoch มิลลิวินาที
-- ข้อ 8.2: ตารางที่มีเนื้อหามีคอลัมน์ lang เพื่อขยาย /en ภายหลัง
-- แก้ไฟล์นี้ตรง ๆ ได้ "เฉพาะ" ก่อน deploy ครั้งแรก — หลังมีฐานข้อมูลจริงแล้วต้องเพิ่มไฟล์ migration ใหม่ (0002_...) เท่านั้น
-- (ฐานข้อมูลในเครื่องที่สร้างจากฉบับเก่า: ลบโฟลเดอร์ .wrangler/state แล้วรัน npm run db:migrate ใหม่)
--
-- ตาราง demo_state (แถวเดียว id=1) = marker ว่า "ข้อมูลชุดนี้มาจาก resetDemo()" (src/seed.mjs) แยกจาก settings โดยตั้งใจ
-- (ถ้าเก็บใน settings แอดมินที่เขียนคีย์ได้อาจปลอม marker เพื่อให้ปุ่มรีเซ็ตลบข้อมูลจริง — N2)
-- กติกา: มีแต่ src/seed.mjs ที่อ่าน/เขียนตารางนี้ (มีเทสต์สแกน src/ ว่าไม่มีไฟล์อื่นอ้างถึง) โค้ดแอดมินห้ามแตะ
-- ปุ่มรีเซ็ตเดโมลบข้อมูลได้เฉพาะเมื่อมีแถวนี้ — ฐานข้อมูลของลูกค้าจริงไม่มีแถวนี้จึงลบไม่ได้ ห้ามสร้างแถวนี้เอง

-- ข้อความที่แอดมินแก้ได้ของหน้าแรก/เกี่ยวกับเรา/บริการ/ติดต่อ — คีย์หลัก (lang, key)
CREATE TABLE settings (
  lang  TEXT NOT NULL DEFAULT 'th',
  key   TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (lang, key)
) WITHOUT ROWID;

CREATE TABLE demo_state (
  id        INTEGER PRIMARY KEY CHECK (id = 1),
  seeded_at TEXT NOT NULL                 -- เวลา ISO ของการ seed/รีเซ็ตครั้งล่าสุด (ใช้เป็นโทเคน "ถือสิทธิ์" ในชุดคำสั่งเดียว)
);

-- รูปภาพ (WebP ที่ย่อแล้วจากเบราว์เซอร์ เก็บเป็น BLOB; id สุ่ม เสิร์ฟที่ /img/<id>)
-- CHECK เป็นด่านสุดท้ายถ้าโค้ดอัปโหลดพลาด: รับเฉพาะ image/webp (ไม่รับ SVG) และเป็น BLOB ขนาด 1 ไบต์ ถึง 400 KB (409,600)
CREATE TABLE images (
  id         TEXT PRIMARY KEY,
  mime       TEXT NOT NULL CHECK (mime = 'image/webp'),
  data       BLOB NOT NULL CHECK (typeof(data) = 'blob' AND length(data) BETWEEN 1 AND 409600),
  width      INTEGER,
  height     INTEGER,
  alt        TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE articles (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  lang              TEXT NOT NULL DEFAULT 'th',
  translation_group INTEGER,                        -- ผูกบทความคู่แปลข้ามภาษา (ยังไม่ใช้)
  -- slug: a-z 0-9 คั่นด้วย - ตัวเดียว (ตรงกับ ^[a-z0-9]+(-[a-z0-9]+)*$) ยาว 1-100 — GLOB ใน SQLite แยกตัวพิมพ์เล็กใหญ่
  slug              TEXT NOT NULL CHECK (
                      typeof(slug) = 'text'
                      AND length(slug) BETWEEN 1 AND 100
                      AND length(CAST(slug AS BLOB)) = length(slug)   -- length() ของ TEXT หยุดที่ NUL: ถ้ามี NUL/ไบต์หลายไบต์ จำนวนไบต์จะไม่เท่าจำนวนอักขระ
                      AND slug NOT GLOB '*[^a-z0-9-]*'
                      AND slug NOT GLOB '-*' AND slug NOT GLOB '*-' AND slug NOT GLOB '*--*'),
  title             TEXT NOT NULL,                  -- = H1
  summary           TEXT NOT NULL DEFAULT '',       -- คำโปรย
  body_markdown     TEXT NOT NULL DEFAULT '',       -- ต้นฉบับที่แอดมินพิมพ์
  body_html         TEXT NOT NULL DEFAULT '',       -- เรนเดอร์ + escape ตอนบันทึก แล้วเก็บไว้ (ไม่แปลงทุกครั้งที่มีคนเปิด)
  render_version    INTEGER NOT NULL DEFAULT 1,     -- RENDER_VERSION ของ src/markdown.mjs ที่สร้าง body_html (แก้ตัวแปลงแล้วแปลงซ้ำแถวที่ต่ำกว่า)
  category          TEXT NOT NULL,                  -- key ใน src/categories.mjs
  cover_image_id    TEXT REFERENCES images(id) ON DELETE SET NULL,
  author_name       TEXT NOT NULL DEFAULT '',
  author_role       TEXT NOT NULL DEFAULT '',
  reviewer_name     TEXT NOT NULL DEFAULT '',
  reviewer_role     TEXT NOT NULL DEFAULT '',
  references_json   TEXT NOT NULL DEFAULT '[]'      -- [{"title":"...","url":"https://..."}] ต้องเป็น JSON array
                      CHECK (CASE WHEN json_valid(references_json) THEN json_type(references_json) = 'array' ELSE 0 END),
  faq_json          TEXT NOT NULL DEFAULT '[]'      -- [{"q":"...","a":"..."}] 0-3 คู่ ต้องเป็น JSON array
                      CHECK (CASE WHEN json_valid(faq_json) THEN json_type(faq_json) = 'array' ELSE 0 END),
  seo_title         TEXT NOT NULL DEFAULT '',       -- ว่าง = ใช้ title
  seo_description   TEXT NOT NULL DEFAULT '',       -- ว่าง = ใช้ summary
  og_image_id       TEXT REFERENCES images(id) ON DELETE SET NULL,  -- ว่าง = ใช้รูปปก
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at      TEXT,
  updated_at        TEXT NOT NULL,
  UNIQUE (lang, slug)                                -- slug ไม่ซ้ำภายในภาษา (ไม่ใช่ UNIQUE(slug))
);
CREATE INDEX idx_articles_list ON articles (lang, status, published_at DESC);
CREATE INDEX idx_articles_category ON articles (lang, category, status, published_at DESC);
CREATE INDEX idx_articles_group ON articles (translation_group);
CREATE INDEX idx_articles_cover ON articles (cover_image_id);
CREATE INDEX idx_articles_og ON articles (og_image_id);

-- เซสชันแอดมิน: เก็บแฮชของโทเคนเท่านั้น (ไม่เก็บโทเคนจริง) เวลาทั้งหมดเป็น epoch มิลลิวินาที
--  csrf_hash  = SHA-256 ของโทเคน CSRF ที่ผูกกับเซสชันนี้ (ฟอร์ม POST ทุกฟอร์มต้องส่งโทเคนมา)
--  created_at = เวลาออกเซสชัน (ใช้ตรวจหมดอายุสัมบูรณ์ 8 ชม.)  last_used = ใช้ล่าสุด (ใช้ตรวจ idle timeout)
--  expires_at = created_at + 8 ชม.  ลบแถวที่หมดอายุทุกครั้งที่ล็อกอิน (ขั้น 6)
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  csrf_hash  TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used  INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX idx_sessions_expires ON sessions (expires_at);

-- จำกัดการเดารหัส: นับตามแฮชของ IP (ไม่เก็บ IP ดิบ — PDPA); at = epoch มิลลิวินาที
--  ip_hash = HMAC-SHA-256(IP_HMAC_KEY, ip) เป็น hex — ขั้น 6 จะใช้ secret ชื่อ IP_HMAC_KEY
--  (ตั้งด้วย wrangler secret put IP_HMAC_KEY / .dev.vars; "แยกจาก" ADMIN_PASSWORD)
--  IPv6 รวมเป็น /48 ก่อนแฮช (ตามโค้ดล็อกอินของขั้น 6)
--  นโยบายลบแถวเก่า: ทุกครั้งที่มีการล็อกอิน ให้ DELETE FROM login_attempts WHERE at < (ตอนนี้ - 60 นาที)
--  และไม่เขียนแถวใหม่เมื่อ ip_hash นั้นถูกล็อกอยู่แล้ว (กันกินโควตาเขียน D1)
CREATE TABLE login_attempts (
  ip_hash TEXT NOT NULL,
  at      INTEGER NOT NULL
);
CREATE INDEX idx_login_attempts_ip_at ON login_attempts (ip_hash, at);
CREATE INDEX idx_login_attempts_at ON login_attempts (at);
