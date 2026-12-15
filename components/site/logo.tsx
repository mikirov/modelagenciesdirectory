// The hidden theme variant is lazy, so browsers never download it.

/** Supplied MAD. artwork. Never re-typeset: see public/brand and scripts/extract-brand.py. */
export function Lockup({ className = "w-80", alt, priority = false }: { className?: string; alt: string; priority?: boolean }) {
  return (
    <>
      <img src="/brand/lockup-ink.webp" fetchPriority={priority ? "high" : undefined} width={1117} height={851} alt={alt} className={`for-light h-auto ${className}`} />
      <img src="/brand/lockup-ivory.webp" loading="lazy" width={1117} height={851} alt={alt} className={`for-dark h-auto ${className}`} />
    </>
  );
}

export function Mark({ className = "h-6", alt = "MAD." }: { className?: string; alt?: string }) {
  return (
    <>
      <img src="/brand/mark-ink.webp" width={833} height={238} alt={alt} className={`for-light w-auto ${className}`} />
      <img src="/brand/mark-ivory.webp" loading="lazy" width={833} height={238} alt={alt} className={`for-dark w-auto ${className}`} />
    </>
  );
}
