import { getTranslations } from "next-intl/server";
import { OpButton } from "@/components/form/op-button";
import type { AgencySource } from "@/lib/domain/agency-imports";

export async function AgencySourceLink({ source }: { source: AgencySource | undefined }) {
  const [t, common] = await Promise.all([getTranslations("admin.agencies"), getTranslations("admin.common")]);
  if (!source) return common("notProvided");
  return (
    <>
      {source.url ? <a className="link" href={source.url} target="_blank" rel="noreferrer">{source.name}</a> : source.name}
      {source.checkedOn ? <span className="block text-sm text-soft">{t("checkedOn", { date: source.checkedOn })}</span> : null}
    </>
  );
}

export async function ApproveAgencyButton({ id, name }: { id: string; name: string }) {
  const t = await getTranslations("admin.agencies");
  return (
    <OpButton
      action="/api/v1/admin/agencies/approve" body={{ ids: [id] }} label={t("approve")} ariaLabel={`${t("approve")}: ${name}`}
      confirm={{ title: t("approveTitle", { name }), body: t("approveBody"), confirmLabel: t("approve") }}
    />
  );
}
