import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AMOS RFP Radar — RFP Opportunity Radar & Bid-Prep Desk",
  description:
    "AI-operated GovCon, municipal, and enterprise RFP opportunity radar, amendment delta watcher, SOW/PWS evidence packet desk, and human-gated Go/No-Go bid approval console powered by AMOS Managed Platform.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#070b14] bg-radar-grid text-slate-100 selection:bg-indigo-500/30 selection:text-indigo-200">
        {children}
      </body>
    </html>
  );
}
