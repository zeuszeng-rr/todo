// ฐานข้อมูล SQLite (ใช้ node:sqlite ที่มากับ Node 22.5+ ไม่ต้องติดตั้งเพิ่ม)
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export const COLLECTIONS = ['tasks', 'members', 'things']

export function openDb(file) {
  mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (col, id));
    CREATE TABLE IF NOT EXISTS sent (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
  `)
  const q = {
    list: db.prepare('SELECT data FROM docs WHERE col = ?'),
    get: db.prepare('SELECT data FROM docs WHERE col = ? AND id = ?'),
    put: db.prepare('INSERT INTO docs (col, id, data, updated) VALUES (?, ?, ?, ?) ON CONFLICT(col, id) DO UPDATE SET data = excluded.data, updated = excluded.updated'),
    del: db.prepare('DELETE FROM docs WHERE col = ? AND id = ?'),
    wasSent: db.prepare('SELECT 1 FROM sent WHERE key = ?'),
    markSent: db.prepare('INSERT OR IGNORE INTO sent (key, at) VALUES (?, ?)'),
  }
  return {
    list: col => q.list.all(col).map(r => JSON.parse(r.data)),
    get: (col, id) => { const r = q.get.get(col, id); return r ? JSON.parse(r.data) : null },
    put: (col, item) => q.put.run(col, item.id, JSON.stringify(item), Date.now()),
    del: (col, id) => q.del.run(col, id),
    wasSent: key => !!q.wasSent.get(key),
    markSent: key => q.markSent.run(key, Date.now()),
  }
}
