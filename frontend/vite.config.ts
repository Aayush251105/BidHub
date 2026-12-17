import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Nginx, which passes requests on to the three backends.
const backend = 'http://127.0.0.1:8080'

export default defineConfig({
  plugins: [react()],
  server: {
    // The browser talks only to Vite, which passes these on to Nginx.
    proxy: {
      '/api': backend,
      '/socket.io': { target: backend, ws: true },
    },
  },
})
