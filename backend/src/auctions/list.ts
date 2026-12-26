import { and, asc, count, desc, eq, exists, gt, lte, sql, type SQL } from 'drizzle-orm'
import { auctionStatus, RESULT_DELAY_MS } from '../bidding/rules.ts'
import { db } from '../db/client.ts'
import { auctions, bids, users } from '../db/schema.ts'

export const PAGE_SIZE = 18

export type ListFilter = 'all' | 'live' | 'scheduled' | 'ended'

interface ListOptions {
  filter: ListFilter
  /** Starts at 1. */
  page: number
  /** Only auctions this user is selling. */
  sellerId?: number
  /** Only auctions this user has bid on. */
  bidderId?: number
}

/**
 * One page of auctions for the list pages, and how many there are for each filter.
 * Live auctions come first, the soonest to end first, then scheduled ones, then ended ones,
 * the most recent first. The statuses are the same as auctionStatus() works out.
 */
export async function listAuctions({ filter, page, sellerId, bidderId }: ListOptions) {
  const now = new Date()
  // FINALIZING counts as live: its result is not out yet.
  const resultTime = new Date(now.getTime() - RESULT_DELAY_MS)
  const isScheduled = gt(auctions.startsAt, now)
  const isLive = and(lte(auctions.startsAt, now), gt(auctions.endsAt, resultTime))!
  const isEnded = lte(auctions.endsAt, resultTime)
  const byFilter: Record<ListFilter, SQL | undefined> = {
    all: undefined,
    live: isLive,
    scheduled: isScheduled,
    ended: isEnded,
  }

  const scope = and(
    sellerId === undefined ? undefined : eq(auctions.sellerId, sellerId),
    bidderId === undefined
      ? undefined
      : exists(
          db
            .select({ one: sql`1` })
            .from(bids)
            .where(and(eq(bids.auctionId, auctions.id), eq(bids.bidderId, bidderId))),
        ),
  )

  const countWhere = (condition: SQL) => sql<number>`count(*) filter (where ${condition})`.mapWith(Number)
  const [counts] = await db
    .select({
      all: count(),
      live: countWhere(isLive),
      scheduled: countWhere(isScheduled),
      ended: countWhere(isEnded),
    })
    .from(auctions)
    .where(scope)

  const rows = await db
    .select({ auction: auctions, leaderName: users.displayName })
    .from(auctions)
    .leftJoin(users, eq(users.id, auctions.leaderId))
    .where(and(scope, byFilter[filter]))
    .orderBy(
      sql`case when ${isLive} then 0 when ${isScheduled} then 1 else 2 end`,
      // Live and scheduled: the soonest to end first. Ended: the most recent first.
      sql`case when ${isEnded} then null else ${auctions.endsAt} end asc`,
      desc(auctions.endsAt),
      asc(auctions.id),
    )
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE)

  return {
    auctions: rows.map(({ auction, leaderName }) => ({
      id: auction.id,
      itemName: auction.itemName,
      startingPricePaise: auction.startingPricePaise,
      minIncrementPaise: auction.minIncrementPaise,
      currentBidPaise: auction.currentBidPaise,
      startsAt: auction.startsAt,
      endsAt: auction.endsAt,
      status: auctionStatus(auction, now),
      leaderId: auction.leaderId,
      leaderName,
    })),
    counts: counts!,
    page,
    pageSize: PAGE_SIZE,
  }
}
