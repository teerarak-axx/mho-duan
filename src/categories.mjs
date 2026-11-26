// หมวดบทความ 4 หมวดตายตัว (ข้อ 4 ของแผน) — key ใช้ใน URL (?cat=) และคอลัมน์ articles.category
export const CATEGORIES = [
  { key: 'general', label: 'โรคทั่วไป' },
  { key: 'mental', label: 'สุขภาพใจ' },
  { key: 'mother-child', label: 'แม่และเด็ก' },
  { key: 'lifestyle', label: 'ไลฟ์สไตล์' },
]

export const categoryKeys = () => CATEGORIES.map((c) => c.key)
export const categoryLabel = (key) => CATEGORIES.find((c) => c.key === key)?.label ?? null
