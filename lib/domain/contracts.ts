import "server-only";
import { and, eq, ilike, isNull } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database } from "@/lib/db";
import { agencyProfiles, professionalRelationships, relationshipContracts, reviewEvidence } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { MODEL_ROLES, type MemberRole } from "./constants";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { uniqueSlug } from "./slug";

const contractDetails = {
  earnings: z.coerce.number().min(0).max(1_000_000_000).optional(),
  earningsCurrency: z.string().trim().toUpperCase().length(3).default("EUR"),
  agencyPercent: z.coerce.number().int().min(0).max(100).optional(),
  modelPercent: z.coerce.number().int().min(0).max(100).optional(),
  expenseFairness: z.coerce.number().int().min(1).max(5).optional(),
  websiteCharged: z.preprocess((value) => (value === "yes" ? true : value === "no" ? false : value), z.boolean().optional()),
};
const contractInput = z.object({
  agencyId: z.uuid(f.code("not_found")).optional(),
  agencyName: z.string().trim().min(2).max(120).optional(),
  agencyCountry: z.string().trim().length(2).toUpperCase().optional(),
  agencyCity: z.string().trim().min(1).max(80).optional(),
  startedOn: f.pastDate,
  endedOn: f.optionalDate,
  files: f.requiredFiles,
  ...contractDetails,
});
const detailsInput = z.object(contractDetails);

function contractValues(input: z.output<typeof contractInput> | z.output<typeof detailsInput>) {
  return {
    earningsAmount: input.earnings === undefined ? null : Math.round(input.earnings * 100),
    earningsCurrency: input.earningsCurrency,
    agencyPercent: input.agencyPercent ?? null,
    modelPercent: input.modelPercent ?? null,
    expenseFairness: input.expenseFairness ?? null,
    websiteCharged: input.websiteCharged ?? null,
  };
}

function modelRole(actor: Actor): MemberRole {
  const role = actor.activeRoles.find((value) => MODEL_ROLES.includes(value));
  if (!role) throw new DomainError("role_not_allowed");
  return role;
}

async function createContract(db: Database, actor: Actor, input: z.output<typeof contractInput>) {
  const role = modelRole(actor);
  let agencyId = input.agencyId ?? null;
  let agencyName = input.agencyName?.trim() ?? "";
  let agencyCity = input.agencyCity?.trim() ?? "";
  let agencyCountry = input.agencyCountry?.trim().toUpperCase() ?? "";
  if (agencyId) {
    const [existing] = await db.select().from(agencyProfiles).where(and(eq(agencyProfiles.id, agencyId), eq(agencyProfiles.kind, "local"), isNull(agencyProfiles.archivedAt))).limit(1);
    if (!existing) throw invalidField("agencyId", "bad_choice");
    agencyName = existing.name; agencyCity = existing.city; agencyCountry = existing.country;
  } else {
    if (!agencyName) throw invalidField("agencyName", "required");
    if (!agencyCity) throw invalidField("agencyCity", "required");
    if (!agencyCountry || !/^[A-Z]{2}$/.test(agencyCountry)) throw invalidField("agencyCountry", "bad_country");
  }
  const files = await ownFiles(db, actor.userId, input.files, "relationship");
  if (input.endedOn && input.endedOn < input.startedOn) throw invalidField("endedOn", "date_order");

  return db.transaction(async (tx) => {
    if (!agencyId) {
      const [existing] = await tx.select().from(agencyProfiles).where(and(
        eq(agencyProfiles.kind, "local"), ilike(agencyProfiles.name, agencyName), ilike(agencyProfiles.city, agencyCity), eq(agencyProfiles.country, agencyCountry), isNull(agencyProfiles.archivedAt),
      )).limit(1);
      if (existing) agencyId = existing.id;
      else {
        const [created] = await tx.insert(agencyProfiles).values({
          slug: uniqueSlug(agencyName), name: agencyName, kind: "local", country: agencyCountry, city: agencyCity,
          description: "", markets: [], listed: true, claimable: false, synthetic: false,
        }).returning({ id: agencyProfiles.id });
        agencyId = created!.id;
      }
    }
    const [row] = await tx.insert(professionalRelationships).values({
      userId: actor.userId, role, agencyId: null, targetAgencyId: agencyId, kind: "booking",
      startedOn: input.startedOn, endedOn: input.endedOn ?? null, description: `Contract with ${agencyName}`,
      status: "pending",
    }).returning({ id: professionalRelationships.id });
    await tx.insert(relationshipContracts).values({ relationshipId: row!.id, ...contractValues(input) });
    await tx.insert(reviewEvidence).values(files.map((file) => ({ fileId: file.id, relationshipId: row!.id })));
    await audit(tx, { actorId: actor.userId, action: "contract.create", entityType: "relationship", entityId: row!.id, details: { agencyId } });
    return { id: row!.id, agencyId };
  });
}

async function updateContract(db: Database, actor: Actor, relationshipId: string, input: z.output<typeof detailsInput>) {
  return db.transaction(async (tx) => {
    const [relationship] = await tx.select().from(professionalRelationships).where(and(eq(professionalRelationships.id, relationshipId), eq(professionalRelationships.userId, actor.userId), isNull(professionalRelationships.archivedAt))).limit(1);
    if (!relationship || !relationship.targetAgencyId) throw new DomainError("not_found");
    await tx.insert(relationshipContracts).values({ relationshipId, ...contractValues(input) })
      .onConflictDoUpdate({ target: relationshipContracts.relationshipId, set: contractValues(input) });
    await audit(tx, { actorId: actor.userId, action: "contract.update", entityType: "relationship", entityId: relationshipId });
    return { id: relationshipId };
  });
}

export const contractOperations = [
  op({
    method: "POST", path: "/contracts", tag: "Reviews", summary: "Add a local agency contract with evidence", auth: "user", output: dto.createdDto, input: contractInput,
    handler: ({ db, actor, input }) => createContract(db, actor, input),
  }),
  op({
    method: "POST", path: "/relationships/:id/contract", tag: "Reviews", summary: "Save or update contract details for an agency relationship", auth: "user", output: dto.createdDto, input: detailsInput,
    handler: ({ db, actor, params, input }) => updateContract(db, actor, params.id!, input),
  }),
];
