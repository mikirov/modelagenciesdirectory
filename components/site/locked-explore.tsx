import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { LockIcon } from "@/components/ui/icons";
import { paywallTarget } from "@/lib/domain/public-directory";

const PLACEHOLDERS = [["w-40", "w-28"], ["w-52", "w-36"], ["w-32", "w-24"]] as const;

const Bar = ({ className }: { className: string }) => <span className={`block h-3 rounded-full bg-sunken ${className}`} />;

export async function LockedExplore({ count }: { count: number }) {
  const t = await getTranslations("public.home.explore");
  return (
    <section aria-labelledby="explore" className="mx-auto max-w-3xl px-5 pb-16 md:pb-24">
      <div className="text-center">
        <h2 id="explore" className="display text-[clamp(2.25rem,7.5vw,3.25rem)]">{t("title")}</h2>
        <p className="mx-auto mt-3 max-w-[48ch] text-soft">{t("intro")}</p>
      </div>
      <ul aria-hidden className="mt-8 space-y-3">
        {PLACEHOLDERS.map(([name, place]) => (
          <li key={name} className="rounded-card bg-surface p-5 ring-1 ring-line">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-2.5"><Bar className={`!h-4 ${name}`} /><Bar className={place} /></div>
              <LockIcon className="size-5 text-gold" />
            </div>
            <div className="mt-4 space-y-2.5 border-t border-line pt-4"><Bar className="w-full" /><Bar className="w-11/12" /><Bar className="w-2/3" /></div>
          </li>
        ))}
      </ul>
      <div className="mt-6 rounded-card bg-surface p-6 text-center ring-1 ring-gold md:p-8">
        <h3 className="heading text-[1.5rem]">{t("unlockTitle", { count })}</h3>
        <p className="mx-auto mt-2 max-w-[48ch] text-soft">{t("unlockBody")}</p>
        <ButtonLink className="mt-5" href={paywallTarget(null, false, "/app").href}>{t("unlock")}</ButtonLink>
      </div>
    </section>
  );
}
