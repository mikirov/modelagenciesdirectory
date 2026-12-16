import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { actorFor, call, db, makeUser, outcome, reset, upload, uploadImage } from "./setup";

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

async function approve(applicationId: string) {
  await call(reviewer, "POST", `/admin/applications/${applicationId}/start`);
  for (const check of await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.applicationId, applicationId))) {
    await call(verifier, "POST", `/admin/verifications/${check.id}/decide`, { status: "verified" });
  }
  await call(reviewer, "POST", `/admin/applications/${applicationId}/approve`);
}

describe("application pictures", () => {
  test("a submitted picture is stored on the application", async () => {
    const user = await makeUser();
    const image = await uploadImage(user, "profile_image");
    const { id } = await call<{ id: string }>(user, "POST", "/applications", { ...model(), profileImage: [image] });
    const [row] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    expect(row!.profileImageFileId).toBe(image);
    expect(row!.answers).not.toHaveProperty("profileImage");
  });

  test("a picture is optional and a stored one survives a resubmission", async () => {
    const user = await makeUser();
    const image = await uploadImage(user, "profile_image");
    const { id } = await call<{ id: string }>(user, "POST", "/applications", { ...model(), profileImage: [image] });
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await call(reviewer, "POST", `/admin/applications/${id}/request-information`, { message: "More detail, please." });
    await call(user, "POST", "/applications", model({ portfolioUrl: "https://new.example.test" }));
    const [row] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    expect(row!.profileImageFileId).toBe(image);
  });

  test("a picture owned by someone else is refused", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const image = await uploadImage(owner, "profile_image");
    expect(await outcome(call(other, "POST", "/applications", { ...model(), profileImage: [image] }))).toBe("invalid:profileImage=bad_file");
  });

  test("a file uploaded for another purpose is refused", async () => {
    const user = await makeUser();
    const document = await upload(user, "identity");
    expect(await outcome(call(user, "POST", "/applications", { ...model(), profileImage: [document] }))).toBe("invalid:profileImage=bad_file");
  });

  test("a non-image is refused at upload, before any application", async () => {
    const user = await makeUser();
    const { storeFile } = await import("@/lib/domain/files");
    expect(await outcome(storeFile(db, user, "profile_image", "synthetic.pdf", Buffer.from("%PDF-1.4 synthetic")))).toBe("file_type");
  });
});
