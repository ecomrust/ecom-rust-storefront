export function SkipLink({ label }: { label: string }) {
  return (
    <a href="#main" className="sr-only z-10 bg-surface p-2 focus:not-sr-only focus:absolute focus:top-2 focus:left-2">
      {label}
    </a>
  );
}

export function Main({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-content flex-1 px-4 py-6 outline-none md:py-8">
      {children}
    </main>
  );
}
