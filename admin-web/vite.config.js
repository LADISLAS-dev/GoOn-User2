import process from 'node:process'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
    if (env.VITE_PREVIEW_AUTH === 'true') throw new Error('Production builds cannot enable preview authentication.')
    const api = new URL(env.VITE_API_URL || '')
    if (api.protocol !== 'https:' || api.username || api.password || /^(localhost|127\.|192\.168\.|10\.)/.test(api.hostname)) {
      throw new Error('VITE_API_URL must be a public HTTPS backend URL.')
    }
    for (const key of ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID']) {
      if (!env[key]?.trim()) throw new Error(`Missing public Firebase configuration: ${key}`)
    }
  }
  return { plugins: [react()] }
})
