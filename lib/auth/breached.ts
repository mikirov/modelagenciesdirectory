import { createHash } from "node:crypto";

const RANGE = "https://api.pwnedpasswords.com/range/";

/**
 * Sends only the first five characters of the password's fingerprint. If the
 * service cannot be reached the password is accepted, so that its outage never
 * stops people signing up or resetting a password.
 */
export async function isBreachedPassword(password: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (process.env.PASSWORD_BREACH_CHECK === "off") return false;
  const digest = createHash("sha1").update(password).digest("hex").toUpperCase();
  try {
    const response = await fetcher(`${RANGE}${digest.slice(0, 5)}`, { headers: { "add-padding": "true" }, signal: AbortSignal.timeout(2500) });
    if (!response.ok) return false;
    const suffix = digest.slice(5);
    return (await response.text()).split("\n").some((line) => {
      const [found, count] = line.trim().split(":");
      return found === suffix && Number(count) > 0;
    });
  } catch {
    return false;
  }
}
