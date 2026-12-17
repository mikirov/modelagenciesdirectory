import type errors from "@/messages/en/errors";

export type ErrorCode = keyof typeof errors;

const STATUS: Partial<Record<ErrorCode, number>> = {
  not_open: 503,
  not_signed_in: 401,
  not_found: 404,
  rate_limited: 429,
  invalid: 422,
  conflict: 409,
  already_exists: 409,
  role_exists: 409,
  application_exists: 409,
  wrong_state: 409,
  has_staff_role: 409,
  last_super_admin: 409,
  draft_exists: 409,
  policy_published: 409,
};

/** A refusal with a code the interface can translate. Anything else is a bug. */
export class DomainError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    /** Field name to error code. */
    readonly fields?: Record<string, ErrorCode>,
  ) {
    super(code);
    this.name = "DomainError";
    this.status = STATUS[code] ?? (fields ? 422 : 403);
  }
}

export const invalidField = (field: string, code: ErrorCode) => new DomainError("invalid", { [field]: code });
