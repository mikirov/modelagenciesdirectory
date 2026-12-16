"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

export interface NavItem {
  href: string;
  label: string;
}

/** Full-height menu for phones and tablets, built on the native dialog element. */
export function NavDrawer({
  groups,
  labels,
  id,
  trigger = true,
  footer,
}: {
  groups: Array<{ title?: string; items: NavItem[] }>;
  labels: { open: string; close: string; nav: string };
  /** Lets another control open the menu, such as the tab bar. */
  id?: string;
  /** Leaves out the button when another control opens it. */
  trigger?: boolean;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    ref.current?.close();
  }, [pathname]);

  return (
    <div className="lg:hidden">
      {trigger ? (
        <button type="button" onClick={() => ref.current?.showModal()} className="-mr-1 flex min-h-11 items-center gap-2.5 px-1 font-medium">
          {labels.open}
          <span aria-hidden className="grid w-5 gap-[5px]"><span className="h-px bg-current" /><span className="h-px bg-current" /></span>
        </button>
      ) : null}
      <dialog
        ref={ref}
        id={id}
        aria-label={labels.nav}
        className="drawer m-0 ml-auto h-dvh max-h-none w-[min(22rem,88vw)] max-w-none overscroll-contain bg-ground text-ink"
        onClick={(event) => {
          if (event.target === ref.current) ref.current?.close();
        }}
      >
        <div className="flex min-h-full flex-col px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-4">
          <button type="button" onClick={() => ref.current?.close()} className="min-h-11 self-end font-medium">
            {labels.close}
          </button>
          <nav aria-label={labels.nav} className="mt-4 space-y-8">
            {groups.map((group, index) => (
              <div key={index}>
                {group.title ? <p className="caps mb-2 text-[0.75rem] text-soft">{group.title}</p> : null}
                <ul className="space-y-1">
                  {group.items.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={pathname === item.href ? "page" : undefined}
                        className="heading flex min-h-11 items-center py-2 text-[1.375rem] aria-[current=page]:underline aria-[current=page]:decoration-gold aria-[current=page]:underline-offset-8"
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          {footer ? <div className="mt-10 border-t border-line pt-5">{footer}</div> : null}
        </div>
      </dialog>
    </div>
  );
}
