import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "MONEY TRAIL — Financial crime intelligence",
    template: "%s · MONEY TRAIL",
  },
  description:
    "Follow the money across accounts, counterparties and jurisdictions. MONEY TRAIL turns raw transaction data into investigation-ready financial crime intelligence.",
  applicationName: "MONEY TRAIL",
  keywords: [
    "financial crime",
    "anti-money laundering",
    "transaction monitoring",
    "fraud analytics",
    "investigation",
  ],
  openGraph: {
    title: "MONEY TRAIL — Financial crime intelligence",
    description:
      "Trace layering, circular flows and synthetic identities across a live transaction graph.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#f1f2f4",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-canvas text-ink">{children}</body>
    </html>
  );
}
