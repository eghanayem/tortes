import { pgTable, text, jsonb, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// Secrets and delivery metadata are never included in the tracker report.
export const calendarAccounts = pgTable("calendar_accounts", {
  ownerId: text("owner_id").primaryKey(),
  state: jsonb("state").notNull(),
  feedHash: text("feed_hash").unique(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertCalendarAccountSchema = createInsertSchema(calendarAccounts);
export type CalendarAccount = typeof calendarAccounts.$inferSelect;
