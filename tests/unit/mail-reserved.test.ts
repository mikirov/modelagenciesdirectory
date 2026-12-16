import { describe, expect, test } from "bun:test";
import { isUndeliverable } from "@/lib/mail";

describe("isUndeliverable", () => {
  test("reserved test domains never receive mail", () => {
    for (const address of ["a@example.test", "x@sub.example.test", "b@example.com", "c@example.org", "d@foo.invalid", "e@localhost", "F@EXAMPLE.TEST "]) expect(isUndeliverable(address)).toBe(true);
  });
  test("real domains do", () => {
    for (const address of ["mad@modelagenciesdirectory.com", "someone@gmail.com", "a@testing.com", "b@myexample.com", "c@example.com.au"]) expect(isUndeliverable(address)).toBe(false);
  });
});
