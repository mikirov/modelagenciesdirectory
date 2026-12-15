/** Supplied MAD. artwork. Never re-typeset: see public/brand and scripts/extract-brand.py. */
export function Lockup({ className = "w-80", alt }: { className?: string; alt: string }) {
  return (
    <>
      <img src="/brand/lockup-ink.png" width={1117} height={851} alt={alt} className={`for-light h-auto ${className}`} />
      <img src="/brand/lockup-ivory.png" width={1117} height={851} alt={alt} className={`for-dark h-auto ${className}`} />
    </>
  );
}

export function Mark({ className = "h-6", alt = "MAD." }: { className?: string; alt?: string }) {
  return (
    <>
      <img src="/brand/mark-ink.png" width={833} height={238} alt={alt} className={`for-light w-auto ${className}`} />
      <img src="/brand/mark-ivory.png" width={833} height={238} alt={alt} className={`for-dark w-auto ${className}`} />
    </>
  );
}
