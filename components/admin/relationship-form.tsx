import { asc } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { OpButton } from "@/components/form/op-button";
import type { FieldSpec, Option } from "@/components/form/types";
import { schema, type Db } from "@/lib/db";
import { MEMBER_ROLES, RELATIONSHIP_KINDS } from "@/lib/domain/constants";
import { RELATIONSHIP_QUEUE } from "@/lib/domain/relationships";
import { reasonField } from "./profile";

export async function RelationshipArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  const [t, common] = await Promise.all([getTranslations("admin.relationships"), getTranslations("admin.common")]);
  const fields = [reasonField(common("reason"), t("archiveReasonHelp"))];
  const base = `/api/v1/admin/relationships/${id}`;
  return archived ? (
    <OpButton
      action={`${base}/unarchive`} label={t("restore")} variant="primary"
      confirm={{ title: t("restoreTitle"), body: t("restoreBody"), confirmLabel: t("restoreConfirm"), fields }}
    />
  ) : (
    <OpButton
      action={`${base}/archive`} label={t("archive")} variant="destructive"
      confirm={{ title: t("archiveTitle"), body: t("archiveBody"), confirmLabel: t("archiveConfirm"), fields }}
    />
  );
}

export interface RelationshipFormOptions {
  roles: Option[];
  kinds: Option[];
  statuses: Option[];
  agencies: Option[];
  targetAgencies: Option[];
  targetModels: Option[];
  targetPhotographers: Option[];
  targetBrands: Option[];
}

export interface RelationshipFormValues {
  subjectEmail?: string;
  role?: string;
  agencyId?: string | null;
  targetAgencyId?: string | null;
  targetModelId?: string | null;
  targetPhotographerId?: string | null;
  targetBrandId?: string | null;
  kind?: string;
  startedOn?: string;
  endedOn?: string | null;
  description?: string;
  status?: string;
}

export async function relationshipFormOptions(
  db: Db,
  current: { agencyId?: string | null; targetAgencyId?: string | null; targetModelId?: string | null; targetPhotographerId?: string | null; targetBrandId?: string | null } = {},
): Promise<RelationshipFormOptions> {
  const [agencies, models, photographers, brands, t, labels] = await Promise.all([
    db.select({ id: schema.agencyProfiles.id, name: schema.agencyProfiles.name, archivedAt: schema.agencyProfiles.archivedAt })
      .from(schema.agencyProfiles).orderBy(asc(schema.agencyProfiles.name)),
    db.select({ id: schema.modelProfiles.id, name: schema.modelProfiles.professionalName, archivedAt: schema.modelProfiles.archivedAt })
      .from(schema.modelProfiles).orderBy(asc(schema.modelProfiles.professionalName)),
    db.select({ id: schema.photographerProfiles.userId, name: schema.photographerProfiles.professionalName, archivedAt: schema.photographerProfiles.archivedAt })
      .from(schema.photographerProfiles).orderBy(asc(schema.photographerProfiles.professionalName)),
    db.select({ id: schema.brandClientProfiles.userId, name: schema.brandClientProfiles.companyName, archivedAt: schema.brandClientProfiles.archivedAt })
      .from(schema.brandClientProfiles).orderBy(asc(schema.brandClientProfiles.companyName)),
    getTranslations("admin.relationships"),
    getTranslations("labels"),
  ]);
  const suffix = ` (${t("archived")})`;
  const option = (row: { id: string; name: string; archivedAt: Date | null }): Option => ({
    value: row.id, label: row.archivedAt ? `${row.name}${suffix}` : row.name,
  });
  return {
    roles: MEMBER_ROLES.map((value) => ({ value, label: labels(`role.${value}`) })),
    kinds: RELATIONSHIP_KINDS.map((value) => ({ value, label: labels(`relationship.${value}`) })),
    statuses: RELATIONSHIP_QUEUE.map((value) => ({ value, label: labels(`decision.${value}`) })),
    agencies: agencies.filter((row) => !row.archivedAt || row.id === current.agencyId).map(option),
    targetAgencies: agencies.filter((row) => !row.archivedAt || row.id === current.targetAgencyId).map(option),
    targetModels: models.filter((row) => !row.archivedAt || row.id === current.targetModelId).map(option),
    targetPhotographers: photographers.filter((row) => !row.archivedAt || row.id === current.targetPhotographerId).map(option),
    targetBrands: brands.filter((row) => !row.archivedAt || row.id === current.targetBrandId).map(option),
  };
}

export async function relationshipFormFields({
  editing, values = {}, options, today,
}: {
  editing: boolean;
  values?: RelationshipFormValues;
  options: RelationshipFormOptions;
  today: string;
}): Promise<FieldSpec[]> {
  const [t, common] = await Promise.all([getTranslations("admin.relationships"), getTranslations("admin.common")]);
  return [
    { name: "subjectEmail", label: t("subjectEmail"), help: t("subjectEmailHelp"), type: "email", required: true, maxLength: 254, defaultValue: values.subjectEmail ?? "" },
    { name: "role", label: t("role"), type: "select", required: true, half: true, options: options.roles, defaultValue: values.role ?? "" },
    { name: "agencyId", label: t("agencies"), help: t("agencyHelp"), type: "select", half: true, options: options.agencies, defaultValue: values.agencyId ?? "", clearable: editing },
    { name: "targetType", label: t("targetType"), type: "select", required: true, half: true, defaultValue: values.targetModelId ? "model" : values.targetPhotographerId ? "photographer" : values.targetBrandId ? "brand" : "agency", options: [{ value: "agency", label: t("targetTypeAgency") }, { value: "model", label: t("targetTypeModel") }, { value: "photographer", label: t("targetTypePhotographer") }, { value: "brand", label: t("targetTypeBrand") }] },
    { name: "targetAgencyId", label: t("targetAgency"), type: "select", required: true, half: true, options: options.targetAgencies, defaultValue: values.targetAgencyId ?? "", showWhen: { field: "targetType", in: ["agency"] } },
    { name: "targetModelId", label: t("targetModel"), type: "select", required: true, half: true, options: options.targetModels, defaultValue: values.targetModelId ?? "", showWhen: { field: "targetType", in: ["model"] } },
    { name: "targetPhotographerId", label: t("targetPhotographer"), type: "select", required: true, half: true, options: options.targetPhotographers, defaultValue: values.targetPhotographerId ?? "", showWhen: { field: "targetType", in: ["photographer"] } },
    { name: "targetBrandId", label: t("targetBrand"), type: "select", required: true, half: true, options: options.targetBrands, defaultValue: values.targetBrandId ?? "", showWhen: { field: "targetType", in: ["brand"] } },
    { name: "kind", label: t("kind"), type: "select", required: true, half: true, options: options.kinds, defaultValue: values.kind ?? "" },
    { name: "status", label: t("status"), type: "select", required: true, half: true, options: options.statuses, defaultValue: values.status ?? "pending" },
    { name: "startedOn", label: t("startedOn"), type: "date", required: true, half: true, max: today, defaultValue: values.startedOn ?? "" },
    { name: "endedOn", label: t("endedOn"), help: t("endedOnHelp"), type: "date", half: true, max: today, defaultValue: values.endedOn ?? "", clearable: editing },
    { name: "description", label: t("description"), help: t("descriptionHelp"), type: "textarea", required: true, rows: 5, maxLength: 1500, defaultValue: values.description ?? "" },
    { name: "reason", label: common("reason"), help: t("reasonHelp"), type: "textarea", rows: 3, required: editing, maxLength: 2000, defaultValue: "" },
    { name: "files", label: t("evidence"), help: t("evidenceHelp"), type: "files", purpose: "relationship", maxFiles: 10 },
  ];
}
