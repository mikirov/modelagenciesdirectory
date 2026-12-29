"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export type TabIcon = "explore" | "search" | "people" | "bookmark" | "review" | "bell" | "shield" | "document" | "card" | "menu";
export interface TabItem {
  href: string;
  label: string;
  icon: TabIcon;
  also?: string[];
  /** Number of unread items, with the words for it. */
  badge?: { count: number; label: string };
}

/** Drawn on a 24 px grid with one stroke width, so they sit together. Always next to a text label. */
const PATHS: Record<TabIcon, ReactNode> = {
  explore: <><circle cx="12" cy="12" r="8.5" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></>,
  people: <><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 20c.4-4 3-6 6.5-6s6.1 2 6.5 6M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 14.5c2 .8 3.2 2.7 3.5 5.5" /></>,
  bookmark: <path d="M6.5 4h11v16L12 15.8 6.5 20z" />,
  review: <path d="M4 5h16v11.5h-8L7.5 20v-3.5H4zM8 9h8M8 12.5h5" />,
  bell: <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5h4" />,
  shield: <path d="M12 3.5 19 6v5.5c0 4.3-2.8 7.2-7 9-4.2-1.8-7-4.7-7-9V6zM9 11.8l2.2 2.2 3.8-4" />,
  document: <path d="M6 3.5h8.5L18.5 8v12.5H6zM14 3.5V8.5h4.5M9 12.5h6.5M9 16h4.5" />,
  card: <path d="M3.5 6h17v12.5h-17zM3.5 10.2h17M7 15h3.5" />,
  menu: <path d="M4 8h16M4 16h16" />,
};

const ITEM = "relative flex min-h-14 w-full flex-col items-center justify-center gap-1 px-1 pb-1 pt-1.5 text-soft aria-[current=page]:font-semibold aria-[current=page]:text-ink aria-[current=page]:before:absolute aria-[current=page]:before:inset-x-4 aria-[current=page]:before:-top-px aria-[current=page]:before:h-0.5 aria-[current=page]:before:bg-gold focus-visible:-outline-offset-4";

function Face({ icon, label, badge }: Omit<TabItem, "href" | "also">) {
  return (
    <>
      <span className="relative">
        <svg aria-hidden viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-[1.5]" strokeLinejoin="round" strokeLinecap="round">{PATHS[icon]}</svg>
        {badge ? <span aria-hidden className="figures absolute -top-1.5 left-3.5 min-w-[1.125rem] rounded-full bg-ink px-1 text-center text-[0.6875rem] font-semibold leading-[1.125rem] text-on-ink">{badge.count > 99 ? "99+" : badge.count}</span> : null}
      </span>
      <span className="whitespace-nowrap text-[0.6875rem] leading-tight tracking-[-0.01em]">{label}</span>
    </>
  );
}

/** Below the lg breakpoint. Dialogs open in the browser's top layer, so they are always above it. */
export function TabBar({ items, label, menu }: { items: TabItem[]; label: string; menu: { label: string; dialogId: string } }) {
  const pathname = usePathname();
  // Pages that have no tab of their own, such as settings, mark none.
  const isCurrent = (href: string) => pathname === href || (href !== "/app" && pathname.startsWith(`${href}/`));
  return (
    <nav aria-label={label} className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="mx-auto flex max-w-xl">
        {items.map(({ href, also = [], ...item }) => (
          <li key={href} className="min-w-11 flex-auto">
            <Link href={href} aria-label={item.badge ? `${item.label}, ${item.badge.label}` : undefined} aria-current={[href, ...also].some(isCurrent) ? "page" : undefined} className={ITEM}><Face {...item} /></Link>
          </li>
        ))}
        <li className="min-w-11 flex-auto">
          <button type="button" aria-haspopup="dialog" className={ITEM} onClick={() => (document.getElementById(menu.dialogId) as HTMLDialogElement | null)?.showModal()}>
            <Face icon="menu" label={menu.label} />
          </button>
        </li>
      </ul>
    </nav>
  );
}
