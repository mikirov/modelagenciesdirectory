import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { QueuePages } from "@/components/admin/filters";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import { CopyButton } from "@/components/ui/copy-button";
import { Badge, DataTable, EmptyState, PageHeader, Panel, type Tone } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { withVercelShare } from "@/lib/auth/vercel-share";
import { getDb } from "@/lib/db";
import {
  DEFAULT_FREE_PASS_MONTHS, FREE_PASS_LINK_DAYS, FREE_PASS_MONTHS, FREE_PASS_PAGE_SIZE, freePassList, freePassUrl, type FreePassState,
} from "@/lib/domain/free-passes";
import { dateFormat } from "@/lib/i18n/format";
import { pageOf, type Query } from "@/lib/ui/query";

const TONES: Record<FreePassState, Tone> = { open: "neutral", accepted: "caution", active: "positive", ended: "neutral", expired: "neutral", withdrawn: "negative" };

export default async function FreeAccessPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("billing");
  const query = await searchParams;
  const page = pageOf(query);
  const [t, common, format, { rows, total }] = await Promise.all([
    getTranslations("admin.freeAccess"), getTranslations("admin.common"), dateFormat(actor), freePassList(getDb(), page),
  ]);
  const request = { headers: await headers() };
  const lengthOf = (months: number | null) => (months === null ? t("noEnd") : t("months", { months }));
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <div className="space-y-10">
        <Panel title={t("new")} intro={t("newIntro", { days: FREE_PASS_LINK_DAYS })} className="max-w-3xl">
          <OpForm
            action="/api/v1/admin/free-passes" submitLabel={t("create")} success={t("created")} resetOnSuccess
            fields={[
              { name: "recipient", label: t("recipient"), help: t("recipientHelp"), maxLength: 80, half: true },
              {
                name: "months", label: t("length"), help: t("lengthHelp"), type: "select", required: true, half: true, defaultValue: DEFAULT_FREE_PASS_MONTHS,
                options: FREE_PASS_MONTHS.map((value) => ({ value, label: lengthOf(value === "none" ? null : Number(value)) })),
              },
            ]}
          />
        </Panel>
        {rows.length === 0 ? <EmptyState title={t("none")}>{t("noneBody")}</EmptyState> : (
          <DataTable caption={t("title")} rows={rows} rowKey={(row) => row.pass.id} columns={[
            { key: "recipient", header: t("for"), cell: ({ pass }) => <>{pass.recipient ?? t("anyone")}<span className="block text-sm text-soft">{pass.code}</span></> },
            { key: "length", header: t("length"), cell: ({ pass }) => lengthOf(pass.months) },
            {
              key: "status", header: common("status"), cell: ({ pass, state, endsAt }) => (
                <>
                  <Badge tone={TONES[state]}>{t(`states.${state}`)}</Badge>
                  {state === "open" ? <span className="block text-sm text-soft">{t("until", { date: format.date(pass.expiresAt) })}</span>
                    : state === "active" && endsAt ? <span className="block text-sm text-soft">{t("until", { date: format.date(endsAt) })}</span> : null}
                </>
              ),
            },
            { key: "member", header: t("member"), cell: (row) => (row.memberName ? <>{row.memberName}<span className="block break-all text-sm text-soft">{row.memberEmail}</span></> : "") },
            {
              key: "actions", header: t("actions"), align: "right", cell: ({ pass, state }) => (
                <span className="inline-flex flex-wrap justify-end gap-x-4">
                  {state === "open" ? <CopyButton value={withVercelShare(freePassUrl(pass.code), request)} label={t("copy")} copiedLabel={t("copied")} failedLabel={t("copyFailed")} ariaLabel={`${t("copy")}: ${pass.recipient ?? pass.code}`} variant="tertiary" /> : null}
                  {["open", "accepted", "active"].includes(state) ? (
                    <OpButton
                      action={`/api/v1/admin/free-passes/${pass.id}/withdraw`} label={state === "active" ? t("end") : t("withdraw")} variant="tertiary"
                      confirm={state === "active"
                        ? { title: t("endTitle"), body: t("endBody"), confirmLabel: t("end") }
                        : { title: t("withdrawTitle"), body: t("withdrawBody"), confirmLabel: t("withdraw") }}
                    />
                  ) : null}
                </span>
              ),
            },
          ]} />
        )}
        <QueuePages path="/admin/free-access" query={query} page={page} total={total} size={FREE_PASS_PAGE_SIZE} />
      </div>
    </>
  );
}
