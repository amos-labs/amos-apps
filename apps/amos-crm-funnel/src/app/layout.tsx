import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AMOS CRM & Marketing Funnel — Governed Pipeline, SES Studio & Stripe Attribution",
  description:
    "Fast, AI-operated CRM, human-approved SES campaign studio, and first-party Stripe Connect revenue attribution built as a standalone AMOS micro-business.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased selection:bg-indigo-500/30 selection:text-indigo-200">
        {children}
      </body>
    </html>
  );
}
