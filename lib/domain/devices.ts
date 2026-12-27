import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import { getAuth } from "@/lib/auth/server";
import { pushDevices } from "@/lib/db/schema";
import { DomainError } from "./errors";

const token = z.string().trim().min(16).max(4096);

export const deviceOperations = [
  op({
    method: "POST", path: "/devices", tag: "Account", summary: "Register this phone for push notifications", auth: "user", output: dto.emptyDto, limit: { max: 30, windowSeconds: 86_400 },
    input: z.object({ platform: f.choice(["ios", "android"] as const), token }),
    handler: async ({ db, actor, input, request }) => {
      const current = await getAuth().api.getSession({ headers: request.headers });
      if (!current) throw new DomainError("not_signed_in");
      const values = { userId: actor.userId, sessionId: current.session.id, platform: input.platform };
      await db.insert(pushDevices).values({ ...values, token: input.token }).onConflictDoUpdate({ target: pushDevices.token, set: values });
    },
  }),
  op({
    method: "DELETE", path: "/devices", tag: "Account", summary: "Stop push notifications to this phone", auth: "user", output: dto.emptyDto, input: z.object({ token }),
    handler: async ({ db, actor, input }) => {
      await db.delete(pushDevices).where(and(eq(pushDevices.userId, actor.userId), eq(pushDevices.token, input.token)));
    },
  }),
];
