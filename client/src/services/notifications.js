import { useEffect, useState, useSyncExternalStore } from 'react'

export const categories = {
  direct: 'Direct messages', group: 'Group messages', channel: 'Channel messages', mention: 'Mentions',
  audio: 'Incoming audio calls', video: 'Incoming video calls', meeting: 'Meeting notifications',
  reminder: 'Calendar reminders', activity: 'Important activity',
}
export const allNotifications = {
  ...Object.fromEntries(Object.keys(categories).map((key) => [key, true])),
  master: true, desktop: true, sound: true, preview: true,
}
const change = 'unison-notification-settings'
const read = (storage, key) => { try { return storage.getItem(key) } catch { return null } }
const write = (storage, key, value) => {
  try { storage.setItem(key, value) } catch { return }
  window.dispatchEvent(new Event(change))
}
const subscribe = (listener) => {
  window.addEventListener(change, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(change, listener)
    window.removeEventListener('storage', listener)
  }
}
export const setNotificationPreferences = (user, prefs) => write(localStorage, 'unison:notification-options:' + user, JSON.stringify(prefs))
export function useNotificationPreferences(user) {
  const permission = useNotificationPermission()
  const saved = useSyncExternalStore(subscribe, () => read(localStorage, 'unison:notification-options:' + user.id))
  const legacy = read(localStorage, 'unison:desktop:' + user.id)
  try {
    return {
      ...allNotifications,
      desktop: Boolean(legacy) || permission === 'granted',
      preview: legacy !== 'sender',
      sound: Boolean(user.sound && user.sound !== 'off') || (!legacy && permission === 'granted'),
      ...JSON.parse(saved || '{}'),
    }
  } catch { return { ...allNotifications, desktop: false, sound: false } }
}
const permissionKey = 'unison:desktop-permission-requested'
export const currentPermission = () => window.Notification?.permission || 'unsupported'
export function useNotificationPermission() {
  const [permission, setPermission] = useState(currentPermission)
  useEffect(() => {
    let alive = true
    let status
    const refresh = () => setPermission(currentPermission())
    window.addEventListener('focus', refresh)
    window.addEventListener(change, refresh)
    navigator.permissions?.query({ name: 'notifications' }).then((result) => {
      if (!alive) return
      status = result
      status.addEventListener('change', refresh)
      refresh()
    }).catch(() => {})
    return () => {
      alive = false
      status?.removeEventListener('change', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener(change, refresh)
    }
  }, [])
  return permission
}
export async function requestDesktopPermission() {
  if (currentPermission() !== 'default' || read(localStorage, permissionKey)) return currentPermission()
  write(localStorage, permissionKey, '1')
  try { return await Notification.requestPermission() } catch { return currentPermission() }
  finally { window.dispatchEvent(new Event(change)) }
}
export function usePermissionBanner() {
  const never = useSyncExternalStore(subscribe, () => read(localStorage, 'unison:notification-banner-hidden'))
  const dismissed = useSyncExternalStore(subscribe, () => read(sessionStorage, 'unison:notification-banner-dismissed'))
  return {
    never, dismissed,
    hide: (permanent) => write(permanent ? localStorage : sessionStorage,
      permanent ? 'unison:notification-banner-hidden' : 'unison:notification-banner-dismissed', '1'),
    reset: () => write(localStorage, 'unison:notification-banner-hidden', ''),
  }
}
export const validRoute = (path) => typeof path === 'string' &&
  /^\/(?:chat\/[a-f\d]{24}|meetings(?:\/[a-f\d]{24})?|teams(?:\/[a-f\d]{24}|\?invitation=[a-f\d]{24})?|activity)?$/i.test(path)
const diagnostics = []
export function notificationDiagnostic(stage, details = {}, warning = false) {
  const record = { stage, ...details, at: new Date().toISOString() }
  diagnostics.push(record)
  if (diagnostics.length > 30) diagnostics.shift()
  if (warning) console.warn('[Unison notifications]', record)
  else console.debug('[Unison notifications]', record)
}
export const notificationDiagnostics = () => diagnostics.slice()
export function logNotificationFailure(stage, error) {
  notificationDiagnostic(stage, { reason: error instanceof Error ? error.name : 'Error' }, true)
}

function bounded(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new DOMException('Operation timed out', 'TimeoutError')), ms)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

let workerPromise
let currentContext
function worker() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null)
  workerPromise ??= bounded(navigator.serviceWorker.register('/notification-worker.js', { scope: '/' })
    .then(() => navigator.serviceWorker.ready), 5000)
    .then((registration) => {
      if (registration.scope !== new URL('/', location.origin).href ||
          registration.active?.state !== 'activated' ||
          new URL(registration.active.scriptURL).pathname !== '/notification-worker.js') {
        throw new DOMException('Unexpected Unison notification worker', 'InvalidStateError')
      }
      notificationDiagnostic('worker-active', { scope: 'root' })
      return registration
    }).catch((error) => {
      logNotificationFailure('worker-unavailable', error)
      workerPromise = null
      return null
    })
  return workerPromise
}

function askWorker(active, message) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel()
    const finish = (data) => { clearTimeout(timer); channel.port1.close(); resolve(data) }
    const timer = setTimeout(() => finish(null), 350)
    channel.port1.onmessage = ({ data }) => finish(data)
    try { active.postMessage(message, [channel.port2]) }
    catch (error) { clearTimeout(timer); channel.port1.close(); reject(error) }
  })
}

export function prepareNotifications() { void worker() }
export function setNotificationView(account, path) {
  const view = { account, path }
  currentContext = view
  void worker().then((registration) => {
    if (currentContext === view) registration?.active?.postMessage({ type: 'unison-view', ...view })
  }).catch((error) => logNotificationFailure('worker-context', error))
  return () => {
    if (currentContext !== view) return
    currentContext = null
    void workerPromise?.then((registration) => {
      if (!currentContext) registration?.active?.postMessage({ type: 'unison-view', account, path: null })
    }).catch((error) => logNotificationFailure('worker-context', error))
  }
}

export async function closeDesktop(tag) {
  const registration = await worker()
  const notices = await registration?.getNotifications({ tag })
  notices?.forEach((notice) => notice.close())
}

export async function closeMatchingDesktop(matches) {
  const registration = await worker()
  const notices = await registration?.getNotifications()
  notices?.filter(matches).forEach((notice) => notice.close())
}

export async function showDesktop(title, options, { suppressWhileViewing = false } = {}) {
  const permission = currentPermission()
  notificationDiagnostic('permission', { permission })
  if (permission !== 'granted') throw new DOMException('Browser notification permission is required', 'NotAllowedError')
  const registration = await worker()
  const wire = { ...options, icon: new URL('/unison-180.png', location.origin).href }
  if (registration?.active) {
    try {
      const state = await askWorker(registration.active, {
        type: 'unison-notification-context', ...wire.data, suppressWhileViewing,
      }).catch((error) => {
        logNotificationFailure('worker-context-unavailable', error)
        return null
      })
      if (state?.viewed) {
        notificationDiagnostic('active-view')
        return 'viewed'
      }
      if (suppressWhileViewing && wire.tag && registration.getNotifications) {
        const existing = await bounded(registration.getNotifications({ tag: wire.tag }), 2000).catch(() => [])
        if (existing.some((notice) => notice.data?.account === wire.data?.account)) {
          notificationDiagnostic('suppressed', { reason: 'already-submitted' })
          return 'submitted'
        }
      }
      if (state?.source) wire.data = { ...wire.data, source: state.source }
      await bounded(registration.showNotification(title, wire), 5000)
      notificationDiagnostic('submitted', { method: 'service-worker' })
      return 'submitted'
    } catch (error) { logNotificationFailure('service-worker-delivery-failed', error) }
  }

  const basic = { ...wire }
  delete basic.actions
  await bounded(new Promise((resolve, reject) => {
    const notice = new Notification(title, basic)
    notice.onshow = resolve
    notice.onerror = () => reject(new DOMException('Browser rejected the desktop notification', 'OperationError'))
    notice.onclick = () => {
      window.focus()
      window.dispatchEvent(new CustomEvent('unison-notification-click', { detail: wire.data }))
      notice.close()
    }
  }), 3000)
  notificationDiagnostic('submitted', { method: 'window' })
  return 'submitted'
}
