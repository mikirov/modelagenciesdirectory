"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "./nav-drawer";

export function SideNav({ groups, label }: { groups: Array<{ title?: string; items: NavItem[] }>; label: string }) {
  const pathname = usePathname();
  const isCurrent = (address: string) => {
    const href = address.split("?")[0]!;
    return href === "/app" || href === "/admin" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  };
  return (
    <nav aria-label={label} className="space-y-7">
      {groups.map((group, index) => (
        <div key={index}>
          {group.title ? <p className="caps mb-1.5 text-[0.75rem] text-soft">{group.title}</p> : null}
          <ul>
            {group.items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isCurrent(item.href) ? "page" : undefined}
                  className="relative block py-1.5 hover:underline aria-[current=page]:font-semibold aria-[current=page]:before:absolute aria-[current=page]:before:-left-8 aria-[current=page]:before:top-1.5 aria-[current=page]:before:h-6 aria-[current=page]:before:w-[3px] aria-[current=page]:before:bg-gold"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
