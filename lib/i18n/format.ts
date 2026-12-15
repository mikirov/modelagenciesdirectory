import { getFormatter } from "next-intl/server";
import type { Actor } from "@/lib/permissions/check";

/** Dates in the member's own time zone. Stored values stay in UTC. */
export async function dateFormat(actor?: Pick<Actor, "timeZone"> | null) {
  const format = await getFormatter();
  const timeZone = actor?.timeZone ?? "UTC";
  return {
    date: (value: Date) => format.dateTime(value, { day: "numeric", month: "long", year: "numeric", timeZone }),
    dateTime: (value: Date) => format.dateTime(value, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone }),
    /** For plain calendar dates, which have no time zone. */
    day: (value: string) => format.dateTime(new Date(`${value}T00:00:00Z`), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
    number: (value: number, digits = 0) => format.number(value, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  };
}
