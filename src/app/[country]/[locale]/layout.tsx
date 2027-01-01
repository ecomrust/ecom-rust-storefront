import { StoreProvider } from "@/contexts/store";
import { routeParams, type RegionParams } from "@/i18n/routing";

export const dynamic = "force-dynamic";

export default async function RegionLayout({ children, params }: { children: React.ReactNode; params: RegionParams }) {
  const { base, locale } = await routeParams(params);
  return (
    <StoreProvider base={base} locale={locale}>
      {children}
    </StoreProvider>
  );
}
