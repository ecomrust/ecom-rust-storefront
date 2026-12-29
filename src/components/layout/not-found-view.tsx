"use client";

import { ButtonLink } from "@/components/ui";
import { useStore } from "@/contexts/store";

export default function NotFoundView() {
  const { base, t } = useStore();
  return (
    <section className="flex flex-col items-center gap-2 py-16 text-center">
      <h1>{t.errors.notFound}</h1>
      <p className="text-muted">{t.errors.notFoundBody}</p>
      <ButtonLink href={`${base}/products`} className="mt-4">
        {t.home.browse}
      </ButtonLink>
    </section>
  );
}
