import { useState } from 'react'
import { useDispatch } from 'react-redux'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, CalendarDays, Eye, EyeOff, LockKeyhole, Mail, MessagesSquare, Send, Users, Video } from 'lucide-react'
import { api, errorText, setToken } from '../services/api.js'
import { setUser } from '../store/index.js'
import { useNameAvailability } from '../hooks/useNameAvailability.js'
import { NameAvailability } from '../components/NameAvailability.jsx'
import { nameTaken, userNameKey } from '../../../shared/user-name.mjs'
import './SapphireLogin.css'

const labels = {
  login: 'Sign in',
  register: 'Create account',
  forgot: 'Reset your password',
  reset: 'Choose a new password',
}

function LoginIntro() {
  return <aside className="sapphire-intro" aria-label="Unison workspace">
    <div className="sapphire-orbit" aria-hidden="true">
      <div className="sapphire-ring ring-first" />
      <div className="sapphire-ring ring-second" />
      <div className="sapphire-ring ring-dashed" />
      <i className="sapphire-particle particle-first" />
      <i className="sapphire-particle particle-second" />
      <i className="sapphire-particle particle-third" />
      <div className="sapphire-emblem"><img src="/unison.svg" alt="" /></div>
      <div className="sapphire-icon icon-chat"><MessagesSquare /></div>
      <div className="sapphire-icon icon-video"><Video /></div>
      <div className="sapphire-icon icon-team"><Users /></div>
      <div className="sapphire-icon icon-send"><Send /></div>
    </div>
    <h2>Work together.<br /><span>Move forward.</span></h2>
    <p>Connect. Communicate. Collaborate.</p>
  </aside>
}

export function AuthPage({ mode }) {
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const { hash } = useLocation()
  const [query] = useSearchParams()
  const [result, setResult] = useState({})
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [name, setName] = useState('')
  const registration = mode === 'register'
  const nameAvailability = useNameAvailability(name, registration ? '/auth/name-availability' : null)
  const login = mode === 'login'

  async function submit(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    if (busy || (registration && (nameAvailability.status !== 'available' || typeof values.name !== 'string' ||
      userNameKey(values.name) !== userNameKey(name)))) return
    setBusy(true)
    setResult({})
    if (mode === 'reset') values.token = new URLSearchParams(hash.slice(1)).get('token') || query.get('token')
    try {
      const { data } = await api.post('/auth/' + mode, values)
      if (data?.token) {
        setToken(data.token)
        dispatch(setUser(data.user))
        const destination = sessionStorage.getItem('unison.return')
        navigate(destination?.startsWith('/') && !destination.startsWith('//') && !destination.includes(String.fromCharCode(92)) ? destination : '/', { replace: true })
        sessionStorage.removeItem('unison.return')
      } else if (mode === 'reset') {
        navigate('/login', { replace: true })
      } else {
        setResult({ message: data.message })
      }
    } catch (error) {
      const message = errorText(error)
      if (registration && message === nameTaken) nameAvailability.markTaken(values.name)
      else setResult({ error: message })
    } finally {
      setBusy(false)
    }
  }

  const email = <input name="email" type="email" autoComplete="email" required />
  return <main className={login ? 'auth-page sapphire-login' : 'auth-page'}>
    <div className={login ? 'sapphire-layout' : 'auth-frame'}>
      {login ? <LoginIntro /> : <aside className="auth-intro" aria-label="Unison workspace">
        <div className="wordmark"><img className="unison-mark" src="/unison.svg" width="32" height="32" alt="" /> Unison</div>
        <div>
          <h2>Work together in Unison</h2>
          <ul className="stack">
            <li><MessagesSquare size={20} aria-hidden="true" /> Conversations and channels</li>
            <li><Video size={20} aria-hidden="true" /> Audio, video, and screen sharing</li>
            <li><CalendarDays size={20} aria-hidden="true" /> Meetings and reminders</li>
          </ul>
        </div>
      </aside>}
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="wordmark"><img className="unison-mark" src="/unison.svg" width="32" height="32" alt="" /> Unison</div>
        {login ? <div>
          <h1 id="auth-title">Welcome back</h1>
          <p className="sapphire-subtitle">Sign in to your workspace.</p>
        </div> : <h1 id="auth-title">{labels[mode]}</h1>}
        <form className="stack" onSubmit={submit}>
          {registration && <div className="stack">
            <label>Name<input name="name" autoComplete="name" required maxLength={80} value={name}
              aria-invalid={nameAvailability.status === 'taken'} aria-describedby="name-availability"
              onChange={(event) => setName(event.target.value)} /></label>
            <NameAvailability status={nameAvailability.status} />
          </div>}
          {mode !== 'reset' && <label>Email{login ? <span className="sapphire-input"><Mail aria-hidden="true" />{email}</span> : email}</label>}
          {mode !== 'forgot' && <label>Password<span className={'password-field' + (login ? ' sapphire-input' : '')}>{login && <LockKeyhole aria-hidden="true" />}
            <input name="password" aria-label="Password" type={showPassword ? 'text' : 'password'} minLength={mode === 'login' ? undefined : 10}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
            <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </span></label>}
          {result.error && <p className="error" role="alert">{result.error}</p>}
          {result.message && <p role="status">{result.message}</p>}
          <button className="primary" disabled={busy || (registration && nameAvailability.status !== 'available')}>
            {busy ? 'Working…' : mode === 'forgot' ? 'Send reset link' : labels[mode]}
            {login && !busy && <ArrowRight size={17} aria-hidden="true" />}
          </button>
        </form>
        <div className="auth-links">
          {mode === 'login'
            ? <><Link to="/register">Create an account</Link><Link to="/forgot">Forgot password?</Link></>
            : <Link to="/login">Back to sign in</Link>}
        </div>
      </section>
    </div>
    {login && <footer className="sapphire-footer">YOUR WORKSPACE. CONNECTED.</footer>}
  </main>
}
