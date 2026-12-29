import type { Metadata } from "next";
import { defaultRegion } from "@/i18n/routing";
import "./globals.css";

export const metadata: Metadata = { title: "Storefront" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={defaultRegion().locale}>
      <body className="flex min-h-dvh flex-col antialiased">{children}</body>
    </html>
  );
}
