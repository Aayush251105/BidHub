import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The Nginx gateway, which passes requests on to the backends. Vite checks its certificate
// with our Public Root CA, which the dev script hands to Node (NODE_EXTRA_CA_CERTS).
const backend = 'https://localhost'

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
