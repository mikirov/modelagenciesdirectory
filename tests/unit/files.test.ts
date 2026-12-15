import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import { safeNext } from "@/lib/auth/next-path";
import { checkFileLink, decryptFile, encryptFile, fileLink } from "@/lib/files/crypto";
import { cleanUpload, detectKind } from "@/lib/files/inspect";

process.env.FILE_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.BETTER_AUTH_SECRET = "unit-tests-only";

describe("file encryption", () => {
  const plain = Buffer.from("synthetic contract text");
  test("stored bytes are unreadable and open again with the right record", () => {
    const { sealed, wrappedKey, keyId } = encryptFile(plain, "identity/1");
    expect(sealed.includes(plain)).toBe(false);
    expect(decryptFile(sealed, { storageKey: "identity/1", wrappedKey, keyId }).equals(plain)).toBe(true);
  });
  test("changed bytes, a swapped record or a different key all fail", () => {
    const { sealed, wrappedKey, keyId } = encryptFile(plain, "identity/1");
    const changed = Buffer.from(sealed);
    changed[changed.length - 1]! ^= 1;
    expect(() => decryptFile(changed, { storageKey: "identity/1", wrappedKey, keyId })).toThrow();
    expect(() => decryptFile(sealed, { storageKey: "identity/2", wrappedKey, keyId })).toThrow();
    expect(() => decryptFile(sealed, { storageKey: "identity/1", wrappedKey, keyId: "other" })).toThrow();
  });
  test("the same file is never encrypted to the same bytes", () => {
    expect(encryptFile(plain, "a").sealed.equals(encryptFile(plain, "a").sealed)).toBe(false);
  });
});

describe("short-lived links", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");
  const query = new URL(fileLink("f1", "u1", now), "http://x").searchParams;
  const check = (file: string, user: string, at: number, s = query.get("s")) => checkFileLink(file, user, query.get("e"), s, at);
  test("works for the right person within a minute", () => expect(check("f1", "u1", now + 59_000)).toBe(true));
  test("expires", () => expect(check("f1", "u1", now + 61_000)).toBe(false));
  test("does not work for someone else, another file or a forged signature", () => {
    expect(check("f1", "u2", now)).toBe(false);
    expect(check("f2", "u1", now)).toBe(false);
    expect(check("f1", "u1", now, "forged")).toBe(false);
    expect(check("f1", "u1", now, null)).toBe(false);
  });
});

describe("uploads", () => {
  test("the type comes from the contents, not the name", () => {
    expect(detectKind(Buffer.from("%PDF-1.7"))?.type).toBe("application/pdf");
    expect(detectKind(Buffer.from("<script>alert(1)</script>"))).toBeNull();
    expect(detectKind(Buffer.from("MZ\x90\x00"))).toBeNull();
    expect(detectKind(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
  });
  test("location data is removed from photos", async () => {
    const photo = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#b49a70" } })
      .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "42/1 41/1 0/1" } }).jpeg().toBuffer();
    expect((await sharp(photo).metadata()).exif).toBeDefined();
    const { data } = await cleanUpload(photo, true);
    expect((await sharp(data).metadata()).exif).toBeUndefined();
  });
  test("something that only starts like an image is refused", async () => {
    const fake = Buffer.concat([Buffer.from([0x89]), Buffer.from("PNG\r\n\x1a\n<?php ?>")]);
    expect(cleanUpload(fake, false)).rejects.toMatchObject({ code: "file_type" });
    expect(cleanUpload(Buffer.from("%PDF-1.7"), true)).rejects.toMatchObject({ code: "file_type" });
  });
});

describe("return address after sign-in", () => {
  test("only paths on this site", () => {
    expect(safeNext("/app/reviews?x=1")).toBe("/app/reviews?x=1");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/a\nb", undefined]) expect(safeNext(bad)).toBe("/app");
  });
});
