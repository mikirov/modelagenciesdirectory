import { afterEach, describe, expect, test } from "bun:test";
import { senderFor, setting } from "@/lib/mail/sender";

const user = "mad@modelagenciesdirectory.com";

describe("senderFor", () => {
  test("the name and address come from MAIL_FROM", () => {
    expect(senderFor(user, "MAD. <mad@modelagenciesdirectory.com>")).toEqual({ name: "MAD.", address: user });
    expect(senderFor("login@smtp-brevo.com", "MAD. <mad@modelagenciesdirectory.com>")).toEqual({ name: "MAD.", address: user });
    expect(senderFor(user, "Team <no-reply@modelagenciesdirectory.com>")).toEqual({ name: "Team", address: "no-reply@modelagenciesdirectory.com" });
  });

  test("a quoted display name loses its quotes", () => {
    expect(senderFor(user, '"MAD. Team" <mad@modelagenciesdirectory.com>')).toEqual({ name: "MAD. Team", address: user });
  });

  test("a bare address keeps the default name", () => {
    expect(senderFor("login@smtp-brevo.com", "no-reply@modelagenciesdirectory.com")).toEqual({ name: "MAD.", address: "no-reply@modelagenciesdirectory.com" });
  });

  test("a name alone, or nothing, sends from the login", () => {
    expect(senderFor(user, "MAD. Team")).toEqual({ name: "MAD. Team", address: user });
    expect(senderFor(user)).toEqual({ name: "MAD.", address: user });
    expect(senderFor(user, "")).toEqual({ name: "MAD.", address: user });
  });
});

describe("setting", () => {
  const saved = process.env.MAIL_FROM;
  afterEach(() => {
    process.env.MAIL_FROM = saved;
  });

  test("drops surrounding whitespace, line breaks and one pair of quotes", () => {
    for (const [raw, clean] of [
      ["  MAD. <mad@modelagenciesdirectory.com>\n", "MAD. <mad@modelagenciesdirectory.com>"],
      ['"MAD. <mad@modelagenciesdirectory.com>"', "MAD. <mad@modelagenciesdirectory.com>"],
      ["'MAD. <mad@modelagenciesdirectory.com>'\r\n", "MAD. <mad@modelagenciesdirectory.com>"],
      ['"MAD." <mad@modelagenciesdirectory.com>', '"MAD." <mad@modelagenciesdirectory.com>'],
    ] as const) {
      process.env.MAIL_FROM = raw;
      expect(setting("MAIL_FROM")).toBe(clean);
    }
    process.env.MAIL_FROM = "  \n";
    expect(setting("MAIL_FROM")).toBeUndefined();
  });
});
