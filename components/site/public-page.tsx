import type { ReactNode } from "react";

export const WRAP = "mx-auto max-w-[84rem] px-5 md:px-10";

export function PublicTitle({ title, intro, children }: { title: string; intro?: string; children?: ReactNode }) {
  return (
    <div className="pb-12 pt-10 md:pb-16 md:pt-20">
      <h1 className="display max-w-[18ch] text-[clamp(2.5rem,10vw,4.75rem)]">{title}</h1>
      {intro ? <p className="mt-6 max-w-[58ch] text-[1.0625rem] leading-relaxed text-soft md:text-[1.1875rem]">{intro}</p> : null}
      {children}
    </div>
  );
}

/** Heading beside its text on wide screens, above it on phones. */
export function Split({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="grid gap-x-16 gap-y-5 border-t border-line py-10 md:grid-cols-[18rem_1fr] md:py-14">
      <h2 className="heading text-[1.625rem] md:text-[1.75rem]">{title}</h2>
      <div className="max-w-[68ch] text-[1.0625rem] leading-relaxed">{children}</div>
    </section>
  );
}

export const Paragraphs = ({ items }: { items: string[] }) => <div className="space-y-4">{items.map((item) => <p key={item}>{item}</p>)}</div>;
