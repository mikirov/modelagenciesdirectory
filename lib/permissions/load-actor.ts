import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import {
  agencyRepresentatives, applications, brandClientProfiles, guardianRelationships, memberships, modelPrivate, modelProfiles,
  photographerProfiles, staffRoles, userRoles, users,
} from "@/lib/db/schema";
import { ADULT_AGE, ROLE_PRODUCT } from "@/lib/domain/constants";
import { ageOn, today } from "@/lib/domain/dates";
import { isFree, type Settings } from "@/lib/domain/settings";
import type { Actor } from "./check";

type MembershipRow = Pick<typeof memberships.$inferSelect, "status" | "pastDueSince">;

/** Whether a membership grants access right now, including any configured grace period. */
export function membershipGrantsAccess(row: MembershipRow | undefined, settings: Settings, now = new Date()): boolean {
  if (!row) return false;
  if (row.status === "active") return true;
  const grace = settings["billing.grace_days"];
  if (row.status !== "past_due" || !grace || !row.pastDueSince) return false;
  return now.getTime() < row.pastDueSince.getTime() + grace * 86_400_000;
}

/** Reads everything access decisions depend on, fresh from the database on each request. */
export async function loadActor(
  db: Db, userId: string, settings: Settings, auth?: { secondFactorVerified?: boolean },
): Promise<Actor | null> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) return null;

  const [roles, staff, members, agencies, model, photographer, brand, birth, guardian] = await Promise.all([
    db.select({ role: userRoles.role }).from(userRoles).where(and(eq(userRoles.userId, userId), isNull(userRoles.revokedAt))),
    db.select({ role: staffRoles.role }).from(staffRoles).where(eq(staffRoles.userId, userId)),
    db.select().from(memberships).where(eq(memberships.userId, userId)),
    db.select({ id: agencyRepresentatives.agencyId }).from(agencyRepresentatives)
      .where(and(eq(agencyRepresentatives.userId, userId), isNull(agencyRepresentatives.revokedAt))),
    db.select({ id: modelProfiles.id, dateOfBirth: modelPrivate.dateOfBirth }).from(modelProfiles)
      .leftJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id)).where(eq(modelProfiles.userId, userId)).limit(1),
    db.select({ userId: photographerProfiles.userId }).from(photographerProfiles).where(eq(photographerProfiles.userId, userId)).limit(1),
    db.select({ userId: brandClientProfiles.userId }).from(brandClientProfiles).where(eq(brandClientProfiles.userId, userId)).limit(1),
    db.select({ dateOfBirth: applications.dateOfBirth }).from(applications)
      .where(and(eq(applications.userId, userId), inArray(applications.role, ["freelance_model", "represented_model"]))),
    db.select({ id: guardianRelationships.id }).from(guardianRelationships)
      .where(and(eq(guardianRelationships.minorUserId, userId), eq(guardianRelationships.status, "verified"))).limit(1),
  ]);

  // The youngest recorded age wins, so a second application cannot lift the safeguards.
  const births = [model[0]?.dateOfBirth, ...birth.map((row) => row.dateOfBirth)].filter((value): value is string => Boolean(value));
  const isMinor = births.some((value) => ageOn(value, today()) < ADULT_AGE);
  const granted = roles.map((row) => row.role).filter((role): role is Actor["roles"][number] => (Object.keys(ROLE_PRODUCT) as string[]).includes(role));

  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    suspended: user.suspendedAt !== null,
    twoFactorEnabled: user.twoFactorEnabled === true,
    secondFactorVerified: auth?.secondFactorVerified === true,
    timeZone: user.timeZone,
    staffRoles: staff.map((row) => row.role),
    roles: granted,
    activeRoles: granted.filter((role) => {
      const product = ROLE_PRODUCT[role];
      // A free account type is active once approved.
      if (isFree(settings, product)) return true;
      return membershipGrantsAccess(members.find((row) => row.product === product), settings);
    }),
    agencyIds: agencies.map((row) => row.id),
    modelProfileId: model[0]?.id ?? null,
    hasIndividualProfile: model.length > 0 || photographer.length > 0 || brand.length > 0,
    isMinor,
    guardianRelationshipId: guardian[0]?.id ?? null,
  };
}
