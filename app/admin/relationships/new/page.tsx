import Link from "next/link";
import { eq } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { relationshipFormFields, relationshipFormOptions } from "@/components/admin/relationship-form";
import { OpForm } from "@/components/form/op-form";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb, schema } from "@/lib/db";
import { today } from "@/lib/domain/dates";
import { one, type Query } from "@/lib/ui/query";

export default async function AdminNewRelationshipPage({ searchParams }: { searchParams: Promise<Query> }) {
  await requireStaff("relationships");
  const query = await searchParams;
  const subjectId = one(query, "subjectId")?.slice(0, 200);
  const db = getDb();
  const [t, options, subjectEmail] = await Promise.all([
    getTranslations("admin.relationships"),
    relationshipFormOptions(db),
    subjectId
      ? db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, subjectId)).limit(1).then((rows) => rows[0]?.email)
      : Promise.resolve(undefined),
  ]);
  const fields = await relationshipFormFields({ editing: false, values: { subjectEmail }, options, today: today() });
  return (
    <>
      <PageHeader back={<Link className="link" href="/admin/relationships">{t("back")}</Link>} title={t("new")} intro={t("createIntro")} />
      <div className="max-w-4xl">
        <Panel>
          <OpForm action="/api/v1/admin/relationships" submitLabel={t("create")} success={t("saved")} redirectTo="/admin/relationships/{id}" fields={fields} />
        </Panel>
      </div>
    </>
  );
}
