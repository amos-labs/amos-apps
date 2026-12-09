import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Review, Quote & Missed-Call Win-Back Engine | AMOS Labs",
  description:
    "AI-operated local-service growth engine for 5-star Google reviews, 30-day dead-quote revival, and instant missed-call text-back — 100% owner-governed via AMOS Approval Queue.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full bg-[#060913] text-slate-50 flex flex-col">
        {children}
      </body>
    </html>
  );
}
