import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { FileLink } from "@/components/form/file-link";
import { Details } from "@/components/ui/primitives";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { formatMoney } from "@/lib/domain/money";
import { evidenceFiles, type ReportData } from "@/lib/domain/reports";
import { dateFormat } from "@/lib/i18n/format";

function Line({ label, note, value, kind = "plain" }: { label: ReactNode; note?: ReactNode; value: string; kind?: "plain" | "minus" | "result" }) {
  return (
    <div className={`flex items-baseline justify-between gap-6 py-2 ${kind === "result" ? "border-t border-ink font-semibold" : ""}`}>
      <dt className="min-w-0 break-words">{label}{note ? <span className="block text-sm font-normal text-soft">{note}</span> : null}</dt>
      <dd className="shrink-0 whitespace-nowrap">{kind === "minus" ? "− " : ""}{value}</dd>
    </div>
  );
}

/** One report or one earlier version, read-only. Gross, invoiced, received, outstanding and net always keep their own line. */
export async function ReportView({ data, heading = "h3" }: { data: ReportData; heading?: "h3" | "h4" }) {
  const [t, amounts, labels, format, locale, files] = await Promise.all([getTranslations("finance.summary"), getTranslations("finance.amount"), getTranslations("labels"), dateFormat(), getLocale(), evidenceFiles(getDb(), data.evidence)]);
  const H = heading;
  const money = (value: string) => formatMoney(value, data.currency, locale);
  const title = "mb-3 font-semibold";
  return (
    <div className="space-y-8">
      <section>
        <H className={title}>{t("job")}</H>
        <Details columns={2} items={[
          { label: t("reference"), value: data.reference },
          { label: t("category"), value: labels(`job.${data.category}`) },
          { label: t("place"), value: `${data.city}, ${countryName(data.country, locale)}` },
          { label: t("period"), value: data.startsOn === data.endsOn ? format.day(data.startsOn) : t("dates", { start: format.day(data.startsOn), end: format.day(data.endsOn) }) },
          { label: t("agency"), value: data.agencyName },
        ]} />
      </section>
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-2">
        <section>
          <H className={title}>{t("earnings")}</H>
          <dl className="figures">
            <Line label={amounts("gross")} value={money(data.grossAmount)} />
            {data.deductions.map((item, index) => (
              <Line key={index} kind="minus" label={labels(`deduction.${item.category}`)} note={<>{item.responsibleParty ? t("by", { name: item.responsibleParty }) : null}{item.note ? <span className="block">{item.note}</span> : null}</>} value={money(item.amount)} />
            ))}
            {data.deductions.length === 0 ? <Line label={amounts("deductions")} value={t("noDeductions")} /> : data.deductions.length > 1 ? <Line label={amounts("deductions")} value={money(data.deductionsAmount)} /> : null}
            <Line kind="result" label={amounts("net")} value={money(data.netAmount)} />
          </dl>
        </section>
        <section>
          <H className={title}>{t("invoice")}</H>
          <p className="mb-2">{labels(`invoice.${data.invoiceStatus}`)}</p>
          <dl className="figures">
            <Line label={amounts("invoiced")} note={data.invoicedOn ? `${t("invoicedOn")}: ${format.day(data.invoicedOn)}` : null} value={money(data.invoicedAmount)} />
            <Line kind="minus" label={amounts("received")} note={data.receivedOn ? `${t("receivedOn")}: ${format.day(data.receivedOn)}` : null} value={money(data.receivedAmount)} />
            <Line kind="result" label={amounts("outstanding")} note={data.dueOn ? `${t("dueOn")}: ${format.day(data.dueOn)}` : null} value={money(data.outstandingAmount)} />
          </dl>
        </section>
      </div>
      <section>
        <H className={title}>{t("evidence")}</H>
        {files.length === 0 ? <p className="text-soft">{t("noEvidence")}</p> : <ul className="space-y-1 break-all">{files.map((file) => <li key={file.id}><FileLink id={file.id} name={file.name} label={t("openFile")} /></li>)}</ul>}
      </section>
    </div>
  );
}
