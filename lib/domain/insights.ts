import "server-only";
import { eq } from "drizzle-orm";
import Decimal from "decimal.js";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import type { Db } from "@/lib/db";
import { bookingRecords, financialReportItems, financialReports } from "@/lib/db/schema";
import { authorize } from "@/lib/permissions/check";
import { daysBetween } from "./dates";
import type { Settings } from "./settings";

/**
 * Industry statistics. They are built so that nobody can be recognised:
 *
 * 1. Only reports with the status "verified" count.
 * 2. Everything is closed until an administrator sets the minimum group size
 *    (insights.minimum_group). There is no built-in default.
 * 3. One grouping at a time: country, city or job category. Filters cannot be
 *    combined, because narrowing down step by step would single people out.
 * 4. Each currency is its own group. Amounts are never converted, and no
 *    amount of money is ever shown, only rates and days.
 * 5. A figure is shown only if the reports behind that figure come from at
 *    least the minimum number of DIFFERENT members, and, where any of them
 *    names an agency, from at least 2 different agencies.
 * 6. A figure is hidden when one member supplied more than half of its reports.
 *    Otherwise it would mostly describe that member.
 * 7. Rules 5 and 6 are applied to each figure separately. Ten reports can
 *    contain a single paid invoice, and its number of days must not appear.
 * 8. Medians only. Highest and lowest values belong to one person. Medians are
 *    rounded to whole numbers, so they do not repeat one exact transaction.
 * 9. Group sizes are given as "at least", in steps. Exact counts would show
 *    when one report was added, and its values could then be worked out.
 * 10. Hidden groups are never named or counted. Readers are told that "some"
 *     reports may be left out, or "most" when that is more than half. This
 *     sentence is the same whether nothing or a little was left out.
 */
export const GROUPINGS = ["country", "city", "category"] as const;
export type Grouping = (typeof GROUPINGS)[number];

/** The only facts the statistics read. Nothing here can be shown on its own. */
export interface InsightRow {
  userId: string;
  agencyId: string | null;
  country: string;
  city: string;
  category: string;
  currency: string;
  gross: string;
  invoiced: string;
  received: string;
  invoicedOn: string | null;
  receivedOn: string | null;
  /** Agency and partner agency commission together. */
  commission: string;
}

export interface InsightGroup {
  key: string;
  country: string | null;
  city: string | null;
  category: string | null;
  currency: string;
  /** Percent of the gross booking value. */
  commissionRate: number;
  /** null when too few of the group's reports are paid in full. */
  daysToPayment: number | null;
  /** Percent of the invoiced amount. null when too few are invoiced. */
  sharePaid: number | null;
  /** "At least this many members", never the exact number. */
  membersAtLeast: number;
}
export type Insights = { state: "closed" } | { state: "open"; minimum: number; groups: InsightGroup[]; leftOut: "some" | "most" };

const MINIMUM_AGENCIES = 2;
const STEPS = [25, 50, 100, 250, 500, 1000];

export function median(values: Decimal[]): Decimal {
  const sorted = [...values].sort((a, b) => a.cmp(b));
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : sorted[middle - 1]!.plus(sorted[middle]!).div(2);
}

/** Rules 5 and 6. Exported so each rule can be tested on its own. */
export function isSafe(rows: Array<Pick<InsightRow, "userId" | "agencyId">>, minimum: number): boolean {
  const perMember = new Map<string, number>();
  for (const row of rows) perMember.set(row.userId, (perMember.get(row.userId) ?? 0) + 1);
  if (perMember.size < Math.max(minimum, 2)) return false;
  if (Math.max(...perMember.values()) * 2 > rows.length) return false;
  const agencies = new Set(rows.flatMap((row) => row.agencyId ?? []));
  return agencies.size === 0 || agencies.size >= MINIMUM_AGENCIES;
}

/** "São Paulo", "sao paulo " and "SAO PAULO" are one city. */
const cityKey = (city: string) => city.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const keyOf = (row: InsightRow, by: Grouping) => [row.currency, by === "category" ? row.category : row.country, by === "city" ? cityKey(row.city) : ""].join("|");

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value.trim(), (counts.get(value.trim()) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
}

/** Pure, so every rule can be tested without a database. */
export function groupStatistics(rows: InsightRow[], by: Grouping, minimum: number): Extract<Insights, { state: "open" }> {
  const buckets = new Map<string, InsightRow[]>();
  for (const row of rows) {
    if (!new Decimal(row.gross).gt(0)) continue;
    const key = keyOf(row, by);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }
  const figure = (group: InsightRow[], value: (row: InsightRow) => Decimal): number | null =>
    isSafe(group, minimum) ? median(group.map(value)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() : null;

  let shown = 0;
  const groups: InsightGroup[] = [];
  for (const [key, group] of buckets) {
    const commissionRate = figure(group, (row) => new Decimal(row.commission).div(row.gross).times(100));
    if (commissionRate === null) continue;
    shown += group.length;
    const invoiced = group.filter((row) => new Decimal(row.invoiced).gt(0));
    const paid = invoiced.filter((row) => row.invoicedOn && row.receivedOn && new Decimal(row.received).gte(row.invoiced));
    const members = new Set(group.map((row) => row.userId)).size;
    const first = group[0]!;
    groups.push({
      key, currency: first.currency, country: by === "category" ? null : first.country, city: by === "city" ? mostCommon(group.map((row) => row.city)) : null, category: by === "category" ? first.category : null,
      commissionRate,
      // Money paid before the invoice counts as paid at once.
      daysToPayment: figure(paid, (row) => new Decimal(Math.max(0, daysBetween(row.invoicedOn!, row.receivedOn!)))),
      sharePaid: figure(invoiced, (row) => new Decimal(row.received).div(row.invoiced).times(100)),
      membersAtLeast: [minimum, ...STEPS].filter((step) => step >= minimum && step <= members).at(-1)!,
    });
  }
  groups.sort((a, b) => a.currency.localeCompare(b.currency) || a.key.localeCompare(b.key));
  return { state: "open", minimum, groups, leftOut: (rows.length - shown) * 2 > rows.length ? "most" : "some" };
}

/** Call only for people who hold view_insights. */
export async function loadInsights(db: Db, settings: Settings, by: Grouping): Promise<Insights> {
  const minimum = settings["insights.minimum_group"];
  if (minimum === null) return { state: "closed" };
  const [rows, commissions] = await Promise.all([
    db.select({
      id: financialReports.id, userId: financialReports.userId, agencyId: bookingRecords.agencyId, country: bookingRecords.country, city: bookingRecords.city, category: bookingRecords.category, currency: financialReports.currency,
      gross: financialReports.grossAmount, invoiced: financialReports.invoicedAmount, received: financialReports.receivedAmount, invoicedOn: financialReports.invoicedOn, receivedOn: financialReports.receivedOn,
    }).from(financialReports).innerJoin(bookingRecords, eq(bookingRecords.id, financialReports.bookingId)).where(eq(financialReports.status, "verified")),
    db.select({ reportId: financialReportItems.reportId, category: financialReportItems.category, amount: financialReportItems.amount }).from(financialReportItems)
      .innerJoin(financialReports, eq(financialReports.id, financialReportItems.reportId)).where(eq(financialReports.status, "verified")),
  ]);
  const perReport = new Map<string, Decimal>();
  for (const item of commissions) {
    if (item.category === "agency_commission" || item.category === "partner_commission") perReport.set(item.reportId, (perReport.get(item.reportId) ?? new Decimal(0)).plus(item.amount));
  }
  return groupStatistics(rows.map(({ id, ...row }) => ({ ...row, commission: (perReport.get(id) ?? new Decimal(0)).toFixed() })), by, minimum);
}

export const insightOperations = [
  op({
    method: "GET", path: "/insights", tag: "Insights", summary: "Medians from verified reports, only for groups large enough that nobody can be recognised", auth: "user", output: dto.insightsDto,
    input: z.object({ by: z.enum(GROUPINGS).default("country") }),
    handler: async ({ db, actor, settings, input }) => {
      authorize(actor, "view_insights", settings);
      return loadInsights(db, settings, input.by);
    },
  }),
];
