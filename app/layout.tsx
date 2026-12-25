import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Same Mistake — find the one habit behind your repeated errors",
  description:
    "Log what you got wrong. The analysis compares mistakes against each other and names the single root cause they share.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Translation extensions rewrite lang and inject attributes on <html> before
    // React hydrates, which would otherwise surface as a hydration mismatch.
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
