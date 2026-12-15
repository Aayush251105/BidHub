import { useEffect, useState } from 'react'

/** The current time, refreshed often enough for a smooth countdown. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(timer)
  }, [])

  return now
}
