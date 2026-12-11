import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { boot } from './core'

// The loader reads this mark to tell how far the app got before it gave up.
const mark = (m: string) => { document.documentElement.dataset.onward = m }
mark('loaded')
try { boot(); mark('booted'); createRoot(document.getElementById('app')!).render(<App />); mark('1') } catch (e) { mark('failed: ' + e); throw e }
