// Project Tracker server: REST API + SQLite + อีเมลแจ้งเตือน + เสิร์ฟหน้าแอป React
import express from 'express'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { openDb, COLLECTIONS } from './db.js'
import { createMailer, taskBlock, esc } from './mailer.js'
import { startScheduler } from './scheduler.js'
import { dueReports, teamReport, KINDS } from './reports.js'

const here = dirname(fileURLToPath(import.meta.url))
loadEnv(join(here, '.env'))
if (!process.env.TZ) process.env.TZ = 'Asia/Bangkok' // กำหนดส่งในแอปเป็นเวลาท้องถิ่น
const env = process.env

const db = openDb(env.DB_FILE || join(here, 'data', 'tracker.db'))
const mailer = createMailer(env)
const app = express()
app.use(express.json({ limit: '1mb' }))

// ป้องกันด้วยรหัสผ่าน (ถ้าตั้ง APP_PASSWORD) แบบ HTTP Basic
if (env.APP_PASSWORD) {
  app.use((req, res, next) => {
    const [, b64] = (req.headers.authorization || '').split(' ')
    const pass = b64 ? Buffer.from(b64, 'base64').toString().split(':').slice(1).join(':') : ''
    if (pass === env.APP_PASSWORD) return next()
    res.set('WWW-Authenticate', 'Basic realm="Project Tracker"').status(401).send('ต้องใส่รหัสผ่าน')
  })
}

// ---- real-time: Server-Sent Events ----
const clients = new Set()
const broadcast = col => { for (const res of clients) res.write(`data: ${JSON.stringify({ col })}\n\n`) }
app.get('/api/events', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  res.flushHeaders()
  res.write('retry: 3000\n\n')
  clients.add(res)
  const ping = setInterval(() => res.write(': ping\n\n'), 25000)
  req.on('close', () => { clearInterval(ping); clients.delete(res) })
})

app.get('/api/health', (req, res) => res.json({ ok: true, email: mailer.configured }))

const checkCol = (req, res, next) => (COLLECTIONS.includes(req.params.col) ? next() : res.status(404).json({ error: 'unknown collection' }))

app.get('/api/:col', checkCol, (req, res) => res.json(db.list(req.params.col)))

app.put('/api/:col/:id', checkCol, async (req, res) => {
  const { col, id } = req.params
  const item = { ...req.body, id }
  const before = db.get(col, id)
  db.put(col, item)
  res.json(item)
  broadcast(col)
  // แจ้งผู้รับผิดชอบเมื่อมีการมอบหมายงานใหม่
  if (col === 'tasks' && item.assignee && item.assignee !== before?.assignee && item.status !== 'done') {
    const members = db.list('members')
    const byId = Object.fromEntries(members.map(m => [m.id, m]))
    const m = byId[item.assignee]
    if (m?.email && m.emailAlerts !== false) {
      mailer.send(m.email, `คุณได้รับมอบหมายงาน: ${item.title}`,
        `<p>สวัสดีคุณ ${esc(m.name)} คุณได้รับมอบหมายงานใหม่</p>${taskBlock(item, m.name)}`).catch(e => console.error('[mail]', e.message))
    }
  }
})

app.delete('/api/:col/:id', checkCol, (req, res) => {
  db.del(req.params.col, req.params.id)
  res.json({ ok: true })
  broadcast(req.params.col)
})

// ส่งอีเมลทดสอบ: POST /api/test-email {"to":"you@example.com"}
app.post('/api/test-email', async (req, res) => {
  const to = req.body?.to || env.MANAGER_EMAIL
  if (!to) return res.status(400).json({ error: 'ระบุ to หรือ MANAGER_EMAIL' })
  try {
    const ok = await mailer.send(to, 'ทดสอบการส่งอีเมลจากระบบติดตามงาน', '<p>ถ้าคุณเห็นอีเมลนี้ แปลว่าตั้งค่า SMTP ถูกต้องแล้ว</p>')
    res.json({ ok, configured: mailer.configured })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// ส่งรายงานทั้งทีมทันที (ทดสอบ/ส่งซ้ำ): POST /api/send-report {"kind":"weekly","to":"you@example.com"}
app.post('/api/send-report', async (req, res) => {
  const kind = req.body?.kind || 'daily'
  const to = req.body?.to || env.MANAGER_EMAIL
  if (!KINDS.includes(kind) || !to) return res.status(400).json({ error: 'ระบุ kind (daily|weekly|monthly) และ to หรือ MANAGER_EMAIL' })
  const now = Date.now()
  const force = { ...env, WEEKLY_DAY: new Date(now).getDay(), MONTHLY_DAY: new Date(now).getDate() }
  const r = dueReports(now, force).find(x => x.kind === kind)
  const mail = teamReport(r, db.list('tasks'), db.list('members'), now)
  try { const ok = await mailer.send(to, mail.subject, mail.html); res.json({ ok, subject: mail.subject }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

// ---- หน้าแอป (ไฟล์จาก npm run build) ----
const dist = env.STATIC_DIR || join(here, '..', 'dist')
if (existsSync(dist)) {
  app.use(express.static(dist))
  app.get('*', (req, res) => res.sendFile(join(dist, 'index.html')))
}

const port = Number(env.PORT || 3000)
app.listen(port, () => {
  console.log(`Project Tracker: http://localhost:${port}  (TZ=${env.TZ}, email ${mailer.configured ? 'on' : 'off: ยังไม่ได้ตั้งค่า SMTP'})`)
  if (mailer.configured) mailer.verify().then(() => console.log('[mail] SMTP พร้อมใช้งาน')).catch(e => console.error('[mail] เชื่อมต่อ SMTP ไม่ได้:', e.message))
})
startScheduler({ db, mailer, env })

function loadEnv(file) {
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
}
