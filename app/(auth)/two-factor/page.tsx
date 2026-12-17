import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { eq } from "drizzle-orm";
import { AuthForm } from "@/components/auth/auth-form";
import { PasskeyStepUp } from "@/components/auth/passkey-step-up";
import { safeNext } from "@/lib/auth/next-path";
import { getActor } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.twoFactor"))("title") };
}

export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const next = safeNext(query.next);
  const backup = query.method === "backup";
  const t = await getTranslations("auth");
  const actor = await getActor();
  let stepUp = false;
  if (actor && actor.staffRoles.length > 0 && actor.twoFactorEnabled && !actor.secondFactorVerified) {
    const [passkey] = await getDb().select({ id: schema.passkeys.id }).from(schema.passkeys)
      .where(eq(schema.passkeys.userId, actor.userId)).limit(1);
    stepUp = Boolean(passkey);
  }
  if (stepUp) {
    return (
      <>
        <h1 className="display text-[2.5rem]">{t("twoFactor.stepUpTitle")}</h1>
        <p className="mt-4 text-soft">{t("twoFactor.stepUpIntro")}</p>
        <div className="mt-8"><PasskeyStepUp next={next} /></div>
      </>
    );
  }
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
