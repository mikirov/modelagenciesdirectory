import Link from "next/link";
import { ArrowIcon } from "./icons";
import type { ButtonHTMLAttributes, ComponentProps } from "react";

export type ButtonVariant = "primary" | "secondary" | "tertiary" | "destructive";

const BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-control text-[0.9375rem] font-medium leading-tight transition-colors disabled:opacity-55 aria-disabled:opacity-55";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-ink px-5 py-2.5 text-on-ink hover:bg-ink/85",
  secondary: "border border-gold px-5 py-2.5 text-ink hover:border-ink hover:bg-ink hover:text-on-ink",
  tertiary:
    "px-1 py-2 text-ink underline decoration-gold decoration-1 underline-offset-[0.3em] hover:decoration-ink",
  destructive: "border border-negative px-5 py-2.5 text-negative hover:bg-negative hover:text-ground",
};

export function buttonClass(variant: ButtonVariant = "primary", extra = ""): string {
  return `${BASE} ${VARIANTS[variant]} ${extra}`;
}

export function Button({
  variant = "primary",
  loading = false,
  loadingLabel,
  className = "",
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  loading?: boolean;
  loadingLabel?: string;
}) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass(variant, className)}
    >
      {loading ? (
        <>
          <span
            aria-hidden
            className="size-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent"
          />
          {loadingLabel ?? children}
        </>
      ) : (
        children
      )}
    </button>
  );
}

/** A link that looks like a button. Primary ones carry the arrow, because they lead to another page. */
export function ButtonLink({
  variant = "primary",
  className = "",
  children,
  ...rest
}: ComponentProps<typeof Link> & { variant?: ButtonVariant }) {
  return (
    <Link {...rest} className={buttonClass(variant, className)}>
      {children}
      {variant === "primary" ? <ArrowIcon className="size-4" /> : null}
    </Link>
  );
}
