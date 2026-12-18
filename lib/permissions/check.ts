import type { MemberRole, ReviewTargetType, StaffRole } from "@/lib/domain/constants";
import { DomainError, type ErrorCode } from "@/lib/domain/errors";
import type { Settings } from "@/lib/domain/settings";
import { MATRIX, type Capability } from "./matrix";

export interface Actor {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  suspended: boolean;
  twoFactorEnabled: boolean;
  secondFactorVerified: boolean;
  timeZone: string;
  staffRoles: StaffRole[];
  /** Roles a reviewer granted. Never inferred from profile data. */
  roles: MemberRole[];
  /** The granted roles whose membership is currently active. */
  activeRoles: MemberRole[];
  /** Agencies this person is a verified representative of. */
  agencyIds: string[];
  modelProfileId: string | null;
  hasIndividualProfile: boolean;
  /** Under 18 today, from the private date of birth. */
  isMinor: boolean;
  /** Set only while the guardian is verified and has not withdrawn. */
  guardianRelationshipId: string | null;
}

export type Decision = { allowed: true; role: MemberRole } | { allowed: false; code: ErrorCode };

const deny = (code: ErrorCode): Decision => ({ allowed: false, code });

/** Checks 1 to 4 of the plan: signed in, approved, membership active, role allowed. */
export function decide(actor: Actor | null, capability: Capability, settings: Settings): Decision {
  if (!actor) return deny("not_signed_in");
  if (actor.suspended) return deny("suspended");
  if (!actor.emailVerified) return deny("email_unverified");
  if (actor.roles.length === 0) return deny("not_approved");
  if (actor.isMinor && !actor.guardianRelationshipId) return deny("guardian_required");

  let best: ErrorCode = "role_not_allowed";
  for (const role of actor.roles) {
    const rule = MATRIX[capability][role];
    if (rule === "no") continue;
    if (typeof rule === "object" && settings[rule.setting] !== true) {
      best = "not_configured";
      continue;
    }
    if (rule !== "approved" && !actor.activeRoles.includes(role)) {
      best = "membership_inactive";
      continue;
    }
    return { allowed: true, role };
  }
  return deny(best);
}

export const can = (actor: Actor | null, capability: Capability, settings: Settings): boolean =>
  decide(actor, capability, settings).allowed;

export function authorize(actor: Actor | null, capability: Capability, settings: Settings): MemberRole {
  const decision = decide(actor, capability, settings);
  if (!decision.allowed) throw new DomainError(decision.code);
  return decision.role;
}

export interface ReviewTarget {
  type: ReviewTargetType;
  id: string;
  kind?: "mother" | "local";
  userId?: string;
}

export interface RelationshipFacts {
  userId: string;
  role: MemberRole;
  agencyId: string | null;
  targetAgencyId: string | null;
  targetModelId: string | null;
  targetPhotographerId?: string | null;
  targetBrandId?: string | null;
  status: string;
}

export const REVIEW_CAPABILITY: Record<ReviewTargetType, Capability> = {
  agency: "review_agency", model: "review_model", photographer: "review_photographer", brand: "review_brand",
};

/** Checks 5 and 7: target type, and no self-review or own-organisation review. */
export function checkDirection(actor: Actor, role: MemberRole, target: ReviewTarget): void {
  const capability = REVIEW_CAPABILITY[target.type];
  if (MATRIX[capability][role] !== "relationship") throw new DomainError("relationship_direction");
  if (target.type === "agency") {
    if (actor.agencyIds.includes(target.id)) throw new DomainError("own_organisation");
  } else if (target.type === "model") {
    if (target.userId === actor.userId || target.id === actor.modelProfileId) throw new DomainError("own_organisation");
  } else if (target.userId === actor.userId || target.id === actor.userId) {
    throw new DomainError("own_organisation");
  }
}

export function targetKey(target: Pick<ReviewTarget, "type" | "id">): { targetAgencyId: string | null; targetModelId: string | null; targetPhotographerId: string | null; targetBrandId: string | null } {
  return {
    targetAgencyId: target.type === "agency" ? target.id : null,
    targetModelId: target.type === "model" ? target.id : null,
    targetPhotographerId: target.type === "photographer" ? target.id : null,
    targetBrandId: target.type === "brand" ? target.id : null,
  };
}

/** The whole review rule, including check 6: a verified relationship with this exact target. */
export function authorizeReview(
  actor: Actor | null,
  target: ReviewTarget,
  relationship: RelationshipFacts | null,
  settings: Settings,
): MemberRole {
  const role = authorize(actor, REVIEW_CAPABILITY[target.type], settings);
  checkDirection(actor!, role, target);
  const key = targetKey(target);
  const matches =
    relationship !== null &&
    relationship.userId === actor!.userId &&
    relationship.status === "verified" &&
    ((target.type === "agency" && relationship.targetAgencyId === key.targetAgencyId) ||
      (target.type === "model" && relationship.targetModelId === key.targetModelId) ||
      (target.type === "photographer" && relationship.targetPhotographerId === key.targetPhotographerId) ||
      (target.type === "brand" && relationship.targetBrandId === key.targetBrandId));
  if (!matches) throw new DomainError("relationship_required");
  if (relationship.role !== role) throw new DomainError("relationship_direction");
  return role;
}

// --- Staff ------------------------------------------------------------------

export const STAFF_AREAS = {
  applications: ["membership_reviewer"],
  verification: ["verification_reviewer"],
  relationships: ["verification_reviewer"],
  claims: ["verification_reviewer"],
  moderation: ["content_moderator"],
  cases: ["case_reviewer"],
  reports: ["verification_reviewer"],
  billing: ["billing_admin"],
  users: ["membership_reviewer"],
  abuse: ["content_moderator"],
  support: ["membership_reviewer", "billing_admin"],
  privacy: [],
  audit: [],
  settings: [],
  policies: [],
  staff: [],
} as const satisfies Record<string, readonly StaffRole[]>;
export type StaffArea = keyof typeof STAFF_AREAS;

export function canStaff(actor: Actor | null, area: StaffArea): boolean {
  if (!actor || actor.suspended || !actor.secondFactorVerified) return false;
  if (actor.staffRoles.includes("super_admin")) return true;
  return (STAFF_AREAS[area] as readonly StaffRole[]).some((role) => actor.staffRoles.includes(role));
}

export function authorizeStaff(actor: Actor | null, area: StaffArea): Actor {
  if (!actor) throw new DomainError("not_signed_in");
  if (actor.staffRoles.length > 0 && !actor.secondFactorVerified) throw new DomainError("two_factor_required");
  if (!canStaff(actor, area)) throw new DomainError("staff_only");
  return actor;
}
