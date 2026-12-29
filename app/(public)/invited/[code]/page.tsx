import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OpButton } from "@/components/form/op-button";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import { getActor } from "@/lib/auth/session";
import type { Actor } from "@/lib/permissions/check";
import { getDb } from "@/lib/db";
import { lookUpCodeForPage } from "@/lib/domain/code-lookup";
import type { DiscountCode } from "@/lib/domain/discount-codes";
import { afterFreePass, freePassState } from "@/lib/domain/free-passes";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.invited");
  return { title: t("metaTitle"), robots: { index: false }, referrer: "no-referrer" };
}

export default async function InvitedPage({ params }: Props) {
  const { code } = await params;
  const db = getDb();
  const [t, actor] = await Promise.all([getTranslations("public.invited"), getActor()]);
  const found = await lookUpCodeForPage(db, actor?.userId ?? null, decodeURIComponent(code));
  if (found === "limited") return <Shell title={t("limitedTitle")} intro={t("limitedBody")} />;
  if (found?.discount) return <DiscountOffer discount={found.discount} actor={actor} />;
  const pass = found?.pass ?? null;
  const state = pass ? freePassState(pass) : "unknown";
  const own = Boolean(pass && actor && pass.claimedBy === actor.userId && state !== "withdrawn");

  if (pass && actor && own) {
    const next = await afterFreePass(db, actor.userId, pass.activatedAt !== null);
    return (
      <Shell title={t("savedTitle")} intro={pass.activatedAt ? t("savedActive") : t("savedWaiting")}>
        <ButtonLink href={next}>{t("continue")}</ButtonLink>
      </Shell>
    );
  }
  if (!pass || state !== "open") {
    const reason = state === "expired" ? "expired" : pass?.claimedBy && state !== "withdrawn" ? "used" : "unknown";
    return (
      <Shell title={t(`${reason}Title`)} intro={t(`${reason}Body`)}>
        <ButtonLink variant="secondary" href="/membership">{t("seeMembership")}</ButtonLink>
      </Shell>
    );
  }

  const next = encodeURIComponent(`/invited/${pass.code}`);
  const length = pass.months === null ? t("noEnd") : t("months", { months: pass.months });
  return (
    <div className={`${WRAP} pb-20`}>
      <PublicTitle title={pass.recipient ? t("titleFor", { name: pass.recipient }) : t("title")} intro={t("lead", { length })}>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          {!actor ? (
            <>
              <ButtonLink href={`/auth?mode=sign-up&next=${next}`}>{t("create")}</ButtonLink>
              <ButtonLink variant="secondary" href={`/auth?next=${next}`}>{t("signIn")}</ButtonLink>
            </>
          ) : actor.suspended ? <Notice tone="caution" title={t("suspended")} />
            : !actor.emailVerified ? <Notice tone="caution" title={t("unverifiedTitle")}>{t("unverifiedBody")}</Notice>
            : <OpButton action="/api/v1/free-passes/claim" body={{ code: pass.code }} label={t("accept")} variant="primary" followUrl />}
        </div>
        {actor && !actor.suspended && actor.emailVerified ? <p className="mt-4 text-sm text-soft">{t("signedInAs", { email: actor.email })}</p> : null}
      </PublicTitle>
      <Steps title={t("stepsTitle")} steps={(["account", "apply", "start"] as const).map((step) => ({ title: t(`steps.${step}.title`), body: t(`steps.${step}.body`) }))} />
      <p className="max-w-[66ch] border-t border-line pt-8 text-soft">{pass.months === null ? t("afterNoEnd") : t("after")}</p>
    </div>
  );
}

async function DiscountOffer({ discount: { code, percent, months }, actor }: { discount: DiscountCode; actor: Actor | null }) {
  const t = await getTranslations("public.invited");
  const free = percent === 100;
  const title = free ? (months === null ? t("code.freeAlways") : t("code.freeMonths", { months })) : months === null ? t("code.offAlways", { percent }) : t("code.offMonths", { percent, months });
  const approved = Boolean(actor && actor.roles.length > 0);
  const next = encodeURIComponent(`/invited/${code}`);
  return (
    <div className={`${WRAP} pb-20`}>
      <PublicTitle title={title} intro={approved ? t("code.ready", { code }) : t("code.lead", { code })}>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          {!actor ? (
            <>
              <ButtonLink href={`/auth?mode=sign-up&next=${next}`}>{t("create")}</ButtonLink>
              <ButtonLink variant="secondary" href={`/auth?next=${next}`}>{t("signIn")}</ButtonLink>
            </>
          ) : actor.suspended ? <Notice tone="caution" title={t("suspended")} />
            : approved ? <ButtonLink href={`/app/membership?code=${encodeURIComponent(code)}`}>{t("code.use")}</ButtonLink>
            : <ButtonLink href="/app/application">{t("code.apply")}</ButtonLink>}
        </div>
      </PublicTitle>
      {approved ? null : (
        <Steps title={t("stepsTitle")} steps={[
          { title: t("steps.account.title"), body: t("code.account") },
          { title: t("steps.apply.title"), body: t("steps.apply.body") },
          { title: t("code.startTitle"), body: t("code.start") },
        ]} />
      )}
      <p className="max-w-[66ch] border-t border-line pt-8 text-soft">{t(free ? (months === null ? "code.afterFreeAlways" : "code.afterFree") : months === null ? "code.afterDiscountAlways" : "code.afterDiscount")}</p>
    </div>
  );
}

function Steps({ title, steps }: { title: string; steps: Array<{ title: string; body: string }> }) {
  return (
    <section aria-labelledby="steps" className="border-t border-line py-10 md:py-14">
      <h2 id="steps" className="heading text-[1.625rem] md:text-[1.75rem]">{title}</h2>
      <ol className="mt-8 grid gap-8 md:grid-cols-3 md:gap-12">
        {steps.map((step, index) => (
          <li key={step.title} className="border-l-2 border-gold pl-5">
            <p className="figures text-sm text-soft">{index + 1}</p>
            <h3 className="mt-1 font-semibold">{step.title}</h3>
            <p className="mt-1 text-soft">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Shell({ title, intro, children }: { title: string; intro: string; children?: React.ReactNode }) {
  return (
    <div className={`${WRAP} pb-20`}>
      <PublicTitle title={title} intro={intro}>{children ? <div className="mt-8">{children}</div> : null}</PublicTitle>
    </div>
  );
}
