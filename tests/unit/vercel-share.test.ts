import { expect, test } from "bun:test";
import { withVercelShare } from "@/lib/auth/vercel-share";

const host = "staging.modelagenciesdirectory.com";
const token = "y0Dc8UOzqb8pHbSmZCB15GDX5kWWxkPn";

const jwt = (claims: Record<string, unknown>): string =>
  `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`;
const requestWith = (cookie?: string): Request =>
  new Request(`https://${host}/api/auth/sign-up/email`, cookie ? { headers: { cookie } } : undefined);
const verification = `https://${host}/api/auth/verify-email?token=abc&callbackURL=%2Fapp%2Fapply`;
const callbackOf = (url: string): string | null => new URL(url).searchParams.get("callbackURL");

test("carries the deployment share token into the verification link and its callback", () => {
  const link = withVercelShare(verification, requestWith(`_vercel_jwt=${jwt({ bypass: token, aud: host })}`));
  const parsed = new URL(link);
  expect(parsed.searchParams.get("_vercel_share")).toBe(token);
  expect(callbackOf(link)).toBe(`/app/apply?_vercel_share=${token}`);
  expect(parsed.searchParams.get("token")).toBe("abc");
});

test("finds the Vercel cookie among other cookies", () => {
  const request = requestWith(`other=1; _vercel_jwt=${jwt({ bypass: token, aud: host })}; theme=dark`);
  expect(new URL(withVercelShare(verification, request)).searchParams.get("_vercel_share")).toBe(token);
});

test("leaves the link unchanged without the cookie or without a bypass claim", () => {
  expect(withVercelShare(verification)).toBe(verification);
  expect(withVercelShare(verification, requestWith("other=1"))).toBe(verification);
  expect(withVercelShare(verification, requestWith(`_vercel_jwt=${jwt({ sub: "user@example.test", aud: host })}`))).toBe(verification);
});

test("ignores a token issued for another host", () => {
  const request = requestWith(`_vercel_jwt=${jwt({ bypass: token, aud: "other.example.test" })}`);
  expect(withVercelShare(verification, request)).toBe(verification);
});

test("ignores an expired token", () => {
  const request = requestWith(`_vercel_jwt=${jwt({ bypass: token, aud: host, exp: Math.floor(Date.now() / 1000) - 60 })}`);
  expect(withVercelShare(verification, request)).toBe(verification);
});

test("tolerates a malformed cookie or link", () => {
  const request = requestWith("_vercel_jwt=not.a.jwt");
  expect(withVercelShare(verification, request)).toBe(verification);
  expect(withVercelShare("not a url", requestWith(`_vercel_jwt=${jwt({ bypass: token, aud: host })}`))).toBe("not a url");
});

test("does not leak the token into a callback on another origin", () => {
  const link = withVercelShare(`https://${host}/api/auth/verify-email?token=abc&callbackURL=${encodeURIComponent("https://elsewhere.example.test/app")}`, requestWith(`_vercel_jwt=${jwt({ bypass: token, aud: host })}`));
  expect(callbackOf(link)).toBe("https://elsewhere.example.test/app");
  expect(new URL(link).searchParams.get("_vercel_share")).toBe(token);
});

test("adds the token to a reset link with an empty callback", () => {
  const link = withVercelShare(`https://${host}/api/auth/reset-password/abc?callbackURL=`, requestWith(`_vercel_jwt=${jwt({ bypass: token, aud: host })}`));
  expect(new URL(link).searchParams.get("_vercel_share")).toBe(token);
  expect(callbackOf(link)).toBe("");
});

test("never hands the token out on the live site", () => {
  const before = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = "production";
  try {
    expect(withVercelShare(verification, requestWith(`_vercel_jwt=${jwt({ bypass: token, aud: host })}`))).toBe(verification);
  } finally {
    if (before === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = before;
  }
});
