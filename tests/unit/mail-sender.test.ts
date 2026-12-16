import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { senderFor, setting } from "@/lib/mail/sender";

const user = "mad@modelagenciesdirectory.com";

describe("senderFor", () => {
  test("a matching MAIL_FROM keeps its name", () => {
    expect(senderFor(user, "MAD. <mad@modelagenciesdirectory.com>")).toEqual({ name: "MAD.", address: user });
    expect(senderFor(user, "Model Agencies <MAD@ModelAgenciesDirectory.com>")).toEqual({ name: "Model Agencies", address: user });
  });

  test("a quoted display name loses its quotes", () => {
    expect(senderFor(user, '"MAD. Team" <mad@modelagenciesdirectory.com>')).toEqual({ name: "MAD. Team", address: user });
  });

  test("an empty MAIL_FROM sends as MAD. from the login", () => {
    expect(senderFor(user)).toEqual({ name: "MAD.", address: user });
    expect(senderFor(user, "")).toEqual({ name: "MAD.", address: user });
    expect(senderFor(user, user)).toEqual({ name: "MAD.", address: user });
  });

  test("a different address still sends from the login, and warns once", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    expect(senderFor(user, "MAD. <no-reply@modelagenciesdirectory.com>")).toEqual({ name: "MAD.", address: user });
    expect(senderFor(user, "no-reply@modelagenciesdirectory.com")).toEqual({ name: "MAD.", address: user });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("[mail] MAIL_FROM uses a different address than SMTP_USER, so mail is sent from SMTP_USER.");
    warn.mockRestore();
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
