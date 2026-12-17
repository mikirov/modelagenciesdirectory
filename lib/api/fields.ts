import { z } from "zod";
import { isIsoDate, today } from "@/lib/domain/dates";
import type { ErrorCode } from "@/lib/domain/errors";
import { isCountry } from "@/lib/domain/countries";

/** Zod messages carry error codes; the API turns them into readable text. */
export const code = (value: ErrorCode) => value;

export const text = (max: number, min = 1) =>
  z.string({ error: code("required") }).trim().min(1, code("required")).min(min, code("too_short")).max(max, code("too_long"));
export const optionalText = (max: number) => z.string().trim().max(max, code("too_long")).optional().transform((v) => v || null);

const httpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.includes(".") && !url.username;
  } catch {
    return false;
  }
};
export const url = z.string({ error: code("required") }).trim().min(1, code("required")).max(500, code("too_long")).refine(httpUrl, code("bad_url"));
export const optionalUrl = z.string().trim().max(500, code("too_long")).optional()
  .refine((value) => !value || httpUrl(value), code("bad_url")).transform((v) => v || null);

export const email = z.string({ error: code("required") }).trim().toLowerCase().max(254, code("too_long")).pipe(z.email(code("bad_email")));
export const isoDate = z.string({ error: code("required") }).refine(isIsoDate, code("bad_date"));
export const pastDate = isoDate.refine((value) => value <= today(), code("date_in_future"));
export const optionalDate = z.string().optional().refine((value) => !value || isIsoDate(value), code("bad_date")).transform((v) => v || null);
export const country = z.string({ error: code("required") }).refine(isCountry, code("bad_country"));
export const choice = <T extends string>(values: readonly T[]) => z.enum(values as [T, ...T[]], { error: code("bad_choice") });
export const agree = z.literal(true, { error: code("must_agree") });
export const uuid = z.uuid(code("not_found"));
export const files = z.array(z.uuid(code("bad_file"))).max(10, code("bad_file"));
export const singleFile = z.array(z.uuid(code("bad_file"))).max(1, code("bad_file")).default([]);
export const imagePatch = z.array(z.uuid(code("bad_file"))).max(1, code("bad_file")).optional();
export const requiredFiles = z.array(z.uuid(code("bad_file")), { error: code("files_required") }).min(1, code("files_required")).max(10, code("bad_file"));
export const reason = text(2000, 10);
