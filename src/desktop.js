// การรองรับ "แอป"
// 1) Claude desktop app: ติดตั้ง Artifact เป็นแอปบน Mac/Windows ได้ มีไอคอนของตัวเอง ตัวเลขบน Dock และแจ้งเตือนของระบบ
// 2) PWA (เมื่อนำซอร์สไปโฮสต์เอง): ติดตั้งลงหน้าจอโทรศัพท์หรือเดสก์ท็อปผ่านเบราว์เซอร์

let desktopPromise = null
export function getDesktop() {
  if (!desktopPromise) {
    desktopPromise = (async () => {
      for (let i = 0; i < 15 && !window.claude; i++) await new Promise(r => setTimeout(r, 100))
      if (!window.claude || typeof window.claude.use !== 'function') return null
      try { return await window.claude.use('desktop') } catch { return null }
    })()
  }
  return desktopPromise
}

// ไอคอนแอป: สี่เหลี่ยมกรมท่า เครื่องหมายถูกสีเหลือง
export function drawIcon(size = 256) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  const s = size / 256
  g.fillStyle = '#11263a'
  g.beginPath()
  g.roundRect(0, 0, size, size, 56 * s)
  g.fill()
  g.fillStyle = '#ffffff'
  ;[[64, 70], [64, 128], [64, 186]].forEach(([x, y]) => { g.beginPath(); g.roundRect(x * s, (y - 9) * s, 18 * s, 18 * s, 5 * s); g.fill() })
  g.fillRect(98 * s, 63 * s, 62 * s, 14 * s)
  g.fillRect(98 * s, 121 * s, 50 * s, 14 * s)
  g.fillRect(98 * s, 179 * s, 40 * s, 14 * s)
  g.strokeStyle = '#f5d82a'
  g.lineWidth = 22 * s
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(140 * s, 150 * s)
  g.lineTo(170 * s, 182 * s)
  g.lineTo(212 * s, 112 * s)
  g.stroke()
  return c.toDataURL('image/png')
}

// เรียกตอนโหลด: ถ้าอยู่ในหน้าต่างแอปที่ติดตั้งแล้ว ตั้งไอคอน
export async function initDesktop() {
  const d = await getDesktop()
  if (d && d.app) {
    try { await d.app.dock.setIcon(drawIcon()) } catch {}
  }
  return d
}

export async function setBadge(n) {
  const d = await getDesktop()
  if (d && d.app) { try { await d.app.dock.setBadge(n > 0 ? String(n) : '') } catch {} }
}

// แจ้งเตือนของระบบ: ใช้ของแอป Claude ถ้ามีสิทธิ์ ไม่งั้นใช้ Notification ของเบราว์เซอร์
export async function notify(text) {
  const d = await getDesktop()
  if (d && d.notification) {
    try {
      if ((await d.permissions.state('notifications')) === 'granted') { await d.notification.show({ body: text.slice(0, 300) }); return true }
    } catch {}
  }
  try {
    if ('Notification' in window && Notification.permission === 'granted') { new Notification(text); return true }
  } catch {}
  return false
}

// สถานะสิทธิ์แจ้งเตือน: 'granted' | 'prompt' | 'denied' | 'unavailable'
export async function notifyState() {
  const d = await getDesktop()
  if (d && d.permissions) {
    try { return await d.permissions.state('notifications') } catch {}
  }
  if ('Notification' in window) {
    const p = Notification.permission
    return p === 'default' ? 'prompt' : p
  }
  return 'unavailable'
}

export async function requestNotify() {
  const d = await getDesktop()
  if (d && d.permissions) {
    const st = await d.permissions.state('notifications').catch(() => 'unavailable')
    if (st === 'denied') { await d.permissions.manage().catch(() => {}); return d.permissions.state('notifications').catch(() => 'denied') }
    const r = await d.permissions.request(['notifications']).catch(() => null)
    return r ? r.notifications : 'unavailable'
  }
  try {
    const r = await Notification.requestPermission()
    return r === 'default' ? 'prompt' : r
  } catch { return 'unavailable' }
}

// ปุ่มติดตั้ง: 'install' | 'open' | null
export async function installOffer() {
  const d = await getDesktop()
  if (!d || d.app || !d.install) return null
  try {
    const st = await d.install.state()
    if (st === 'available') return 'install'
    if (st === 'installed' && d.install.open) return 'open'
  } catch {}
  return null
}

export async function doInstall(kind) {
  const d = await getDesktop()
  if (!d || !d.install) return 'unavailable'
  try { return kind === 'open' ? await d.install.open() : await d.install.request() } catch { return 'failed' }
}

// PWA: เบราว์เซอร์ทั่วไปส่ง beforeinstallprompt มาเมื่อติดตั้งได้
let pwaEvent = null
const pwaListeners = new Set()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); pwaEvent = e; pwaListeners.forEach(f => f(true)) })
  window.addEventListener('appinstalled', () => { pwaEvent = null; pwaListeners.forEach(f => f(false)) })
}
export const onPwaInstallable = f => { pwaListeners.add(f); f(!!pwaEvent); return () => pwaListeners.delete(f) }
export async function pwaInstall() {
  if (!pwaEvent) return
  pwaEvent.prompt()
  await pwaEvent.userChoice.catch(() => {})
  pwaEvent = null
  pwaListeners.forEach(f => f(false))
}
