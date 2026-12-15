import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const backend = 'http://127.0.0.1:3000'

export default defineConfig({
  plugins: [react()],
  server: {
    // The browser talks only to Vite, which passes these on to our backend.
    proxy: {
      '/api': backend,
      '/socket.io': { target: backend, ws: true },
    },
  },
})
