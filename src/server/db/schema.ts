import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Ending, Scenario, StoredConsequence } from "@/core/schemas/story";
import type { TurningPoint } from "@/core/schemas/turning-points";

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const sessionStatus = pgEnum("session_status", [
  "choosing",
  "awaiting_decision",
  "generating",
  "ended",
]);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    leaderInput: text("leader_input").notNull(),
    leaderName: text("leader_name").notNull(),
    status: sessionStatus("status").notNull().default("choosing"),
    turningPoints: jsonb("turning_points").$type<TurningPoint[]>().notNull(),
    chosenIndex: integer("chosen_index"),
    currentRound: integer("current_round").notNull().default(0),
    maxRounds: integer("max_rounds").notNull().default(3),
    ending: jsonb("ending").$type<Ending>(),
    pendingRequestId: uuid("pending_request_id"),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    rejectedRequestId: uuid("rejected_request_id"),
    rejectedNudge: text("rejected_nudge"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("sessions_owner_updated_idx").on(t.ownerId, t.updatedAt.desc()),
  ],
);

export const rounds = pgTable(
  "rounds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    scenario: jsonb("scenario").$type<Scenario>().notNull(),
    decision: text("decision"),
    consequence: jsonb("consequence").$type<StoredConsequence>(),
    requestId: uuid("request_id").notNull(),
    decisionRequestId: uuid("decision_request_id"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("rounds_session_idx_uq").on(t.sessionId, t.idx),
    uniqueIndex("rounds_session_request_uq").on(t.sessionId, t.requestId),
    uniqueIndex("rounds_session_decision_request_uq")
      .on(t.sessionId, t.decisionRequestId)
      .where(sql`${t.decisionRequestId} is not null`),
  ],
);

export const leaderCache = pgTable(
  "leader_cache",
  {
    normalizedName: text("normalized_name").notNull(),
    promptVersion: text("prompt_version").notNull(),
    payload: jsonb("payload").$type<unknown>().notNull(),
    model: text("model").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.normalizedName, t.promptVersion] })],
);

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

export type SessionRow = typeof sessions.$inferSelect;
export type RoundRow = typeof rounds.$inferSelect;
