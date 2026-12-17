import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { db, makeUser, reset } from "./setup";

beforeEach(reset);

describe("passkeys", () => {
  test("a passkey is stored and removed with its user", async () => {
    const userId = await makeUser();
    await db.insert(schema.passkeys).values({
      id: "passkey-1", name: "Laptop", publicKey: "public-key", userId, credentialID: "credential-1",
      counter: 0, deviceType: "singleDevice", backedUp: false, transports: "internal", aaguid: "00000000-0000-0000-0000-000000000000",
    });

    const [saved] = await db.select().from(schema.passkeys).where(eq(schema.passkeys.id, "passkey-1"));
    expect(saved).toMatchObject({
      id: "passkey-1", name: "Laptop", publicKey: "public-key", userId, credentialID: "credential-1",
      counter: 0, deviceType: "singleDevice", backedUp: false, transports: "internal", aaguid: "00000000-0000-0000-0000-000000000000",
    });
    expect(saved?.createdAt).toBeInstanceOf(Date);

    await db.delete(schema.users).where(eq(schema.users.id, userId));
    const left = await db.select().from(schema.passkeys).where(eq(schema.passkeys.id, "passkey-1"));
    expect(left).toHaveLength(0);
  });

  test("the passkey plugin is enabled on the auth handler", async () => {
    const { getAuth } = await import("@/lib/auth/server");
    const response = await getAuth().handler(new Request("http://localhost:3000/api/auth/passkey/list-user-passkeys"));
    expect(response.status).toBe(401);
  });
});
