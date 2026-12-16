import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ReportEditor } from "@/components/finance/report-editor";
import { PageHeader } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("finance.edit"))("newTitle") };
}

export default async function NewReportPage() {
  const { actor } = await requireCapability("submit_report");
  const t = await getTranslations("finance");
  return (
    <>
      <PageHeader back={<Link className="link" href="/app/reports">{t("detail.back")}</Link>} title={t("edit.newTitle")} intro={t("edit.newIntro")} />
      <ReportEditor actor={actor} />
    </>
  );
}
