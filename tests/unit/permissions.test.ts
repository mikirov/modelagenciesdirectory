import { describe, expect, test } from "bun:test";
import { MEMBER_ROLES, STAFF_ROLES, type MemberRole } from "@/lib/domain/constants";
import { DomainError } from "@/lib/domain/errors";
import { defaultSettings, type Settings } from "@/lib/domain/settings";
import { authorizeReview, authorizeStaff, canStaff, decide, STAFF_AREAS, type RelationshipFacts, type ReviewTarget, type StaffArea } from "@/lib/permissions/check";
import { CAPABILITIES, type Capability } from "@/lib/permissions/matrix";
import { actor } from "./helpers";

const closed = defaultSettings();
const open: Settings = {
  ...closed,
  "entitlements.photographer.browse": true, "entitlements.brand_client.browse": true,
  "entitlements.mother_agency.reports": true,
};

/** Specification 4.8, written out by hand: Y yes, N no, C closed until configured. */
const EXPECTED: Record<Capability, string> = {
  //                   freelance represented mother photographer brand
  browse_directory:    "Y Y Y Y Y",
  read_agency_reviews: "Y Y Y Y Y",
  save_and_compare:    "Y Y Y C C",
  browse_models:       "Y Y Y Y Y",
  browse_photographers: "Y Y Y Y Y",
  browse_brands:       "Y Y Y Y Y",
  review_agency:       "Y Y Y Y Y",
  review_model:        "Y Y Y Y Y",
  review_photographer: "Y Y Y Y Y",
  review_brand:        "Y Y Y Y Y",
  submit_report:       "N Y C N N",
  view_insights:       "Y Y Y N N",
  claim_agency:        "N N Y N N",
};

const codeOf = (run: () => unknown): string => {
  try {
    run();
    return "allowed";
  } catch (error) {
    return error instanceof DomainError ? error.code : String(error);
  }
};

describe("permission matrix (4.8)", () => {
  for (const capability of CAPABILITIES) {
    MEMBER_ROLES.forEach((role, index) => {
      const cell = EXPECTED[capability].split(" ")[index];
      test(`${role} ${capability}: ${cell}`, () => {
        const member = actor({}, role);
        expect(decide(member, capability, closed).allowed).toBe(cell === "Y");
        expect(decide(member, capability, open).allowed).toBe(cell !== "N");
        if (cell === "C") expect(decide(member, capability, closed)).toEqual({ allowed: false, code: "not_configured" });
        if (cell === "N") expect(decide(member, capability, open)).toEqual({ allowed: false, code: "role_not_allowed" });
      });
    });
  }
  test("photographers are browsable by the same roles as models", () => {
    expect(CAPABILITIES).toContain("browse_photographers");
  });
  test("all six roles can browse brands, models and photographers and read agency reviews", () => {
    for (const role of MEMBER_ROLES) {
      for (const capability of ["browse_brands", "browse_models", "browse_photographers", "browse_directory", "read_agency_reviews"] as const) {
        expect(decide(actor({}, role), capability, closed).allowed).toBe(true);
      }
    }
  });
});

describe("gates before the role check", () => {
  const cases: Array<[string, Parameters<typeof actor>[0] | null, string]> = [
    ["no session", null, "not_signed_in"],
    ["suspended", { suspended: true }, "suspended"],
    ["email not confirmed", { emailVerified: false }, "email_unverified"],
    ["application not approved", { roles: [], activeRoles: [] }, "not_approved"],
    ["approved but not paid", { activeRoles: [] }, "membership_inactive"],
    ["under 18 without a verified guardian", { isMinor: true }, "guardian_required"],
  ];
  for (const [name, overrides, code] of cases) {
    test(name, () => {
      const member = overrides ? actor({ roles: ["represented_model"], activeRoles: ["represented_model"], ...overrides }) : null;
      expect(decide(member, "browse_directory", open)).toEqual({ allowed: false, code: code as never });
    });
  }
  test("under 18 with a verified guardian is allowed", () => {
    expect(decide(actor({ isMinor: true, guardianRelationshipId: "g1" }, "represented_model"), "browse_directory", open).allowed).toBe(true);
  });
  test("claiming a listing needs approval but not payment", () => {
    expect(decide(actor({ roles: ["mother_agency"], activeRoles: [] }), "claim_agency", closed).allowed).toBe(true);
  });
});

describe("review directions (6.3)", () => {
  const targets: Record<string, ReviewTarget> = {
    mother: { type: "agency", id: "a-mother", kind: "mother" },
    model: { type: "model", id: "m1", userId: "other" },
    photographer: { type: "photographer", id: "p1", userId: "other" },
    brand: { type: "brand", id: "b1", userId: "other" },
  };
  const ALLOWED: Record<MemberRole, string[]> = {
    freelance_model: ["mother", "model", "photographer", "brand"], represented_model: ["mother", "model", "photographer", "brand"],
    mother_agency: ["mother", "model", "photographer", "brand"], photographer: ["mother", "model", "photographer", "brand"],
    brand_client: ["mother", "model", "photographer", "brand"],
  };
  const relationship = (role: MemberRole, target: ReviewTarget, overrides: Partial<RelationshipFacts> = {}): RelationshipFacts => ({
    userId: "u1", role, agencyId: null, status: "verified",
    targetAgencyId: target.type === "agency" ? target.id : null, targetModelId: target.type === "model" ? target.id : null,
    targetPhotographerId: target.type === "photographer" ? target.id : null, targetBrandId: target.type === "brand" ? target.id : null, ...overrides,
  });

  for (const role of MEMBER_ROLES) {
    for (const [name, target] of Object.entries(targets)) {
      const allowed = ALLOWED[role].includes(name);
      test(`${role} -> ${name}: ${allowed ? "allowed" : "blocked"}`, () => {
        const result = codeOf(() => authorizeReview(actor({}, role), target, relationship(role, target), open));
        if (allowed) expect(result).toBe("allowed");
        else expect(result).not.toBe("allowed");
      });
    }
  }

  const member = actor({}, "represented_model");
  const target = targets.mother!;
  test("no relationship", () => expect(codeOf(() => authorizeReview(member, target, null, open))).toBe("relationship_required"));
  test("relationship not verified yet", () =>
    expect(codeOf(() => authorizeReview(member, target, relationship("represented_model", target, { status: "pending" }), open))).toBe("relationship_required"));
  test("someone else's relationship", () =>
    expect(codeOf(() => authorizeReview(member, target, relationship("represented_model", target, { userId: "u2" }), open))).toBe("relationship_required"));
  test("relationship with a different agency", () =>
    expect(codeOf(() => authorizeReview(member, target, relationship("represented_model", target, { targetAgencyId: "elsewhere" }), open))).toBe("relationship_required"));
  test("own organisation", () =>
    expect(codeOf(() => authorizeReview(actor({ agencyIds: ["a-mother"] }, "represented_model"), target, relationship("represented_model", target), open))).toBe("own_organisation"));
  test("own model profile", () =>
    expect(codeOf(() => authorizeReview(actor({ modelProfileId: "m1" }, "photographer"), targets.model!, relationship("photographer", targets.model!), open))).toBe("own_organisation"));
});

describe("staff areas", () => {
  test("a strong session is always required", () => {
    expect(canStaff(actor({ staffRoles: ["super_admin"] }), "audit")).toBe(false);
    expect(canStaff(actor({ staffRoles: ["super_admin"], twoFactorEnabled: true }), "audit")).toBe(false);
    expect(canStaff(actor({ staffRoles: ["super_admin"], twoFactorEnabled: true, secondFactorVerified: true }), "audit")).toBe(true);
    expect(canStaff(actor({ staffRoles: ["super_admin"], twoFactorEnabled: false, secondFactorVerified: true }), "audit")).toBe(true);
  });
  test("authorizeStaff refuses a weak session for a staff account", () => {
    const weak = actor({ staffRoles: ["membership_reviewer"], twoFactorEnabled: true });
    expect(codeOf(() => authorizeStaff(weak, "applications"))).toBe("two_factor_required");
    expect(codeOf(() => authorizeStaff({ ...weak, secondFactorVerified: true }, "applications"))).toBe("allowed");
    expect(codeOf(() => authorizeStaff(actor({}, "represented_model"), "applications"))).toBe("staff_only");
  });
  test("members are never staff", () => {
    for (const role of MEMBER_ROLES) expect(canStaff(actor({ twoFactorEnabled: true, secondFactorVerified: true }, role), "applications")).toBe(false);
  });
  test("billing cannot moderate and moderators cannot see billing", () => {
    const as = (role: (typeof STAFF_ROLES)[number], area: StaffArea) => canStaff(actor({ staffRoles: [role], twoFactorEnabled: true, secondFactorVerified: true }), area);
    expect(as("billing_admin", "moderation")).toBe(false);
    expect(as("billing_admin", "cases")).toBe(false);
    expect(as("content_moderator", "billing")).toBe(false);
    expect(as("case_reviewer", "billing")).toBe(false);
  });
  test("settings, audit, policies and staff are for super admins only", () => {
    for (const area of ["settings", "audit", "policies", "staff", "privacy"] as const) expect(STAFF_AREAS[area]).toEqual([]);
  });
});
