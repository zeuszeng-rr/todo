import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// singlefile: รวมทุกอย่างเป็น index.html ไฟล์เดียว (เปิดได้ทันที / เผยแพร่ง่าย)
export default defineConfig({ plugins: [react(), viteSingleFile()] })
