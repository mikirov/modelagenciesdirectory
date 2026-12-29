import { describe, expect, test } from "bun:test";
import { linkLabel } from "@/lib/ui/links";

describe("linkLabel", () => {
  test("names an Instagram profile by its handle", () => {
    for (const href of ["https://instagram.com/synthetic.agency_1", "https://www.instagram.com/synthetic.agency_1/", "https://instagram.com/synthetic.agency_1?igsh=abc"])
      expect(linkLabel(href)).toBe("@synthetic.agency_1");
  });

  test("names other links, and Instagram links without a profile, by their domain", () => {
    expect(linkLabel("https://www.example.test/about")).toBe("example.test");
    for (const href of ["https://instagram.com", "https://www.instagram.com/p/abc123/", "https://instagram.com/%20"]) expect(linkLabel(href)).toBe("instagram.com");
  });
});
