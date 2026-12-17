import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { OpButton } from "@/components/form/op-button";
import type { FieldSpec, Option } from "@/components/form/types";
import { Badge, Details, Panel } from "@/components/ui/primitives";

export const IMAGE_ACCEPT = ".jpg,.jpeg,.png,.webp";

export const reasonField = (label: string, help: string): FieldSpec => ({
  name: "reason", label, help, type: "textarea", rows: 3, required: true, maxLength: 2000,
});

export const imageField = (
  name: string, label: string, help: string, purpose: "profile_image" | "agency_logo", currentId?: string | null,
): FieldSpec => ({
  name, label, help, type: "files", purpose, maxFiles: 1, accept: IMAGE_ACCEPT,
  defaultValue: currentId ? [{ id: currentId, name: label, size: 0 }] : [],
});

export const visibilityOptions = (labels: { private: string; members: string }): Option[] => [
  { value: "private", label: labels.private },
  { value: "members", label: labels.members },
];

export async function ProfileArchiveButton({ apiPath, archived }: { apiPath: string; archived: boolean }) {
  const [t, common] = await Promise.all([getTranslations("admin.profiles"), getTranslations("admin.common")]);
  const fields = [reasonField(common("reason"), t("reasonHelp"))];
  return archived ? (
    <OpButton
      action={`${apiPath}/unarchive`} label={t("restore")} variant="primary"
      confirm={{ title: t("restoreTitle"), body: t("restoreBody"), confirmLabel: t("restoreConfirm"), fields }}
    />
  ) : (
    <OpButton
      action={`${apiPath}/archive`} label={t("archive")} variant="destructive"
      confirm={{ title: t("archiveTitle"), body: t("archiveBody"), confirmLabel: t("archiveConfirm"), fields }}
    />
  );
}

export async function ProfileOwnerPanel({ userId, name, email, placeholder }: { userId: string; name: string; email: string; placeholder: boolean }) {
  const t = await getTranslations("admin.profiles");
  return (
    <Panel title={t("owner")}>
      <Details columns={1} items={[
        { label: t("owner"), value: <>{name}<span className="block break-all text-sm text-soft">{email}</span></> },
        { label: t("openAccount"), value: <Link className="link" href={`/admin/users/${userId}`}>{t("openAccount")}<span className="sr-only">: {name}</span></Link> },
      ]} />
      {placeholder ? (
        <div className="mt-5 space-y-1.5">
          <Badge tone="caution">{t("placeholder")}</Badge>
          <p className="text-sm text-soft">{t("placeholderHelp")}</p>
        </div>
      ) : null}
    </Panel>
  );
}
