import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { ReportEditor } from "@/components/finance/report-editor";
import { PageHeader } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { AMENDABLE, loadReport } from "@/lib/domain/reports";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("finance.list"))("title") };
}

export default async function EditReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireCapability("submit_report");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const current = await loadReport(getDb(), id);
  if (!current || current.report.userId !== actor.userId) notFound();
  const amend = AMENDABLE.includes(current.report.status);
  if (!amend && current.report.status !== "draft") redirect(`/app/reports/${id}`);
  const t = await getTranslations("finance");
  return (
    <>
      <PageHeader back={<Link className="link" href={`/app/reports/${id}`}>{current.data.reference}</Link>} title={amend ? t("edit.amendTitle") : t("edit.draftTitle")} intro={amend ? t("edit.amendIntro") : undefined} />
      <ReportEditor actor={actor} current={current} />
    </>
  );
}
