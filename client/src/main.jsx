import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

const apiBase = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

function StatusPage() {
  const [status, setStatus] = useState({ api: 'checking', db: 'checking' })

  useEffect(() => {
    const controller = new AbortController()
    Promise.allSettled([
      fetch(`${apiBase}/api/health`, { signal: controller.signal }).then((res) => (res.ok ? res.json() : Promise.reject())),
      fetch(`${apiBase}/api/ready`, { signal: controller.signal }).then((res) => (res.ok ? res.json() : Promise.reject())),
    ]).then(([health, ready]) => {
      if (controller.signal.aborted) return
      setStatus({
        api: health.status === 'fulfilled' && health.value?.status === 'ok' ? 'online' : 'offline',
        db: ready.status === 'fulfilled' && ready.value?.status === 'ready' ? 'ready' : 'unavailable',
      })
    })
    return () => controller.abort()
  }, [])

  return (
    <main className="status-shell">
      <section className="status-card">
        <div className="flex flex-wrap gap-2">
          <span className="status-badge">API: {status.api}</span>
          <span className="status-badge">DB: {status.db}</span>
        </div>
        <h1>Unison</h1>
        <p className="muted">
          Core API and database foundation active. Authentication, chat, teams, meetings, and calendar modules are up next.
        </p>
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')).render(<StatusPage />)
