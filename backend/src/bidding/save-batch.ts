import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { auctions, bidRequests, bids } from '../db/schema.ts'
import { judgeBid, type Bid, type BidResult } from './rules.ts'

export interface BidRequest extends Bid {
  /** Identifies this bid, so that sending it twice places it only once. */
  idempotencyKey: string
}

export interface ReceivedBid extends BidRequest {
  receivedAt: Date
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

interface Answer {
  auctionId: number
  amountPaise: number
  result: BidResult
}

/**
 * Judges the bids in order and saves every answer in one transaction, so either all
 * of them are saved or none are. Returns one result per bid, in the same order, or
 * `null` if the auction does not exist.
 */
export async function saveBatch(auctionId: number, batch: ReceivedBid[]) {
  return db.transaction(async (tx) => {
    // "for update" locks the auction, so it cannot close while we are judging.
    const [auction] = await tx
      .select()
      .from(auctions)
      .where(eq(auctions.id, auctionId))
      .for('update')
    if (!auction) return null

    const answers = await findEarlierAnswers(tx, batch)
    const newlyJudged: { bid: ReceivedBid; result: BidResult }[] = []

    const results = batch.map((bid) => {
      const earlier = answers.get(keyOf(bid))
      if (earlier) return repeatAnswer(earlier, auctionId, bid)

      const result = judgeBid(auction, bid, bid.receivedAt)
      if (result.status === 'ACCEPTED') {
        // Update our copy, so the next bid in this batch has to beat this one.
        auction.currentBidPaise = bid.amountPaise
        auction.leaderId = bid.bidderId
        auction.version += 1
      }
      newlyJudged.push({ bid, result })
      answers.set(keyOf(bid), { auctionId, amountPaise: bid.amountPaise, result })
      return result
    })
    if (newlyJudged.length === 0) return results

    const savedRequests = await tx
      .insert(bidRequests)
      .values(
        newlyJudged.map(({ bid, result }) => ({
          ...bid,
          auctionId,
          status: result.status,
          reason: result.status === 'REJECTED' ? result.code : null,
          message: result.status === 'REJECTED' ? result.message : null,
        })),
      )
      .returning()
    const accepted = savedRequests.filter(({ status }) => status === 'ACCEPTED')
    if (accepted.length === 0) return results

    // Postgres would use the time this transaction began, which is before the lock.
    const createdAt = new Date()
    await tx.insert(bids).values(
      accepted.map(({ id, bidderId, amountPaise }) => ({
        auctionId,
        bidderId,
        amountPaise,
        requestId: id,
        createdAt,
      })),
    )
    await tx
      .update(auctions)
      .set({
        currentBidPaise: auction.currentBidPaise,
        leaderId: auction.leaderId,
        version: auction.version,
      })
      .where(eq(auctions.id, auctionId))

    return results
  })
}

/** Finds the answers already given to any of these bids, by bidder and key. */
async function findEarlierAnswers(tx: Transaction, batch: ReceivedBid[]) {
  const requests = await tx
    .select()
    .from(bidRequests)
    .where(
      and(
        inArray(bidRequests.bidderId, batch.map((bid) => bid.bidderId)),
        inArray(bidRequests.idempotencyKey, batch.map((bid) => bid.idempotencyKey)),
      ),
    )

  return new Map<string, Answer>(
    requests.map(({ auctionId, amountPaise, status, reason, message, ...request }) => [
      keyOf(request),
      {
        auctionId,
        amountPaise,
        result:
          status === 'ACCEPTED' ? { status } : { status, code: reason!, message: message! },
      },
    ]),
  )
}

function repeatAnswer(earlier: Answer, auctionId: number, bid: ReceivedBid): BidResult {
  if (earlier.auctionId === auctionId && earlier.amountPaise === bid.amountPaise) {
    return earlier.result
  }
  return {
    status: 'REJECTED',
    code: 'IDEMPOTENCY_CONFLICT',
    message: 'This request was already used for a different bid.',
  }
}

const keyOf = (bid: { bidderId: number; idempotencyKey: string }) =>
  `${bid.bidderId}:${bid.idempotencyKey}`
