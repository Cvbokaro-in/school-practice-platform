import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Bricolage_Grotesque, Figtree } from "next/font/google";
import OfflineGate from "@/components/OfflineGate";
import RegisterSW from "@/components/RegisterSW";
import FxLoader from "@/components/FxLoader";
import LiteMode from "@/components/LiteMode";
import BgDoodles from "@/components/BgDoodles";
import "@/styles/globals.css";
import "@/styles/effects.css";
import "@/styles/lite.css";
import "@/styles/ask-dock.css";
import "@/styles/polish.css";

// Placeholder fonts until the Dx Brutalist heading font file is added to public/fonts.
const heading = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-heading" });
const body = Figtree({ subsets: ["latin"], variable: "--font-body" });

export const metadata: Metadata = {
  title: "BoardPrep",
  description: "Board exam practice for Class 10 and Class 12: previous-year questions, timed mock tests and revision.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The theme is a cookie so the server draws the right colours on the first paint, with no flash of the wrong theme.
  const theme = (await cookies()).get("boardprep.theme")?.value === "light" ? "light" : "dark";

  return (
    <html lang="en" className={`${heading.variable} ${body.variable}`} data-theme={theme} suppressHydrationWarning>
      <body>
        <BgDoodles />
        <div className="above">{children}</div>
        <OfflineGate />
        <RegisterSW />
        <LiteMode />
        <FxLoader />
      </body>
    </html>
  );
}
