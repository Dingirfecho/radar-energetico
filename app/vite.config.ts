import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// base relativa: la app anda igual en un subdominio propio o en una subcarpeta
export default defineConfig({ base: './', plugins: [react()] })
