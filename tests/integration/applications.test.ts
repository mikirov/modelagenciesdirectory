import { beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { applicationDetail } from "@/lib/domain/applications";
import { today } from "@/lib/domain/dates";
import { hashToken } from "@/lib/files/crypto";
import { actorFor, call, db, makeAgency, makeUser, outcome, reset, setSetting, upload } from "./setup";

const bornYearsAgo = (years: number) => `${Number(today().slice(0, 4)) - years}${today().slice(4)}`.replace("-02-29", "-02-28");
const model = (overrides: Record<string, unknown> = {}) => ({
  role: "freelance_model", professionalName: "Synthetic Model", dateOfBirth: "1998-04-04", country: "BG", city: "Sofia",
  portfolioUrl: "https://portfolio.example.test", experience: "Synthetic experience for an automated test.", ...overrides,
});

let reviewer: string, verifier: string;
beforeEach(async () => {
  await reset();
  reviewer = await makeUser({ staff: ["membership_reviewer"] });
  verifier = await makeUser({ staff: ["verification_reviewer"] });
});

async function verifyAll(applicationId: string) {
  for (const check of await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.applicationId, applicationId))) {
    await call(verifier, "POST", `/admin/verifications/${check.id}/decide`, { status: "verified" });
  }
}

describe("applications", () => {
  test("from submission to approval, without opening paid access", async () => {
    const user = await makeUser();
    const { id } = await call<{ id: string }>(user, "POST", "/applications", model());
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${id}/approve`))).toBe("wrong_state");
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${id}/approve`))).toBe("checks_incomplete");
    await verifyAll(id);
    await call(reviewer, "POST", `/admin/applications/${id}/approve`);
    const actor = await actorFor(user);
    expect(actor.roles).toEqual(["freelance_model"]);
    expect(actor.activeRoles).toEqual([]);
    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, user));
    expect(profile).toMatchObject({ visibility: "members", showCity: false });
    const events = await db.select().from(schema.applicationEvents).where(eq(schema.applicationEvents.applicationId, id));
    expect(events.map((event) => event.toStatus)).toEqual(["submitted", "under_review", "approved"]);
    const log = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.entityId, id));
    expect(log.map((entry) => entry.action)).toContain("application.approved");
  });

  test("each problem is reported on its field", async () => {
    const result = await outcome(call(await makeUser(), "POST", "/applications", model({ portfolioUrl: "http://insecure.test", country: "ZZ", professionalName: " " })));
    expect(result).toContain("portfolioUrl=bad_url");
    expect(result).toContain("country=bad_country");
    expect(result).toContain("professionalName=required");
  });

  test("a request for information goes back to the queue, and checks start again", async () => {
    const user = await makeUser();
    const { id } = await call<{ id: string }>(user, "POST", "/applications", model());
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await verifyAll(id);
    await call(reviewer, "POST", `/admin/applications/${id}/request-information`, { message: "Please add a working portfolio link." });
    await call(user, "POST", "/applications", model({ portfolioUrl: "https://new.example.test" }));
    const [row] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    expect(row!.status).toBe("submitted");
    const checks = await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.applicationId, id));
    expect(checks.every((check) => check.status === "pending")).toBe(true);
  });

  test("files have to be the applicant's own and of the right kind", async () => {
    const [user, stranger] = [await makeUser(), await makeUser()];
    const represented = { role: "represented_model", motherAgencyName: "Sample Agency", motherAgencyCountry: "BG", representedSince: "2025-01-01" };
    const identityFiles = [await upload(user, "identity")];
    expect(await outcome(call(user, "POST", "/applications", model({ ...represented, identityFiles, proofFiles: [] })))).toBe("invalid:proofFiles=files_required");
    expect(await outcome(call(user, "POST", "/applications", model({ ...represented, identityFiles, proofFiles: [await upload(stranger, "professional_proof")] })))).toBe("invalid:proofFiles=bad_file");
    expect(await outcome(call(user, "POST", "/applications", model({ ...represented, identityFiles, proofFiles: [await upload(user, "identity")] })))).toBe("invalid:proofFiles=bad_file");
    expect(await outcome(call(user, "POST", "/applications", model({ ...represented, identityFiles, proofFiles: [await upload(user, "professional_proof")] })))).toBe("ok");
  });

  test("roles are separated: members, other staff and the applicant cannot decide", async () => {
    const applicant = await makeUser({ staff: ["membership_reviewer", "verification_reviewer"] });
    const { id } = await call<{ id: string }>(applicant, "POST", "/applications", model());
    expect(await outcome(call(applicant, "POST", `/admin/applications/${id}/start`))).toBe("conflict_of_interest");
    expect(await outcome(call(await makeUser(), "POST", `/admin/applications/${id}/start`))).toBe("staff_only");
    expect(await outcome(call(await makeUser({ staff: ["billing_admin"] }), "POST", `/admin/applications/${id}/start`))).toBe("staff_only");
    expect(await outcome(call(null, "POST", `/admin/applications/${id}/start`))).toBe("not_signed_in");
    const [check] = await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.applicationId, id));
    expect(await outcome(call(reviewer, "POST", `/admin/verifications/${check!.id}/decide`, { status: "verified" }))).toBe("staff_only");
    expect(await outcome(call(applicant, "POST", `/admin/verifications/${check!.id}/decide`, { status: "verified" }))).toBe("conflict_of_interest");
  });

  test("a local agency claims its existing listing through the application", async () => {
    const user = await makeUser();
    const listing = await makeAgency("local");
    const { id } = await call<{ id: string }>(user, "POST", "/applications", {
      role: "local_agency", agencyName: "Sample Agency", legalName: "Sample Agency Ltd", registrationNumber: "SYN-1", country: "IT", city: "Milan", website: "https://agency.example.test",
      contactEmail: "office@agency.example.test", position: "Director", markets: ["runway"], description: "Synthetic agency for an automated test.", existingAgencyId: listing.id,
      businessFiles: [await upload(user, "business")], proofFiles: [await upload(user, "professional_proof")],
    });
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await verifyAll(id);
    await call(reviewer, "POST", `/admin/applications/${id}/approve`);
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, listing.id));
    expect(agency!.claimedAt).not.toBeNull();
    expect((await actorFor(user)).agencyIds).toEqual([listing.id]);
    expect(await db.$count(schema.agencyProfiles)).toBe(1);
  });

  test("approval is refused when the selected or existing listing is archived or invalid", async () => {
    const user = await makeUser();
    const listing = await makeAgency("local", undefined);
    const { id } = await call<{ id: string }>(user, "POST", "/applications", {
      role: "local_agency", agencyName: "Sample Agency", legalName: "Sample Agency Ltd", registrationNumber: "SYN-1", country: "IT", city: "Milan", website: "https://agency.example.test",
      contactEmail: "office@agency.example.test", position: "Director", markets: ["runway"], description: "Synthetic agency for an automated test.", existingAgencyId: listing.id,
      businessFiles: [await upload(user, "business")], proofFiles: [await upload(user, "professional_proof")],
    });
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await verifyAll(id);
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, listing.id));
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${id}/approve`))).toBe("wrong_state");
    const [unchanged] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, listing.id));
    expect(unchanged!.claimedAt).toBeNull();
    expect(unchanged!.businessVerifiedAt).toBeNull();
    const [application] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    expect(application!.status).toBe("under_review");
    expect(await db.select().from(schema.agencyRepresentatives).where(eq(schema.agencyRepresentatives.agencyId, listing.id))).toEqual([]);

    const secondUser = await makeUser();
    const secondListing = await makeAgency("local");
    const second = await call<{ id: string }>(secondUser, "POST", "/applications", {
      role: "local_agency", agencyName: "Sample Second Agency", legalName: "Second Sample Agency Ltd", registrationNumber: "SYN-2", country: "IT", city: "Milan", website: "https://second.example.test",
      contactEmail: "office@second.example.test", position: "Director", markets: ["runway"], description: "Synthetic agency for an automated test.",
      businessFiles: [await upload(secondUser, "business")], proofFiles: [await upload(secondUser, "professional_proof")],
    });
    await call(reviewer, "POST", `/admin/applications/${second.id}/start`);
    await verifyAll(second.id);
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${second.id}/approve`, { agencyId: listing.id }))).toBe("wrong_state");
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${second.id}/approve`, { agencyId: "00000000-0000-4000-8000-000000000000" }))).toBe("not_found");
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${second.id}/approve`, { agencyId: "not-a-uuid" }))).toBe("not_found");
    expect((await db.select().from(schema.applications).where(eq(schema.applications.id, second.id)))[0]!.status).toBe("under_review");
    const detail = await applicationDetail(db, second.id);
    expect(detail?.similar.map((item) => item.id)).not.toContain(listing.id);

    await db.update(schema.agencyProfiles).set({ claimedAt: new Date() }).where(eq(schema.agencyProfiles.id, listing.id));
    await db.update(schema.agencyProfiles).set({ archivedAt: null }).where(eq(schema.agencyProfiles.id, listing.id));
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${second.id}/approve`, { agencyId: listing.id }))).toBe("invalid:agencyId=bad_choice");
    await call(reviewer, "POST", `/admin/applications/${second.id}/approve`, { agencyId: secondListing.id });
    const [claimed] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, secondListing.id));
    expect(claimed!.claimedAt).not.toBeNull();
    expect((await actorFor(secondUser)).agencyIds).toEqual([secondListing.id]);
  });

  test("an archived agency listing cannot be selected for an application", async () => {
    const user = await makeUser();
    const listing = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, listing.id));
    const result = await outcome(call(user, "POST", "/applications", {
      role: "local_agency", agencyName: "Sample Agency", legalName: "Sample Agency Ltd", registrationNumber: "SYN-1", country: "IT", city: "Milan", website: "https://agency.example.test",
      contactEmail: "office@agency.example.test", position: "Director", markets: ["runway"], description: "Synthetic agency for an automated test.", existingAgencyId: listing.id,
      businessFiles: [await upload(user, "business")], proofFiles: [await upload(user, "professional_proof")],
    }));
    expect(result).toBe("invalid:existingAgencyId=bad_choice");
  });
});

describe("applicants under 18", () => {
  const guardianEmail = "guardian@example.test";
  const minor = (overrides = {}) => model({ role: "represented_model", dateOfBirth: bornYearsAgo(16), guardianName: "Synthetic Guardian", guardianEmail, guardianRelationship: "Mother", motherAgencyName: "Sample", motherAgencyCountry: "BG", representedSince: "2025-01-01", ...overrides });

  async function apply(user: string) {
    return call<{ id: string; status: string }>(user, "POST", "/applications", minor({ identityFiles: [await upload(user, "identity")], proofFiles: [await upload(user, "professional_proof")] }));
  }
  /** Only a hash is stored, so tests set a token they know. */
  async function knownToken(minorId: string) {
    await db.update(schema.guardianRelationships).set({ inviteTokenHash: hashToken("known-token") })
      .where(and(eq(schema.guardianRelationships.minorUserId, minorId), eq(schema.guardianRelationships.status, "invited")));
    return "known-token";
  }
  async function makeGuardian() {
    const id = await makeUser();
    await db.update(schema.users).set({ email: guardianEmail }).where(eq(schema.users.id, id));
    return id;
  }

  test("registration stays closed until it is opened and a minimum age is set", async () => {
    const user = await makeUser();
    expect(await outcome(apply(user))).toBe("minors_closed");
    await setSetting("minors.registration_open", true);
    expect(await outcome(apply(user))).toBe("minors_closed");
    await setSetting("minors.minimum_age", 17);
    expect(await outcome(apply(user))).toBe("invalid:dateOfBirth=below_minimum_age");
    await setSetting("minors.minimum_age", 16);
    expect((await apply(user)).status).toBe("awaiting_guardian");
  });

  describe("with registration open", () => {
    beforeEach(async () => {
      await setSetting("minors.registration_open", true);
      await setSetting("minors.minimum_age", 14);
    });

    test("guardian details are required and cannot be the applicant's own address", async () => {
      const user = await makeUser();
      const files = { identityFiles: [await upload(user, "identity")], proofFiles: [await upload(user, "professional_proof")] };
      expect(await outcome(call(user, "POST", "/applications", minor({ ...files, guardianEmail: undefined })))).toContain("guardianEmail=required");
      const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user));
      expect(await outcome(call(user, "POST", "/applications", minor({ ...files, guardianEmail: row!.email })))).toBe("invalid:guardianEmail=guardian_same_email");
    });

    test("nothing moves without consent, and approval waits for the guardian check", async () => {
      const user = await makeUser();
      const { id } = await apply(user);
      expect(await outcome(call(reviewer, "POST", `/admin/applications/${id}/start`))).toBe("wrong_state");
      const token = await knownToken(user);
      const guardian = await makeGuardian();
      const files = [await upload(guardian, "guardian")];
      expect(await outcome(call(await makeUser(), "POST", `/guardian/invitations/${token}/consent`, { authority: true, consents: ["account", "data_processing"], files }))).toBe("guardian_email_mismatch");
      expect(await outcome(call(guardian, "POST", `/guardian/invitations/${token}/consent`, { authority: true, consents: ["account"], files }))).toBe("invalid:consents=consent_required");
      expect(await outcome(call(guardian, "POST", `/guardian/invitations/${token}/consent`, { authority: false, consents: ["account", "data_processing"], files }))).toBe("invalid:authority=must_agree");
      await call(guardian, "POST", `/guardian/invitations/${token}/consent`, { authority: true, consents: ["account", "data_processing"], files });
      expect(await outcome(call(guardian, "POST", `/guardian/invitations/${token}/consent`, { authority: true, consents: ["account", "data_processing"], files }))).toBe("not_found");

      await call(reviewer, "POST", `/admin/applications/${id}/start`);
      await verifyAll(id);
      expect(await outcome(call(reviewer, "POST", `/admin/applications/${id}/approve`))).toBe("guardian_unverified");
      const [check] = await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.kind, "guardian"));
      await call(verifier, "POST", `/admin/verifications/${check!.id}/decide`, { status: "verified" });
      await call(reviewer, "POST", `/admin/applications/${id}/approve`);
      const actor = await actorFor(user);
      expect(actor).toMatchObject({ isMinor: true, roles: ["represented_model"] });
      expect(actor.guardianRelationshipId).not.toBeNull();

      // The guardian, not the young person, is emailed and controls visibility.
      const [relationship] = await db.select().from(schema.guardianRelationships).where(eq(schema.guardianRelationships.minorUserId, user));
      const visibility = `/guardian/relationships/${relationship!.id}/visibility`;
      expect(await outcome(call(user, "POST", visibility, { visibility: "members" }))).toBe("not_found");
      expect(await outcome(call(guardian, "POST", visibility, { visibility: "members" }))).toBe("consent_required");
      await call(guardian, "POST", `/guardian/relationships/${relationship!.id}/consents`, { type: "profile_visibility", granted: true });
      await call(guardian, "POST", visibility, { visibility: "members" });

      await call(guardian, "POST", `/guardian/relationships/${relationship!.id}/withdraw`, {});
      expect((await actorFor(user)).guardianRelationshipId).toBeNull();
      const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, user));
      expect(profile!.visibility).toBe("private");
      // Five first decisions, one change, five on withdrawal: history is never overwritten.
      expect(await db.$count(schema.guardianConsents)).toBe(11);
    });

    test("a guardian cannot change visibility of an archived model profile", async () => {
      const minorUser = await makeUser({ roles: ["represented_model"] });
      const guardian = await makeUser();
      const [guardianAccount] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, guardian));
      const [profile] = await db.insert(schema.modelProfiles).values({
        userId: minorUser, slug: `archived-minor-${minorUser}`, professionalName: "Archived Young Model", country: "FR", city: "Paris",
        visibility: "members", archivedAt: new Date(),
      }).returning();
      await db.insert(schema.modelPrivate).values({ modelProfileId: profile!.id, dateOfBirth: bornYearsAgo(16) });
      const [relationship] = await db.insert(schema.guardianRelationships).values({
        minorUserId: minorUser, guardianUserId: guardian, guardianName: "Synthetic Guardian", guardianEmail: guardianAccount!.email,
        relationship: "Mother", status: "verified", verifiedAt: new Date(),
      }).returning();
      await db.insert(schema.guardianConsents).values({ guardianRelationshipId: relationship!.id, type: "profile_visibility", granted: true, recordedBy: guardian });

      expect(await outcome(call(guardian, "POST", `/guardian/relationships/${relationship!.id}/visibility`, { visibility: "private" }))).toBe("wrong_state");
      expect(await outcome(call(guardian, "POST", `/guardian/relationships/${relationship!.id}/consents`, { type: "profile_visibility", granted: false }))).toBe("wrong_state");
      const [stored] = await db.select({ visibility: schema.modelProfiles.visibility }).from(schema.modelProfiles).where(eq(schema.modelProfiles.id, profile!.id));
      expect(stored!.visibility).toBe("members");
    });

    test("expired invitations do not work, and a new one replaces the old", async () => {
      const user = await makeUser();
      await apply(user);
      const token = await knownToken(user);
      await db.update(schema.guardianRelationships).set({ inviteExpiresAt: new Date(Date.now() - 1000) });
      const guardian = await makeGuardian();
      expect(await outcome(call(guardian, "POST", `/guardian/invitations/${token}/decline`))).toBe("invite_expired");
      await call(user, "POST", "/guardian/invitations/resend");
      expect(await outcome(call(guardian, "POST", `/guardian/invitations/${token}/decline`))).toBe("not_found");
      const token2 = await knownToken(user);
      await call(guardian, "POST", `/guardian/invitations/${token2}/decline`);
      const [application] = await db.select().from(schema.applications).where(eq(schema.applications.userId, user));
      expect(application!.status).toBe("withdrawn");
    });

    test("a second application with an older age does not lift the safeguards", async () => {
      const user = await makeUser();
      await apply(user);
      await call(user, "POST", "/applications", model({ role: "freelance_model", dateOfBirth: "1990-01-01" }));
      expect((await actorFor(user)).isMinor).toBe(true);
    });
  });
});
