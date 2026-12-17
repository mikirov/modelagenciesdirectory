import { beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { applicationDetail } from "@/lib/domain/applications";
import { today } from "@/lib/domain/dates";
import { hashToken } from "@/lib/files/crypto";
import { actorFor, call, db, makeAgency, makeUser, outcome, reset, setSetting, upload, uploadImage } from "./setup";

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

    test("a second application for another role is blocked while one is in progress", async () => {
      const user = await makeUser();
      await apply(user);
      expect(await outcome(call(user, "POST", "/applications", model({ role: "freelance_model", dateOfBirth: "1990-01-01" })))).toBe("application_exists");
      expect((await actorFor(user)).isMinor).toBe(true);
    });
  });
});


describe("represented model applications", () => {
  const NEW_AGENCY = {
    motherAgencySource: "new",
    newAgencyName: "New Sample Agency",
    newAgencyKind: "mother",
    newAgencyCountry: "IT",
    newAgencyCity: "Milan",
    newAgencyWebsite: "https://new-agency.example.test",
    newAgencyInstagram: "https://instagram.example.test/new-agency",
  };

  async function representedPayload(user: string, overrides: Record<string, unknown> = {}) {
    return {
      ...model({ role: "represented_model", representedSince: "2025-01-01" }),
      identityFiles: [await upload(user, "identity")],
      proofFiles: [await upload(user, "professional_proof")],
      ...overrides,
    };
  }

  async function applicationOf(user: string) {
    const [app] = await db.select().from(schema.applications).where(and(eq(schema.applications.userId, user), eq(schema.applications.role, "represented_model")));
    return app!;
  }

  async function startAndRequestInfo(id: string) {
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await call(reviewer, "POST", `/admin/applications/${id}/request-information`, { message: "Please update your application." });
  }

  async function inviteFor(applicationId: string, agencyId: string) {
    const tokenHash = `hash-${randomUUID()}`;
    await db.insert(schema.agencyInvites).values({
      applicationId, agencyId, tokenHash, expiresAt: new Date(Date.now() + 86_400_000),
    });
    return tokenHash;
  }

  async function submitRepresented(user: string, overrides: Record<string, unknown> = {}) {
    return call<{ id: string; status: string }>(user, "POST", "/applications", await representedPayload(user, overrides));
  }

  test("selects any listed non-archived existing agency and stores a snapshot", async () => {
    const user = await makeUser();
    const listing = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ claimedAt: new Date(), businessVerifiedAt: new Date() }).where(eq(schema.agencyProfiles.id, listing.id));
    const result = await submitRepresented(user, { motherAgencySource: "existing", motherAgencyId: listing.id });
    expect(result.status).toBe("submitted");
    const app = await applicationOf(user);
    expect(app.answers).toMatchObject({
      motherAgencySource: "existing", motherAgencyId: listing.id, motherAgencyName: listing.name,
      motherAgencyCountry: listing.country, representedSince: "2025-01-01",
    });
    expect(app.answers.createdAgencyId).toBeUndefined();
    expect(await db.$count(schema.agencyProfiles)).toBe(1);
    expect(await db.$count(schema.agencyInvites)).toBe(0);
    expect(await db.$count(schema.agencyRepresentatives)).toBe(0);
  });

  test("rejects a missing, malformed, unlisted or archived existing agency", async () => {
    const user = await makeUser();
    const listing = await makeAgency("local");
    expect(await outcome(submitRepresented(user, { motherAgencySource: "existing" }))).toBe("invalid:motherAgencyId=bad_choice");
    expect(await outcome(submitRepresented(user, { motherAgencySource: "existing", motherAgencyId: randomUUID() }))).toBe("invalid:motherAgencyId=bad_choice");
    expect(await outcome(submitRepresented(user, { motherAgencySource: "existing", motherAgencyId: "not-a-uuid" }))).toBe("invalid:motherAgencyId=bad_choice");
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, listing.id));
    expect(await outcome(submitRepresented(user, { motherAgencySource: "existing", motherAgencyId: listing.id }))).toBe("invalid:motherAgencyId=bad_choice");
    await db.update(schema.agencyProfiles).set({ archivedAt: null, listed: false }).where(eq(schema.agencyProfiles.id, listing.id));
    expect(await outcome(submitRepresented(user, { motherAgencySource: "existing", motherAgencyId: listing.id }))).toBe("invalid:motherAgencyId=bad_choice");
    expect(await outcome(submitRepresented(user, { motherAgencySource: "friend", motherAgencyId: listing.id }))).toBe("invalid:motherAgencySource=bad_choice");
    expect(await db.$count(schema.agencyProfiles)).toBe(1);
  });

  test("requires an agency source or legacy agency fields", async () => {
    const user = await makeUser();
    expect(await outcome(submitRepresented(user))).toBe("invalid:motherAgencySource=required");
    expect(await outcome(submitRepresented(user, { motherAgencyName: "Legacy Agency" }))).toContain("motherAgencyCountry=required");
  });

  test("validates new agency fields, countries, URLs and logo ownership", async () => {
    const [user, stranger] = [await makeUser(), await makeUser()];
    const missing = await outcome(submitRepresented(user, { motherAgencySource: "new" }));
    expect(missing).toContain("newAgencyName=required");
    expect(missing).toContain("newAgencyKind=bad_choice");
    expect(missing).toContain("newAgencyCountry=required");
    expect(missing).toContain("newAgencyCity=required");

    expect(await outcome(submitRepresented(user, { ...NEW_AGENCY, newAgencyKind: "other" }))).toBe("invalid:newAgencyKind=bad_choice");
    expect(await outcome(submitRepresented(user, { ...NEW_AGENCY, newAgencyCountry: "ZZ" }))).toBe("invalid:newAgencyCountry=bad_country");
    expect(await outcome(submitRepresented(user, { ...NEW_AGENCY, newAgencyWebsite: "http://insecure.test" }))).toBe("invalid:newAgencyWebsite=bad_url");
    expect(await outcome(submitRepresented(user, { ...NEW_AGENCY, newAgencyInstagram: "not-a-url" }))).toBe("invalid:newAgencyInstagram=bad_url");

    const outsiderLogo = await uploadImage(stranger, "agency_logo");
    expect(await outcome(submitRepresented(user, { ...NEW_AGENCY, newAgencyLogo: [outsiderLogo] }))).toBe("invalid:newAgencyLogo=bad_file");
    const wrongPurpose = await uploadImage(user, "profile_image");
    expect(await outcome(submitRepresented(user, { ...NEW_AGENCY, newAgencyLogo: [wrongPurpose] }))).toBe("invalid:newAgencyLogo=bad_file");
    const ownLogo = await uploadImage(user, "agency_logo");
    expect(await outcome(submitRepresented(user, { ...NEW_AGENCY, newAgencyLogo: [ownLogo, ownLogo] }))).toBe("invalid:newAgencyLogo=bad_file");

    await setSetting("launch.countries", ["IT"]);
    expect(await outcome(submitRepresented(await makeUser(), { ...NEW_AGENCY, country: "IT", newAgencyCountry: "FR" }))).toBe("invalid:newAgencyCountry=country_closed");
    expect(await db.$count(schema.agencyProfiles)).toBe(0);
  });

  test("keeps draft answers without creating an agency until final submission", async () => {
    const user = await makeUser();
    const logo = await uploadImage(user, "agency_logo");
    const draft = await call<{ id: string; status: string }>(user, "POST", "/applications", await representedPayload(user, { ...NEW_AGENCY, newAgencyLogo: [logo], intent: "draft" }));
    expect(draft.status).toBe("draft");
    const app = await applicationOf(user);
    expect(app.answers).toMatchObject(NEW_AGENCY);
    expect(app.answers.newAgencyLogo).toEqual([logo]);
    expect(app.answers.createdAgencyId).toBeUndefined();
    expect(await db.$count(schema.agencyProfiles)).toBe(0);
    expect(await db.$count(schema.agencyInvites)).toBe(0);

    const submitted = await call<{ id: string; status: string }>(user, "POST", "/applications", await representedPayload(user, { ...NEW_AGENCY, newAgencyLogo: [logo] }));
    expect(submitted).toEqual({ id: draft.id, status: "submitted" });
    expect(await db.$count(schema.agencyProfiles)).toBe(1);
  });

  test("saving a draft on an info_requested application keeps its created agency for resubmission", async () => {
    const user = await makeUser();
    const first = await submitRepresented(user, NEW_AGENCY);
    const agencyId = (await applicationOf(user)).answers.createdAgencyId as string;
    await startAndRequestInfo(first.id);

    const draft = await call<{ id: string; status: string }>(user, "POST", "/applications", await representedPayload(user, {
      ...NEW_AGENCY, newAgencyName: "Renamed Draft Agency", intent: "draft",
    }));
    expect(draft).toEqual({ id: first.id, status: "info_requested" });
    let app = await applicationOf(user);
    expect(app.answers.createdAgencyId).toBe(agencyId);
    expect(app.answers.newAgencyName).toBe("Renamed Draft Agency");
    expect(await db.$count(schema.agencyProfiles)).toBe(1);

    const submitted = await submitRepresented(user, { ...NEW_AGENCY, newAgencyName: "Renamed Draft Agency" });
    expect(submitted.status).toBe("submitted");
    app = await applicationOf(user);
    expect(app.answers.createdAgencyId).toBe(agencyId);
    expect(await db.$count(schema.agencyProfiles)).toBe(1);
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({ name: "Renamed Draft Agency", archivedAt: null });
  });

  test("adult submission creates a listed claimable unclaimed agency and audit entry", async () => {
    const user = await makeUser();
    const logo = await uploadImage(user, "agency_logo");
    const result = await submitRepresented(user, { ...NEW_AGENCY, newAgencyLogo: [logo] });
    expect(result.status).toBe("submitted");
    const app = await applicationOf(user);
    const createdAgencyId = app.answers.createdAgencyId as string;
    expect(typeof createdAgencyId).toBe("string");
    expect(app.answers).toMatchObject({
      motherAgencySource: "new", createdAgencyId, newAgencyName: NEW_AGENCY.newAgencyName,
      newAgencyKind: NEW_AGENCY.newAgencyKind, newAgencyCountry: NEW_AGENCY.newAgencyCountry,
      newAgencyCity: NEW_AGENCY.newAgencyCity, newAgencyWebsite: NEW_AGENCY.newAgencyWebsite,
      newAgencyInstagram: NEW_AGENCY.newAgencyInstagram, newAgencyLogo: [logo],
      motherAgencyName: NEW_AGENCY.newAgencyName, motherAgencyCountry: NEW_AGENCY.newAgencyCountry,
    });
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, createdAgencyId));
    expect(agency).toMatchObject({
      name: NEW_AGENCY.newAgencyName, kind: NEW_AGENCY.newAgencyKind, country: NEW_AGENCY.newAgencyCountry,
      city: NEW_AGENCY.newAgencyCity, website: NEW_AGENCY.newAgencyWebsite, instagram: NEW_AGENCY.newAgencyInstagram,
      logoFileId: logo, listed: true, claimable: true, claimedAt: null, businessVerifiedAt: null,
      archivedAt: null, synthetic: false, offersOnStay: false, offersDirectBooking: false, description: "", markets: [],
    });
    expect(agency!.slug).toMatch(/^new-sample-agency-/);
    expect(await db.select().from(schema.agencyRepresentatives).where(eq(schema.agencyRepresentatives.agencyId, createdAgencyId))).toEqual([]);
    const [log] = await db.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.action, "agency.create"), eq(schema.auditLogs.entityId, createdAgencyId)));
    expect(log).toMatchObject({ actorId: user, entityType: "agency", details: { applicationId: app.id, source: "application" } });

    const secondUser = await makeUser();
    const second = await submitRepresented(secondUser, { ...NEW_AGENCY, newAgencyName: NEW_AGENCY.newAgencyName, newAgencyWebsite: null, newAgencyInstagram: null });
    const secondApp = await applicationOf(secondUser);
    const secondId = secondApp.answers.createdAgencyId as string;
    expect(secondId).not.toBe(createdAgencyId);
    const [secondAgency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, secondId));
    expect(secondAgency!.slug).not.toBe(agency!.slug);
    expect(secondAgency).toMatchObject({ website: null, instagram: null });
    expect(second.status).toBe("submitted");
  });

  test("a minor does not get an agency while awaiting guardian, then gets it on consent", async () => {
    await setSetting("minors.registration_open", true);
    await setSetting("minors.minimum_age", 14);
    const guardianEmail = "represented-guardian@example.test";
    const user = await makeUser();
    const logo = await uploadImage(user, "agency_logo");
    const result = await submitRepresented(user, {
      dateOfBirth: bornYearsAgo(16), guardianName: "Synthetic Guardian", guardianEmail, guardianRelationship: "Mother",
      ...NEW_AGENCY, newAgencyLogo: [logo],
    });
    expect(result.status).toBe("awaiting_guardian");
    expect(await db.$count(schema.agencyProfiles)).toBe(0);
    let app = await applicationOf(user);
    expect(app.answers.createdAgencyId).toBeUndefined();
    expect(app.answers.newAgencyName).toBe(NEW_AGENCY.newAgencyName);

    await db.update(schema.guardianRelationships).set({ inviteTokenHash: hashToken("known-token") })
      .where(and(eq(schema.guardianRelationships.minorUserId, user), eq(schema.guardianRelationships.status, "invited")));
    const guardian = await makeUser();
    await db.update(schema.users).set({ email: guardianEmail }).where(eq(schema.users.id, guardian));
    await call(guardian, "POST", "/guardian/invitations/known-token/consent", {
      authority: true, consents: ["account", "data_processing"], files: [await upload(guardian, "guardian")],
    });

    app = await applicationOf(user);
    expect(app.status).toBe("submitted");
    const createdAgencyId = app.answers.createdAgencyId as string;
    expect(typeof createdAgencyId).toBe("string");
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, createdAgencyId));
    expect(agency).toMatchObject({
      name: NEW_AGENCY.newAgencyName, kind: NEW_AGENCY.newAgencyKind, country: NEW_AGENCY.newAgencyCountry,
      city: NEW_AGENCY.newAgencyCity, logoFileId: logo, listed: true, claimable: true, claimedAt: null, businessVerifiedAt: null,
    });
  });

  test("resubmitting a new agency updates the same unclaimed agency in place", async () => {
    const user = await makeUser();
    const firstLogo = await uploadImage(user, "agency_logo");
    const first = await submitRepresented(user, { ...NEW_AGENCY, newAgencyLogo: [firstLogo] });
    const firstApp = await applicationOf(user);
    const agencyId = firstApp.answers.createdAgencyId as string;
    const [original] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));

    await startAndRequestInfo(first.id);
    const updated = await submitRepresented(user, {
      ...NEW_AGENCY, newAgencyName: "Renamed Sample Agency", newAgencyKind: "local", newAgencyCountry: "FR",
      newAgencyCity: "Paris", newAgencyWebsite: "https://renamed.example.test", newAgencyInstagram: null,
    });
    expect(updated.status).toBe("submitted");
    expect(await db.$count(schema.agencyProfiles)).toBe(1);
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({
      id: agencyId, slug: original!.slug, name: "Renamed Sample Agency", kind: "local", country: "FR", city: "Paris",
      website: "https://renamed.example.test", instagram: null, logoFileId: firstLogo, listed: true, claimable: true,
      claimedAt: null, archivedAt: null,
    });
    const app = await applicationOf(user);
    expect(app.answers).toMatchObject({
      createdAgencyId: agencyId, newAgencyName: "Renamed Sample Agency", newAgencyKind: "local",
      newAgencyCountry: "FR", newAgencyCity: "Paris", motherAgencyName: "Renamed Sample Agency", newAgencyLogo: [firstLogo],
    });
    const [log] = await db.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.action, "agency.update"), eq(schema.auditLogs.entityId, agencyId)));
    expect(log).toMatchObject({ actorId: user, details: { applicationId: app.id, reused: true } });
  });

  test("switching from a new agency to an existing agency archives the unclaimed agency and removes its invite", async () => {
    const user = await makeUser();
    const first = await submitRepresented(user, NEW_AGENCY);
    const oldAgencyId = (await applicationOf(user)).answers.createdAgencyId as string;
    await inviteFor(first.id, oldAgencyId);
    await startAndRequestInfo(first.id);
    const listing = await makeAgency("local");
    const result = await submitRepresented(user, { motherAgencySource: "existing", motherAgencyId: listing.id });
    expect(result.status).toBe("submitted");
    const [old] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, oldAgencyId));
    expect(old).toMatchObject({ archivedAt: expect.any(Date), claimable: false });
    expect(await db.$count(schema.agencyInvites, eq(schema.agencyInvites.applicationId, first.id))).toBe(0);
    const app = await applicationOf(user);
    expect(app.answers).toMatchObject({ motherAgencySource: "existing", motherAgencyId: listing.id, motherAgencyName: listing.name });
    expect(app.answers.createdAgencyId).toBeUndefined();
    if (!app.answers.createdAgencyId) expect(app.answers.newAgencyName).toBeUndefined();
    expect(await db.$count(schema.agencyProfiles)).toBe(2);
  });

  test("rejects choosing the agency created by the same application as an existing agency", async () => {
    const user = await makeUser();
    const first = await submitRepresented(user, NEW_AGENCY);
    const agencyId = (await applicationOf(user)).answers.createdAgencyId as string;
    await startAndRequestInfo(first.id);
    expect(await outcome(submitRepresented(user, { motherAgencySource: "existing", motherAgencyId: agencyId })))
      .toBe("invalid:motherAgencyId=bad_choice");
    const app = await applicationOf(user);
    expect(app.status).toBe("info_requested");
    expect(app.answers).toMatchObject({ motherAgencySource: "new", createdAgencyId: agencyId, newAgencyName: NEW_AGENCY.newAgencyName });
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({
      archivedAt: null, listed: true, claimable: true, name: NEW_AGENCY.newAgencyName,
    });
    expect(await db.$count(schema.agencyProfiles)).toBe(1);
  });

  test("does not reuse an archived or claimed old agency when resubmitting a new agency", async () => {
    const archivedUser = await makeUser();
    const archivedFirst = await submitRepresented(archivedUser, NEW_AGENCY);
    const archivedAgencyId = (await applicationOf(archivedUser)).answers.createdAgencyId as string;
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, archivedAgencyId));
    await startAndRequestInfo(archivedFirst.id);
    await submitRepresented(archivedUser, { ...NEW_AGENCY, newAgencyName: "Replacement Archive Agency" });
    const archivedApp = await applicationOf(archivedUser);
    expect(archivedApp.answers.createdAgencyId).not.toBe(archivedAgencyId);
    const [archivedOld] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, archivedAgencyId));
    expect(archivedOld!.archivedAt).not.toBeNull();

    const claimedUser = await makeUser();
    const claimedFirst = await submitRepresented(claimedUser, NEW_AGENCY);
    const claimedAgencyId = (await applicationOf(claimedUser)).answers.createdAgencyId as string;
    await db.update(schema.agencyProfiles).set({ claimedAt: new Date() }).where(eq(schema.agencyProfiles.id, claimedAgencyId));
    await startAndRequestInfo(claimedFirst.id);
    await submitRepresented(claimedUser, { ...NEW_AGENCY, newAgencyName: "Replacement Claimed Agency" });
    const claimedApp = await applicationOf(claimedUser);
    expect(claimedApp.answers.createdAgencyId).not.toBe(claimedAgencyId);
    const [claimedOld] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, claimedAgencyId));
    expect(claimedOld).toMatchObject({ archivedAt: null });
    expect(claimedOld!.claimedAt).not.toBeNull();
    expect(await db.$count(schema.agencyProfiles)).toBe(4);
  });

  test("rejection archives an unclaimed created agency and invalidates its invite", async () => {
    const user = await makeUser();
    const { id } = await submitRepresented(user, NEW_AGENCY);
    const agencyId = (await applicationOf(user)).answers.createdAgencyId as string;
    await inviteFor(id, agencyId);
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await call(reviewer, "POST", `/admin/applications/${id}/reject`, { message: "The details could not be checked." });
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({ archivedAt: expect.any(Date), claimable: false });
    expect(await db.$count(schema.agencyInvites, eq(schema.agencyInvites.applicationId, id))).toBe(0);
    expect((await applicationOf(user)).status).toBe("rejected");
    const [log] = await db.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.action, "agency.archive"), eq(schema.auditLogs.entityId, agencyId)));
    expect(log).toMatchObject({ actorId: reviewer, asStaff: true, entityType: "agency" });
  });

  test("cleanup preserves claimed agencies and agencies with active representatives or claims", async () => {
    const claimedUser = await makeUser();
    const claimed = await submitRepresented(claimedUser, { ...NEW_AGENCY, newAgencyName: "Claimed Sample Agency" });
    const claimedAgencyId = (await applicationOf(claimedUser)).answers.createdAgencyId as string;
    await db.update(schema.agencyProfiles).set({ claimedAt: new Date() }).where(eq(schema.agencyProfiles.id, claimedAgencyId));
    await call(reviewer, "POST", `/admin/applications/${claimed.id}/start`);
    await call(reviewer, "POST", `/admin/applications/${claimed.id}/reject`, { message: "Not enough proof." });
    const [claimedAgency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, claimedAgencyId));
    expect(claimedAgency).toMatchObject({ archivedAt: null });
    expect(claimedAgency!.claimedAt).not.toBeNull();

    const repUser = await makeUser();
    const rep = await submitRepresented(repUser, { ...NEW_AGENCY, newAgencyName: "Represented Sample Agency" });
    const repAgencyId = (await applicationOf(repUser)).answers.createdAgencyId as string;
    await db.insert(schema.agencyRepresentatives).values({ agencyId: repAgencyId, userId: repUser });
    await call(repUser, "POST", `/applications/${rep.id}/withdraw`, {});
    const [repAgency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, repAgencyId));
    expect(repAgency).toMatchObject({ archivedAt: null });

    const claimUser = await makeUser();
    const claim = await submitRepresented(claimUser, { ...NEW_AGENCY, newAgencyName: "Claimed Pending Sample Agency" });
    const claimAgencyId = (await applicationOf(claimUser)).answers.createdAgencyId as string;
    const claimant = await makeUser();
    await db.insert(schema.profileClaims).values({
      claimantId: claimant, targetType: "agency", targetId: claimAgencyId, statement: "I represent this agency and can prove it.",
    });
    await call(reviewer, "POST", `/admin/applications/${claim.id}/start`);
    await call(reviewer, "POST", `/admin/applications/${claim.id}/reject`, { message: "Not enough proof." });
    const [claimAgency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, claimAgencyId));
    expect(claimAgency).toMatchObject({ archivedAt: null });
    expect(await db.$count(schema.profileClaims, eq(schema.profileClaims.targetId, claimAgencyId))).toBe(1);
  });

  test("member withdrawal archives an unclaimed created agency and removes its invite", async () => {
    const user = await makeUser();
    const { id } = await submitRepresented(user, NEW_AGENCY);
    const agencyId = (await applicationOf(user)).answers.createdAgencyId as string;
    await inviteFor(id, agencyId);
    await call(user, "POST", `/applications/${id}/withdraw`, {});
    expect((await applicationOf(user)).status).toBe("withdrawn");
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({ archivedAt: expect.any(Date), claimable: false });
    expect(await db.$count(schema.agencyInvites, eq(schema.agencyInvites.applicationId, id))).toBe(0);
  });

  test("guardian decline and guardian withdrawal clean up an unclaimed created agency", async () => {
    await setSetting("minors.registration_open", true);
    await setSetting("minors.minimum_age", 14);
    const guardianEmail = "decline-guardian@example.test";
    const declinedUser = await makeUser();
    await submitRepresented(declinedUser, {
      dateOfBirth: bornYearsAgo(16), guardianName: "Synthetic Guardian", guardianEmail, guardianRelationship: "Mother", ...NEW_AGENCY,
    });
    await db.update(schema.guardianRelationships).set({ inviteTokenHash: hashToken("decline-token") })
      .where(and(eq(schema.guardianRelationships.minorUserId, declinedUser), eq(schema.guardianRelationships.status, "invited")));
    const decliningGuardian = await makeUser();
    await db.update(schema.users).set({ email: guardianEmail }).where(eq(schema.users.id, decliningGuardian));
    await call(decliningGuardian, "POST", "/guardian/invitations/decline-token/decline", {});
    expect((await applicationOf(declinedUser)).status).toBe("withdrawn");
    expect(await db.$count(schema.agencyProfiles)).toBe(0);

    const withdrawEmail = "withdraw-guardian@example.test";
    const minorUser = await makeUser();
    await submitRepresented(minorUser, {
      dateOfBirth: bornYearsAgo(16), guardianName: "Synthetic Guardian", guardianEmail: withdrawEmail, guardianRelationship: "Mother", ...NEW_AGENCY,
    });
    await db.update(schema.guardianRelationships).set({ inviteTokenHash: hashToken("withdraw-token") })
      .where(and(eq(schema.guardianRelationships.minorUserId, minorUser), eq(schema.guardianRelationships.status, "invited")));
    const guardian = await makeUser();
    await db.update(schema.users).set({ email: withdrawEmail }).where(eq(schema.users.id, guardian));
    await call(guardian, "POST", "/guardian/invitations/withdraw-token/consent", {
      authority: true, consents: ["account", "data_processing"], files: [await upload(guardian, "guardian")],
    });
    const app = await applicationOf(minorUser);
    const agencyId = app.answers.createdAgencyId as string;
    await inviteFor(app.id, agencyId);
    const [relationship] = await db.select().from(schema.guardianRelationships).where(eq(schema.guardianRelationships.minorUserId, minorUser));
    await call(guardian, "POST", `/guardian/relationships/${relationship!.id}/withdraw`, { reason: "Withdrawn in synthetic test." });
    expect((await applicationOf(minorUser)).status).toBe("withdrawn");
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({ archivedAt: expect.any(Date), claimable: false });
    expect(await db.$count(schema.agencyInvites, eq(schema.agencyInvites.applicationId, app.id))).toBe(0);
  });

  test("approval of an existing agency links mother agency and creates one verified representation", async () => {
    const user = await makeUser();
    const listing = await makeAgency("mother");
    const { id } = await submitRepresented(user, { motherAgencySource: "existing", motherAgencyId: listing.id, representedSince: "2024-06-01" });
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await verifyAll(id);
    await call(reviewer, "POST", `/admin/applications/${id}/approve`, {});
    expect((await actorFor(user)).roles).toEqual(["represented_model"]);
    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, user));
    expect(profile!.motherAgencyId).toBe(listing.id);
    const relationships = await db.select().from(schema.professionalRelationships)
      .where(and(eq(schema.professionalRelationships.userId, user), eq(schema.professionalRelationships.role, "represented_model")));
    expect(relationships).toHaveLength(1);
    expect(relationships[0]).toMatchObject({
      targetAgencyId: listing.id, targetModelId: null, agencyId: null, kind: "representation", status: "verified",
      startedOn: "2024-06-01", endedOn: null, archivedAt: null, decidedBy: reviewer,
    });
    expect(relationships[0]!.decidedAt).toBeInstanceOf(Date);
    expect(relationships[0]!.description.length).toBeGreaterThan(0);
    const [log] = await db.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.action, "relationship.create"), eq(schema.auditLogs.entityId, relationships[0]!.id)));
    expect(log).toMatchObject({ actorId: reviewer, asStaff: true, entityType: "relationship" });
  });

  test("approval of a new agency links the created agency without claiming it", async () => {
    const user = await makeUser();
    const { id } = await submitRepresented(user, { ...NEW_AGENCY, representedSince: "2024-03-04" });
    const agencyId = (await applicationOf(user)).answers.createdAgencyId as string;
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await verifyAll(id);
    await call(reviewer, "POST", `/admin/applications/${id}/approve`, {});
    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, user));
    expect(profile!.motherAgencyId).toBe(agencyId);
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({ listed: true, claimable: true, claimedAt: null, businessVerifiedAt: null, archivedAt: null });
    const relationships = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.userId, user));
    expect(relationships).toHaveLength(1);
    expect(relationships[0]).toMatchObject({ targetAgencyId: agencyId, role: "represented_model", status: "verified", startedOn: "2024-03-04" });
  });

  test("approval transitions an active pending, info_requested or awaiting_guardian representation", async () => {
    for (const status of ["pending", "info_requested", "awaiting_guardian"] as const) {
      const user = await makeUser();
      const listing = await makeAgency("local");
      const { id } = await submitRepresented(user, { motherAgencySource: "existing", motherAgencyId: listing.id, representedSince: "2024-01-02" });
      const [existing] = await db.insert(schema.professionalRelationships).values({
        userId: user, role: "represented_model", targetAgencyId: listing.id, kind: "placement",
        startedOn: "2022-01-01", description: "Earlier submitted relationship", status,
      }).returning();
      await call(reviewer, "POST", `/admin/applications/${id}/start`);
      await verifyAll(id);
      await call(reviewer, "POST", `/admin/applications/${id}/approve`, {});
      const relationships = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.userId, user));
      expect(relationships).toHaveLength(1);
      expect(relationships[0]).toMatchObject({
        id: existing!.id, status: "verified", startedOn: "2024-01-02", decidedBy: reviewer,
      });
      expect(relationships[0]!.decidedAt).toBeInstanceOf(Date);
      const [log] = await db.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.action, "relationship.update"), eq(schema.auditLogs.entityId, existing!.id)));
      expect(log).toMatchObject({ actorId: reviewer, asStaff: true, entityType: "relationship" });
    }
  });

  test("approval keeps an existing verified representation without creating a duplicate", async () => {
    const user = await makeUser();
    const listing = await makeAgency("local");
    const { id } = await submitRepresented(user, { motherAgencySource: "existing", motherAgencyId: listing.id, representedSince: "2024-05-06" });
    const [existing] = await db.insert(schema.professionalRelationships).values({
      userId: user, role: "represented_model", targetAgencyId: listing.id, kind: "representation",
      startedOn: "2021-01-01", description: "Already verified relationship", status: "verified",
    }).returning();
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await verifyAll(id);
    await call(reviewer, "POST", `/admin/applications/${id}/approve`, {});
    const relationships = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.userId, user));
    expect(relationships).toHaveLength(1);
    expect(relationships[0]).toMatchObject({ id: existing!.id, status: "verified", startedOn: "2021-01-01" });
    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, user));
    expect(profile!.motherAgencyId).toBe(listing.id);
  });

  test("approval fails when the selected or created agency is missing, unlisted or archived", async () => {
    async function preparedApplication(kind: "existing" | "new") {
      const user = await makeUser();
      const listing = await makeAgency("local");
      const { id } = await submitRepresented(user, kind === "existing"
        ? { motherAgencySource: "existing", motherAgencyId: listing.id }
        : NEW_AGENCY);
      const agencyId = kind === "existing" ? listing.id : (await applicationOf(user)).answers.createdAgencyId as string;
      await call(reviewer, "POST", `/admin/applications/${id}/start`);
      await verifyAll(id);
      return { user, id, agencyId };
    }

    const archived = await preparedApplication("existing");
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, archived.agencyId));
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${archived.id}/approve`, {}))).toBe("wrong_state");
    expect((await applicationOf(archived.user)).status).toBe("under_review");
    expect(await db.$count(schema.modelProfiles, eq(schema.modelProfiles.userId, archived.user))).toBe(0);
    expect(await db.$count(schema.professionalRelationships, eq(schema.professionalRelationships.userId, archived.user))).toBe(0);

    const missing = await preparedApplication("existing");
    await db.delete(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, missing.agencyId));
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${missing.id}/approve`, {}))).toBe("not_found");

    const unlisted = await preparedApplication("existing");
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, unlisted.agencyId));
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${unlisted.id}/approve`, {}))).toBe("wrong_state");

    const archivedNew = await preparedApplication("new");
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, archivedNew.agencyId));
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${archivedNew.id}/approve`, {}))).toBe("wrong_state");

    const missingNew = await preparedApplication("new");
    await db.delete(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, missingNew.agencyId));
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${missingNew.id}/approve`, {}))).toBe("not_found");
  });

  test("legacy represented-model answers still submit and approve without a linked agency", async () => {
    const user = await makeUser();
    const result = await submitRepresented(user, { motherAgencyName: "Legacy Sample Agency", motherAgencyCountry: "BG" });
    expect(result.status).toBe("submitted");
    const app = await applicationOf(user);
    expect(app.answers).toMatchObject({ motherAgencyName: "Legacy Sample Agency", motherAgencyCountry: "BG", representedSince: "2025-01-01" });
    expect(app.answers.motherAgencySource).toBeUndefined();
    expect(app.answers.createdAgencyId).toBeUndefined();
    expect(await db.$count(schema.agencyProfiles)).toBe(0);
    await call(reviewer, "POST", `/admin/applications/${result.id}/start`);
    await verifyAll(result.id);
    await call(reviewer, "POST", `/admin/applications/${result.id}/approve`, {});
    expect((await actorFor(user)).roles).toEqual(["represented_model"]);
    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, user));
    expect(profile!.motherAgencyId).toBeNull();
    expect(await db.$count(schema.professionalRelationships, eq(schema.professionalRelationships.userId, user))).toBe(0);
    expect((await applicationOf(user)).status).toBe("approved");
  });
});
