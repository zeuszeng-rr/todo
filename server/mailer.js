// การส่งอีเมลแจ้งเตือน (SMTP ผ่าน nodemailer)
import nodemailer from 'nodemailer'

const PRIORITY = { high: 'ด่วน', medium: 'ปกติ', low: 'ไม่รีบ' }
const STATUS = { todo: 'ต้องทำ', doing: 'กำลังทำ', done: 'เสร็จแล้ว' }

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
export const dueMs = t => (t.due ? new Date(t.due).getTime() : null)
export const fmt = ms => new Date(ms).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export function createMailer(env) {
  const configured = !!(env.SMTP_HOST && env.MAIL_FROM)
  const transport = configured
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: Number(env.SMTP_PORT || 587),
        secure: String(env.SMTP_SECURE || '') === 'true' || Number(env.SMTP_PORT) === 465,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      })
    : null
  const appUrl = env.APP_URL || ''

  async function send(to, subject, html) {
    if (!transport) { console.log(`[mail:off] ${to} · ${subject}`); return false }
    await transport.sendMail({ from: env.MAIL_FROM, to, subject, html: layout(subject, html, appUrl) })
    console.log(`[mail] ${to} · ${subject}`)
    return true
  }
  return { configured, send, verify: () => (transport ? transport.verify() : Promise.resolve(false)) }
}

function layout(title, body, appUrl) {
  return `<!DOCTYPE html><html><body style="margin:0;background:#f3f5f8;font-family:Arial,'Leelawadee UI',Tahoma,sans-serif;color:#11263a">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:16px;overflow:hidden">
    <tr><td style="background:#11263a;color:#fff;padding:20px 24px;font-size:20px;font-weight:bold">ติดตามงานโปรเจกต์<div style="height:4px;width:48px;background:#f5d82a;margin-top:10px;border-radius:2px"></div></td></tr>
    <tr><td style="padding:24px">
      <h2 style="margin:0 0 12px;font-size:20px">${esc(title)}</h2>
      ${body}
      ${appUrl ? `<p style="margin:24px 0 0"><a href="${esc(appUrl)}" style="background:#f5d82a;color:#11263a;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">เปิดแอป</a></p>` : ''}
    </td></tr>
  </table>
  <p style="color:#5a6878;font-size:12px">อีเมลนี้ส่งอัตโนมัติจากระบบติดตามงาน</p>
  </td></tr></table></body></html>`
}

export function taskBlock(t, assigneeName, now = Date.now()) {
  const d = dueMs(t)
  const late = d != null && d < now && t.status !== 'done'
  return `<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #d5dde6;border-left:5px solid ${t.priority === 'high' ? '#c8283e' : '#f5d82a'};border-radius:10px;margin:0 0 10px">
    <tr><td style="padding:12px 14px">
      <div style="font-weight:bold;font-size:16px">${esc(t.title)}</div>
      ${t.desc ? `<div style="color:#5a6878;margin-top:4px">${esc(t.desc)}</div>` : ''}
      <div style="font-size:13px;margin-top:8px;color:#5a6878">
        ผู้รับผิดชอบ: <b style="color:#11263a">${esc(assigneeName || 'ยังไม่มอบหมาย')}</b> ·
        สถานะ: ${esc(STATUS[t.status] || t.status)} · ความด่วน: ${esc(PRIORITY[t.priority] || '')}
        ${d != null ? ` · กำหนดส่ง: <b style="color:${late ? '#c8283e' : '#11263a'}">${esc(fmt(d))}${late ? ' (เลยกำหนด)' : ''}</b>` : ''}
      </div>
    </td></tr></table>`
}

export { esc }
