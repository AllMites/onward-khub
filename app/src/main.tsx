import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { boot } from './core'

boot()
createRoot(document.getElementById('app')!).render(<App />)
