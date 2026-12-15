import { randomBytes, scryptSync } from 'node:crypto'

/** Turns a password into `salt:hash`, which cannot be turned back into the password. */
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}
