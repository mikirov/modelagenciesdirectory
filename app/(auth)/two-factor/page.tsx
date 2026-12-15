import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AuthForm } from "@/components/auth/auth-form";
import { safeNext } from "@/lib/auth/next-path";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.twoFactor"))("title") };
}

export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const next = safeNext(query.next);
  const backup = query.method === "backup";
  const t = await getTranslations("auth");
  return (
    <>
      <h1 className="display text-[2.5rem]">{t("twoFactor.title")}</h1>
      {backup ? null : <p className="mt-4 text-soft">{t("twoFactor.intro")}</p>}
      <div className="mt-8">
        <AuthForm
          key={backup ? "backup" : "app"}
          endpoint={backup ? "/two-factor/verify-backup-code" : "/two-factor/verify-totp"} next={next} submitLabel={t("twoFactor.submit")}
          fields={[backup ? { name: "code", label: t("backupCode"), required: true } : { name: "code", label: t("code"), type: "code", required: true, maxLength: 7 }]}
        />
      </div>
      <p className="mt-6">
        <Link className="link" href={`/two-factor?next=${encodeURIComponent(next)}${backup ? "" : "&method=backup"}`}>
          {backup ? t("twoFactor.useApp") : t("twoFactor.useBackup")}
        </Link>
      </p>
    </>
  );
}
