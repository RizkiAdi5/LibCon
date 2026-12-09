import type { Metadata } from "next";
import { Roboto } from "next/font/google";
import { SplitTransition } from "@/components/auth/split-transition";
import "./globals.css";

const roboto = Roboto({ variable: "--font-roboto", subsets: ["latin"], weight: ["400", "500", "700"] });

export const metadata: Metadata = {
  title: "LibCon — Lomba Perpustakaan",
  description: "Pendaftaran, survei, dan penilaian Lomba Perpustakaan Terbaik",
  icons: { icon: "/favicon.png" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className={`${roboto.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {children}
        <SplitTransition />
      </body>
    </html>
  );
}
