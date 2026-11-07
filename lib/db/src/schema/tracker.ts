import { pgTable, text, jsonb, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// One atomic personal workspace. A row lock serializes timer changes across tabs.
export const trackerWorkspaces = pgTable("tracker_workspaces", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id"),
  historyClaimedAt: timestamp("history_claimed_at", { withTimezone: true }),
  records: jsonb("records").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertTrackerWorkspaceSchema = createInsertSchema(trackerWorkspaces);
export type TrackerWorkspace = typeof trackerWorkspaces.$inferSelect;
