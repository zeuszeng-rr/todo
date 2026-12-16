// รายงานสรุปทางอีเมล: รายวัน / รายสัปดาห์ / รายเดือน
import { dueMs, taskBlock, esc } from './mailer.js'

export const KINDS = ['daily', 'weekly', 'monthly']
export const KIND_TH = { daily: 'รายวัน', weekly: 'รายสัปดาห์', monthly: 'รายเดือน' }
const pad = n => String(n).padStart(2, '0')
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const th = d => d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })
const doneTime = t => (t.status === 'done' ? t.doneAt || t.updatedAt || 0 : null)

// วันนี้ต้องส่งรายงานแบบไหนบ้าง และช่วงเวลาที่รายงานครอบคลุม
// รายวัน: ทุกวัน (24 ชม. ที่ผ่านมา) · รายสัปดาห์: วันที่ WEEKLY_DAY (7 วันที่ผ่านมา) · รายเดือน: วันที่ MONTHLY_DAY (เดือนที่แล้วทั้งเดือน)
export function dueReports(now, env) {
  const d = new Date(now)
  const startToday = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const out = [{ kind: 'daily', key: ymd(startToday), from: startToday.getTime() - 864e5, to: startToday.getTime(), label: th(startToday) }]
  const wday = Number(env.WEEKLY_DAY ?? 1) // 0=อาทิตย์ 1=จันทร์ ... 6=เสาร์
  if (d.getDay() === wday) {
    const from = startToday.getTime() - 7 * 864e5
    out.push({ kind: 'weekly', key: 'w' + ymd(startToday), from, to: startToday.getTime(), label: `${th(new Date(from))} – ${th(new Date(startToday.getTime() - 1))}` })
  }
  const mday = Number(env.MONTHLY_DAY ?? 1)
  if (d.getDate() === mday) {
    const from = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime()
    const to = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
    out.push({ kind: 'monthly', key: 'm' + ymd(startToday), from, to, label: new Date(from).toLocaleDateString('th-TH', { month: 'long', year: 'numeric' }) })
  }
  return out
}

function stats(tasks, from, to, now) {
  const open = tasks.filter(t => t.status !== 'done')
  const late = open.filter(t => dueMs(t) != null && dueMs(t) < now)
  const done = tasks.filter(t => { const x = doneTime(t); return x != null && x >= from && x < to })
  const created = tasks.filter(t => (t.createdAt || 0) >= from && (t.createdAt || 0) < to)
  const dueInPeriod = tasks.filter(t => { const x = dueMs(t); return x != null && x >= from && x < to })
  const onTime = dueInPeriod.filter(t => { const x = doneTime(t); return x != null && x <= dueMs(t) })
  return { open, late, done, created, dueInPeriod, onTime }
}

const kpi = (n, l, red) => `<td style="padding:10px;background:#f3f5f8;border-radius:10px;text-align:center"><div style="font-size:26px;font-weight:bold;color:${red ? '#c8283e' : '#11263a'}">${n}</div><div style="font-size:12px;color:#5a6878">${l}</div></td>`
const kpis = s => `<table width="100%" cellpadding="0" cellspacing="6" style="margin:8px 0 16px"><tr>
  ${kpi(s.done.length, 'เสร็จในช่วงนี้')}${kpi(s.created.length, 'งานใหม่')}${kpi(s.open.length, 'ค้างตอนนี้')}${kpi(s.late.length, 'เลยกำหนด', s.late.length > 0)}
  ${s.dueInPeriod.length ? kpi(Math.round((s.onTime.length / s.dueInPeriod.length) * 100) + '%', 'ส่งทันกำหนด') : ''}
</tr></table>`
const list = (title, items, nameOf, now, max = 15) => items.length
  ? `<h3 style="font-size:16px;margin:18px 0 8px">${esc(title)} (${items.length})</h3>` + items.slice(0, max).map(t => taskBlock(t, nameOf(t), now)).join('') + (items.length > max ? `<p style="color:#5a6878">และอีก ${items.length - max} งาน</p>` : '')
  : ''
const byDue = (a, b) => (dueMs(a) ?? 9e15) - (dueMs(b) ?? 9e15)

export function personalReport(r, m, tasks, now) {
  const mine = tasks.filter(t => t.assignee === m.id)
  const s = stats(mine, r.from, r.to, now)
  if (r.kind === 'daily' && !s.open.length) return null
  if (r.kind !== 'daily' && !s.open.length && !s.done.length && !s.created.length) return null
  const name = () => m.name
  const subject = `รายงาน${KIND_TH[r.kind]}ของคุณ (${r.label}): ค้าง ${s.open.length}${s.late.length ? ` · เลยกำหนด ${s.late.length}` : ''}${r.kind !== 'daily' ? ` · เสร็จ ${s.done.length}` : ''}`
  const html = `<p>สวัสดีคุณ ${esc(m.name)} สรุปงานของคุณ${r.kind === 'daily' ? '' : 'ช่วง ' + esc(r.label)}</p>` + kpis(s) +
    list('งานที่เลยกำหนด', s.late.sort(byDue), name, now) +
    list('งานค้างอื่นๆ', s.open.filter(t => !s.late.includes(t)).sort(byDue), name, now) +
    (r.kind !== 'daily' ? list('งานที่เสร็จในช่วงนี้', s.done, name, now, 10) : '')
  return { subject, html }
}

export function teamReport(r, tasks, members, now) {
  const s = stats(tasks, r.from, r.to, now)
  const byId = Object.fromEntries(members.map(m => [m.id, m]))
  const nameOf = t => byId[t.assignee]?.name || 'ยังไม่มอบหมาย'
  const rows = [...members.map(m => ({ id: m.id, name: m.name })), { id: null, name: 'ยังไม่มอบหมาย' }].map(p => {
    const sub = tasks.filter(t => (p.id ? t.assignee === p.id : !byId[t.assignee]))
    const x = stats(sub, r.from, r.to, now)
    return { name: p.name, open: x.open.length, late: x.late.length, done: x.done.length, created: x.created.length, any: sub.length }
  }).filter(x => x.any)
  const table = `<table cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;margin:8px 0 16px;font-size:14px">
    <tr style="background:#e6ebf1"><th align="left">ผู้รับผิดชอบ</th><th align="right">เสร็จ</th><th align="right">ใหม่</th><th align="right">ค้าง</th><th align="right">เลยกำหนด</th></tr>
    ${rows.map(x => `<tr style="border-bottom:1px solid #d5dde6"><td>${esc(x.name)}</td><td align="right">${x.done}</td><td align="right">${x.created}</td><td align="right">${x.open}</td><td align="right" style="color:${x.late ? '#c8283e' : '#11263a'}">${x.late}</td></tr>`).join('')}
  </table>`
  const subject = `รายงาน${KIND_TH[r.kind]}ทั้งทีม (${r.label}): ค้าง ${s.open.length} · เลยกำหนด ${s.late.length} · เสร็จ ${s.done.length}`
  const html = `<p>สรุปงานของทีม${r.kind === 'daily' ? 'ประจำวัน' : 'ช่วง ' + esc(r.label)}</p>` + kpis(s) + table +
    list('งานที่เลยกำหนด', s.late.sort(byDue), nameOf, now) +
    (r.kind !== 'daily' ? list('งานที่เสร็จในช่วงนี้', s.done, nameOf, now, 20) : '')
  return { subject, html }
}

// ความต้องการรับรายงานของสมาชิก (ค่าเริ่มต้น: รายวัน + รายสัปดาห์)
export const wantsReport = (m, kind) => (m.reports ? !!m.reports[kind] : kind !== 'monthly')
