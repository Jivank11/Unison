import { useEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Bell, CalendarDays, Files, Menu, MessagesSquare, Moon, PanelLeftClose, PanelLeftOpen, Search, Settings, Shield, Sun, Users, Video } from 'lucide-react'
import { api, setToken } from '../services/api.js'
import { setUser } from '../store/index.js'
import { useConnection, useEvent } from '../context/realtime.jsx'
import { useFeedback } from '../context/feedback.jsx'
import { useLoad } from '../hooks/useLoad.js'
import { useNotificationSound } from '../hooks/useNotificationSound.js'
import { badgeText, useUnread } from '../hooks/useUnread.js'
import { Avatar } from '../components/Avatar.jsx'
import { MenuDetails } from '../components/MenuDetails.jsx'
import { NotificationBanner } from '../components/NotificationSettings.jsx'
import { WorkspaceError } from '../components/WorkspaceError.jsx'

const destinations = [
  ['/', 'Chat', MessagesSquare], ['/teams', 'Teams', Users], ['/meetings', 'Meetings', Video],
  ['/calendar', 'Calendar', CalendarDays], ['/files', 'Files', Files], ['/activity', 'Activity', Bell],
]

export function Workspace() {
  const user = useSelector((state) => state.account.user)
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const location = useLocation()
  const act = useFeedback()
  const connection = useConnection()
  const unread = useUnread()
  const activity = useLoad('/activity/unread')
  const [query, setQuery] = useState('')
  const search = useRef(null)
  useNotificationSound(user, location.pathname, navigate)
  useEvent('activity', activity.reload)
  useEvent('connect', activity.reload)
  useEvent('meeting-reminder', (event) => {
    void act(() => true, event.title + ' starts soon')
  })
  const counts = { Chat: unread?.chat, Teams: unread?.teams, Activity: activity.data?.unread }
  const nav = user.role === 'admin' ? [...destinations, ['/admin', 'Admin', Shield]] : destinations
  const menuCount = (unread?.total || 0) + (activity.data?.unread || 0)
  const [onboarding, showOnboarding] = useState(false)
  const [railHidden, setRailHidden] = useState(() => {
    try { return localStorage.getItem('unison.railHidden') === 'true' } catch { return false }
  })

  useEffect(() => {
    const handler = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'KeyK') {
        event.preventDefault()
        search.current?.focus()
      }
      if (event.key === 'Escape' && !event.defaultPrevented) {
        const menu = document.activeElement?.closest('details[open]')
        if (menu) { menu.open = false; menu.querySelector('summary')?.focus() }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const navigation = (mobile = false) => <nav className={mobile ? 'mobile-links' : 'rail'} aria-label="Workspace"
    id={mobile ? undefined : 'workspace-rail'} inert={!mobile && railHidden} aria-hidden={!mobile && railHidden ? true : undefined}>
    {nav.map(([path, label, Icon]) => <NavLink key={path} to={path} end={path === '/'}
      className={({ isActive }) => isActive || (label === 'Chat' && location.pathname.startsWith('/chat/')) ? 'active' : undefined}
      aria-label={label} aria-description={counts[label] > 0 ? counts[label] + ' unread' : undefined}
      onClick={mobile ? (event) => { event.currentTarget.closest('details').open = false } : undefined}>
      <Icon size={20} />{label}{counts[label] > 0 && <span className="rail-count" aria-hidden="true">{badgeText(counts[label])}</span>}
    </NavLink>)}
  </nav>

  async function toggleTheme() {
    const next = user.theme === 'dark' ? 'light' : 'dark'
    const response = await act(() => api.patch('/auth/me', { theme: next }))
    if (response) dispatch(setUser(response.data))
  }

  async function logout() {
    if (!await act(() => api.post('/auth/logout'))) return
    setToken(null)
    dispatch(setUser(null))
    navigate('/login')
  }

  function toggleRail() {
    const hidden = !railHidden
    setRailHidden(hidden)
    try { localStorage.setItem('unison.railHidden', String(hidden)) } catch { /* Keep the current tab usable when storage is unavailable. */ }
  }

  return <div className="workspace" data-theme={user.theme} data-rail-hidden={railHidden}>
    <a className="skip" href="#content">Skip to content</a>
    <header className="topbar">
      <MenuDetails className="mobile-navigation">
        <summary aria-label="Open navigation" aria-description={menuCount ? menuCount + ' unread' : undefined}>
          <Menu size={21} />{menuCount > 0 && <span className="rail-count" aria-hidden="true">{badgeText(menuCount)}</span>}
        </summary>
        {navigation(true)}
      </MenuDetails>
      <div className="workspace-brand">
        <Link to="/" className="wordmark"><img className="unison-mark" src="/unison.svg" width="32" height="32" alt="" /> Unison</Link>
        <button type="button" className="rail-toggle" aria-controls="workspace-rail" aria-expanded={!railHidden}
          aria-label={railHidden ? 'Show navigation' : 'Hide navigation'} title={railHidden ? 'Show navigation' : 'Hide navigation'} onClick={toggleRail}>
          {railHidden ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          {railHidden && menuCount > 0 && <span className="rail-count" aria-hidden="true">{badgeText(menuCount)}</span>}
        </button>
      </div>
      <form className="search" role="search" onSubmit={(event) => {
        event.preventDefault()
        if (query.trim()) navigate('/search?q=' + encodeURIComponent(query.trim()))
      }}>
        <Search size={17} aria-hidden="true" />
        <input ref={search} value={query} onChange={(event) => setQuery(event.target.value)} type="search" aria-keyshortcuts="Control+Shift+K Meta+Shift+K" aria-label="Search workspace" placeholder="Search workspace" />
      </form>
      <MenuDetails className="profile">
        <summary aria-label="Account menu"><Avatar user={user} presence /><span>{user.name}</span></summary>
        <div className="profile-menu">
          <div className="line"><Avatar user={user} presence /><div><strong>{user.name}</strong><p className="muted">{user.status}</p>{user.statusMessage && <p className="muted status-message">{user.statusMessage}</p>}</div></div>
          <Link to="/settings" onClick={(event) => { event.currentTarget.closest('details').open = false }}><Settings size={16} /> Settings</Link>
          <button type="button" onClick={(event) => { event.currentTarget.closest('details').open = false; showOnboarding(true) }}>Workspace guide</button>
          <button type="button" onClick={(event) => { event.currentTarget.closest('details').open = false; void toggleTheme() }}>
            {user.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            {user.theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
          <button type="button" onClick={logout}>Sign out</button>
        </div>
      </MenuDetails>
    </header>
    <NotificationBanner user={user} />
    {navigation()}
    <main id="content" className="content" tabIndex={-1}>
      {(!user.onboarded || onboarding) && <details className="onboarding" open={onboarding}>
        <summary>Getting started with Unison</summary>
        <div className="stack">
          <div className="line"><Link to="/">Start a chat</Link><Link to="/teams">Browse teams</Link><Link to="/settings">Set your availability</Link></div>
          <p>Use Ctrl+Shift+K or Command+Shift+K to focus workspace search. Enter sends a chat draft. Shift+Enter starts a new line. Escape closes a focused menu.</p>
          <button type="button" onClick={async () => {
            const response = await act(() => api.patch('/auth/me', { onboarded: true }))
            if (response) { dispatch(setUser(response.data)); showOnboarding(false) }
          }}>Dismiss guide</button>
        </div>
      </details>}
      {['offline', 'reconnecting', 'unavailable'].includes(connection?.state) && <div className="connection-banner line split" role="status">
        <span>{connection.state === 'offline' ? 'You’re offline. Drafts stay open in this tab.' : 'Live updates are reconnecting.'}</span>
        {connection.state === 'unavailable' && <button type="button" onClick={connection.reconnect}>Retry live connection</button>}
      </div>}
      <WorkspaceError path={location.pathname}><Outlet /></WorkspaceError>
    </main>
  </div>
}
