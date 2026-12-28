import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { AGENCY_DIMENSIONS } from "@/lib/domain/constants";
import { agencyAnswers, call, db, makeAgency, makeBrand, makeModel, makePhotographer, makeUser, outcome, reset, upload } from "./setup";

beforeEach(reset);

type Profile = { model: Record<string, unknown> | null; photographer: Record<string, unknown> | null; brand: Record<string, unknown> | null; agencies: Array<Record<string, unknown>> };
type Approval = { subject: string; wardName: string; work: Record<string, unknown> | null; review: Record<string, unknown> | null; report: Record<string, unknown> | null };

describe("your own profile", () => {
  test("has only the profiles the member owns", async () => {
    const model = await makeUser({ roles: ["represented_model"] });
    const profile = await makeModel(model);
    const own = await call<Profile>(model, "GET", "/me/profile");
    expect(own).toMatchObject({ model: { id: profile.id, slug: profile.slug, visibility: "members", publicListing: true, archived: false, campaigns: [] }, photographer: null, brand: null, agencies: [] });
    expect(JSON.stringify(own)).not.toContain("1999-05-05");
    expect(await call<Profile>(await makeUser(), "GET", "/me/profile")).toEqual({ model: null, photographer: null, brand: null, agencies: [] });
  });

  test("covers photographers, brands and agencies", async () => {
    expect((await call<Profile>(await makePhotographer(), "GET", "/me/profile")).photographer).toMatchObject({ professionalName: "Sample Photographer", visibility: "members" });
    expect((await call<Profile>(await makeBrand(), "GET", "/me/profile")).brand).toMatchObject({ companyName: "Sample Brand", position: "Director" });
    const owner = await makeUser({ roles: ["mother_agency"] });
    const agency = await makeAgency("mother", owner);
    await makeAgency();
    expect((await call<Profile>(owner, "GET", "/me/profile")).agencies).toMatchObject([{ id: agency.id, slug: agency.slug, businessVerified: false }]);
  });
});

describe("your own application", () => {
  test("gives back the draft, and only to its owner", async () => {
    const applicant = await makeUser();
    const { id } = await call<{ id: string }>(applicant, "POST", "/applications", { role: "freelance_model", intent: "draft", professionalName: "Synthetic Applicant", dateOfBirth: "1999-05-05" });
    expect(await call<Record<string, unknown>>(applicant, "GET", `/me/applications/${id}`)).toMatchObject({ id, role: "freelance_model", status: "draft", dateOfBirth: "1999-05-05", answers: { professionalName: "Synthetic Applicant" }, files: [] });
    expect(await outcome(call(await makeUser(), "GET", `/me/applications/${id}`))).toBe("not_found");
  });
});

describe("what a guardian is asked to approve", () => {
  async function family() {
    const minor = await makeUser({ roles: ["represented_model"], name: "Synthetic Young Member" });
    await makeModel(minor, `${new Date().getUTCFullYear() - 16}-01-01`);
    const guardian = await makeUser();
    const [relationship] = await db.insert(schema.guardianRelationships).values({
      minorUserId: minor, guardianUserId: guardian, guardianName: "Synthetic Guardian", guardianEmail: `${guardian}@example.test`, relationship: "Parent", status: "verified", verifiedAt: new Date(),
    }).returning();
    for (const type of ["account", "data_processing", "profile_visibility", "financial_reports", "reviews"] as const) {
      await db.insert(schema.guardianConsents).values({ guardianRelationshipId: relationship!.id, type, granted: true, recordedBy: guardian });
    }
    return { minor, guardian, relationship: relationship! };
  }
  const approvalFor = async (subjectId: string) => (await db.select().from(schema.guardianApprovals).where(eq(schema.guardianApprovals.subjectId, subjectId)))[0]!.id;

  test("shows documented work and a review in full to that guardian only", async () => {
    const { minor, guardian, relationship } = await family();
    const agency = await makeAgency();
    const file = await upload(minor, "relationship");
    const work = await call<{ id: string }>(minor, "POST", "/relationships", { agencyId: agency.id, kind: "booking", startedOn: "2026-01-10", endedOn: "2026-02-10", description: "Synthetic booking for an automated test.", files: [file] });
    const workApproval = await approvalFor(work.id);
    expect(await call<Approval>(guardian, "GET", `/guardian/approvals/${workApproval}`)).toMatchObject({
      subject: "relationship", wardName: "Synthetic Young Member", review: null, report: null, work: { kind: "booking", targetName: agency.name, files: [{ id: file }] },
    });
    for (const other of [minor, await makeUser()]) expect(await outcome(call(other, "GET", `/guardian/approvals/${workApproval}`))).toBe("not_found");

    await db.update(schema.professionalRelationships).set({ status: "verified" }).where(eq(schema.professionalRelationships.id, work.id));
    const review = await call<{ id: string }>(minor, "POST", "/reviews", {
      relationshipId: work.id, body: "Synthetic review text written by an automated test. It describes the work and nothing else.", truthful: true,
      scores: Object.fromEntries(AGENCY_DIMENSIONS.map((dimension) => [dimension, 4])), answers: agencyAnswers,
    });
    const reviewApproval = await approvalFor(review.id);
    const shown = await call<Approval>(guardian, "GET", `/guardian/approvals/${reviewApproval}`);
    expect(shown).toMatchObject({ subject: "agency_review", work: null, review: { type: "agency", targetName: agency.name, files: [{ id: file }] } });
    expect(shown.review!.scores).toHaveLength(AGENCY_DIMENSIONS.length);

    await db.update(schema.guardianRelationships).set({ status: "withdrawn" }).where(eq(schema.guardianRelationships.id, relationship.id));
    expect(await outcome(call(guardian, "GET", `/guardian/approvals/${reviewApproval}`))).toBe("not_found");
  });
});
