import type { Metadata } from "next";
import { Archivo, Commissioner } from "next/font/google";
import "./globals.css";

const archivo = Archivo({
  subsets: ["latin"],
  variable: "--font-archivo",
  weight: ["700", "800"],
});

const commissioner = Commissioner({
  subsets: ["latin"],
  variable: "--font-commissioner",
  weight: ["400", "600"],
});

export const metadata: Metadata = {
  title: "LeanPlate",
  description: "Log meals and track today's nutrition",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} ${commissioner.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
