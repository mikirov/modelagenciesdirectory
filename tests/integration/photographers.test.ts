import { beforeEach, describe, expect, test } from "bun:test";
import { schema } from "@/lib/db";
import { db, makeUser, reset } from "./setup";

beforeEach(reset);

describe("photographer profile defaults", () => {
  test("an approved photographer is visible to members by default", async () => {
    const userId = await makeUser({ roles: ["photographer"] });
    const [row] = await db.insert(schema.photographerProfiles).values({
      userId, professionalName: "Sample Photographer", country: "BG", city: "Sofia", portfolioUrl: "https://portfolio.example.test",
    }).returning();
    expect(row!.visibility).toBe("members");
  });
});
