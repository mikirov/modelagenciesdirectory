import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { Badge, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { PolicyText } from "@/components/site/policy-text";
import { legalDraft } from "@/content/legal";
import { getSettings } from "@/lib/auth/session";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { POLICY_SLUGS, type PolicySlug } from "@/lib/domain/constants";
import { openPoints, policyHistory } from "@/lib/domain/policies";
import { dateFormat } from "@/lib/i18n/format";

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const actor = await requireStaff("policies");
  const slug = (await params).slug as PolicySlug;
  if (!POLICY_SLUGS.includes(slug)) notFound();
  const [t, common, titles, format, rows] = await Promise.all([getTranslations("platform.policies"), getTranslations("admin.common"), getTranslations("legal.titles"), dateFormat(actor), policyHistory(getDb(), slug)]);
  const draft = rows.find((row) => row.policy.status === "draft")?.policy;
  const published = rows.filter((row) => row.policy.status === "published");
  const points = draft ? openPoints(draft.body).length : 0;
  const bodyField = { name: "body", label: t("body"), help: t("bodyHelp"), type: "textarea", rows: 22, required: true, maxLength: 60_000 } as const;
  return (
    <>
      <PageHeader back={<Link className="link" href="/admin/policies">{t("back")}</Link>} title={titles(slug)} actions={<a className="link py-2.5" href={`/legal/${slug}`}>{t("view")}</a>} />
      <div className="max-w-4xl space-y-6">
        {draft ? (
          <>
            <Panel title={t("editTitle", { version: draft.version })}>
              <OpForm key={draft.id} action={`/api/v1/admin/policies/${draft.id}`} method="PATCH" submitLabel={t("save")} success={t("saved")} fields={[{ ...bodyField, defaultValue: draft.body }]} />
              <details className="mt-6">
                <summary className="link inline-flex min-h-11 items-center">{t("preview")}</summary>
                <PolicyText text={draft.body} level={3} className="mt-3" />
              </details>
            </Panel>
            <Panel title={t("publishTitle", { version: draft.version })} intro={`${t("publishIntro")} ${t("unsaved")}`}>
              {points > 0 ? <div className="mb-6"><Notice tone="caution" title={t("openPoints", { count: points })}>{t("openPointsBody")}</Notice></div> : null}
              <OpForm action={`/api/v1/admin/policies/${draft.id}/publish`} submitLabel={t("publishSubmit", { version: draft.version })} fields={[
                { name: "legallyReviewed", label: t("lawyer"), help: t("lawyerHelp"), type: "checkbox", required: true },
                { name: "reason", label: t("reason"), type: "textarea", rows: 3, required: true, maxLength: 2000 },
              ]} />
            </Panel>
          </>
        ) : (
          <Panel title={t("createTitle")} intro={published.length > 0 ? t("createFromPublished") : t("createFromWorking")}>
            <OpForm key={rows.length} action="/api/v1/admin/policies" extra={{ slug }} submitLabel={t("create")} fields={[{ ...bodyField, defaultValue: published[0]?.policy.body ?? legalDraft(slug, await getSettings()) }]} />
          </Panel>
        )}
        <Panel title={t("versions")}>
          {published.length === 0 ? <p className="text-soft">{t("noVersions")}</p> : (
            <ul className="divide-y divide-line">
              {published.map(({ policy, author }) => (
                <li key={policy.id} className="py-4 first:pt-0 last:pb-0">
                  <p className="flex flex-wrap items-center justify-between gap-3"><span className="font-medium">{t("version", { version: policy.version })}</span><Badge tone={policy.legallyReviewed ? "positive" : "caution"}>{policy.legallyReviewed ? t("reviewed") : t("notReviewed")}</Badge></p>
                  <p className="text-sm text-soft">{policy.publishedAt ? `${t("publishedAt", { date: format.dateTime(policy.publishedAt) })}. ` : ""}{t("created", { date: format.date(policy.createdAt), name: author ?? common("system") })}.</p>
                  <details>
                    <summary className="link inline-flex min-h-11 items-center">{t("read")}<span className="sr-only">: {policy.version}</span></summary>
                    <PolicyText text={policy.body} level={3} className="mt-3" />
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
