import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Self-hosted variable font: bundled into the build, never fetched from a CDN.
import '@fontsource-variable/inter'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
