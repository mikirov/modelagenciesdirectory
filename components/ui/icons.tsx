import type { ReactNode } from "react";

/** The brand sheet's line icons: one weight, round ends. Always decoration beside words, so hidden from screen readers. */
function Icon({ children, className = "size-5", filled = false }: { children: ReactNode; className?: string; filled?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>
      {children}
    </svg>
  );
}

type Props = { className?: string };

export const SearchIcon = (props: Props) => <Icon {...props}><circle cx="10.5" cy="10.5" r="6.75" /><path d="m15.5 15.5 5 5" /></Icon>;
export const UserIcon = (props: Props) => <Icon {...props}><circle cx="12" cy="7.75" r="4" /><path d="M4.5 20.5v-1a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v1" /></Icon>;
export const ArrowIcon = (props: Props) => <Icon {...props}><path d="M4 12h16m-5.5-5.5L20 12l-5.5 5.5" /></Icon>;
export const LockIcon = (props: Props) => <Icon {...props}><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></Icon>;
export const BookmarkIcon = ({ filled, ...props }: Props & { filled?: boolean }) => <Icon filled={filled} {...props}><path d="M6 3.75h12v16.5l-6-4.5-6 4.5z" /></Icon>;
export const EyeIcon = (props: Props) => <Icon {...props}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.75" /></Icon>;
export const EyeOffIcon = (props: Props) => <Icon {...props}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.75" /><path d="m4 20 16-16" /></Icon>;
export const VerifiedIcon = (props: Props) => (
  <Icon {...props}>
    <path d="m12 2.6 2.5 1.8 3.1 0 .95 2.95 2.5 1.8L20.1 12l.95 2.85-2.5 1.8-.95 2.95-3.1 0L12 21.4l-2.5-1.8-3.1 0-.95-2.95-2.5-1.8L3.9 12l-.95-2.85 2.5-1.8.95-2.95 3.1 0z" />
    <path d="m8.6 12.2 2.3 2.3 4.5-4.7" />
  </Icon>
);
/** The gold dot means something is unread. The number is always written beside it. */
export const BellIcon = ({ dot = false, className = "size-5" }: Props & { dot?: boolean }) => (
  <span className="relative inline-flex">
    <Icon className={className}><path d="M6 16.75V10.5a6 6 0 0 1 12 0v6.25l1.5 1.5h-15z" /><path d="M10 21h4M12 4.5V3" /></Icon>
    {dot ? <span aria-hidden className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-gold" /> : null}
  </span>
);
