import { setTimeout as delay } from 'node:timers/promises'
import { sendAuctionUpdate } from '../auctions/live.ts'
import type { BidResult } from './rules.ts'
import { saveBatch, type BidRequest, type ReceivedBid } from './save-batch.ts'

const BATCH_SIZE = Number(process.env.BATCH_SIZE ?? 50)
const BATCH_WAIT_MS = Number(process.env.BATCH_WAIT_MS ?? 5)
const MAX_WAITING_BIDS = 10_000
const SAVE_ATTEMPTS = 5
const RETRY_WAIT_MS = 200

interface WaitingBid extends ReceivedBid {
  resolve: (result: BidResult | null) => void
  reject: (error: unknown) => void
}

/** The line of waiting bids for each auction. An auction is in here only while it has work. */
const lines = new Map<number, WaitingBid[]>()
const bidsInProgress = new Set<Promise<unknown>>()

/**
 * Puts a bid in line and answers once it has been judged and saved. The answer is
 * `null` if the auction does not exist. There is no `await` before the bid joins the
 * line, so bids are always judged in the order they arrived.
 */
export function placeBid(auctionId: number, bid: BidRequest): Promise<BidResult | null> {
  const line = lines.get(auctionId) ?? []
  if (line.length >= MAX_WAITING_BIDS) {
    return Promise.resolve({
      status: 'REJECTED',
      code: 'BID_PROCESSING_BUSY',
      message: 'Too many bids are waiting. Please try again.',
    })
  }

  const { promise, resolve, reject } = Promise.withResolvers<BidResult | null>()
  // The time is noted before waiting in line, so a busy server never makes a bid late.
  line.push({ ...bid, receivedAt: new Date(), resolve, reject })
  if (!lines.has(auctionId)) {
    lines.set(auctionId, line)
    void workThroughLine(auctionId, line)
  }

  bidsInProgress.add(promise)
  const remove = () => bidsInProgress.delete(promise)
  promise.then(remove, remove)
  return promise
}

/** An auction must not close while bids that arrived in time are still in line. */
export async function waitForBidsInProgress() {
  await Promise.allSettled(bidsInProgress)
}

/** The only worker for this auction. It takes one batch at a time until nobody is waiting. */
async function workThroughLine(auctionId: number, line: WaitingBid[]) {
  while (line.length > 0) {
    // A full batch leaves at once. A smaller one waits a moment for others to join.
    if (line.length < BATCH_SIZE) await delay(BATCH_WAIT_MS)
    await processBatch(auctionId, line.splice(0, BATCH_SIZE))
  }
  lines.delete(auctionId)
}

async function processBatch(auctionId: number, batch: WaitingBid[]) {
  try {
    await saveAndAnswer(auctionId, batch, SAVE_ATTEMPTS)
  } catch {
    // Trying again did not help. Go one by one, so a single bad bid cannot spoil the rest.
    for (const bid of batch) await saveAndAnswer(auctionId, [bid], 1).catch(bid.reject)
  }
}

/** Trying again is safe even if the failed attempt was saved: `saveBatch` finds its answers. */
async function saveAndAnswer(auctionId: number, batch: WaitingBid[], attempts: number) {
  try {
    const results = await saveBatch(auctionId, batch)
    batch.forEach((bid, index) => bid.resolve(results && results[index]!))
    // One update for the whole batch. Bidders already have their answers.
    if (results?.some(({ status }) => status === 'ACCEPTED')) void sendAuctionUpdate(auctionId)
  } catch (error) {
    console.error('Could not save a batch of bids', error)
    if (attempts === 1) throw error
    await delay(RETRY_WAIT_MS)
    await saveAndAnswer(auctionId, batch, attempts - 1)
  }
}
