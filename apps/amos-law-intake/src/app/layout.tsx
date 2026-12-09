import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Law Firm Intake & Matter Desk | AMOS Legal Ops",
  description:
    "Governed client intake triage, automated conflict-check prep, partner-approved engagement letters with Stripe Connect retainers, and weekly open-matter digests for solo and small law firms.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased selection:bg-indigo-500/30 selection:text-indigo-100">
        {children}
      </body>
    </html>
  );
}
