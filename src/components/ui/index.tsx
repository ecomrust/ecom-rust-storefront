import Link from "next/link";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "outline" | "destructive";

const variants: Record<Variant, string> = {
  primary: "bg-accent text-white hover:opacity-90",
  outline: "border border-foreground/40 bg-surface text-foreground hover:bg-background",
  destructive: "border border-destructive bg-surface text-destructive hover:bg-destructive/5",
};

const button = (variant: Variant, className = "", square = false) =>
  `inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-md py-2 ${square ? "w-11 shrink-0" : "px-4"} font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`;

export function Button({
  variant = "outline",
  className,
  square,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; square?: boolean }) {
  return <button type={type} className={button(variant, className, square)} {...props} />;
}

export function ButtonLink({
  href,
  variant = "outline",
  className,
  children,
}: {
  href: string;
  variant?: Variant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={button(variant, className)}>
      {children}
    </Link>
  );
}

export const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-border bg-surface px-3 py-2 text-body text-foreground aria-invalid:border-destructive";

export function Field({
  label,
  error,
  id,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; error?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="text-label font-semibold">
        {label}
      </label>
      <input
        id={id}
        className={inputClass}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} className="text-label text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`min-w-0 rounded-lg border border-border bg-surface p-4 ${className}`}>{children}</div>;
}

export function Banner({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="min-w-0 break-words rounded-md border border-destructive bg-surface p-4 text-destructive">
      {children}
    </div>
  );
}

export function Badge({ children, success }: { children: ReactNode; success?: boolean }) {
  return (
    <span
      className={`inline-flex w-fit rounded px-2 py-1 text-label font-semibold ${success ? "bg-success-surface text-success" : "bg-background text-muted"}`}
    >
      {children}
    </span>
  );
}

export function EmptyState({ copy: [heading, body], action }: { copy: readonly string[]; action?: ReactNode }) {
  return (
    <section className="flex flex-col items-center gap-2 py-16 text-center">
      <h2>{heading}</h2>
      <p className="max-w-md text-muted">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </section>
  );
}

export function Money({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`text-body tabular-nums ${className}`}>{children}</span>;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-border/70 ${className}`} />;
}

const icons = {
  cart: "M3 4h2l2.4 10.2a1 1 0 0 0 1 .8h8.8a1 1 0 0 0 1-.8L20 7H6M9 20h.01M17 20h.01",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "M6 6l12 12M18 6L6 18",
  minus: "M5 12h14",
  plus: "M12 5v14M5 12h14",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
};

export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={icons[name]} />
    </svg>
  );
}
