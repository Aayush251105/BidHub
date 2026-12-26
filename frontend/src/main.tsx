import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fonts are bundled with the page, so no request leaves for another site.
import '@fontsource-variable/inter/wght.css'
import '@fontsource/merriweather/700.css'
import '@fontsource/merriweather/900.css'
import './index.css'
import { App } from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
