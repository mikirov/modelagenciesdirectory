// The hidden theme variant is lazy, so browsers never download it.

/** MAD. artwork, traced from the brand sheet. Never re-typeset: see scripts/trace-brand.py. */
export function Lockup({ className = "w-80", alt, priority = false }: { className?: string; alt: string; priority?: boolean }) {
  return (
    <>
      <img src="/brand/lockup-ink.svg" fetchPriority={priority ? "high" : undefined} width={480} height={303} alt={alt} className={`for-light h-auto ${className}`} />
      <img src="/brand/lockup-ivory.svg" loading="lazy" width={480} height={303} alt={alt} className={`for-dark h-auto ${className}`} />
    </>
  );
}

export function Mark({ className = "h-6", alt = "MAD." }: { className?: string; alt?: string }) {
  return (
    <>
      <img src="/brand/mark-ink.svg" fetchPriority="low" width={360} height={112} alt={alt} className={`for-light w-auto ${className}`} />
      <img src="/brand/mark-ivory.svg" loading="lazy" width={360} height={112} alt={alt} className={`for-dark w-auto ${className}`} />
    </>
  );
}

/** The wide version, with the full name beside the mark. The small lettering needs at least 44 px of height. */
export function WideMark({ className = "h-12", alt }: { className?: string; alt: string }) {
  return (
    <>
      <img src="/brand/wide-ink.svg" loading="lazy" width={454} height={78} alt={alt} className={`for-light w-auto ${className}`} />
      <img src="/brand/wide-ivory.svg" loading="lazy" width={454} height={78} alt={alt} className={`for-dark w-auto ${className}`} />
    </>
  );
}
