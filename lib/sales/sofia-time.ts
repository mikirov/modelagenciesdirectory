const ZONE = "Europe/Sofia";
const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE, dateStyle: "short", timeStyle: "medium" });

/** Tax documents carry the local date and time, whatever the server's clock is set to. */
export function sofia(value: Date): { date: string; time: string; month: string } {
  const [date, time] = parts.format(value).split(" ") as [string, string];
  return { date, time, month: date.slice(0, 7) };
}

export const isMonth = (value: string) => /^20[2-9]\d-(0[1-9]|1[0-2])$/.test(value);

export function shiftMonth(month: string, by: number): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
}

function startOf(month: string): Date {
  const midnight = new Date(`${month}-01T00:00:00Z`);
  const shown = new Date(`${sofia(midnight).date}T${sofia(midnight).time}Z`);
  return new Date(midnight.getTime() - (shown.getTime() - midnight.getTime()));
}

export const monthBounds = (month: string) => ({ from: startOf(month), to: startOf(shiftMonth(month, 1)) });
