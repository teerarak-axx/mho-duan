// D1 จำลองบน node:sqlite (SQLite จริง ในหน่วยความจำ) + ใช้ migrations/0001_init.sql จริง — ไว้เทสต์ SQL/CHECK/seed โดยไม่ต้องรัน wrangler
// รูปแบบ API เลียนแบบ D1: prepare().bind().all()/first()/run(), batch() (ธุรกรรมเดียว; ล้มแล้ว rollback), เพดานพารามิเตอร์ 100 ตัวต่อคำสั่ง
// ข้อจำกัด: ไม่ใช่ D1 จริง (ไม่ได้ทดสอบพฤติกรรมเครือข่าย/โควตา) — ส่วนที่ต้องยืนยันกับ D1 จริงตรวจด้วย wrangler dev (ดู README)
import { readdirSync, readFileSync } from 'node:fs'

let DatabaseSync = null
try {
  ;({ DatabaseSync } = await import('node:sqlite'))
} catch {
  DatabaseSync = null
}
export const HAS_SQLITE = DatabaseSync !== null

// ใช้ทุกไฟล์ใน migrations/ เรียงตามชื่อ (0001, 0002, ...) เหมือน `wrangler d1 migrations apply`
const MIGRATIONS_DIR = new URL('../../migrations/', import.meta.url)
const MIGRATIONS = readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()

export function createD1({ migrate = true } = {}) {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  if (migrate) for (const f of MIGRATIONS) sqlite.exec(readFileSync(new URL(f, MIGRATIONS_DIR), 'utf8'))
  const log = { batches: [], prepared: [] }

  const exec = (sql, params) => {
    if (params.length > 100) throw new Error(`D1 จำลอง: พารามิเตอร์เกิน 100 ตัว (${params.length})`)
    const stmt = sqlite.prepare(sql)
    if (stmt.columns().length > 0) {
      const rows = stmt.all(...params)
      return { results: rows, success: true, meta: { changes: 0, rows_read: rows.length } }
    }
    const info = stmt.run(...params)
    return { results: [], success: true, meta: { changes: Number(info.changes) } }
  }

  const db = {
    _sqlite: sqlite,
    _log: log,
    prepare(sql) {
      log.prepared.push(sql)
      let params = []
      const stmt = {
        _sql: sql,
        bind(...p) { params = p; return stmt },
        async all() { return exec(sql, params) },
        async first(col) {
          const r = exec(sql, params).results[0] ?? null
          return col && r ? r[col] : r
        },
        async run() { return exec(sql, params) },
        _exec: () => exec(sql, params),
      }
      return stmt
    },
    async batch(statements) {
      log.batches.push(statements.map((s) => s._sql))
      sqlite.exec('BEGIN')
      try {
        const out = statements.map((s) => s._exec())
        sqlite.exec('COMMIT')
        return out
      } catch (err) {
        sqlite.exec('ROLLBACK')
        throw err
      }
    },
    // ตัวช่วยเทสต์
    count(table) { return sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n },
    rows(sql, ...p) { return sqlite.prepare(sql).all(...p).map((r) => ({ ...r })) },
  }
  return db
}
