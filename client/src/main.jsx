import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

const apiBase = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

function StatusPage() {
  const [health, setHealth] = useState('checking')

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${apiBase}/api/health`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Request failed'))))
      .then((data) => setHealth(data.status === 'ok' ? 'online' : 'degraded'))
      .catch((error) => {
        if (error.name !== 'AbortError') setHealth('offline')
      })
    return () => controller.abort()
  }, [])

  return (
    <main className="status-shell">
      <section className="status-card">
        <span className="status-badge">API: {health}</span>
        <h1>Unison</h1>
        <p className="muted">
          Workspace foundation is active. Messaging, teams, meetings, and scheduling modules are up next.
        </p>
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')).render(<StatusPage />)
