import type { MemberRole } from "@/lib/domain/constants";
import type { Actor } from "@/lib/permissions/check";

export function actor(overrides: Partial<Actor> = {}, role?: MemberRole): Actor {
  return {
    userId: "u1", name: "Synthetic Member", email: "member@example.test", emailVerified: true, suspended: false,
    twoFactorEnabled: false, secondFactorVerified: false, timeZone: "UTC", staffRoles: [], roles: role ? [role] : [], activeRoles: role ? [role] : [],
    agencyIds: [], modelProfileId: null, hasIndividualProfile: false, isMinor: false, guardianRelationshipId: null, ...overrides,
  };
}
