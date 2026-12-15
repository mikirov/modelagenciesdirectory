import { requireStaff } from "@/lib/auth/staff";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/primitives";

export default async function AdminHome() {
  await requireStaff();
  const t = await getTranslations("admin");
  return <PageHeader title={t("nav.home")} intro={t("home.intro")} />;
}
