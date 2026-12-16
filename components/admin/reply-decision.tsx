import { getTranslations } from "next-intl/server";
import { OpButton } from "@/components/form/op-button";

/** Publish or reject one reply. The reason goes to the person who wrote it. */
export async function ReplyDecision({ id }: { id: string }) {
  const [t, p, common] = await Promise.all([getTranslations("admin.moderation"), getTranslations("platform.reviews"), getTranslations("admin.common")]);
  const path = `/api/v1/admin/responses/${id}/decide`;
  return (
    <div className="flex flex-wrap gap-3">
      <OpButton action={path} body={{ approve: true }} label={t("publishReply")} variant="primary" confirm={{ title: p("publishReplyTitle"), body: p("publishReplyBody"), confirmLabel: t("publishReply") }} />
      <OpButton action={path} body={{ approve: false }} label={t("rejectReply")} variant="destructive" confirm={{ title: t("rejectReplyTitle"), body: p("rejectReplyBody"), confirmLabel: t("rejectReply"), fields: [{ name: "reason", label: common("message"), help: common("messageHelp"), type: "textarea", required: true, maxLength: 2000 }] }} />
    </div>
  );
}
