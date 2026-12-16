import React, { useMemo, useState } from 'react'
import { dueMs, dueState, MEMBER_COLORS, PRIORITY, STATUS, label } from './utils.js'

// ---------------- Calendar: งานตามวันกำหนดส่ง ----------------
const WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']
const pad = n => String(n).padStart(2, '0')
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const startOfWeek = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - x.getDay()); return x }
const timeOf = t => (t.due ? t.due.slice(11, 16) : '')

export default function CalendarView({ tasks, memberById, now, saveTask, setEditing, toast, doExportIcs }) {
  const [mode, setMode] = useState('month')
  const [cursor, setCursor] = useState(() => new Date(now))
  const [sel, setSel] = useState(() => keyOf(new Date(now)))
  const [who, setWho] = useState('all')
  const [over, setOver] = useState(null)
  const todayKey = keyOf(new Date(now))

  const byDay = useMemo(() => {
    const m = {}
    tasks.filter(t => t.due && (who === 'all' || t.assignee === who)).forEach(t => { (m[t.due.slice(0, 10)] = m[t.due.slice(0, 10)] || []).push(t) })
    Object.values(m).forEach(l => l.sort((a, b) => (a.status === 'done') - (b.status === 'done') || dueMs(a) - dueMs(b)))
    return m
  }, [tasks, who])
  const noDate = tasks.filter(t => !t.due && t.status !== 'done' && (who === 'all' || t.assignee === who))

  const days = useMemo(() => {
    if (mode === 'week') { const s = startOfWeek(cursor); return Array.from({ length: 7 }, (_, i) => addDays(s, i)) }
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
    const s = startOfWeek(first)
    const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0)
    const n = Math.ceil((last.getDate() + first.getDay()) / 7) * 7
    return Array.from({ length: n }, (_, i) => addDays(s, i))
  }, [mode, cursor])

  const move = dir => setCursor(c => (mode === 'week' ? addDays(c, 7 * dir) : new Date(c.getFullYear(), c.getMonth() + dir, 1)))
  const title = mode === 'week'
    ? `${days[0].toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}`
    : cursor.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })

  const reschedule = (id, dayKey) => {
    const t = tasks.find(x => x.id === id)
    if (!t || !t.due || t.due.slice(0, 10) === dayKey) return
    const before = t
    saveTask({ ...t, due: dayKey + t.due.slice(10) })
    toast(`ย้าย “${t.title}” ไปวันที่ ${new Date(dayKey + 'T00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}`, { action: 'เลิกทำ', onAction: () => saveTask(before) })
  }
  const addOn = k => { setEditing({ due: k + 'T17:00', assignee: who !== 'all' ? who : '' }) }

  const selDate = new Date(sel + 'T00:00')
  const selList = byDay[sel] || []
  const maxChips = mode === 'week' ? 12 : 3

  return (
    <section className="cal">
      <div className="cbar">
        <div className="dnav">
          <button className="icon nav" onClick={() => move(-1)} aria-label="ก่อนหน้า">‹</button>
          <h2 className="ctitle">{title}</h2>
          <button className="icon nav" onClick={() => move(1)} aria-label="ถัดไป">›</button>
          <button className="ghost sm" onClick={() => { setCursor(new Date(now)); setSel(todayKey) }}>วันนี้</button>
        </div>
        <div className="dact">
          <select id="cal-who" value={who} onChange={e => setWho(e.target.value)} aria-label="ผู้รับผิดชอบ" className="rsel">
            <option value="all">ทุกคน</option>
            {Object.values(memberById).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <div className="segm" role="tablist">
            <button role="tab" aria-selected={mode === 'month'} className={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>เดือน</button>
            <button role="tab" aria-selected={mode === 'week'} className={mode === 'week' ? 'on' : ''} onClick={() => setMode('week')}>สัปดาห์</button>
          </div>
          <button className="ghost sm" onClick={doExportIcs} title="นำเข้า Google Calendar / Outlook">Export .ics</button>
        </div>
      </div>

      <div className="cwrap">
        <div className={'cgrid ' + mode}>
          {WD.map(w => <div key={w} className="wd">{w}</div>)}
          {days.map(d => {
            const k = keyOf(d)
            const list = byDay[k] || []
            const out = mode === 'month' && d.getMonth() !== cursor.getMonth()
            return (
              <div key={k}
                className={'day' + (out ? ' out' : '') + (k === todayKey ? ' today' : '') + (k === sel ? ' sel' : '') + (over === k ? ' over' : '')}
                onClick={() => setSel(k)}
                onDoubleClick={() => addOn(k)}
                onDragOver={e => { e.preventDefault(); setOver(k) }}
                onDragLeave={() => setOver(null)}
                onDrop={e => { e.preventDefault(); setOver(null); reschedule(e.dataTransfer.getData('text/plain'), k) }}>
                <button className="dnum" onClick={e => { e.stopPropagation(); setSel(k) }} aria-label={d.toLocaleDateString('th-TH', { day: 'numeric', month: 'long' }) + ` ${list.length} งาน`}>{d.getDate()}</button>
                <div className="chips">
                  {list.slice(0, maxChips).map(t => {
                    const st = dueState(t, now)
                    const m = memberById[t.assignee]
                    return (
                      <button key={t.id} draggable onDragStart={e => { e.stopPropagation(); e.dataTransfer.setData('text/plain', t.id) }}
                        className={'chip-t p-' + t.priority + (t.status === 'done' ? ' isdone' : '') + (st === 'overdue' ? ' late' : '')}
                        onClick={e => { e.stopPropagation(); setEditing(t) }} title={`${t.title} · ${timeOf(t)} · ${m ? m.name : 'ยังไม่มอบหมาย'}`}>
                        {m && <i style={{ background: MEMBER_COLORS[m.color % MEMBER_COLORS.length] }} />}
                        <span>{mode === 'week' && <b>{timeOf(t)} </b>}{t.title}</span>
                      </button>
                    )
                  })}
                  {list.length > maxChips && <span className="more">+{list.length - maxChips} งาน</span>}
                </div>
              </div>
            )
          })}
        </div>

        <aside className="cside">
          <h3>{selDate.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
          <button className="primary full" onClick={() => addOn(sel)}>+ เพิ่มงานวันนี้</button>
          {selList.length === 0 ? <p className="muted small">ไม่มีงานที่ครบกำหนดวันนี้</p> : (
            <ul className="mini">
              {selList.map(t => {
                const m = memberById[t.assignee]
                return (
                  <li key={t.id}>
                    <button onClick={() => setEditing(t)}>
                      <span className={'ttl' + (t.status === 'done' ? ' strike' : '')}>{t.title}</span>
                      <span className="small muted">{timeOf(t)} · {m ? m.name : 'ยังไม่มอบหมาย'} · {label(PRIORITY, t.priority)} · {label(STATUS, t.status)}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {noDate.length > 0 && (
            <>
              <h3 className="nd">งานที่ยังไม่มีกำหนดส่ง ({noDate.length})</h3>
              <p className="muted small">กดเพื่อกำหนดวันส่ง</p>
              <ul className="mini">
                {noDate.slice(0, 8).map(t => (
                  <li key={t.id}><button onClick={() => setEditing({ ...t, due: sel + 'T17:00' })}><span className="ttl">{t.title}</span><span className="small muted">{memberById[t.assignee]?.name || 'ยังไม่มอบหมาย'}</span></button></li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
      <p className="muted small">ลากงานไปวางวันอื่นเพื่อเลื่อนกำหนดส่ง ดับเบิลคลิกที่ช่องวันเพื่อเพิ่มงาน</p>
    </section>
  )
}

// ไฟล์ .ics สำหรับนำเข้า Google Calendar / Outlook / Apple Calendar
export function buildIcs(tasks, memberById) {
  const esc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
  const stamp = d => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Project Tracker//TH', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:ติดตามงานโปรเจกต์']
  tasks.filter(t => t.due && t.status !== 'done').forEach(t => {
    const end = new Date(dueMs(t))
    const start = new Date(end.getTime() - 30 * 60000)
    const who = memberById[t.assignee]?.name || 'ยังไม่มอบหมาย'
    lines.push('BEGIN:VEVENT', `UID:${t.id}@project-tracker`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
      `SUMMARY:${esc(t.title)}`, `DESCRIPTION:${esc(`ผู้รับผิดชอบ: ${who}\nความด่วน: ${label(PRIORITY, t.priority)}${t.desc ? '\n' + t.desc : ''}`)}`)
    if (t.remind && t.remind !== 'none') lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(t.title)}`, Number(t.remind) ? `TRIGGER;RELATED=END:-PT${Number(t.remind)}M` : 'TRIGGER;RELATED=END:PT0M', 'END:VALARM')
    lines.push('END:VEVENT')
  })
  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}

