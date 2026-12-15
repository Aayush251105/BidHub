import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scryptAsync = promisify<string, string, number, Buffer>(scrypt)

/** Turns a password into `salt:hash`, which cannot be turned back into the password. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const hash = await scryptAsync(password, salt, 64)
  return `${salt}:${hash.toString('hex')}`
}

/** Hashes the typed password with the same salt, then compares the two hashes. */
export async function isCorrectPassword(password: string, passwordHash: string) {
  const [salt = '', hash = ''] = passwordHash.split(':')
  const typedHash = await scryptAsync(password, salt, 64)
  return timingSafeEqual(typedHash, Buffer.from(hash, 'hex'))
}
