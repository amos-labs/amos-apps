import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CEU & License Renewal Concierge — AMOS Compliance Platform",
  description:
    "AI-operated continuing education gap tracker, mandatory ethics monitor, human-approved staff renewal reminders, and audit-ready renewal binders for Nurses, CPAs, Realtors, Insurance Producers, and Licensed Trades.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark antialiased">
      <body className="min-h-screen flex flex-col selection:bg-indigo-500/30 selection:text-indigo-200">
        {children}
      </body>
    </html>
  );
}
