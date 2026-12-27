import './noEval'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Api } from '../shared/api'
import { App } from './App'
import './styles.css'

declare global {
  interface Window {
    gain: Api & { onOpen: (open: (screen: string) => void) => void; onScanStep: (show: (step: string) => void) => void }
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
