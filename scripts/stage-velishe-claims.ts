/**
 * Marks the Velishe Model Management roster claimable and merges an explicit
 * claimant into a public model slug through the shared profile-claim approval
 * helper. Prints the plan and changes nothing unless --apply is passed.
 *
 * DATABASE_URL=... bun run scripts/stage-velishe-claims.ts \
 *   --claimant-email radevrk@gmail.com --model-slug radi \
 *   --staff-email moderator@staging.example.test
 *
 * Add --apply to write, and --allow-remote only for a remote staging database.
 */
import { mock } from "bun:test";
import { and, asc, eq, inArray } from "drizzle-orm";

mock.module("server-only", () => ({}));

const USAGE = "Usage: bun run scripts/stage-velishe-claims.ts --claimant-email <email> --model-slug <slug> --staff-email <email> [--agency-slug <slug>] [--apply] [--allow-remote]";
const VALUE_FLAGS = ["--claimant-email", "--model-slug", "--staff-email", "--agency-slug"];

interface StageArgs {
  apply: boolean;
  allowRemote: boolean;
  claimantEmail: string;
  modelSlug: string;
  staffEmail: string;
  agencySlug: string;
}

function parseArgs(argv: string[]): StageArgs {
  const seen = new Map<string, string>();
  let apply = false;
  let allowRemote = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--apply") {
      apply = true;
      continue;
    }
    if (arg === "--allow-remote") {
      allowRemote = true;
      continue;
    }
    if (!VALUE_FLAGS.includes(arg)) throw new Error(`Unknown argument: ${arg}.\n${USAGE}`);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${arg}.\n${USAGE}`);
    seen.set(arg, value);
    index += 1;
  }
  const claimantEmail = seen.get("--claimant-email");
  const modelSlug = seen.get("--model-slug");
  const staffEmail = seen.get("--staff-email");
  if (!claimantEmail || !modelSlug || !staffEmail) throw new Error(USAGE);
  return {
    apply,
    allowRemote,
    claimantEmail: claimantEmail.trim().toLowerCase(),
    modelSlug: modelSlug.trim(),
    staffEmail: staffEmail.trim().toLowerCase(),
    agencySlug: (seen.get("--agency-slug") ?? "velishe-model-management").trim(),
  };
}

function describeTarget(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}:${parsed.port || "5432"}${parsed.pathname}`;
  } catch {
    return "(DATABASE_URL is not a valid address)";
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set. Pass it explicitly in the environment.");
  let host: string;
  try {
    host = new URL(databaseUrl).hostname;
  } catch {
    throw new Error("DATABASE_URL is not a valid address.");
  }
  if (!["localhost", "127.0.0.1", "::1"].includes(host) && !args.allowRemote) {
    throw new Error("This is not a local database. Add --allow-remote only if it is your staging database.");
  }
  console.log(`stage-velishe-claims: ${args.apply ? "APPLYING to" : "DRY RUN targeting"} ${describeTarget(databaseUrl)}`);
  process.env.SMTP_HOST = "";

  const { getDb, closeDb, schema } = await import("@/lib/db");
  const { approveClaimedProfile, isClaimableOwner } = await import("@/lib/domain/profile-claims");
  const { loadSettings } = await import("@/lib/domain/settings");
  const { loadActor } = await import("@/lib/permissions/load-actor");
  const { canStaff } = await import("@/lib/permissions/check");

  const db = getDb();
  try {
    const [agency] = await db.select({ id: schema.agencyProfiles.id, slug: schema.agencyProfiles.slug })
      .from(schema.agencyProfiles).where(eq(schema.agencyProfiles.slug, args.agencySlug)).limit(1);
    if (!agency) throw new Error(`No agency exists with slug "${args.agencySlug}".`);

    const models = await db.select({
      id: schema.modelProfiles.id, slug: schema.modelProfiles.slug, professionalName: schema.modelProfiles.professionalName,
      userId: schema.modelProfiles.userId, claimable: schema.modelProfiles.claimable, archivedAt: schema.modelProfiles.archivedAt,
    }).from(schema.modelProfiles).where(eq(schema.modelProfiles.motherAgencyId, agency.id)).orderBy(asc(schema.modelProfiles.slug));

    const toMark: typeof models = [];
    const alreadyClaimable: typeof models = [];
    const nonPlaceholder: typeof models = [];
    const archived: typeof models = [];
    for (const model of models) {
      if (model.archivedAt) archived.push(model);
      else if (model.claimable) alreadyClaimable.push(model);
      else if (await isClaimableOwner(db, model.userId)) toMark.push(model);
      else nonPlaceholder.push(model);
    }

    const [claimant] = await db.select({
      id: schema.users.id, name: schema.users.name, email: schema.users.email,
      emailVerified: schema.users.emailVerified, suspendedAt: schema.users.suspendedAt,
    }).from(schema.users).where(eq(schema.users.email, args.claimantEmail)).limit(1);
    if (!claimant) throw new Error(`No account exists for ${args.claimantEmail}.`);
    if (!claimant.emailVerified) throw new Error(`${args.claimantEmail} has not confirmed their email address.`);
    if (claimant.suspendedAt) throw new Error(`${args.claimantEmail} is suspended.`);

    const [target] = await db.select({
      id: schema.modelProfiles.id, slug: schema.modelProfiles.slug, professionalName: schema.modelProfiles.professionalName,
      userId: schema.modelProfiles.userId, claimable: schema.modelProfiles.claimable,
      archivedAt: schema.modelProfiles.archivedAt, ownerEmail: schema.users.email,
    }).from(schema.modelProfiles)
      .innerJoin(schema.users, eq(schema.users.id, schema.modelProfiles.userId))
      .where(eq(schema.modelProfiles.slug, args.modelSlug)).limit(1);
    if (!target) throw new Error(`No model profile exists with slug "${args.modelSlug}".`);

    const alreadyMerged = target.userId === claimant.id;
    let survivor: { id: string; slug: string } | undefined;
    let pendingClaimId: string | null = null;
    if (!alreadyMerged) {
      if (target.archivedAt) throw new Error(`Model profile "${args.modelSlug}" is archived.`);
      if (!(await isClaimableOwner(db, target.userId))) {
        throw new Error(`Model profile "${args.modelSlug}" is not owned by a placeholder account and cannot be merged through profile claims.`);
      }
      const markedInPlan = toMark.some((model) => model.id === target.id);
      if (!target.claimable && !markedInPlan) {
        throw new Error(`Model profile "${args.modelSlug}" is not claimable and is not among the Velishe model profiles this script marks claimable.`);
      }
      const [existingSurvivor] = await db.select({
        id: schema.modelProfiles.id, slug: schema.modelProfiles.slug, archivedAt: schema.modelProfiles.archivedAt,
      }).from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, claimant.id)).limit(1);
      if (existingSurvivor?.archivedAt) throw new Error(`${args.claimantEmail} has an archived model profile.`);
      survivor = existingSurvivor ?? undefined;
      const [pending] = await db.select({ id: schema.profileClaims.id, claimantId: schema.profileClaims.claimantId })
        .from(schema.profileClaims).where(and(
          eq(schema.profileClaims.targetType, "model"),
          eq(schema.profileClaims.targetId, target.id),
          eq(schema.profileClaims.status, "pending"),
        )).limit(1);
      if (pending) {
        if (pending.claimantId !== claimant.id) {
          throw new Error(`A pending profile claim by another account exists for "${args.modelSlug}". Resolve it first.`);
        }
        pendingClaimId = pending.id;
      }
    }

    const [staffUser] = await db.select({ id: schema.users.id }).from(schema.users)
      .where(eq(schema.users.email, args.staffEmail)).limit(1);
    if (!staffUser) throw new Error(`No staff account exists for ${args.staffEmail}.`);
    const settings = await loadSettings(db);
    const staff = await loadActor(db, staffUser.id, settings, { secondFactorVerified: true });
    if (!staff || !canStaff(staff, "claims")) throw new Error(`${args.staffEmail} does not have claims review access.`);

    console.log(`Agency ${agency.slug}: ${agency.id}`);
    console.log(`Model profiles to mark claimable (${toMark.length}):`);
    for (const model of toMark) console.log(`  mark claimable: ${model.slug} (${model.professionalName})`);
    for (const model of alreadyClaimable) console.log(`  already claimable: ${model.slug}`);
    for (const model of nonPlaceholder) console.log(`  skip non-placeholder: ${model.slug}`);
    for (const model of archived) console.log(`  skip archived: ${model.slug}`);
    console.log(`Merge plan for ${args.claimantEmail} (${claimant.id}):`);
    if (alreadyMerged) {
      console.log(`  already merged: model "${args.modelSlug}" belongs to ${args.claimantEmail} (${claimant.id})`);
    } else {
      console.log(`  target: ${target.id} "${target.professionalName}" owner=${target.ownerEmail} (placeholder)`);
      if (survivor) {
        console.log(`  ${pendingClaimId ? "approve pending claim" : "merge"}: ${target.id} into existing profile ${survivor.id} (${survivor.slug})`);
      } else {
        console.log(`  transfer: ${target.id} to ${args.claimantEmail} (no existing profile)`);
      }
    }

    if (!args.apply) {
      console.log("Dry run: no changes written. Re-run with --apply.");
      return;
    }

    let marked = 0;
    if (toMark.length > 0) {
      const updated = await db.update(schema.modelProfiles).set({ claimable: true, updatedAt: new Date() })
        .where(and(inArray(schema.modelProfiles.id, toMark.map((model) => model.id)), eq(schema.modelProfiles.claimable, false)))
        .returning({ id: schema.modelProfiles.id });
      marked = updated.length;
    }
    console.log(`Marked ${marked} model profiles claimable.`);
    if (!alreadyMerged) {
      const decision = await approveClaimedProfile(db, staff, {
        claimantId: claimant.id, targetType: "model", targetId: target.id, claimId: pendingClaimId,
        reason: "Staged Velishe roster merge",
      });
      console.log(`Merge result: outcome=${decision.outcome} survivorId=${decision.survivorId} role=${decision.role} placeholderDeleted=${decision.placeholderDeleted} duplicateRelationshipsArchived=${decision.duplicateRelationshipsArchived}`);
    }
    console.log("APPLIED");
  } finally {
    await closeDb();
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
