import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { openStore, uid } from './store.js'
import {
  STATUS, PRIORITY, REMIND, MEMBER_COLORS, label, dueMs, remindMs, dueState,
  relTime, fmtDate, toLocalInput, initials,
} from './utils.js'
import DashboardView from './Dashboard.jsx'
import { exportExcel, saveFile } from './exportExcel.js'
import CalendarView, { buildIcs } from './Calendar.jsx'
import { buildSample, isDemo } from './sampleData.js'
import { initDesktop, setBadge, notify, notifyState, requestNotify, installOffer, doInstall, onPwaInstallable, pwaInstall } from './desktop.js'

const VIEWS = [
  { id: 'dash', label: 'Dashboard' },
  { id: 'todo', label: 'รายการงาน' },
  { id: 'things', label: 'Things to do' },
  { id: 'cal', label: 'ปฏิทิน' },
  { id: 'board', label: 'บอร์ด' },
  { id: 'people', label: 'ผู้รับผิดชอบ' },
  { id: 'alerts', label: 'แจ้งเตือน' },
]
const FIRED_KEY = 'pm-fired-reminders'

function readHash() {
  const h = (location.hash || '').slice(1)
  return VIEWS.some(v => v.id === h) ? h : 'todo'
}
function loadFired() {
  try { return new Set(JSON.parse(localStorage.getItem(FIRED_KEY)) || []) } catch { return new Set() }
}
function saveFired(set) {
  try { localStorage.setItem(FIRED_KEY, JSON.stringify([...set].slice(-500))) } catch {}
}

export default function App() {
  const [store, setStore] = useState(null)
  const [tasks, setTasks] = useState([])
  const [members, setMembers] = useState([])
  const [things, setThings] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [view, setView] = useState(readHash)
  const [editing, setEditing] = useState(null) // task object or {} for new
  const [toasts, setToasts] = useState([])
  const [now, setNow] = useState(Date.now())
  const firedRef = useRef(loadFired())
  const [offer, setOffer] = useState(null) // 'install' | 'open' | null (Claude desktop)
  const [pwa, setPwa] = useState(false)

  useEffect(() => {
    initDesktop().then(() => installOffer()).then(setOffer)
    return onPwaInstallable(setPwa)
  }, [])
  const install = async () => {
    if (offer) {
      const r = await doInstall(offer)
      if (r === 'installed') { toast('กำลังติดตั้งแอป เปิดได้จากรายการแอปของเครื่อง'); setOffer(null) }
      else if (r === 'failed' || r === 'unavailable') toast('ติดตั้งไม่สำเร็จ ลองติดตั้งจากเมนูของ Artifact ในแอป Claude', { kind: 'bad' })
    } else if (pwa) pwaInstall()
  }

  // ---------- data ----------
  useEffect(() => {
    let alive = true
    const timer = setTimeout(() => alive && !loaded && setError('โหลดข้อมูลช้ากว่าปกติ ลองรีเฟรชหน้าอีกครั้ง'), 12000)
    openStore().then(s => {
      if (!alive) return
      setStore(s)
      const fail = () => setError('เชื่อมต่อฐานข้อมูลไม่ได้')
      s.subscribe('tasks', list => { setTasks(list); setLoaded(true); setError(''); clearTimeout(timer) }, fail)
      s.subscribe('members', list => setMembers(list), fail)
      s.subscribe('things', list => setThings(list), fail)
    })
    return () => { alive = false; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const on = () => setView(readHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const go = v => { setView(v); try { history.replaceState(null, '', '#' + v) } catch { location.hash = v } }

  const toast = useCallback((text, opts = {}) => {
    const id = uid()
    setToasts(t => [...t, { id, text, ...opts }])
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), opts.ms || 6000)
  }, [])

  const save = async (col, item) => {
    try { await store.save(col, item) } catch (e) { toast('บันทึกไม่สำเร็จ: ' + (e && e.message ? e.message : 'ไม่มีสิทธิ์แก้ไข'), { kind: 'bad' }) }
  }
  const remove = async (col, id) => {
    try { await store.remove(col, id) } catch { toast('ลบไม่สำเร็จ', { kind: 'bad' }) }
  }

  const saveTask = t => save('tasks', { ...t, updatedAt: Date.now() })
  const deleteTask = t => {
    remove('tasks', t.id)
    toast(`ลบ “${t.title}” แล้ว`, { action: 'เลิกทำ', onAction: () => save('tasks', t) })
  }
  const setStatus = (t, status) => saveTask({ ...t, status, doneAt: status === 'done' ? Date.now() : null })

  // ---------- reminders ----------
  const memberById = useMemo(() => Object.fromEntries(members.map(m => [m.id, m])), [members])

  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 20000)
    return () => clearInterval(i)
  }, [])

  useEffect(() => {
    if (!loaded) return
    const fired = firedRef.current
    const due = tasks.filter(t => t.status !== 'done' && remindMs(t) != null && remindMs(t) <= now && !fired.has(`${t.id}@${t.due}@${t.remind}`))
    if (!due.length) return
    due.forEach(t => fired.add(`${t.id}@${t.due}@${t.remind}`))
    saveFired(fired)
    if (due.length > 3) {
      toast(`มีงาน ${due.length} รายการถึงเวลาเตือน`, { kind: 'warn', action: 'ดู', onAction: () => go('alerts'), ms: 10000 })
    } else {
      due.forEach(t => {
        const who = memberById[t.assignee]
        toast(`ถึงเวลาเตือน: ${t.title}${who ? ' · ' + who.name : ''} — ครบกำหนด ${relTime(dueMs(t), now)}`, { kind: 'warn', action: 'เปิด', onAction: () => setEditing(t), ms: 12000 })
      })
    }
    due.slice(0, 3).forEach(t => notify(`เตือนงาน: ${t.title} (ครบกำหนด ${fmtDate(dueMs(t))})`))
  }, [tasks, now, loaded, memberById, toast])

  const alerts = useMemo(() => {
    const open = tasks.filter(t => t.status !== 'done' && t.due)
    const byDue = (a, b) => dueMs(a) - dueMs(b)
    return {
      overdue: open.filter(t => dueState(t, now) === 'overdue').sort(byDue),
      soon: open.filter(t => dueState(t, now) === 'soon').sort(byDue),
      reminders: open.filter(t => dueState(t, now) === 'later' && remindMs(t) != null && remindMs(t) <= now).sort(byDue),
      week: open.filter(t => dueState(t, now) === 'later' && dueMs(t) - now < 7 * 864e5).sort(byDue),
    }
  }, [tasks, now])
  const alertCount = alerts.overdue.length + alerts.soon.length + alerts.reminders.length
  useEffect(() => { if (loaded) setBadge(alertCount) }, [alertCount, loaded])

  // ---------- stats ----------
  const total = tasks.length
  const done = tasks.filter(t => t.status === 'done').length
  const openCount = total - done
  const pct = total ? Math.round((done / total) * 100) : 0

  const doExport = async () => {
    const r = await exportExcel({ tasks, members, things })
    if (r === 'saved') toast('ส่งออกไฟล์ Excel แล้ว')
    else if (r === 'failed') toast('ส่งออกไม่สำเร็จ ลองเปิดแอปในเบราว์เซอร์บนคอมพิวเตอร์', { kind: 'bad' })
  }
  const doExportIcs = async () => {
    const r = await saveFile('taskpulse.ics', buildIcs(tasks, memberById), 'text/calendar')
    if (r === 'saved') toast('ส่งออกปฏิทินแล้ว นำเข้าใน Google Calendar หรือ Outlook ได้')
    else if (r === 'failed') toast('ส่งออกไม่สำเร็จ', { kind: 'bad' })
  }
  const [sampleBusy, setSampleBusy] = useState(false)
  const hasDemo = tasks.some(isDemo) || members.some(isDemo) || things.some(isDemo)
  const loadSample = async () => {
    setSampleBusy(true)
    const d = buildSample()
    try {
      for (const m of d.members) await store.save('members', m)
      for (const t of d.tasks) await store.save('tasks', { ...t, updatedAt: Date.now() })
      for (const t of d.things) await store.save('things', t)
      toast(`เพิ่มข้อมูลตัวอย่างแล้ว: ${d.tasks.length} งาน, ${d.members.length} คน, ${d.things.length} Things to do`)
    } catch { toast('เพิ่มข้อมูลตัวอย่างไม่สำเร็จ', { kind: 'bad' }) }
    setSampleBusy(false)
  }
  const clearSample = async () => {
    setSampleBusy(true)
    try {
      for (const t of tasks.filter(isDemo)) await store.remove('tasks', t.id)
      for (const t of things.filter(isDemo)) await store.remove('things', t.id)
      for (const m of members.filter(isDemo)) await store.remove('members', m.id)
      toast('ลบข้อมูลตัวอย่างแล้ว ข้อมูลจริงของคุณยังอยู่ครบ')
    } catch { toast('ลบไม่สำเร็จ', { kind: 'bad' }) }
    setSampleBusy(false)
  }
  const ctx = { hasDemo, loadSample, clearSample, sampleBusy, doExportIcs, doExport, things, tasks, members, memberById, now, saveTask, deleteTask, setStatus, setEditing, save, remove, toast }

  return (
    <div className="app">
      <header className="top">
        <div className="wrap">
          <div className="titlebar">
            <div>
              <h1 className="brand"><Logo />TaskPulse</h1>
              <p className="sub">
                {store ? (store.mode === 'shared' ? 'ข้อมูลแชร์กับทุกคนที่เปิดหน้านี้ อัปเดตแบบสด' : store.mode === 'server' ? 'เชื่อมต่อเซิร์ฟเวอร์ของทีม ข้อมูลอัปเดตแบบสด' : 'บันทึกไว้ในเบราว์เซอร์นี้') : 'กำลังเชื่อมต่อ…'}
              </p>
            </div>
            <div className="actions">
              {(offer || pwa) && <button className="ghost light" onClick={install}>{offer === 'open' ? 'เปิดแอป' : 'ติดตั้งเป็นแอป'}</button>}
              <button className="ghost light" onClick={doExport} disabled={!loaded}>Export Excel</button>
              <claude-share></claude-share>
              <button className="bell" onClick={() => go('alerts')} aria-label={`แจ้งเตือน ${alertCount} รายการ`}>
                <BellIcon />{alertCount > 0 && <span className="badge">{alertCount}</span>}
              </button>
              <button className="primary" onClick={() => setEditing({})} disabled={!loaded}>+ งานใหม่</button>
            </div>
          </div>
          <div className="stats">
            <Stat n={openCount} l="งานค้าง" />
            <Stat n={alerts.overdue.length} l="เลยกำหนด" hot={alerts.overdue.length > 0} />
            <Stat n={alerts.soon.length} l="ครบใน 24 ชม." />
            <div className="stat grow">
              <div className="pbar"><i style={{ width: pct + '%' }} /></div>
              <span className="l">เสร็จแล้ว {done}/{total} ({pct}%)</span>
            </div>
          </div>
          <nav className="tabs scroll" role="tablist">
            {VIEWS.map(v => (
              <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? 'on' : ''} onClick={() => go(v.id)}>
                {v.label}{v.id === 'alerts' && alertCount > 0 ? ` (${alertCount})` : ''}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="wrap">
        {error && <p className="err">{error}</p>}
        {!loaded ? <p className="muted pad">กำลังโหลดข้อมูล…</p> : (
          <>
            {view === 'todo' && <TodoView {...ctx} />}
            {view === 'dash' && <DashboardView {...ctx} />}
            {view === 'things' && <ThingsView {...ctx} />}
            {view === 'cal' && <CalendarView {...ctx} />}
            {view === 'board' && <BoardView {...ctx} />}
            {view === 'people' && <PeopleView {...ctx} />}
            {view === 'alerts' && <AlertsView {...ctx} alerts={alerts} />}
          </>
        )}
      </main>

      {editing && (
        <TaskEditor
          task={editing}
          members={members}
          onClose={() => setEditing(null)}
          onSave={t => { saveTask(t); setEditing(null); toast(editing.id ? 'บันทึกแล้ว' : 'เพิ่มงานแล้ว') }}
          onDelete={t => { deleteTask(t); setEditing(null) }}
          goPeople={() => { setEditing(null); go('people') }}
        />
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={'toast ' + (t.kind || '')}>
            <span>{t.text}</span>
            {t.action && <button onClick={() => { t.onAction(); setToasts(x => x.filter(y => y.id !== t.id)) }}>{t.action}</button>}
            <button className="x" aria-label="ปิด" onClick={() => setToasts(x => x.filter(y => y.id !== t.id))}>×</button>
          </div>
        ))}
      </div>
    </div>
  )
}

function Stat({ n, l, hot }) {
  return <div className={'stat' + (hot ? ' hot' : '')}><b>{n}</b><span className="l">{l}</span></div>
}

function Logo() {
  return (
    <svg className="logo" viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#f5d82a" />
      <path d="M10 34h11l5-12 8 22 6-14 4 4h10" fill="none" stroke="#11263a" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function BellIcon() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
}

function TrashIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></svg>
}

function Avatar({ m, size = 28 }) {
  if (!m) return <span className="av none" style={{ width: size, height: size }} title="ยังไม่มอบหมาย">?</span>
  return <span className="av" style={{ width: size, height: size, background: MEMBER_COLORS[m.color % MEMBER_COLORS.length] }} title={m.name}>{initials(m.name)}</span>
}

function DueTag({ t, now }) {
  const ms = dueMs(t)
  if (ms == null) return null
  const st = t.status === 'done' ? 'none' : dueState(t, now)
  return (
    <span className={'due ' + st} title={fmtDate(ms)}>
      {fmtDate(ms)}{st !== 'none' && <> · {relTime(ms, now)}</>}
    </span>
  )
}

// ---------------- To-do list ----------------
function TodoView({ hasDemo, loadSample, clearSample, sampleBusy, tasks, members, memberById, now, saveTask, setStatus, setEditing, deleteTask }) {
  const [q, setQ] = useState('')
  const [who, setWho] = useState('all')
  const [st, setSt] = useState('open')
  const [sort, setSort] = useState('due')
  const [quick, setQuick] = useState('')

  const list = useMemo(() => {
    const prio = { high: 0, medium: 1, low: 2 }
    return tasks
      .filter(t => (st === 'all' ? true : st === 'open' ? t.status !== 'done' : t.status === st))
      .filter(t => (who === 'all' ? true : who === 'none' ? !memberById[t.assignee] : t.assignee === who))
      .filter(t => !q || (t.title + ' ' + (t.desc || '')).toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => {
        if (sort === 'prio') return (prio[a.priority] ?? 1) - (prio[b.priority] ?? 1) || (dueMs(a) ?? 9e15) - (dueMs(b) ?? 9e15)
        if (sort === 'new') return (b.createdAt || 0) - (a.createdAt || 0)
        return (dueMs(a) ?? 9e15) - (dueMs(b) ?? 9e15)
      })
  }, [tasks, q, who, st, sort, memberById])

  const addQuick = e => {
    e.preventDefault()
    const title = quick.trim()
    if (!title) return
    saveTask({ id: uid(), title, desc: '', assignee: who !== 'all' && who !== 'none' ? who : '', priority: 'medium', status: 'todo', due: '', remind: 'none', checklist: [], createdAt: Date.now() })
    setQuick('')
  }

  return (
    <section>
      <form className="quick" onSubmit={addQuick}>
        <input id="quick-add" value={quick} onChange={e => setQuick(e.target.value)} placeholder="พิมพ์งานใหม่แล้วกด Enter…" aria-label="เพิ่มงานด่วน" />
        <button className="primary" type="submit">เพิ่ม</button>
      </form>
      <div className="filters">
        <input id="search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นหางาน" aria-label="ค้นหางาน" />
        <select id="f-status" value={st} onChange={e => setSt(e.target.value)} aria-label="สถานะ">
          <option value="open">ยังไม่เสร็จ</option>
          <option value="all">ทุกสถานะ</option>
          {STATUS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <select id="f-who" value={who} onChange={e => setWho(e.target.value)} aria-label="ผู้รับผิดชอบ">
          <option value="all">ทุกคน</option>
          {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          <option value="none">ยังไม่มอบหมาย</option>
        </select>
        <select id="f-sort" value={sort} onChange={e => setSort(e.target.value)} aria-label="เรียงตาม">
          <option value="due">เรียงตามกำหนดส่ง</option>
          <option value="prio">เรียงตามความด่วน</option>
          <option value="new">เพิ่มล่าสุด</option>
        </select>
      </div>

      {list.length === 0 ? (
        <div className="empty">{tasks.length ? 'ไม่มีงานที่ตรงกับตัวกรอง' : 'ยังไม่มีงาน เริ่มจากพิมพ์งานแรกด้านบน'}</div>
      ) : (
        <ul className="tasks">
          {list.map(t => <TaskRow key={t.id} t={t} m={memberById[t.assignee]} now={now} setStatus={setStatus} setEditing={setEditing} deleteTask={deleteTask} />)}
        </ul>
      )}
      <div className="samplebar">
        <span className="muted small">{hasDemo ? 'มีข้อมูลตัวอย่างอยู่ (ทีมสมมติ 5 คน) ลบออกได้โดยไม่กระทบงานจริง' : 'อยากลองดูแอปเต็มรูปแบบ? เพิ่มงาน ทีม และ Things to do ตัวอย่างได้ งานจริงของคุณจะไม่ถูกแตะ'}</span>
        <span className="dact">
          <button className="ghost sm" onClick={loadSample} disabled={sampleBusy}>{sampleBusy ? 'กำลังทำ…' : hasDemo ? 'โหลดตัวอย่างใหม่' : 'เพิ่มข้อมูลตัวอย่าง'}</button>
          {hasDemo && <button className="ghost sm" onClick={clearSample} disabled={sampleBusy}>ลบข้อมูลตัวอย่าง</button>}
        </span>
      </div>
    </section>
  )
}

function TaskRow({ t, m, now, setStatus, setEditing, deleteTask }) {
  const cl = t.checklist || []
  const cdone = cl.filter(c => c.done).length
  return (
    <li className={'task p-' + t.priority + (t.status === 'done' ? ' isdone' : '')}>
      <label className="check" title="ทำเครื่องหมายว่าเสร็จ">
        <input type="checkbox" checked={t.status === 'done'} onChange={e => setStatus(t, e.target.checked ? 'done' : 'todo')} aria-label={'เสร็จ: ' + t.title} />
        <span />
      </label>
      <button className="tbody" onClick={() => setEditing(t)}>
        <span className="ttl">{t.title}</span>
        <span className="meta">
          <span className={'prio ' + t.priority}>{label(PRIORITY, t.priority)}</span>
          {t.status === 'doing' && <span className="chip">กำลังทำ</span>}
          <DueTag t={t} now={now} />
          {t.remind && t.remind !== 'none' && t.due && <span className="chip" title="การเตือน">เตือน{label(REMIND, t.remind).replace('ตอน', ' ตอน')}</span>}
          {cl.length > 0 && <span className="chip">ย่อย {cdone}/{cl.length}</span>}
        </span>
      </button>
      <span className="who"><Avatar m={m} /><span className="wn">{m ? m.name : 'ยังไม่มอบหมาย'}</span></span>
      <button className="icon" onClick={() => deleteTask(t)} aria-label={'ลบ ' + t.title} title="ลบ"><TrashIcon /></button>
    </li>
  )
}

// ---------------- Things to do ----------------
// รายการสิ่งที่ต้องทำแบบเบา ๆ (ส่วนตัว/ประจำวัน) แยกจากงานโปรเจกต์ แปลงเป็นงานโปรเจกต์ได้
const BUCKETS = [
  { id: 'today', label: 'วันนี้' },
  { id: 'tomorrow', label: 'พรุ่งนี้' },
  { id: 'week', label: 'สัปดาห์นี้' },
  { id: 'someday', label: 'สักวัน' },
]
function ThingsView({ things, save, remove, saveTask, toast }) {
  const [text, setText] = useState('')
  const [bucket, setBucket] = useState('today')
  const [hideDone, setHideDone] = useState(false)
  const add = e => {
    e.preventDefault()
    if (!text.trim()) return
    save('things', { id: uid(), text: text.trim(), bucket, done: false, createdAt: Date.now() })
    setText('')
  }
  const toggle = t => save('things', { ...t, done: !t.done, doneAt: !t.done ? Date.now() : null })
  const del = t => { remove('things', t.id); toast(`ลบ “${t.text}” แล้ว`, { action: 'เลิกทำ', onAction: () => save('things', t) }) }
  const move = (t, b) => save('things', { ...t, bucket: b })
  const promote = t => {
    const d = new Date()
    if (t.bucket === 'tomorrow') d.setDate(d.getDate() + 1)
    if (t.bucket === 'week') d.setDate(d.getDate() + 7)
    d.setHours(17, 0, 0, 0)
    const task = { id: uid(), title: t.text, desc: '', assignee: '', priority: 'medium', status: 'todo', due: t.bucket === 'someday' ? '' : toLocalInput(d), remind: t.bucket === 'someday' ? 'none' : '60', checklist: [], createdAt: Date.now() }
    saveTask(task)
    remove('things', t.id)
    toast(`ย้าย “${t.text}” ไปเป็นงานโปรเจกต์แล้ว`, { action: 'เลิกทำ', onAction: () => { save('things', t); remove('tasks', task.id) } })
  }
  const doneList = things.filter(t => t.done)
  const clearDone = () => {
    doneList.forEach(t => remove('things', t.id))
    toast(`ล้าง ${doneList.length} รายการที่ทำเสร็จแล้ว`, { action: 'เลิกทำ', onAction: () => doneList.forEach(t => save('things', t)) })
  }
  const total = things.length
  return (
    <section>
      <form className="quick" onSubmit={add}>
        <input id="thing-text" value={text} onChange={e => setText(e.target.value)} placeholder="สิ่งที่ต้องทำ เช่น โทรหาลูกค้า, ส่งใบเสนอราคา…" aria-label="สิ่งที่ต้องทำ" />
        <select id="thing-bucket" value={bucket} onChange={e => setBucket(e.target.value)} aria-label="ทำเมื่อไร" className="bsel">
          {BUCKETS.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
        </select>
        <button className="primary" type="submit">เพิ่ม</button>
      </form>
      <div className="thbar">
        <span className="muted small">ทำแล้ว {doneList.length}/{total}</span>
        <span className="sp" />
        <label className="tgl"><input type="checkbox" checked={hideDone} onChange={e => setHideDone(e.target.checked)} /> ซ่อนที่ทำแล้ว</label>
        {doneList.length > 0 && <button className="ghost sm" onClick={clearDone}>ล้างที่ทำเสร็จ</button>}
      </div>
      {total === 0 && <div className="empty">ยังไม่มีสิ่งที่ต้องทำ จดเรื่องเล็ก ๆ ประจำวันไว้ที่นี่ ส่วนงานใหญ่ที่ต้องมอบหมายให้เพิ่มในรายการงาน</div>}
      <div className="things">
        {BUCKETS.map(b => {
          const list = things.filter(t => (t.bucket || 'today') === b.id && !(hideDone && t.done)).sort((a, c) => (a.done - c.done) || (a.createdAt || 0) - (c.createdAt || 0))
          if (!list.length && total) return (
            <div key={b.id} className="tgroup"><h2>{b.label} <span className="n">0</span></h2><p className="muted small">ว่าง</p></div>
          )
          if (!list.length) return null
          return (
            <div key={b.id} className="tgroup">
              <h2>{b.label} <span className="n">{list.filter(t => !t.done).length}</span></h2>
              <ul className="tlist">
                {list.map(t => (
                  <li key={t.id} className={t.done ? 'isdone' : ''}>
                    <label className="check">
                      <input type="checkbox" checked={!!t.done} onChange={() => toggle(t)} aria-label={'ทำแล้ว: ' + t.text} />
                      <span />
                    </label>
                    <span className="ttxt">{t.text}</span>
                    <select className="mini-sel" value={t.bucket || 'today'} onChange={e => move(t, e.target.value)} aria-label={'ย้าย ' + t.text}>
                      {BUCKETS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
                    </select>
                    {!t.done && <button className="ghost sm" onClick={() => promote(t)} title="แปลงเป็นงานโปรเจกต์ เพื่อมอบหมายและตั้งการเตือน">เป็นงาน</button>}
                    <button className="icon" onClick={() => del(t)} aria-label={'ลบ ' + t.text}><TrashIcon /></button>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

// ---------------- Board ----------------
function BoardView({ tasks, memberById, now, setStatus, setEditing }) {
  const [over, setOver] = useState(null)
  const byId = Object.fromEntries(tasks.map(t => [t.id, t]))
  return (
    <section className="board">
      {STATUS.map((s, si) => {
        const col = tasks.filter(t => t.status === s.id).sort((a, b) => (dueMs(a) ?? 9e15) - (dueMs(b) ?? 9e15))
        return (
          <div key={s.id} className={'col' + (over === s.id ? ' over' : '')}
            onDragOver={e => { e.preventDefault(); setOver(s.id) }}
            onDragLeave={() => setOver(null)}
            onDrop={e => { e.preventDefault(); setOver(null); const t = byId[e.dataTransfer.getData('text/plain')]; if (t && t.status !== s.id) setStatus(t, s.id) }}>
            <h2>{s.label} <span className="n">{col.length}</span></h2>
            {col.map(t => {
              const m = memberById[t.assignee]
              return (
                <article key={t.id} className={'card p-' + t.priority} draggable onDragStart={e => e.dataTransfer.setData('text/plain', t.id)}>
                  <button className="cbody" onClick={() => setEditing(t)}>
                    <span className="ttl">{t.title}</span>
                    <span className="meta"><span className={'prio ' + t.priority}>{label(PRIORITY, t.priority)}</span><DueTag t={t} now={now} /></span>
                  </button>
                  <div className="cfoot">
                    <span className="who"><Avatar m={m} size={24} /><span className="wn">{m ? m.name : 'ยังไม่มอบหมาย'}</span></span>
                    <span className="mv">
                      {si > 0 && <button className="icon" onClick={() => setStatus(t, STATUS[si - 1].id)} aria-label={'ย้ายไป ' + STATUS[si - 1].label}>←</button>}
                      {si < STATUS.length - 1 && <button className="icon" onClick={() => setStatus(t, STATUS[si + 1].id)} aria-label={'ย้ายไป ' + STATUS[si + 1].label}>→</button>}
                    </span>
                  </div>
                </article>
              )
            })}
            {col.length === 0 && <p className="muted small">ลากงานมาวางที่นี่</p>}
          </div>
        )
      })}
    </section>
  )
}

// ---------------- People / Assignment ----------------
function PeopleView({ tasks, members, now, save, remove, saveTask, setEditing, toast }) {
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [email, setEmail] = useState('')
  const [editM, setEditM] = useState(null)
  const add = e => {
    e.preventDefault()
    if (!name.trim()) return
    if (email.trim() && !EMAIL_RE.test(email.trim())) { toast('รูปแบบอีเมลไม่ถูกต้อง', { kind: 'bad' }); return }
    save('members', { id: uid(), name: name.trim(), role: role.trim(), email: email.trim(), emailAlerts: true, color: members.length % MEMBER_COLORS.length })
    setName(''); setRole(''); setEmail('')
  }
  const delMember = m => {
    const theirs = tasks.filter(t => t.assignee === m.id)
    theirs.forEach(t => saveTask({ ...t, assignee: '' }))
    remove('members', m.id)
    toast(`ลบ ${m.name} แล้ว${theirs.length ? ` งาน ${theirs.length} รายการกลับเป็น “ยังไม่มอบหมาย”` : ''}`, {
      action: 'เลิกทำ', onAction: () => { save('members', m); theirs.forEach(t => saveTask(t)) },
    })
  }
  const unassigned = tasks.filter(t => t.status !== 'done' && !members.some(m => m.id === t.assignee))
  const maxOpen = Math.max(1, ...members.map(m => tasks.filter(t => t.assignee === m.id && t.status !== 'done').length))

  return (
    <section>
      <form className="addm" onSubmit={add}>
        <input id="m-name" value={name} onChange={e => setName(e.target.value)} placeholder="ชื่อสมาชิก" aria-label="ชื่อสมาชิก" />
        <input id="m-role" value={role} onChange={e => setRole(e.target.value)} placeholder="ตำแหน่ง / หน้าที่" aria-label="ตำแหน่ง" />
        <input id="m-email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="อีเมล (สำหรับแจ้งเตือน)" aria-label="อีเมล" />
        <button className="primary" type="submit">เพิ่มสมาชิก</button>
      </form>

      {members.length === 0 && <div className="empty">ยังไม่มีสมาชิก เพิ่มคนในทีมเพื่อมอบหมายงาน</div>}

      <div className="people">
        {members.map(m => {
          const mine = tasks.filter(t => t.assignee === m.id)
          const open = mine.filter(t => t.status !== 'done').sort((a, b) => (dueMs(a) ?? 9e15) - (dueMs(b) ?? 9e15))
          const late = open.filter(t => dueState(t, now) === 'overdue').length
          const fin = mine.length - open.length
          return (
            <article key={m.id} className="person">
              <header>
                <Avatar m={m} size={40} />
                <div className="pn"><b>{m.name}</b><span className="muted small">{m.role || 'สมาชิกทีม'}</span>{m.email ? <span className="muted small em">{m.email}{m.emailAlerts === false ? ' · ปิดอีเมลแจ้งเตือน' : ' · รายงาน ' + reportLabel(m)}</span> : <span className="muted small em">ยังไม่มีอีเมล</span>}</div>
                <button className="icon edit" onClick={() => setEditM(m)} aria-label={'แก้ไข ' + m.name} title="แก้ไขข้อมูล"><EditIcon /></button>
                <button className="icon" onClick={() => delMember(m)} aria-label={'ลบ ' + m.name} title="ลบสมาชิก"><TrashIcon /></button>
              </header>
              <div className="load">
                <div className="lbar"><i style={{ width: (open.length / maxOpen) * 100 + '%' }} /></div>
                <span className="small">ค้าง <b>{open.length}</b> · เสร็จ {fin}{late ? <> · <b className="late">เลยกำหนด {late}</b></> : null}</span>
              </div>
              <ul className="mini">
                {open.slice(0, 6).map(t => (
                  <li key={t.id}><button onClick={() => setEditing(t)}><span className="ttl">{t.title}</span><DueTag t={t} now={now} /></button></li>
                ))}
                {open.length > 6 && <li className="muted small">และอีก {open.length - 6} งาน</li>}
                {open.length === 0 && <li className="muted small">ไม่มีงานค้าง</li>}
              </ul>
              <button className="ghost" onClick={() => setEditing({ assignee: m.id })}>+ มอบหมายงานให้ {m.name}</button>
            </article>
          )
        })}
      </div>

      {editM && <MemberEditor m={editM} onClose={() => setEditM(null)} onSave={m => { save('members', m); setEditM(null); toast('บันทึกข้อมูล ' + m.name + ' แล้ว') }} toast={toast} />}

      {unassigned.length > 0 && (
        <div className="unas">
          <h2>งานที่ยังไม่มีผู้รับผิดชอบ ({unassigned.length})</h2>
          <ul className="mini">
            {unassigned.map(t => (
              <li key={t.id} className="assignrow">
                <button onClick={() => setEditing(t)}><span className="ttl">{t.title}</span><DueTag t={t} now={now} /></button>
                <select aria-label={'มอบหมาย ' + t.title} value="" onChange={e => e.target.value && saveTask({ ...t, assignee: e.target.value })}>
                  <option value="">มอบหมายให้…</option>
                  {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

const reportLabel = m => {
  const r = m.reports || { daily: true, weekly: true, monthly: false }
  const l = [r.daily && 'รายวัน', r.weekly && 'รายสัปดาห์', r.monthly && 'รายเดือน'].filter(Boolean)
  return l.length ? l.join('/') : 'ไม่รับ'
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function EditIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
}

function MemberEditor({ m, onClose, onSave, toast }) {
  const [f, setF] = useState({ emailAlerts: true, email: '', role: '', ...m })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  useEffect(() => {
    const onKey = e => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const submit = e => {
    e.preventDefault()
    if (!f.name.trim()) return
    if (f.email.trim() && !EMAIL_RE.test(f.email.trim())) { toast('รูปแบบอีเมลไม่ถูกต้อง', { kind: 'bad' }); return }
    onSave({ ...f, name: f.name.trim(), role: f.role.trim(), email: f.email.trim() })
  }
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="mdlg-title" onSubmit={submit}>
        <h2 id="mdlg-title">แก้ไขสมาชิก</h2>
        <label className="fld">ชื่อ<input id="me-name" value={f.name} onChange={e => set('name', e.target.value)} required autoFocus /></label>
        <label className="fld">ตำแหน่ง / หน้าที่<input id="me-role" value={f.role} onChange={e => set('role', e.target.value)} /></label>
        <label className="fld">อีเมล<input id="me-email" type="email" value={f.email} onChange={e => set('email', e.target.value)} placeholder="name@company.com" /></label>
        <label className="tgl big"><input type="checkbox" checked={f.emailAlerts !== false} onChange={e => set('emailAlerts', e.target.checked)} /> ส่งอีเมลแจ้งเตือนงานของคนนี้</label>
        <fieldset className="fld" disabled={f.emailAlerts === false}>
          <legend>รายงานสรุปทางอีเมล</legend>
          <div className="rep">
            {[['daily', 'รายวัน'], ['weekly', 'รายสัปดาห์'], ['monthly', 'รายเดือน']].map(([k, l]) => {
              const reports = f.reports || { daily: true, weekly: true, monthly: false }
              return <label key={k} className="tgl big"><input type="checkbox" checked={!!reports[k]} onChange={e => set('reports', { ...reports, [k]: e.target.checked })} /> {l}</label>
            })}
          </div>
        </fieldset>
        <fieldset className="fld">
          <legend>สีประจำตัว</legend>
          <div className="swatches">
            {MEMBER_COLORS.map((c, i) => (
              <label key={c} className={'swatch' + (f.color % MEMBER_COLORS.length === i ? ' on' : '')} style={{ background: c }}>
                <input type="radio" name="mcolor" checked={f.color % MEMBER_COLORS.length === i} onChange={() => set('color', i)} aria-label={'สี ' + (i + 1)} />
              </label>
            ))}
          </div>
        </fieldset>
        <div className="dfoot"><span className="sp" /><button type="button" className="ghost" onClick={onClose}>ยกเลิก</button><button type="submit" className="primary">บันทึก</button></div>
      </form>
    </div>
  )
}

// ---------------- Alerts ----------------
function AlertsView({ alerts, memberById, now, setEditing, setStatus, toast }) {
  const [perm, setPerm] = useState('unavailable')
  useEffect(() => { notifyState().then(setPerm) }, [])
  const ask = async () => {
    const r = await requestNotify()
    setPerm(r)
    toast(r === 'granted' ? 'เปิดการแจ้งเตือนของระบบแล้ว' : 'ยังไม่ได้รับอนุญาต ระบบจะเตือนในหน้าแอปแทน')
  }
  const Group = ({ title, list, kind, emptyText }) => (
    <div className={'agroup ' + kind}>
      <h2>{title} <span className="n">{list.length}</span></h2>
      {list.length === 0 ? <p className="muted small">{emptyText}</p> : (
        <ul className="alist">
          {list.map(t => {
            const m = memberById[t.assignee]
            return (
              <li key={t.id}>
                <Avatar m={m} />
                <button className="abody" onClick={() => setEditing(t)}>
                  <span className="ttl">{t.title}</span>
                  <span className="small muted">{m ? m.name : 'ยังไม่มอบหมาย'} · ครบกำหนด {fmtDate(dueMs(t))} ({relTime(dueMs(t), now)})</span>
                </button>
                <button className="ghost sm" onClick={() => setStatus(t, 'done')}>เสร็จแล้ว</button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
  return (
    <section>
      <div className="notif">
        <p>
          ระบบตรวจกำหนดส่งทุก 20 วินาทีขณะเปิดหน้านี้ และเด้งเตือนเมื่อถึงเวลาที่ตั้งไว้ในแต่ละงาน
          {perm === 'granted' ? ' การแจ้งเตือนของระบบเปิดอยู่' : ''}
        </p>
        {(perm === 'prompt' || perm === 'denied') && <button className="ghost" onClick={ask}>เปิดการแจ้งเตือนของระบบ</button>}
      </div>
      <Group title="เลยกำหนดแล้ว" list={alerts.overdue} kind="bad" emptyText="ไม่มีงานเลยกำหนด" />
      <Group title="ครบกำหนดภายใน 24 ชั่วโมง" list={alerts.soon} kind="warn" emptyText="ไม่มีงานใกล้ครบกำหนด" />
      <Group title="ถึงเวลาเตือนล่วงหน้า" list={alerts.reminders} kind="info" emptyText="ยังไม่มีการเตือนล่วงหน้าที่ถึงเวลา" />
      <Group title="กำหนดส่งใน 7 วันข้างหน้า" list={alerts.week.filter(t => !alerts.reminders.includes(t))} kind="calm" emptyText="ไม่มีงานในสัปดาห์นี้" />
    </section>
  )
}

// ---------------- Task editor (dialog) ----------------
function TaskEditor({ task, members, onClose, onSave, onDelete, goPeople }) {
  const isNew = !task.id
  const [t, setT] = useState(() => ({
    title: '', desc: '', assignee: '', priority: 'medium', status: 'todo', due: '', remind: '60', checklist: [],
    ...task,
  }))
  const [item, setItem] = useState('')
  const set = (k, v) => setT(x => ({ ...x, [k]: v }))
  const first = useRef(null)
  useEffect(() => {
    first.current && first.current.focus()
    const onKey = e => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = e => {
    e.preventDefault()
    if (!t.title.trim()) return
    onSave({ ...t, title: t.title.trim(), id: t.id || uid(), createdAt: t.createdAt || Date.now(), doneAt: t.status === 'done' ? t.doneAt || Date.now() : null })
  }
  const addItem = () => {
    if (!item.trim()) return
    set('checklist', [...(t.checklist || []), { id: uid(), text: item.trim(), done: false }]); setItem('')
  }
  const quickDue = days => {
    const d = new Date(); d.setDate(d.getDate() + days); d.setHours(17, 0, 0, 0); set('due', toLocalInput(d))
  }

  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title" onSubmit={submit}>
        <h2 id="dlg-title">{isNew ? 'งานใหม่' : 'แก้ไขงาน'}</h2>
        <label className="fld">ชื่องาน
          <input id="t-title" ref={first} value={t.title} onChange={e => set('title', e.target.value)} required placeholder="เช่น ส่งรายงานประจำเดือน" />
        </label>
        <label className="fld">รายละเอียด
          <textarea id="t-desc" rows="3" value={t.desc} onChange={e => set('desc', e.target.value)} />
        </label>
        <div className="grid2">
          <label className="fld">มอบหมายให้
            <select id="t-assignee" value={t.assignee} onChange={e => e.target.value === '__add' ? goPeople() : set('assignee', e.target.value)}>
              <option value="">— ยังไม่มอบหมาย —</option>
              {members.map(m => <option key={m.id} value={m.id}>{m.name}{m.role ? ` (${m.role})` : ''}</option>)}
              <option value="__add">+ เพิ่มสมาชิกใหม่…</option>
            </select>
          </label>
          <label className="fld">สถานะ
            <select id="t-status" value={t.status} onChange={e => set('status', e.target.value)}>
              {STATUS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="fld seg">
          <legend>ความด่วน</legend>
          {PRIORITY.map(p => (
            <label key={p.id} className={'segb ' + p.id + (t.priority === p.id ? ' on' : '')}>
              <input type="radio" name="prio" value={p.id} checked={t.priority === p.id} onChange={() => set('priority', p.id)} />{p.label}
            </label>
          ))}
        </fieldset>
        <div className="grid2">
          <label className="fld">กำหนดส่ง
            <input id="t-due" type="datetime-local" value={t.due} onChange={e => set('due', e.target.value)} />
            <span className="qd">
              <button type="button" onClick={() => quickDue(0)}>วันนี้</button>
              <button type="button" onClick={() => quickDue(1)}>พรุ่งนี้</button>
              <button type="button" onClick={() => quickDue(7)}>อีก 1 สัปดาห์</button>
              {t.due && <button type="button" onClick={() => set('due', '')}>ล้าง</button>}
            </span>
          </label>
          <label className="fld">เตือนล่วงหน้า
            <select id="t-remind" value={t.remind} onChange={e => set('remind', e.target.value)} disabled={!t.due}>
              {REMIND.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
            {!t.due && <span className="small muted">ตั้งกำหนดส่งก่อนเพื่อเปิดการเตือน</span>}
          </label>
        </div>
        <div className="fld">
          <span>รายการย่อย</span>
          <ul className="cl">
            {(t.checklist || []).map(c => (
              <li key={c.id}>
                <label><input type="checkbox" checked={c.done} onChange={e => set('checklist', t.checklist.map(x => x.id === c.id ? { ...x, done: e.target.checked } : x))} /> <span className={c.done ? 'strike' : ''}>{c.text}</span></label>
                <button type="button" className="icon" aria-label={'ลบ ' + c.text} onClick={() => set('checklist', t.checklist.filter(x => x.id !== c.id))}>×</button>
              </li>
            ))}
          </ul>
          <div className="cladd">
            <input id="t-item" value={item} onChange={e => setItem(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addItem() } }} placeholder="เพิ่มรายการย่อย" aria-label="เพิ่มรายการย่อย" />
            <button type="button" className="ghost" onClick={addItem}>เพิ่ม</button>
          </div>
        </div>
        <div className="dfoot">
          {!isNew && <button type="button" className="danger" onClick={() => onDelete(task)}>ลบงาน</button>}
          <span className="sp" />
          <button type="button" className="ghost" onClick={onClose}>ยกเลิก</button>
          <button type="submit" className="primary">{isNew ? 'เพิ่มงาน' : 'บันทึก'}</button>
        </div>
      </form>
    </div>
  )
}
