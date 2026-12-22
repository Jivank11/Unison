import { usePresence } from '../context/realtime.jsx'

export function Avatar({ user, presence = false }) {
  const online = usePresence(user?._id || user?.id)
  const initials = user?.name?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('') || 'U'
  const avatar = <span className="avatar" aria-hidden="true">{initials}</span>
  if (!presence || online === null) return avatar
  return <span className="presence-avatar" role="img" aria-label={online ? 'Online' : 'Offline'}>
    {avatar}<span className={'presence-dot' + (online ? ' online' : '')} />
  </span>
}
