import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Synaptron Admin & Mentor Portal — IIIT Raichur",
  description:
    "Separate Admin & Mentor console for Synaptron (IIIT Raichur): review submissions, answer student doubts, award SynapStars, manage Beacon events, FAQs, Arena links, and Avengers roster.",
};

export const viewport: Viewport = {
  themeColor: "#060711",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable} dark`}>
      <body className="font-sans bg-[#060711] text-[#F4F6FC] antialiased">
        {children}
      </body>
    </html>
  );
}
