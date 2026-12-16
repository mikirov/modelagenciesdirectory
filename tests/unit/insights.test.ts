import { describe, expect, test } from "bun:test";
import Decimal from "decimal.js";
import { groupStatistics, isSafe, median, type InsightRow } from "@/lib/domain/insights";

const row = (member: number, change: Partial<InsightRow> = {}): InsightRow => ({
  userId: `synthetic-${member}`, agencyId: `agency-${member % 3}`, country: "IT", city: "Milan", category: "runway", currency: "EUR",
  gross: "1000", invoiced: "1000", received: "1000", invoicedOn: "2026-01-01", receivedOn: "2026-01-31", commission: "200", ...change,
});
const members = (count: number, change: (index: number) => Partial<InsightRow> = () => ({})) => Array.from({ length: count }, (_, index) => row(index, change(index)));

describe("median", () => {
  const of = (...values: number[]) => median(values.map((value) => new Decimal(value))).toNumber();
  test("odd, even, unsorted", () => {
    expect(of(3, 1, 2)).toBe(2);
    expect(of(4, 1, 3, 2)).toBe(2.5);
    expect(of(10, 9, 100)).toBe(10);
  });
});

describe("a group is safe to show", () => {
  test("only from the minimum number of different members", () => {
    expect(isSafe(members(4), 5)).toBe(false);
    expect(isSafe(members(5), 5)).toBe(true);
    // Ten reports by four people are still four people.
    expect(isSafe([...members(4), ...members(4), ...members(2)], 5)).toBe(false);
  });
  test("only with two agencies, where agencies are named", () => {
    expect(isSafe(members(6, () => ({ agencyId: "one" })), 5)).toBe(false);
    expect(isSafe(members(6, (index) => ({ agencyId: index === 0 ? "one" : null })), 5)).toBe(false);
    expect(isSafe(members(6, (index) => ({ agencyId: index === 0 ? "one" : "two" })), 5)).toBe(true);
    expect(isSafe(members(6, () => ({ agencyId: null })), 5)).toBe(true);
  });
  test("not when one member supplied more than half", () => {
    const others = members(5).slice(1);
    const same = (count: number) => Array.from({ length: count }, () => row(0));
    expect(isSafe([...others, ...same(4)], 5)).toBe(true); // exactly half
    expect(isSafe([...others, ...same(5)], 5)).toBe(false);
  });
  test("a group of one is never safe, whatever the setting", () => {
    expect(isSafe([row(1, { agencyId: null })], 1)).toBe(false);
    expect(isSafe([], 1)).toBe(false);
  });
});

describe("statistics", () => {
  test("medians, not averages or extremes", () => {
    const rates = ["100", "200", "200", "250", "900"];
    const days = ["2026-01-11", "2026-01-21", "2026-01-31", "2026-02-10", "2026-12-01"];
    const { groups } = groupStatistics(members(5, (index) => ({ commission: rates[index]!, receivedOn: days[index]! })), "country", 5);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ country: "IT", currency: "EUR", commissionRate: 20, daysToPayment: 30, sharePaid: 100, membersAtLeast: 5 });
    expect(JSON.stringify(groups)).not.toMatch(/synthetic|agency-|1000|90\b/);
  });

  test("small groups are not shown, named or counted", () => {
    const result = groupStatistics([...members(6), ...members(4, () => ({ country: "FR", city: "Paris" }))], "country", 5);
    expect(result.groups.map((group) => group.country)).toEqual(["IT"]);
    expect(result.leftOut).toBe("some");
    expect(JSON.stringify(result)).not.toContain("FR");
    // The sentence is the same when nothing was left out, so it gives nothing away.
    expect(groupStatistics(members(6), "country", 5).leftOut).toBe("some");
    expect(groupStatistics(members(3), "country", 5)).toMatchObject({ groups: [], leftOut: "most" });
  });

  test("each figure has to be safe by itself", () => {
    // Six members, but only one invoice is paid: its number of days must not appear.
    const { groups } = groupStatistics(members(6, (index) => (index === 0 ? {} : { received: "0", receivedOn: null })), "country", 5);
    expect(groups[0]).toMatchObject({ daysToPayment: null, sharePaid: 0 });
    // Nobody has sent an invoice, except one.
    const [group] = groupStatistics(members(6, (index) => (index === 0 ? {} : { invoiced: "0", received: "0", invoicedOn: null, receivedOn: null })), "country", 5).groups;
    expect(group).toMatchObject({ commissionRate: 20, daysToPayment: null, sharePaid: null });
  });

  test("currencies are separate groups and never mixed", () => {
    const { groups } = groupStatistics([...members(5), ...members(5, () => ({ currency: "JPY", gross: "100000", commission: "40000" })), ...members(4, () => ({ currency: "USD" }))], "country", 5);
    expect(groups.map((group) => [group.currency, group.commissionRate])).toEqual([["EUR", 20], ["JPY", 40]]);
  });

  test("one grouping at a time, and spelling does not split a city", () => {
    const names = ["São Paulo", "sao paulo", "SAO PAULO", "São Paulo ", "Sao-Paulo"];
    const rows = members(5, (index) => ({ country: "BR", city: names[index]! }));
    const { groups } = groupStatistics(rows, "city", 5);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ city: "São Paulo", country: "BR", category: null });
    expect(groupStatistics(rows, "category", 5).groups[0]).toMatchObject({ category: "runway", country: null, city: null });
    // The same city name in another country is another place.
    expect(groupStatistics([...members(3), ...members(3, () => ({ country: "US" }))], "city", 5).groups).toEqual([]);
  });

  test("group sizes come in steps, never exactly", () => {
    const size = (count: number) => groupStatistics(members(count), "country", 10).groups[0]!.membersAtLeast;
    expect([10, 11, 24, 25, 49, 50].map(size)).toEqual([10, 10, 10, 25, 25, 50]);
  });

  test("a payment before the invoice counts as zero days, and figures are whole numbers", () => {
    const { groups } = groupStatistics(members(5, () => ({ receivedOn: "2025-12-01", commission: "333.33" })), "country", 5);
    expect(groups[0]).toMatchObject({ daysToPayment: 0, commissionRate: 33 });
  });
});
