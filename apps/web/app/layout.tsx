import type { Metadata } from "next";
import { Abril_Fatface, Courier_Prime, Dancing_Script, Inter } from "next/font/google";
import { ErrorReporter } from "@/components/error-reporter";
import "./globals.css";

// Downloaded at build time and served by the app: no request to Google when a
// guest opens the page. "swap" shows the system font until Inter arrives.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

// The print title's other fonts (SCRUM-72), in the weights the agent prints.
// Not preloaded: only the pages showing a print in one of them fetch it.
const abril = Abril_Fatface({
  subsets: ["latin"],
  weight: "400",
  display: "swap",
  preload: false,
  variable: "--font-abril",
});
const dancing = Dancing_Script({
  subsets: ["latin"],
  weight: "700",
  display: "swap",
  preload: false,
  variable: "--font-dancing",
});
const courier = Courier_Prime({
  subsets: ["latin"],
  weight: "700",
  display: "swap",
  preload: false,
  variable: "--font-courier",
});

export const metadata: Metadata = {
  title: "The Spot Memories",
  description: "Photobooth pour événements : prenez une photo, elle est imprimée sur place.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="fr"
      className={`${inter.variable} ${abril.variable} ${dancing.variable} ${courier.variable}`}
    >
      <body className="antialiased">
        <ErrorReporter />
        {children}
      </body>
    </html>
  );
}
