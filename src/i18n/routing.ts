import { notFound } from "next/navigation";

export interface Region {
  country: string;
  locale: string;
}

export type RegionParams = Promise<Region>;

/** The only routable pair until markets are offered. */
export function defaultRegion(): Region {
  return {
    country: (process.env.ECOM_DEFAULT_COUNTRY || "us").toLowerCase(),
    locale: process.env.ECOM_DEFAULT_LOCALE || "en",
  };
}

export const prefix = ({ country, locale }: Region) => `/${country}/${locale}`;

export async function routeParams<P extends Region>(params: Promise<P>): Promise<P & { base: string }> {
  const value = await params;
  const allowed = defaultRegion();
  if (value.country !== allowed.country || value.locale !== allowed.locale) notFound();
  return { ...value, base: prefix(allowed) };
}
