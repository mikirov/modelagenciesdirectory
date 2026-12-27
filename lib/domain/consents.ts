import "server-only";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { consentRecords, policyVersions } from "@/lib/db/schema";

const ACCEPTED_POLICIES = ["terms", "privacy"] as const;
type AcceptedPolicy = (typeof ACCEPTED_POLICIES)[number];

/** Records which versions someone accepted. Version 0 is the draft shown before anything is published. */
export async function acceptPolicies(db: Db, userId: string): Promise<Record<AcceptedPolicy, number>> {
  const versions: Record<AcceptedPolicy, number> = { terms: 0, privacy: 0 };
  for (const slug of ACCEPTED_POLICIES) {
    const [policy] = await db.select({ version: policyVersions.version }).from(policyVersions)
      .where(and(eq(policyVersions.slug, slug), eq(policyVersions.status, "published")))
      .orderBy(desc(policyVersions.version)).limit(1);
    versions[slug] = policy?.version ?? 0;
    await db.insert(consentRecords).values({ userId, policySlug: slug, policyVersion: versions[slug], granted: true });
  }
  return versions;
}
