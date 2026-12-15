import type { z } from "zod";
import type { Database } from "@/lib/db";
import type { Settings } from "@/lib/domain/settings";
import type { Actor, StaffArea } from "@/lib/permissions/check";

export type Method = "GET" | "POST" | "PATCH" | "DELETE";

export interface OpContext<I> {
  db: Database;
  settings: Settings;
  actor: Actor;
  input: I;
  params: Record<string, string>;
  request: Request;
}

export interface Operation {
  method: Method;
  /** Path under /api/v1, with parameters as :name. */
  path: string;
  tag: string;
  summary: string;
  /**
   * user: signed in with a confirmed email. The handler checks capabilities.
   * staff: the named area, always with two-factor sign-in.
   */
  auth: "public" | "user" | { staff: StaffArea };
  input?: z.ZodType;
  limit?: { max: number; windowSeconds: number };
  multipart?: boolean;
  handler: (ctx: OpContext<never>) => Promise<unknown>;
}

/** Keeps the handler's input typed from its schema. */
export function op<S extends z.ZodType = z.ZodType<Record<string, never>>>(
  definition: Omit<Operation, "handler" | "input"> & { input?: S; handler: (ctx: OpContext<z.output<S>>) => Promise<unknown> },
): Operation {
  return definition as unknown as Operation;
}
