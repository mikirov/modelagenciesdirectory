const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Railway signs its own database certificate, so "require" encrypts without checking who signed it. An address that asks for verify-full keeps it. */
export function databaseSsl(url: string): { ssl?: "require" } {
  const { hostname, searchParams } = new URL(url);
  if (LOOPBACK.has(hostname) || searchParams.get("sslmode") === "verify-full") return {};
  return { ssl: "require" };
}
