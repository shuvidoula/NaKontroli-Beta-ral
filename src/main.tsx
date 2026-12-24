import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { indexedDBRepository } from './storage/indexedDB.ts'

try { window.name = ''; window.opener = null } catch { /* restricted host */ }
try {
  if (location.search || location.hash) history.replaceState(null, '', location.pathname)
} catch { /* restricted host */ }

for (const event of ['dragover', 'drop']) document.addEventListener(event, e => e.preventDefault())
const root = createRoot(document.getElementById('root')!)
if (window.self !== window.top) {
  root.render(<main className="welcome-view">
    <h1>Доступ обмежено</h1>
    <p>Відкрий «НА КОНТРОЛІ» в окремій вкладці або як встановлений додаток.</p>
  </main>)
} else {
  root.render(<App repository={indexedDBRepository} />)
}
