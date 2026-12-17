import { setTimeout as delay } from 'node:timers/promises'
import { app } from './app.ts'
import { db } from './db/client.ts'

// Long enough for any bid in progress, which normally takes milliseconds.
const STOP_WAIT_MS = 10_000

// Each copy of the server needs its own port, such as 3001, 3002 and 3003.
const port = Number(process.env.PORT ?? 3000)
await app.listen({ port, host: '127.0.0.1' })

// Ctrl+C, or being stopped: refuse new requests and finish the ones already started.
// Connections kept open for reuse could delay closing for a minute, so stop waiting after a while.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    app.log.info('Stopping: finishing the requests already started')
    await Promise.race([app.close(), delay(STOP_WAIT_MS)])
    await db.$client.end()
    process.exit(0)
  })
}
