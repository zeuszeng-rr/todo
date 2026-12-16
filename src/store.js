// ชั้นจัดเก็บข้อมูล
// - เมื่อเปิดเป็น Claude Artifact: ใช้ฐานข้อมูลที่แชร์กัน (claude.use("db")) ทุกคนที่เปิดหน้าเห็นข้อมูลเดียวกัน
// - เมื่อรันเองด้วย Vite: เก็บใน localStorage ของเบราว์เซอร์
// ทั้งสองแบบมี API เดียวกัน: subscribe(col, cb), save(col, item), remove(col, id)

const LS_KEY = 'pm-tracker-v1'

function sampleData() {
  const d = (days, h = 17) => {
    const t = new Date()
    t.setDate(t.getDate() + days)
    t.setHours(h, 0, 0, 0)
    const p = n => String(n).padStart(2, '0')
    return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}T${p(t.getHours())}:${p(t.getMinutes())}`
  }
  const now = Date.now()
  const members = [
    { id: 'm1', name: 'สมชาย', role: 'หัวหน้าโปรเจกต์', color: 0 },
    { id: 'm2', name: 'มาลี', role: 'นักออกแบบ', color: 1 },
    { id: 'm3', name: 'ธนา', role: 'นักพัฒนา', color: 2 },
  ]
  const tasks = [
    { id: 't1', title: 'สรุปขอบเขตงานกับลูกค้า', desc: 'ยืนยันฟีเจอร์และงบประมาณรอบแรก', assignee: 'm1', priority: 'high', status: 'done', due: d(-2), remind: '60', checklist: [], createdAt: now - 5e8 },
    { id: 't2', title: 'ออกแบบหน้าจอหลัก', desc: '', assignee: 'm2', priority: 'high', status: 'doing', due: d(1), remind: '1440', checklist: [{ id: 'c1', text: 'Wireframe', done: true }, { id: 'c2', text: 'Mockup สี', done: false }], createdAt: now - 4e8 },
    { id: 't3', title: 'ตั้งค่าฐานข้อมูล', desc: '', assignee: 'm3', priority: 'medium', status: 'todo', due: d(-1), remind: '60', checklist: [], createdAt: now - 3e8 },
    { id: 't4', title: 'เขียนเอกสารคู่มือผู้ใช้', desc: '', assignee: 'm1', priority: 'low', status: 'todo', due: d(6), remind: 'none', checklist: [], createdAt: now - 2e8 },
  ]
  const things = [
    { id: 'h1', text: 'ตอบอีเมลลูกค้า', bucket: 'today', done: true, createdAt: now - 3e6 },
    { id: 'h2', text: 'เตรียมสไลด์ประชุมทีม', bucket: 'today', done: false, createdAt: now - 2e6 },
    { id: 'h3', text: 'ต่ออายุโดเมนเว็บไซต์', bucket: 'week', done: false, createdAt: now - 1e6 },
  ]
  return { tasks, members, things }
}

function localStore() {
  let data
  try { data = JSON.parse(localStorage.getItem(LS_KEY)) } catch { data = null }
  if (!data) data = sampleData()
  if (!data.things) data.things = []
  const subs = {}
  const persist = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(data)) } catch {} }
  const list = col => (data[col] = data[col] || [])
  const emit = col => (subs[col] || []).forEach(cb => cb(list(col).slice()))
  persist()
  return {
    mode: 'local',
    subscribe(col, cb) { (subs[col] = subs[col] || []).push(cb); cb(list(col).slice()); return () => {} },
    async save(col, item) {
      const l = list(col)
      const i = l.findIndex(x => x.id === item.id)
      if (i >= 0) l[i] = item; else l.push(item)
      persist(); emit(col)
    },
    async remove(col, id) { data[col] = list(col).filter(x => x.id !== id); persist(); emit(col) },
  }
}

function dbStore(db) {
  return {
    mode: 'shared',
    subscribe(col, cb, onErr) {
      return db.collection(col).onSnapshot(
        snap => cb(snap.docs.map(s => ({ ...s.data(), id: s.data().id || s.id }))),
        err => onErr && onErr(err)
      )
    },
    save(col, item) { return db.doc(`${col}/${item.id}`).set(item) },
    remove(col, id) { return db.doc(`${col}/${id}`).delete() },
  }
}

// คืนค่า store ที่ใช้ได้: ลองฐานข้อมูลแชร์ก่อน ถ้าไม่มี (หรือรอนานเกิน 10 วินาที) ใช้ localStorage
export async function openStore() {
  // รอให้ runtime ของ Artifact ปรากฏสักครู่ (ถ้ามี)
  for (let i = 0; i < 15 && typeof window !== 'undefined' && !window.claude; i++) {
    await new Promise(r => setTimeout(r, 100))
  }
  const c = typeof window !== 'undefined' ? window.claude : undefined
  if (c && typeof c.use === 'function') {
    try {
      const db = await Promise.race([
        c.use('db'),
        new Promise(r => setTimeout(() => r(null), 10000)),
      ])
      if (db) return dbStore(db)
    } catch {}
  }
  return localStore()
}

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4)
