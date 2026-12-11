import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Forward API calls to the ClassSync server (server/server.js).
    proxy: { '/api': 'http://localhost:5050' },
    // The web app imports shared engine code from ../engines (E2, E4 client modules).
    fs: { allow: ['..'] }
  }
})
