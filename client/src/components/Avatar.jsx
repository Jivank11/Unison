import { useEffect, useState } from 'react'
import { usePresence } from '../context/realtime.jsx'
import { api } from '../services/api.js'

export function Avatar({ user, presence = false }) {
  const online = usePresence(user?._id || user?.id)
  const [image, setImage] = useState(null)
  const path = user?.avatar

  useEffect(() => {
    if (!path) return
    let objectUrl
    const controller = new AbortController()
    api.get(path, { responseType: 'blob', signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(data)
        setImage({ path, url: objectUrl })
      })
      .catch(() => {
        if (!controller.signal.aborted) setImage(null)
      })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path])

  const initials = user?.name?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('') || 'U'
  const avatar = <span className="avatar" aria-hidden="true">
    {image && image.path === path ? <img alt="" src={image.url} /> : initials}
  </span>
  if (!presence || online === null) return avatar
  return <span className="presence-avatar" role="img" aria-label={online ? 'Online' : 'Offline'}>
    {avatar}<span className={'presence-dot' + (online ? ' online' : '')} />
  </span>
}
