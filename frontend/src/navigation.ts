import { useEffect, useState } from 'react'

// Two pages need no router library: the address is read here, and changed with navigate().

export function navigate(to: string) {
  history.pushState(null, '', to)
  dispatchEvent(new PopStateEvent('popstate'))
}

/** The current address, updated by navigate() and the browser's back and forward buttons. */
export function usePath() {
  const [path, setPath] = useState(location.pathname)

  useEffect(() => {
    const update = () => setPath(location.pathname)
    addEventListener('popstate', update)
    return () => removeEventListener('popstate', update)
  }, [])

  return path
}
