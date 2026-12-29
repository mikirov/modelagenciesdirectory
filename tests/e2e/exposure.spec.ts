import { readdir, readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { SERVER_SECRETS } from "../../playwright.config";
import { grantStaff, sql } from "./fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";

/** Shapes of real keys, in case one is ever pasted into the code. */
const KEY_SHAPES = [/\b[sr]k_(test|live)_\w{6,}/, /\bwhsec_\w{6,}/, /postgres(ql)?:\/\/\w+:/, /-----BEGIN [A-Z ]*PRIVATE KEY/, /\bAKIA[0-9A-Z]{16}\b/];

const foundSecrets = (text: string) => [
  ...Object.entries(SERVER_SECRETS).filter(([, value]) => text.includes(value)).map(([name]) => name),
  ...KEY_SHAPES.filter((shape) => shape.test(text)).map(String),
];

test("the files sent to every browser hold no secrets, no server settings and no source maps", async () => {
  const names = (await readdir(".next/static", { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => `${entry.parentPath}/${entry.name}`);
  expect(names.filter((name) => name.endsWith(".js")).length).toBeGreaterThan(10);
  expect(names.filter((name) => name.endsWith(".map"))).toEqual([]);
  const text = (await Promise.all(names.filter((name) => /\.(js|css|json|txt)$/.test(name)).map((name) => readFile(name, "utf8")))).join("\n");
  expect(text, "the search really covers our own code").toContain("/api/v1/files");
  expect(foundSecrets(text)).toEqual([]);
  // Only names of settings. Even without a value, they would mean server code was bundled for the browser.
  // The sign-in library's own browser code reads BETTER_AUTH_SECRET by name; foundSecrets above looks for its value.
  const settings = [...(await readFile(".env.example", "utf8")).matchAll(/^([A-Z0-9_]+)=/gm)].map((match) => match[1]!).filter((name) => !["SITE_URL", "BETTER_AUTH_SECRET"].includes(name));
  expect(settings.length).toBeGreaterThan(15);
  expect(settings.filter((name) => text.includes(name))).toEqual([]);
  for (const server of ["drizzle-orm", "model_private", "wrapped_key", "date_of_birth"]) expect(text, server).not.toContain(server);
});

/** Everything a page brings along: its HTML, the data for its components, and each answer it loads. */
async function payload(page: Page, path: string): Promise<string> {
  const bodies: Array<Promise<string>> = [];
  const keep = (response: { headers(): Record<string, string>; text(): Promise<string> }) => {
    if (/html|json|x-component|text\/plain/.test(response.headers()["content-type"] ?? "")) bodies.push(response.text().catch(() => ""));
  };
  page.on("response", keep);
  const response = await page.goto(path, { waitUntil: "networkidle" });
  page.off("response", keep);
  expect(response!.status(), path).toBeLessThan(400);
  return (await Promise.all(bodies)).join("\n");
}

test("private details of others never travel with a page", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const mark = (name: string) => `private-${name}-${Math.random().toString(36).slice(2, 10)}`;
  const secret = { reviewer: mark("reviewer"), legalName: mark("legal"), agencyName: mark("agency"), agencyEmail: mark("contact"), description: mark("relationship"), note: mark("note"), fileName: mark("file"), storageKey: mark("storage"), wrappedKey: mark("wrapped"), guardian: mark("guardian") };
  const gated = {
    description: mark("description"), city: mark("city"), market: "runway",
    website: `https://${mark("website")}.example.test`, instagram: `https://instagram.example.test/${mark("instagram")}`,
  };
  const born = "1987-06-05";
  const slug = mark("slug").replace("private-", "");
  const writer = `writer-${slug}`;

  // One member with a published review, a profile and a guardian record, and an agency with private contacts.
  await sql`insert into users (id, name, email, email_verified) values (${writer}, ${secret.reviewer}, ${`${writer}@example.test`}, true)`;
  const [agency] = await sql`insert into agency_profiles (slug, name, kind, country, city, description, markets, website, instagram, listed, synthetic, claimed_at, founder_affiliated, offers_on_stay, offers_direct_booking, booking_model_verified_at)
    values (${slug}, ${`Sample ${slug}`}, 'mother', 'IT', ${gated.city}, ${gated.description}, ${`{${gated.market}}`}::text[], ${gated.website}, ${gated.instagram}, true, true, now(), true, true, true, now()) returning id`;
  await sql`insert into agency_private (agency_id, legal_name, contact_email) values (${agency!.id}, ${secret.agencyName}, ${secret.agencyEmail})`;
  await sql`insert into agency_representatives (agency_id, user_id, position) values (${agency!.id}, ${writer}, ${secret.note})`;
  const [model] = await sql`insert into model_profiles (user_id, slug, professional_name, country, visibility, synthetic) values (${writer}, ${`model-${slug}`}, ${`Sample Model ${slug}`}, 'FR', 'members', true) returning id`;
  await sql`insert into model_private (model_profile_id, date_of_birth, legal_name) values (${model!.id}, ${born}, ${secret.legalName})`;
  await sql`insert into guardian_relationships (minor_user_id, guardian_name, guardian_email, relationship) values (${writer}, ${secret.guardian}, 'g@example.test', 'Mother')`;
  const [relationship] = await sql`insert into professional_relationships (user_id, role, target_agency_id, kind, started_on, description, status) values (${writer}, 'represented_model', ${agency!.id}, 'booking', '2026-01-10', ${secret.description}, 'verified') returning id`;
  const [review] = await sql`insert into agency_reviews (reviewer_id, reviewer_role, agency_id, relationship_id, title, body, status, submitted_at, published_at) values (${writer}, 'represented_model', ${agency!.id}, ${relationship!.id}, ${`Public title ${slug}`}, 'Synthetic review text.', 'published', now(), now()) returning id`;
  await sql`insert into moderation_events (agency_review_id, action, internal_note) values (${review!.id}, 'approve', ${secret.note})`;
  const [file] = await sql`insert into files (owner_id, purpose, original_name, content_type, size, sha256, storage_key, key_id, wrapped_key) values (${writer}, 'relationship', ${secret.fileName}, 'application/pdf', 1, 'x', ${secret.storageKey}, 'k', ${secret.wrappedKey}) returning id`;
  await sql`insert into review_evidence (file_id, relationship_id) values (${file!.id}, ${relationship!.id})`;

  const check = async (page: Page, who: string, paths: string[], allowed: string[] = []) => {
    for (const path of paths) {
      const text = await payload(page, path);
      expect.soft(foundSecrets(text), `${who} ${path}: server secrets`).toEqual([]);
      expect.soft(Object.entries({ ...secret, born, writer }).filter(([name, value]) => !allowed.includes(name) && text.includes(value)).map(([name]) => name), `${who} ${path}: private details`).toEqual([]);
    }
  };

  const visitor = await (await newVisitor(browser)).newPage();
  await check(visitor, "visitor", ["/", "/agencies", `/agencies?q=${slug}`, `/agencies/${slug}`, "/agencies/in/italy", "/membership", "/legal/privacy", "/sign-in", `/api/v1/agencies?q=${slug}`, `/api/v1/agencies/${slug}`, "/api/v1/openapi.json", "/api/health"]);

  const expectedAgency = { id: agency!.id, slug, name: `Sample ${slug}`, country: "IT", logoFileId: null };
  const listResponse = await request.get(`/api/v1/agencies?q=${encodeURIComponent(slug)}`);
  expect(listResponse.status()).toBe(200);
  const list = await listResponse.json();
  expect(list.data).toEqual({ rows: [expectedAgency], total: 1 });
  const detailResponse = await request.get(`/api/v1/agencies/${slug}`);
  expect(detailResponse.status()).toBe(200);
  const detail = await detailResponse.json();
  expect(detail.data).toEqual(expectedAgency);
  const apiText = JSON.stringify([list, detail]);
  for (const field of ["description", "city", "kind", "markets", "website", "instagram", "reputation", "founderAffiliated", "offersOnStay", "offersDirectBooking", "claimed", "businessVerified", "synthetic", "updatedAt"]) {
    expect(apiText).not.toContain(`"${field}"`);
  }
  for (const value of [gated.description, gated.city, gated.market, gated.website, gated.instagram]) expect(apiText).not.toContain(value);

  const member = await (await newVisitor(browser)).newPage();
  const email = newEmail("reader");
  await register(member, email);
  await sql`insert into user_roles (user_id, role, granted_by) select id, 'mother_agency', 'browser test' from users where email = ${email}`;
  await sql`insert into memberships (user_id, product, status) select id, 'mother_agency', 'active' from users where email = ${email}`;
  expect(await payload(member, `/app/agencies/${slug}`), "the member does see the review").toContain(`Public title ${slug}`);
  await check(member, "member", ["/app", "/app/account", "/app/agencies", `/app/agencies/${slug}`, "/app/models", `/app/models/model-${slug}`, "/app/photographers", "/app/reviews", "/app/relationships", "/app/reports", "/app/settings", "/app/membership", "/app/support", "/app/notifications"]);

  // A billing administrator manages payments, and has no business with evidence, reviews or dates of birth.
  const staff = await (await newVisitor(browser)).newPage();
  const staffEmail = newEmail("billing");
  await register(staff, staffEmail);
  await grantStaff(staffEmail, "billing_admin");
  await turnOnTwoFactor(staff);
  await check(staff, "billing staff", ["/admin", "/admin/billing", "/admin/sales", "/admin/support"], ["reviewer", "writer"]);

  const records = await (await newVisitor(browser)).newPage();
  const recordsEmail = newEmail("records");
  await register(records, recordsEmail);
  await grantStaff(recordsEmail, "membership_reviewer");
  await turnOnTwoFactor(records);
  await check(records, "records staff", ["/admin/models", "/admin/photographers"], ["reviewer", "writer"]);
});
