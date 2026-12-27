import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Db } from "@/lib/db";
import { brandClientProfiles, modelProfiles, photographerProfiles } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { DomainError } from "./errors";

export const LISTING_PROFILES = ["model", "photographer", "brand"] as const;
export type ListingProfile = (typeof LISTING_PROFILES)[number];

/**
 * Members who are visible to other members are also shown in the public directory (name, photo, country),
 * unless they opt out here. Opting out keeps the profile visible to signed-in members.
 * Anyone can opt out, including members under 18, who are never listed publicly anyway.
 */
export async function setPublicListing(db: Db, actor: Actor, profile: ListingProfile, listed: boolean): Promise<void> {
  const changed = await db.transaction(async (tx) => {
    switch (profile) {
      case "model": {
        if (!actor.modelProfileId) return null;
        const rows = await tx.update(modelProfiles).set({ publicListing: listed, updatedAt: new Date() })
          .where(eq(modelProfiles.id, actor.modelProfileId)).returning({ id: modelProfiles.id });
        return rows[0]?.id ?? null;
      }
      case "photographer": {
        const rows = await tx.update(photographerProfiles).set({ publicListing: listed })
          .where(eq(photographerProfiles.userId, actor.userId)).returning({ id: photographerProfiles.userId });
        return rows[0]?.id ?? null;
      }
      case "brand": {
        const rows = await tx.update(brandClientProfiles).set({ publicListing: listed })
          .where(eq(brandClientProfiles.userId, actor.userId)).returning({ id: brandClientProfiles.userId });
        return rows[0]?.id ?? null;
      }
    }
  });
  if (!changed) throw new DomainError("not_found");
  await audit(db, { actorId: actor.userId, action: `${profile}.public_listing`, entityType: profile, entityId: changed, details: { listed } });
}

export const publicListingOperations = [
  op({
    method: "POST", path: "/profiles/me/public-listing", tag: "Profiles",
    summary: "Show or hide your profile in the public directory. Members can still see it while it is visible to members",
    auth: "user", output: dto.emptyDto,
    input: z.object({ profile: f.choice(LISTING_PROFILES), listed: z.boolean() }),
    handler: ({ db, actor, input }) => setPublicListing(db, actor, input.profile, input.listed),
  }),
];
