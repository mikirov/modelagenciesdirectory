import type { z } from "zod";
import { DomainError, type ErrorCode } from "@/lib/domain/errors";
import errors from "@/messages/en/errors";

const isCode = (value: string): value is ErrorCode => value in errors;

/** Validates, and reports each problem against its field with a readable code. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields: Record<string, ErrorCode> = {};
  for (const issue of result.error.issues) {
    const name = String(issue.path[0] ?? "form");
    fields[name] ??= isCode(issue.message) ? issue.message : "required";
  }
  throw new DomainError("invalid", fields);
}
