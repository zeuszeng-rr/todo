import React, { useMemo, useState } from 'react'
import { dueMs, fmtDate, relTime } from './utils.js'

// ---------------- Dashboard: สรุปงานคงค้างรายวัน ----------------
// คำนวณย้อนหลังจาก createdAt / doneAt ของแต่ละงาน (งานที่ถูกลบจะไม่นับ)
const DAY = 864e5
const pad = n => String(n).padStart(2, '0')
export const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d) }
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const doneTime = t => (t.status === 'done' ? t.doneAt || t.updatedAt || t.createdAt || 0 : null)
const isOpenAt = (t, ref) => (t.createdAt || 0) <= ref && !(t.status === 'done' && doneTime(t) <= ref)
const dayLabel = d => d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
const longLabel = d => d.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

export function snapshot(tasks, day, now) {
  const start = day.getTime()
  const end = start + DAY - 1
  const ref = Math.min(end, now)
  const open = tasks.filter(t => isOpenAt(t, ref))
  const overdue = open.filter(t => dueMs(t) != null && dueMs(t) < ref)
  const dueToday = open.filter(t => { const d = dueMs(t); return d != null && d >= start && d <= end && d >= ref })
  const done = tasks.filter(t => { const d = doneTime(t); return d != null && d >= start && d <= end })
  const created = tasks.filter(t => (t.createdAt || 0) >= start && (t.createdAt || 0) <= end)
  return { open, overdue, dueToday, done, created, ref }
}

export default function DashboardView({ doExport, tasks, members, memberById, now, setEditing, toast }) {
  const todayKey = keyOf(new Date(now))
  const [dayKey, setDayKey] = useState(todayKey)
  const [range, setRange] = useState(14)
  const [hover, setHover] = useState(null)
  const day = parseKey(dayKey)
  const isToday = dayKey === todayKey
  const snap = useMemo(() => snapshot(tasks, day, now), [tasks, dayKey, now])

  const trend = useMemo(() => {
    const out = []
    for (let i = range - 1; i >= 0; i--) {
      const d = addDays(day, -i)
      if (d.getTime() > now) continue
      const s = snapshot(tasks, d, now)
      out.push({ d, key: keyOf(d), open: s.open.length, overdue: s.overdue.length, ontime: s.open.length - s.overdue.length, done: s.done.length, created: s.created.length })
    }
    return out
  }, [tasks, dayKey, range, now])
  const maxOpen = Math.max(1, ...trend.map(x => x.open))
  const prev = trend.length > 1 ? trend[trend.length - 2] : null
  const delta = prev ? snap.open.length - prev.open : null

  const people = useMemo(() => {
    const rows = members.map(m => ({ m, id: m.id, name: m.name }))
    rows.push({ m: null, id: '', name: 'ยังไม่มอบหมาย' })
    return rows.map(r => {
      const mine = t => (r.m ? t.assignee === r.id : !memberById[t.assignee])
      return {
        ...r,
        open: snap.open.filter(mine).length,
        overdue: snap.overdue.filter(mine).length,
        dueToday: snap.dueToday.filter(mine).length,
        done: snap.done.filter(mine).length,
      }
    }).filter(r => r.m || r.open || r.done)
  }, [members, memberById, snap])
  const maxPerson = Math.max(1, ...people.map(p => p.open))

  const focus = [...snap.overdue, ...snap.dueToday].sort((a, b) => dueMs(a) - dueMs(b))

  const copyReport = async () => {
    const lines = [
      `สรุปงานคงค้าง ${longLabel(day)}`,
      `งานค้าง ${snap.open.length} | เลยกำหนด ${snap.overdue.length} | ครบกำหนดวันนี้ ${snap.dueToday.length} | เสร็จวันนี้ ${snap.done.length} | งานใหม่ ${snap.created.length}`,
      '',
      'แยกตามผู้รับผิดชอบ',
      ...people.map(p => `- ${p.name}: ค้าง ${p.open}${p.overdue ? ` (เลยกำหนด ${p.overdue})` : ''}, เสร็จวันนี้ ${p.done}`),
    ]
    if (focus.length) {
      lines.push('', 'งานที่ต้องเร่ง')
      focus.forEach(t => lines.push(`- ${t.title} · ${memberById[t.assignee]?.name || 'ยังไม่มอบหมาย'} · ครบกำหนด ${fmtDate(dueMs(t))}`))
    }
    try { await navigator.clipboard.writeText(lines.join('\n')); toast('คัดลอกสรุปแล้ว วางใน LINE หรืออีเมลได้เลย') }
    catch { toast('คัดลอกไม่สำเร็จ', { kind: 'bad' }) }
  }

  const headline = snap.open.length === 0
    ? 'ไม่มีงานค้าง'
    : snap.overdue.length
      ? `งานค้าง ${snap.open.length} งาน เลยกำหนดแล้ว ${snap.overdue.length} งาน`
      : `งานค้าง ${snap.open.length} งาน ไม่มีงานเลยกำหนด`

  return (
    <section className="dash">
      <div className="dbar">
        <div className="dnav">
          <button className="icon nav" onClick={() => setDayKey(keyOf(addDays(day, -1)))} aria-label="วันก่อนหน้า">‹</button>
          <input id="dash-day" type="date" value={dayKey} max={todayKey} onChange={e => e.target.value && setDayKey(e.target.value)} aria-label="เลือกวัน" />
          <button className="icon nav" onClick={() => setDayKey(keyOf(addDays(day, 1)))} disabled={isToday} aria-label="วันถัดไป">›</button>
          {!isToday && <button className="ghost sm" onClick={() => setDayKey(todayKey)}>วันนี้</button>}
        </div>
        <span className="dact">
          <button className="ghost" onClick={doExport}>Export Excel</button>
          <button className="primary" onClick={copyReport}>คัดลอกสรุปรายวัน</button>
        </span>
      </div>

      <h2 className="dhead">{headline}</h2>
      <p className="muted dsub">{longLabel(day)}{isToday ? ' (ณ ตอนนี้)' : ' (ณ สิ้นวัน)'}</p>

      <div className="kpis">
        <Kpi n={snap.open.length} l="งานค้าง" note={delta == null ? '' : delta === 0 ? 'เท่ากับเมื่อวาน' : `${delta > 0 ? '+' : ''}${delta} จากเมื่อวาน`} />
        <Kpi n={snap.overdue.length} l="เลยกำหนด" hot={snap.overdue.length > 0} />
        <Kpi n={snap.dueToday.length} l="ครบกำหนดวันนี้" />
        <Kpi n={snap.done.length} l="เสร็จวันนี้" />
        <Kpi n={snap.created.length} l="งานใหม่วันนี้" />
      </div>

      <div className="panel">
        <div className="phead">
          <h3>งานคงค้างรายวัน</h3>
          <div className="legend">
            <span><i className="sw over" />เลยกำหนด</span>
            <span><i className="sw ontime" />ยังไม่ถึงกำหนด</span>
          </div>
          <select id="dash-range" value={range} onChange={e => setRange(Number(e.target.value))} aria-label="ช่วงเวลา" className="rsel">
            <option value={7}>7 วัน</option>
            <option value={14}>14 วัน</option>
            <option value={30}>30 วัน</option>
          </select>
        </div>
        <div className="chart" onMouseLeave={() => setHover(null)}>
          {trend.map((x, i) => (
            <button key={x.key} className={'col-b' + (x.key === dayKey ? ' sel' : '')}
              onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              onClick={() => setDayKey(x.key)}
              aria-label={`${dayLabel(x.d)}: ค้าง ${x.open} เลยกำหนด ${x.overdue}`}>
              <span className="bstack" style={{ height: (x.open / maxOpen) * 100 + '%' }}>
                {(x.key === dayKey || i === trend.length - 1) && <span className="vlab">{x.open}</span>}
                {x.overdue > 0 && <span className="seg over" style={{ flexGrow: x.overdue }} />}
                {x.ontime > 0 && <span className="seg ontime" style={{ flexGrow: x.ontime }} />}
              </span>
              <span className={'xlab' + (range <= 14 || (trend.length - 1 - i) % 3 === 0 ? ' xd' : '') + ((trend.length - 1 - i) % (range <= 7 ? 1 : range <= 14 ? 3 : 7) === 0 ? ' xm' : '')}>{dayLabel(x.d)}</span>
            </button>
          ))}
          {hover != null && trend[hover] && (
            <div className="tip" style={{ left: `${((hover + 0.5) / trend.length) * 100}%` }}>
              <b>{dayLabel(trend[hover].d)}</b>
              <span>ค้าง {trend[hover].open}</span>
              <span>เลยกำหนด {trend[hover].overdue}</span>
              <span>เสร็จ {trend[hover].done} · ใหม่ {trend[hover].created}</span>
            </div>
          )}
        </div>
        <details className="tview">
          <summary>ดูเป็นตาราง</summary>
          <div className="scroll">
            <table>
              <thead><tr><th>วันที่</th><th>ค้าง</th><th>เลยกำหนด</th><th>เสร็จ</th><th>งานใหม่</th></tr></thead>
              <tbody>{[...trend].reverse().map(x => <tr key={x.key}><td>{dayLabel(x.d)}</td><td>{x.open}</td><td>{x.overdue}</td><td>{x.done}</td><td>{x.created}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      </div>

      <div className="dgrid">
        <div className="panel">
          <h3>แยกตามผู้รับผิดชอบ</h3>
          <table className="ptable stack">
            <thead><tr><th>ชื่อ</th><th>ค้าง</th><th>เลยกำหนด</th><th>ครบวันนี้</th><th>เสร็จวันนี้</th></tr></thead>
            <tbody>
              {people.map(p => (
                <tr key={p.id || 'none'}>
                  <td data-l="ชื่อ"><span className="pname">{p.name}</span><span className="pbar2"><i style={{ width: (p.open / maxPerson) * 100 + '%' }} /></span></td>
                  <td data-l="ค้าง"><b>{p.open}</b></td>
                  <td data-l="เลยกำหนด" className={p.overdue ? 'late' : ''}>{p.overdue}</td>
                  <td data-l="ครบวันนี้">{p.dueToday}</td>
                  <td data-l="เสร็จวันนี้">{p.done}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="panel">
          <h3>งานที่ต้องเร่ง ({focus.length})</h3>
          {focus.length === 0 ? <p className="muted small">ไม่มีงานเลยกำหนดหรือครบกำหนดในวันนี้</p> : (
            <ul className="mini">
              {focus.map(t => (
                <li key={t.id}>
                  <button onClick={() => setEditing(t)}>
                    <span className="ttl">{t.title}<span className="muted small"> · {memberById[t.assignee]?.name || 'ยังไม่มอบหมาย'}</span></span>
                    <span className={'due ' + (dueMs(t) < snap.ref ? 'overdue' : 'soon')}>{fmtDate(dueMs(t))}{isToday ? ' · ' + relTime(dueMs(t), now) : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <p className="muted small">ตัวเลขย้อนหลังคำนวณจากวันที่สร้างงานและวันที่ปิดงาน งานที่ถูกลบไปแล้วจะไม่นับ</p>
    </section>
  )
}

function Kpi({ n, l, hot, note }) {
  return (
    <div className={'kpi' + (hot ? ' hot' : '')}>
      <b>{n}</b><span>{l}</span>{note ? <em>{note}</em> : null}
    </div>
  )
}
