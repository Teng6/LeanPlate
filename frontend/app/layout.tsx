import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "LeanPlate",
  description: "Log meals and track today's nutrition",
  appleWebApp: { title: "LeanPlate", statusBarStyle: "black" },
};

export const viewport: Viewport = { themeColor: "#0c0d10" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={inter.className}>
      <body>{children}</body>
    </html>
  );
}
