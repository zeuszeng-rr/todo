export const STATUS = [
  { id: 'todo', label: 'ต้องทำ' },
  { id: 'doing', label: 'กำลังทำ' },
  { id: 'done', label: 'เสร็จแล้ว' },
]
export const PRIORITY = [
  { id: 'high', label: 'ด่วน' },
  { id: 'medium', label: 'ปกติ' },
  { id: 'low', label: 'ไม่รีบ' },
]
export const REMIND = [
  { id: 'none', label: 'ไม่เตือน' },
  { id: '0', label: 'ตอนถึงกำหนด' },
  { id: '15', label: 'ก่อน 15 นาที' },
  { id: '60', label: 'ก่อน 1 ชั่วโมง' },
  { id: '1440', label: 'ก่อน 1 วัน' },
  { id: '4320', label: 'ก่อน 3 วัน' },
]
export const MEMBER_COLORS = ['#0d7680', '#990f3d', '#5b4bb7', '#b8650a', '#2e7d32', '#1565c0', '#ad1457', '#5d4037']

export const label = (list, id) => (list.find(x => x.id === id) || {}).label || ''

// สตริงจาก <input type="datetime-local"> ไม่มีโซนเวลา จึงถูกตีความเป็นเวลาท้องถิ่น
export const dueMs = t => (t.due ? new Date(t.due).getTime() : null)

export function remindMs(t) {
  const due = dueMs(t)
  if (due == null || !t.remind || t.remind === 'none') return null
  return due - Number(t.remind) * 60000
}

const DAY = 864e5
export function dueState(t, now = Date.now()) {
  const due = dueMs(t)
  if (due == null || t.status === 'done') return 'none'
  if (due < now) return 'overdue'
  if (due - now < DAY) return 'soon'
  return 'later'
}

export function relTime(ms, now = Date.now()) {
  const diff = ms - now
  const a = Math.abs(diff)
  let s
  if (a < 6e4) return diff < 0 ? 'เพิ่งเลยกำหนด' : 'ไม่ถึงนาที'
  if (a < 36e5) s = `${Math.round(a / 6e4)} นาที`
  else if (a < DAY) s = `${Math.round(a / 36e5)} ชม.`
  else s = `${Math.round(a / DAY)} วัน`
  return diff < 0 ? `เลยมา ${s}` : `อีก ${s}`
}

export function fmtDate(ms) {
  return new Date(ms).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function toLocalInput(d) {
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function initials(name) {
  const s = (name || '?').trim() || '?'
  try { return [...new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(s)][0].segment } catch { return s[0] }
}
