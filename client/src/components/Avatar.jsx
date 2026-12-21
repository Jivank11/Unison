export function Avatar({ user }) {
  const initials = user?.name?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('') || 'U'
  return <span className="avatar" aria-hidden="true">{initials}</span>
}
