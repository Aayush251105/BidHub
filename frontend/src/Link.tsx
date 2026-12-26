import type { ComponentProps, MouseEvent } from 'react'
import { navigate } from './navigation.ts'

/** A normal link that changes the page without reloading it. */
export function Link({ href, ...props }: ComponentProps<'a'> & { href: string }) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    // Let the browser handle a new tab or window.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    navigate(href)
    scrollTo(0, 0)
  }
  return <a href={href} onClick={handleClick} {...props} />
}
