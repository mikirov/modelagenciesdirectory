import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { Notice } from "@/components/ui/primitives";
import { getDb } from "@/lib/db";
import { DEDUCTION_CATEGORIES, INVOICE_STATUSES, JOB_CATEGORIES } from "@/lib/domain/constants";
import { countryOptions } from "@/lib/domain/countries";
import { today } from "@/lib/domain/dates";
import { currencyOptions } from "@/lib/domain/money";
import { evidenceFiles, type loadReport } from "@/lib/domain/reports";
import type { Actor } from "@/lib/permissions/check";
import { ReportForm, type ReportFormValues } from "./report-form";

const EMPTY: ReportFormValues = {
  reference: "", category: "", country: "", city: "", startsOn: "", endsOn: "", currency: "", grossAmount: "", invoiceStatus: "", invoicedAmount: "", invoicedOn: "", dueOn: "", receivedAmount: "", receivedOn: "", agency: null, deductions: [], files: [],
};
/** A draft stores "not filled in yet" as zero. Showing 0.00 would look like an answer. */
const typed = (amount: string) => (/^[0.]+$/.test(amount) ? "" : amount);

/** Prepares the report form: names for every choice, and the saved answers. */
export async function ReportEditor({ actor, current }: { actor: Actor; current?: NonNullable<Awaited<ReturnType<typeof loadReport>>> }) {
  const [t, labels, locale, messages] = await Promise.all([getTranslations("finance.edit"), getTranslations("labels"), getLocale(), getMessages()]);
  const data = current?.data;
  const files = data ? await evidenceFiles(getDb(), data.evidence) : [];
  const decided = current?.report.decidedAt != null;
  const initial: ReportFormValues = data ? {
    reference: data.reference, category: data.category, country: data.country, city: data.city, startsOn: data.startsOn, endsOn: data.endsOn, currency: data.currency, grossAmount: typed(data.grossAmount), invoiceStatus: data.invoiceStatus,
    invoicedAmount: typed(data.invoicedAmount), invoicedOn: data.invoicedOn ?? "", dueOn: data.dueOn ?? "", receivedAmount: typed(data.receivedAmount), receivedOn: data.receivedOn ?? "", agency: data.agencyId ? { id: data.agencyId, name: data.agencyName ?? "" } : null,
    deductions: data.deductions.map((item) => ({ ...item, note: item.note ?? "" })), files: decided ? [] : files,
  } : EMPTY;
  return (
    <div className="max-w-6xl space-y-8">
      <div className="max-w-[46rem]"><Notice>{t("privacy")}{actor.isMinor ? <span className="mt-2 block">{t("guardian")}</span> : null}</Notice></div>
      <NextIntlClientProvider messages={{ ui: messages.ui, finance: { form: messages.finance.form } } as never}>
        <ReportForm
          id={current?.report.id ?? null} mode={current && current.report.status !== "draft" ? "amend" : "edit"} initial={initial} locale={locale} today={today()} needsReason={decided} guardian={actor.isMinor} alreadySent={decided ? files : []}
          options={{
            categories: JOB_CATEGORIES.map((value) => ({ value, label: labels(`job.${value}`) })), countries: countryOptions(locale), currencies: currencyOptions(locale),
            invoice: INVOICE_STATUSES.map((value) => ({ value, label: labels(`invoice.${value}`) })), deductions: DEDUCTION_CATEGORIES.map((value) => ({ value, label: labels(`deduction.${value}`) })),
          }}
        />
      </NextIntlClientProvider>
    </div>
  );
}
