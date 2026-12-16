import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './styles.css'

createRoot(document.getElementById('root')).render(<App />)

// PWA: ลงทะเบียน service worker เมื่อโฮสต์เองบน https (ไม่ทำงานใน Claude Artifact ซึ่งไม่จำเป็นต้องใช้)
if (import.meta.env.PROD && 'serviceWorker' in navigator && !window.claude && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}))
}
