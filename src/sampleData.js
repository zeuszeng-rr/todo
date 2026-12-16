// ข้อมูลตัวอย่าง: ทุกรายการมี id ขึ้นต้นด้วย "demo-" จึงโหลดซ้ำได้ (ทับของเดิมที่เป็นตัวอย่าง) และลบออกได้โดยไม่แตะข้อมูลจริง
import { toLocalInput } from './utils.js'

export const isDemo = x => String(x.id || '').startsWith('demo-')

export function buildSample(now = Date.now()) {
  const at = (days, h = 17, m = 0) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d }
  const due = (days, h, m) => toLocalInput(at(days, h, m))
  const ms = (days, h = 10) => at(days, h).getTime()

  const members = [
    { id: 'demo-m1', name: 'สมชาย ใจดี', role: 'Project Manager', email: '', color: 0, emailAlerts: true },
    { id: 'demo-m2', name: 'มาลี สุขสันต์', role: 'UX/UI Designer', email: '', color: 1, emailAlerts: true },
    { id: 'demo-m3', name: 'ธนา วงศ์ทอง', role: 'Frontend Developer', email: '', color: 2, emailAlerts: true },
    { id: 'demo-m4', name: 'ปิยะ ศรีสุข', role: 'Backend Developer', email: '', color: 3, emailAlerts: true },
    { id: 'demo-m5', name: 'นภา แก้วใส', role: 'QA Tester', email: '', color: 4, emailAlerts: true },
  ]
  const cl = (...items) => items.map(([text, done], i) => ({ id: 'c' + i, text, done }))
  const T = (id, title, assignee, priority, status, dueDays, remind, created, extra = {}) => ({
    id: 'demo-' + id, title, desc: extra.desc || '', assignee: assignee ? 'demo-' + assignee : '', priority, status,
    due: dueDays == null ? '' : due(dueDays, extra.h ?? 17, extra.min ?? 0), remind: dueDays == null ? 'none' : remind,
    checklist: extra.checklist || [], createdAt: ms(created), doneAt: status === 'done' ? ms(extra.doneDays ?? dueDays - 1, 15) : null,
  })
  const tasks = [
    T('t1', 'Kickoff meeting กับลูกค้า', 'm1', 'high', 'done', -12, '60', -16, { doneDays: -12, desc: 'สรุปเป้าหมายและขอบเขตโปรเจกต์' }),
    T('t2', 'เก็บ Requirement และเขียน Scope of Work', 'm1', 'high', 'done', -8, '1440', -14, { doneDays: -9, checklist: cl(['สัมภาษณ์ผู้ใช้งาน', true], ['สรุปฟีเจอร์', true], ['ส่งให้ลูกค้าอนุมัติ', true]) }),
    T('t3', 'ออกแบบ Wireframe หน้าหลัก', 'm2', 'medium', 'done', -5, '60', -11, { doneDays: -6 }),
    T('t4', 'ออกแบบ UI Mockup ทุกหน้า', 'm2', 'high', 'doing', 2, '1440', -6, { checklist: cl(['หน้า Login', true], ['หน้า Dashboard', true], ['หน้ารายการงาน', false], ['หน้าตั้งค่า', false]) }),
    T('t5', 'ตั้งค่าฐานข้อมูลและ API', 'm4', 'high', 'doing', -1, '60', -7, { desc: 'ออกแบบตารางและ endpoint หลัก' }),
    T('t6', 'ทำระบบ Login / สิทธิ์ผู้ใช้', 'm4', 'high', 'todo', -2, '60', -6),
    T('t7', 'พัฒนาหน้ารายการงาน (Frontend)', 'm3', 'medium', 'doing', 3, '60', -5, { checklist: cl(['ตาราง/ตัวกรอง', true], ['ฟอร์มเพิ่มงาน', false], ['เชื่อม API', false]) }),
    T('t8', 'พัฒนาหน้า Dashboard', 'm3', 'medium', 'todo', 7, '1440', -3),
    T('t9', 'เขียน Test case ระบบหลัก', 'm5', 'medium', 'todo', 5, '1440', -2),
    T('t10', 'ทดสอบระบบรอบที่ 1 (UAT)', 'm5', 'high', 'todo', 12, '1440', -1),
    T('t11', 'ส่งรายงานความคืบหน้าประจำสัปดาห์', 'm1', 'medium', 'todo', 0, '60', 0, { h: 16 }),
    T('t12', 'ประชุมทีมประจำวัน', '', 'low', 'todo', 0, '15', 0, { h: 18, min: 30 }),
    T('t13', 'เตรียมคู่มือการใช้งาน', 'm2', 'low', 'todo', 18, 'none', -1),
    T('t14', 'ติดตั้งระบบบน Server จริง', 'm4', 'high', 'todo', 20, '4320', 0),
    T('t15', 'แก้บั๊กหน้า Login บนมือถือ', 'm3', 'high', 'done', -3, '60', -4, { doneDays: -3 }),
    T('t16', 'หาข้อมูลคู่แข่ง', '', 'low', 'todo', null, 'none', -2),
  ]
  const things = [
    { id: 'demo-h1', text: 'ตอบอีเมลลูกค้าเรื่องใบเสนอราคา', bucket: 'today', done: true, createdAt: ms(0, 9) },
    { id: 'demo-h2', text: 'จองห้องประชุมวันศุกร์', bucket: 'today', done: false, createdAt: ms(0, 9) },
    { id: 'demo-h3', text: 'โทรหาผู้รับเหมาเรื่อง Server', bucket: 'tomorrow', done: false, createdAt: ms(0, 9) },
    { id: 'demo-h4', text: 'อัปเดตแผนงานใน Calendar', bucket: 'week', done: false, createdAt: ms(-1) },
    { id: 'demo-h5', text: 'ศึกษาเครื่องมือทดสอบอัตโนมัติ', bucket: 'someday', done: false, createdAt: ms(-2) },
  ]
  return { members, tasks, things }
}
