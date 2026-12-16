import { getTranslations } from "next-intl/server";
import { dateFormat } from "@/lib/i18n/format";
import type { Actor } from "@/lib/permissions/check";

/** A conversation from the reader's side. Staff are shown as a team, not by name. */
export async function SupportThread({ actor, messages, memberName }: { actor: Actor; messages: Array<{ id: string; fromStaff: boolean; body: string; createdAt: Date }>; memberName?: string }) {
  const [t, format] = await Promise.all([getTranslations("member.support"), dateFormat(actor)]);
  return (
    <ol aria-label={t("thread")} className="space-y-4">
      {messages.map((message) => (
        <li key={message.id} className={`rounded-[3px] px-5 py-4 ring-1 ring-line ${message.fromStaff ? "mr-4 border-l-[3px] border-gold bg-sunken sm:mr-12" : "ml-4 bg-surface sm:ml-12"}`}>
          <p className="flex flex-wrap items-baseline justify-between gap-x-5"><span className="font-semibold">{message.fromStaff ? t("staff") : (memberName ?? t("you"))}</span><time dateTime={message.createdAt.toISOString()} className="figures text-sm text-soft">{format.dateTime(message.createdAt)}</time></p>
          <p className="mt-1.5 whitespace-pre-line break-words">{message.body}</p>
        </li>
      ))}
    </ol>
  );
}
