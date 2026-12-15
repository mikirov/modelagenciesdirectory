import Link from "next/link";
import type { Place } from "@/lib/domain/places";

/** Links to place pages, with the number of listings behind each. */
export function PlaceLinks({ title, places }: { title: string; places: Array<Place & { href: string }> }) {
  if (places.length === 0) return null;
  return (
    <section className="mt-16">
      <h2 className="heading text-[1.625rem]">{title}</h2>
      <ul className="mt-4 grid grid-cols-1 gap-x-10 border-t border-line sm:grid-cols-2 lg:grid-cols-4">
        {places.map((place) => (
          <li key={place.href} className="border-b border-line">
            <Link href={place.href} className="flex min-h-12 items-center justify-between gap-4 decoration-gold underline-offset-4 hover:underline">
              {place.name}<span className="figures text-sm text-soft">{place.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
