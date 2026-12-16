// Export ข้อมูลเป็นไฟล์ Excel (.xlsx)
import * as XLSX from 'xlsx'
import { STATUS, PRIORITY, REMIND, label, dueMs, dueState } from './utils.js'
import { snapshot, keyOf, addDays } from './Dashboard.jsx'

const BUCKET = { today: 'วันนี้', tomorrow: 'พรุ่งนี้', week: 'สัปดาห์นี้', someday: 'สักวัน' }
const DUE_LABEL = { overdue: 'เลยกำหนด', soon: 'ครบภายใน 24 ชม.', later: 'ยังไม่ถึงกำหนด', none: '' }
const d = ms => (ms ? new Date(ms) : '')

function sheet(rows, widths) {
  const ws = XLSX.utils.json_to_sheet(rows, { cellDates: true })
  ws['!cols'] = widths.map(w => ({ wch: w }))
  if (rows.length) ws['!autofilter'] = { ref: ws['!ref'] }
  // รูปแบบวันที่
  for (const addr in ws) {
    const c = ws[addr]
    if (c && c.t === 'd') c.z = 'dd/mm/yyyy hh:mm'
  }
  return ws
}

export function buildWorkbook({ tasks, members, things, now = Date.now(), days = 30 }) {
  const byId = Object.fromEntries(members.map(m => [m.id, m]))
  const wb = XLSX.utils.book_new()

  const taskRows = [...tasks]
    .sort((a, b) => (dueMs(a) ?? 9e15) - (dueMs(b) ?? 9e15))
    .map((t, i) => {
      const cl = t.checklist || []
      return {
        'ลำดับ': i + 1,
        'ชื่องาน': t.title,
        'รายละเอียด': t.desc || '',
        'ผู้รับผิดชอบ': byId[t.assignee]?.name || 'ยังไม่มอบหมาย',
        'สถานะ': label(STATUS, t.status),
        'ความด่วน': label(PRIORITY, t.priority),
        'กำหนดส่ง': d(dueMs(t)),
        'สถานะกำหนดส่ง': DUE_LABEL[dueState(t, now)],
        'การเตือน': t.due ? label(REMIND, t.remind) : '',
        'รายการย่อย': cl.length ? `${cl.filter(c => c.done).length}/${cl.length}` : '',
        'วันที่สร้าง': d(t.createdAt),
        'วันที่เสร็จ': t.status === 'done' ? d(t.doneAt || t.updatedAt) : '',
      }
    })
  XLSX.utils.book_append_sheet(wb, sheet(taskRows, [6, 36, 30, 16, 12, 10, 18, 16, 16, 10, 18, 18]), 'งานทั้งหมด')

  const today = new Date(now); today.setHours(0, 0, 0, 0)
  const daily = []
  for (let i = 0; i < days; i++) {
    const day = addDays(today, -i)
    const s = snapshot(tasks, day, now)
    daily.push({
      'วันที่': day,
      'งานค้าง': s.open.length,
      'เลยกำหนด': s.overdue.length,
      'ครบกำหนดวันนั้น': s.dueToday.length,
      'เสร็จ': s.done.length,
      'งานใหม่': s.created.length,
    })
  }
  const wsDaily = sheet(daily, [14, 10, 10, 16, 8, 10])
  for (const addr in wsDaily) if (wsDaily[addr]?.t === 'd') wsDaily[addr].z = 'dd/mm/yyyy'
  XLSX.utils.book_append_sheet(wb, wsDaily, 'สรุปรายวัน')

  const s = snapshot(tasks, today, now)
  const people = [...members.map(m => ({ id: m.id, name: m.name, role: m.role || '' })), { id: null, name: 'ยังไม่มอบหมาย', role: '' }]
    .map(p => {
      const mine = t => (p.id ? t.assignee === p.id : !byId[t.assignee])
      return {
        'ชื่อ': p.name,
        'ตำแหน่ง': p.role,
        'งานค้าง': s.open.filter(mine).length,
        'เลยกำหนด': s.overdue.filter(mine).length,
        'ครบกำหนดวันนี้': s.dueToday.filter(mine).length,
        'เสร็จวันนี้': s.done.filter(mine).length,
        'เสร็จทั้งหมด': tasks.filter(t => mine(t) && t.status === 'done').length,
        'งานทั้งหมด': tasks.filter(mine).length,
      }
    })
    .filter(r => r['ชื่อ'] !== 'ยังไม่มอบหมาย' || r['งานทั้งหมด'] > 0)
  XLSX.utils.book_append_sheet(wb, sheet(people, [18, 20, 10, 10, 14, 12, 12, 12]), 'ผู้รับผิดชอบ')

  const thingRows = (things || []).map(t => ({
    'สิ่งที่ต้องทำ': t.text,
    'ช่วงเวลา': BUCKET[t.bucket] || 'วันนี้',
    'สถานะ': t.done ? 'ทำแล้ว' : 'ยังไม่ทำ',
    'วันที่สร้าง': d(t.createdAt),
  }))
  XLSX.utils.book_append_sheet(wb, sheet(thingRows, [40, 12, 10, 18]), 'Things to do')
  return wb
}

export async function exportExcel(data) {
  const wb = buildWorkbook(data)
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellDates: true })
  return saveFile(`project-tracker-${keyOf(new Date())}.xlsx`, buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
}

// บันทึกไฟล์: ใน Claude Artifact ใช้ความสามารถ downloads; เมื่อรันเองใช้การดาวน์โหลดของเบราว์เซอร์
export async function saveFile(filename, data, type) {
  let dl = null
  if (window.claude && typeof window.claude.use === 'function') {
    try { dl = await window.claude.use('downloads') } catch {}
  }
  if (dl) {
    try { await dl.save({ filename, data: new Blob([data]) }); return 'saved' }
    catch (e) { return e && e.code === 'declined' ? 'declined' : 'failed' }
  }
  if (window.claude) return 'failed'
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return 'saved'
}
