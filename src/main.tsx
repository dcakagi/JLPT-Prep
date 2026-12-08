import { createRoot } from 'react-dom/client'
import App from './ui/App'
import './ui/style.css'
import { applyTheme, loadTheme } from './ui/theme'
import { startUpdates } from './pwa/update'

applyTheme(loadTheme())  // before the first paint

createRoot(document.getElementById('root')!).render(<App />)
startUpdates()
