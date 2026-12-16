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
  /** What the answer contains, from lib/api/dto.ts. Anything else is removed before sending. */
  output: z.ZodType;
  limit?: { max: number; windowSeconds: number };
  multipart?: boolean;
  handler: (ctx: OpContext<never>) => Promise<unknown>;
}

/** The same operation, with its request and response kept as types for lib/api/types.ts. */
export interface TypedOperation<M extends Method, P extends string, I extends z.ZodType, O extends z.ZodType> extends Operation {
  method: M;
  path: P;
  /** Exists only for the compiler. */
  readonly types?: { request: z.input<I>; response: z.output<O> };
}

/** An operation that answers with nothing does not have to return anything. */
type Answer<O extends z.ZodType> = z.output<O> extends Record<string, never> ? void | undefined : z.input<O>;

/** Ties the handler to its schemas: the input it receives and the answer it has to give. */
export function op<const M extends Method, const P extends string, O extends z.ZodType, S extends z.ZodType = z.ZodType<Record<string, never>, Record<string, never>>>(
  definition: Omit<Operation, "handler" | "input" | "output" | "method" | "path"> & { method: M; path: P; input?: S; output: O; handler: (ctx: OpContext<z.output<S>>) => Promise<Answer<O>> },
): TypedOperation<M, P, S, O> {
  return definition as unknown as TypedOperation<M, P, S, O>;
}
