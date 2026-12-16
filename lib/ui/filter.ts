import { z } from "zod";
import type { Query } from "@/lib/ui/query";

export function readFilter<T extends z.ZodType>(schema: T, query: Query): z.output<T> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) if (typeof value === "string" && value !== "") clean[key] = value;
  const result = schema.safeParse(clean);
  if (result.success) return result.data;
  for (const issue of result.error.issues) delete clean[String(issue.path[0])];
  return schema.parse(clean);
}
