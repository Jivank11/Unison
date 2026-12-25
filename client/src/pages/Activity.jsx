import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Empty, LoadState } from '../components/States.jsx'
import { useFeedback } from '../context/feedback.jsx'
import { useEvent } from '../context/realtime.jsx'
import { useLoad } from '../hooks/useLoad.js'
import { api } from '../services/api.js'

export function Activity() {
  const result = useLoad('/activity')
  const act = useFeedback()
  const [busy, setBusy] = useState(null)
  useEvent('activity', result.reload)

  async function read(path) {
    if (busy) return
    setBusy(path)
    try {
      if (await act(() => api.put(path))) result.reload()
    } finally {
      setBusy(null)
    }
  }

  return <section className="page">
    <div className="line split">
      <h1>Activity</h1>
      {result.data?.unread > 0 && <button type="button" disabled={Boolean(busy)} onClick={() => read('/activity/read-all')}>Mark all read</button>}
    </div>
    <LoadState result={result} />
    {result.data?.items.length === 0 && <Empty title="No activity yet" />}
    {result.data?.items.map((item) => <article key={item._id} className="card line split">
      <div>
        {item.target
          ? <Link className="activity-link" to={item.target} onClick={() => { if (!item.readAt) void read('/activity/' + item._id + '/read') }}>{item.text}</Link>
          : <p>{item.text}</p>}
        <p className="muted">{new Date(item.createdAt).toLocaleString()}</p>
      </div>
      {!item.readAt && <button type="button" disabled={Boolean(busy)} onClick={() => read('/activity/' + item._id + '/read')}>Mark read</button>}
    </article>)}
  </section>
}
