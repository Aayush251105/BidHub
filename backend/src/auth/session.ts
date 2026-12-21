import type { FastifyReply, FastifyRequest } from 'fastify'

const COOKIE_NAME = 'bidhub_session'
const ONE_DAY_IN_SECONDS = 24 * 60 * 60

/** The error handler in app.ts turns this into a 401 answer. */
export class NotSignedInError extends Error {
  statusCode = 401
  code = 'UNAUTHENTICATED'
  message = 'Please sign in first.'
}

export function startSession(reply: FastifyReply, userId: number) {
  reply.setCookie(COOKIE_NAME, String(userId), {
    path: '/',
    signed: true, // changing the cookie breaks its signature
    httpOnly: true, // scripts on the page cannot read it
    sameSite: 'strict', // other websites cannot use it
    secure: true, // only sent over HTTPS (browsers also allow it on http://localhost)
    maxAge: ONE_DAY_IN_SECONDS,
  })
}

export function endSession(reply: FastifyReply) {
  reply.clearCookie(COOKIE_NAME, { path: '/' })
}

export function getSignedInUserId(request: FastifyRequest) {
  const cookie = request.unsignCookie(request.cookies[COOKIE_NAME] ?? '')
  if (!cookie.valid) throw new NotSignedInError()
  return Number(cookie.value)
}
