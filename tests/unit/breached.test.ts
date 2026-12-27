import { createHash } from "node:crypto";
import { afterAll, describe, expect, test } from "bun:test";
import { isBreachedPassword } from "@/lib/auth/breached";

const before = process.env.PASSWORD_BREACH_CHECK;
process.env.PASSWORD_BREACH_CHECK = "";
afterAll(() => void (process.env.PASSWORD_BREACH_CHECK = before));

const PASSWORD = "synthetic-password-1";
const digest = createHash("sha1").update(PASSWORD).digest("hex").toUpperCase();
const answering = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;

describe("leaked passwords", () => {
  test("finds a listed one and ignores padding entries", async () => {
    expect(await isBreachedPassword(PASSWORD, answering(`ABC:1\r\n${digest.slice(5)}:42\r\n`))).toBe(true);
    expect(await isBreachedPassword(PASSWORD, answering(`${digest.slice(5)}:0`))).toBe(false);
  });

  test("sends only five characters, and lets people in when the service is down", async () => {
    let asked = "";
    await isBreachedPassword(PASSWORD, (async (url: string) => { asked = url; return new Response(""); }) as unknown as typeof fetch);
    expect(asked.split("/").at(-1)).toBe(digest.slice(0, 5));
    expect(await isBreachedPassword(PASSWORD, answering("", 503))).toBe(false);
    expect(await isBreachedPassword(PASSWORD, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBe(false);
  });
});
