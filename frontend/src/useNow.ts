import { useEffect, useState } from 'react'

/** The current time, refreshed every `intervalMs`. The default suits a smooth countdown. */
export function useNow(intervalMs = 200) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])

  return now
}
