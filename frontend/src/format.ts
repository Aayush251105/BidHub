export function formatRupees(paise: number) {
  return `₹${(paise / 100).toLocaleString('en-IN')}`
}

/** Hours, minutes and seconds left, each with two digits. */
export function timeLeftParts(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0'))
}

const DAY = 24 * 60 * 60 * 1000

/** Such as "Today, 6:30 PM", "Tomorrow, 11:00 AM" or "24 Dec, 2:00 PM". */
export function formatWhen(iso: string, now = Date.now()) {
  const date = new Date(iso)
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const days = Math.round((startOfDay(date.getTime()) - startOfDay(now)) / DAY)
  if (days === 0) return `Today, ${time}`
  if (days === 1) return `Tomorrow, ${time}`
  if (days === -1) return `Yesterday, ${time}`
  return `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`
}

function startOfDay(time: number) {
  return new Date(time).setHours(0, 0, 0, 0)
}

/** "Asha Kumar" becomes "AK", and "Asha" becomes "A". */
export function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}
