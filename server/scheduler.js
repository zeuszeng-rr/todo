// ตัวตั้งเวลา: ตรวจทุก 1 นาที แล้วส่งอีเมล
// 1) เตือนล่วงหน้าตามที่ตั้งไว้ในงาน  2) แจ้งเมื่องานเลยกำหนด  3) สรุปงานค้างรายวันตามเวลา DIGEST_TIME
import { dueMs, taskBlock, esc, fmt } from './mailer.js'

const WINDOW = 6 * 36e5 // ไม่ส่งการเตือนที่เก่าเกิน 6 ชม. (กันอีเมลท่วมตอนเปิดระบบครั้งแรก)

const remindAt = t => {
  const d = dueMs(t)
  if (d == null || !t.remind || t.remind === 'none') return null
  return d - Number(t.remind) * 60000
}
const pad = n => String(n).padStart(2, '0')
const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export function recipients(t, membersById, env) {
  const m = membersById[t.assignee]
  const to = []
  if (m && m.email && m.emailAlerts !== false) to.push(m.email)
  if (env.MANAGER_EMAIL && String(env.CC_MANAGER || 'true') === 'true') to.push(...env.MANAGER_EMAIL.split(',').map(s => s.trim()).filter(Boolean))
  return [...new Set(to)]
}

export function startScheduler({ db, mailer, env }) {
  async function tick() {
    if (!mailer.configured) return // ยังไม่ตั้งค่า SMTP: ไม่ต้องตรวจ (และไม่บันทึกว่าส่งแล้ว)
    const now = Date.now()
    const tasks = db.list('tasks')
    const members = db.list('members')
    const byId = Object.fromEntries(members.map(m => [m.id, m]))
    const open = tasks.filter(t => t.status !== 'done')

    for (const t of open) {
      const name = byId[t.assignee]?.name
      const to = recipients(t, byId, env)
      if (!to.length) continue

      const r = remindAt(t)
      const rk = `rem:${t.id}:${t.due}:${t.remind}`
      if (r != null && r <= now && now - r < WINDOW && !db.wasSent(rk)) {
        db.markSent(rk)
        await safe(() => mailer.send(to.join(','), `เตือนงาน: ${t.title} (ครบกำหนด ${fmt(dueMs(t))})`,
          `<p>งานนี้ใกล้ถึงกำหนดส่งแล้ว</p>${taskBlock(t, name, now)}`))
      }

      const d = dueMs(t)
      const ok = `over:${t.id}:${t.due}`
      if (d != null && d <= now && now - d < 24 * 36e5 && !db.wasSent(ok)) {
        db.markSent(ok)
        await safe(() => mailer.send(to.join(','), `งานเลยกำหนด: ${t.title}`,
          `<p style="color:#c8283e;font-weight:bold">งานนี้เลยกำหนดส่งแล้ว</p>${taskBlock(t, name, now)}`))
      }
    }

    // สรุปรายวัน
    const [hh, mm] = String(env.DIGEST_TIME || '08:30').split(':').map(Number)
    const n = new Date()
    if (env.DIGEST_TIME !== 'off' && (n.getHours() > hh || (n.getHours() === hh && n.getMinutes() >= mm))) {
      const day = today(n)
      for (const m of members) {
        const key = `digest:${day}:${m.id}`
        if (!m.email || m.emailAlerts === false || db.wasSent(key)) continue
        db.markSent(key)
        const mine = open.filter(t => t.assignee === m.id).sort((a, b) => (dueMs(a) ?? 9e15) - (dueMs(b) ?? 9e15))
        if (!mine.length) continue
        const late = mine.filter(t => dueMs(t) != null && dueMs(t) < now).length
        await safe(() => mailer.send(m.email, `สรุปงานค้างของคุณ ${day}: ${mine.length} งาน${late ? ` (เลยกำหนด ${late})` : ''}`,
          `<p>สวัสดีคุณ ${esc(m.name)} วันนี้คุณมีงานค้าง <b>${mine.length}</b> งาน${late ? ` เลยกำหนด <b style="color:#c8283e">${late}</b> งาน` : ''}</p>` +
          mine.map(t => taskBlock(t, m.name, now)).join('')))
      }
      const mk = `digest:${day}:manager`
      if (env.MANAGER_EMAIL && !db.wasSent(mk)) {
        db.markSent(mk)
        await safe(() => mailer.send(env.MANAGER_EMAIL, `สรุปงานคงค้างทั้งทีม ${day}`, managerDigest(open, members, now)))
      }
    }
  }

  let running = false
  const loop = async () => {
    if (running) return
    running = true
    try { await tick() } catch (e) { console.error('[scheduler]', e) } finally { running = false }
  }
  loop()
  return setInterval(loop, 60 * 1000)
}

function managerDigest(open, members, now) {
  const late = open.filter(t => dueMs(t) != null && dueMs(t) < now)
  const rows = [...members.map(m => ({ id: m.id, name: m.name })), { id: null, name: 'ยังไม่มอบหมาย' }].map(p => {
    const mine = open.filter(t => (p.id ? t.assignee === p.id : !members.some(m => m.id === t.assignee)))
    return { ...p, open: mine.length, late: mine.filter(t => late.includes(t)).length }
  }).filter(r => r.id || r.open)
  const table = `<table cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;margin:8px 0 16px">
    <tr style="background:#e6ebf1"><th align="left">ผู้รับผิดชอบ</th><th align="right">ค้าง</th><th align="right">เลยกำหนด</th></tr>
    ${rows.map(r => `<tr style="border-bottom:1px solid #d5dde6"><td>${esc(r.name)}</td><td align="right">${r.open}</td><td align="right" style="color:${r.late ? '#c8283e' : '#11263a'}">${r.late}</td></tr>`).join('')}
  </table>`
  return `<p>งานค้างทั้งหมด <b>${open.length}</b> งาน เลยกำหนด <b style="color:#c8283e">${late.length}</b> งาน</p>${table}` +
    (late.length ? `<h3 style="font-size:16px">งานที่เลยกำหนด</h3>` + late.map(t => taskBlock(t, members.find(m => m.id === t.assignee)?.name, now)).join('') : '')
}

async function safe(fn) {
  try { await fn() } catch (e) { console.error('[mail]', e.message) }
}
