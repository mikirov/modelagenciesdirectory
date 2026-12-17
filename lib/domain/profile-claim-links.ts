import "server-only";
import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyProfiles, brandClientProfiles, modelProfiles, photographerProfiles } from "@/lib/db/schema";
import type { ProfileClaimTargetType } from "@/lib/db/schema/claims";
import type { Actor } from "@/lib/permissions/check";
import { isClaimableTarget, isOwnApplicationAgency, resolveClaimTarget, type ClaimTarget } from "./profile-claims";

export function claimFormPath(type: ProfileClaimTargetType, key: string): string {
  return `/app/claims/new?type=${type}&key=${encodeURIComponent(key)}`;
}

export function claimCtaHref(target: ClaimTarget, key: string, actor: Actor | null): string | null {
  if (!isClaimableTarget(target)) return null;
  if (actor && target.ownerUserIds.includes(actor.userId)) return null;
  const path = claimFormPath(target.type, key);
  return actor ? path : `/auth?next=${encodeURIComponent(path)}`;
}

export async function claimCtaHrefFor(
  db: Db, type: ProfileClaimTargetType, key: string, actor: Actor | null,
): Promise<string | undefined> {
  const target = await resolveClaimTarget(db, type, key);
  if (!target) return undefined;
  if (actor && target.type === "agency" && await isOwnApplicationAgency(db, target.id, actor.userId)) return undefined;
  return claimCtaHref(target, key, actor) ?? undefined;
}

export async function claimTargetVisibleForClaim(db: Db, target: ClaimTarget): Promise<boolean> {
  if (target.type === "model") {
    const [row] = await db.select({ visibility: modelProfiles.visibility }).from(modelProfiles)
      .where(eq(modelProfiles.id, target.id)).limit(1);
    return row?.visibility === "members";
  }
  if (target.type === "photographer") {
    const [row] = await db.select({ visibility: photographerProfiles.visibility }).from(photographerProfiles)
      .where(eq(photographerProfiles.userId, target.id)).limit(1);
    return row?.visibility === "members";
  }
  if (target.type === "brand") {
    const [row] = await db.select({ visibility: brandClientProfiles.visibility }).from(brandClientProfiles)
      .where(eq(brandClientProfiles.userId, target.id)).limit(1);
    return row?.visibility === "members";
  }
  const [row] = await db.select({ listed: agencyProfiles.listed }).from(agencyProfiles)
    .where(eq(agencyProfiles.id, target.id)).limit(1);
  return row?.listed === true;
}
