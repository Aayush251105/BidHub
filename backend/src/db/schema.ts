import { sql } from 'drizzle-orm'
import {
  bigint,
  bigserial,
  check,
  customType,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

export const users = pgTable(
  'users',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    username: text('username').notNull().unique(),
    // Shown to everyone, so no two people may share one. "Asha" and "asha" count as the same.
    displayName: text('display_name').notNull(),
    passwordHash: text('password_hash').notNull(),
  },
  (table) => [uniqueIndex('users_display_name_unique').on(sql`lower(${table.displayName})`)],
)

// Amounts are in paise, so ₹1,000 is stored as 100000.
export const auctions = pgTable(
  'auctions',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    itemName: text('item_name').notNull(),
    // Optional, written by the seller.
    description: text('description'),
    // Who listed it. They may not bid on it. Empty for auctions added by the seed or by SQL.
    sellerId: integer('seller_id').references(() => users.id),
    startingPricePaise: bigint('starting_price_paise', { mode: 'number' }).notNull(),
    minIncrementPaise: bigint('min_increment_paise', { mode: 'number' }).notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    // Goes up by one with every change, so we can tell whether a copy is out of date.
    version: integer('version').notNull().default(0),
    // Empty until someone bids.
    currentBidPaise: bigint('current_bid_paise', { mode: 'number' }),
    // Whoever leads when time runs out is the winner. Empty until someone bids.
    leaderId: integer('leader_id').references(() => users.id),
    // When the leading bid reached Nginx. On a tie, the bid that arrived first leads.
    leaderReceivedAt: timestamp('leader_received_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'auctions_amounts_positive',
      sql`${table.startingPricePaise} > 0 and ${table.minIncrementPaise} > 0 and ${table.currentBidPaise} > 0`,
    ),
  ],
)

export const bids = pgTable(
  'bids',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    auctionId: integer('auction_id')
      .notNull()
      .references(() => auctions.id),
    bidderId: integer('bidder_id')
      .notNull()
      .references(() => users.id),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Nulls first matches how Postgres sorts "newest first", so it can use this index.
    index('bids_newest_first_idx').on(
      table.auctionId,
      table.createdAt.desc().nullsFirst(),
      table.id.desc().nullsFirst(),
    ),
    check('bids_amount_positive', sql`${table.amountPaise} > 0`),
  ],
)

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' })

/**
 * Used by the live updates between servers (@socket.io/postgres-adapter). Postgres can pass
 * on messages up to 8 KB directly, so larger ones wait here for a moment.
 */
export const socketIoAttachments = pgTable('socket_io_attachments', {
  id: bigserial('id', { mode: 'number' }).unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  payload: bytea('payload'),
})
