// ตัวตั้งเวลา: ตรวจทุก 1 นาที แล้วส่งอีเมล
// 1) เตือนล่วงหน้าตามที่ตั้งไว้ในงาน  2) แจ้งเมื่องานเลยกำหนด  3) รายงานรายวัน/รายสัปดาห์/รายเดือน ตามเวลา DIGEST_TIME
import { dueMs, taskBlock, fmt } from './mailer.js'
import { dueReports, personalReport, teamReport, wantsReport } from './reports.js'

const WINDOW = 6 * 36e5 // ไม่ส่งการเตือนที่เก่าเกิน 6 ชม. (กันอีเมลท่วมตอนเปิดระบบครั้งแรก)

const remindAt = t => {
  const d = dueMs(t)
  if (d == null || !t.remind || t.remind === 'none') return null
  return d - Number(t.remind) * 60000
}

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

    // รายงานสรุป รายวัน / รายสัปดาห์ / รายเดือน ตามเวลา DIGEST_TIME
    const [hh, mm] = String(env.DIGEST_TIME || '08:30').split(':').map(Number)
    const n = new Date()
    if (env.DIGEST_TIME !== 'off' && (n.getHours() > hh || (n.getHours() === hh && n.getMinutes() >= mm))) {
      const managerKinds = String(env.MANAGER_REPORTS ?? 'daily,weekly,monthly').split(',').map(x => x.trim())
      for (const r of dueReports(now, env)) {
        for (const m of members) {
          const key = `report:${r.key}:${r.kind}:${m.id}`
          if (!m.email || m.emailAlerts === false || !wantsReport(m, r.kind) || db.wasSent(key)) continue
          db.markSent(key)
          const mail = personalReport(r, m, tasks, now)
          if (mail) await safe(() => mailer.send(m.email, mail.subject, mail.html))
        }
        const mk = `report:${r.key}:${r.kind}:manager`
        if (env.MANAGER_EMAIL && managerKinds.includes(r.kind) && !db.wasSent(mk)) {
          db.markSent(mk)
          const mail = teamReport(r, tasks, members, now)
          await safe(() => mailer.send(env.MANAGER_EMAIL, mail.subject, mail.html))
        }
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

async function safe(fn) {
  try { await fn() } catch (e) { console.error('[mail]', e.message) }
}
