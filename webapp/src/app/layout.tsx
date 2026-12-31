import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import OfflineGate from "@/components/OfflineGate";
import EntryIntro from "@/components/EntryIntro";
import RegisterSW from "@/components/RegisterSW";
import FxLoader, { LazyBgDoodles } from "@/components/FxLoader";
import InspectLock from "@/components/InspectLock";
import ThemeGate from "@/components/ThemeGate";
import "@/styles/tokens.css";
import "@/styles/globals.css";
import "@/styles/lite.css";
import "@/styles/failsafe.css";
import "@/styles/logo.css";
import "@/styles/effects.css";
import "@/styles/polish.css";
import "@/styles/ask-dock.css";
import "@/styles/intro-video.css";
import "@/styles/panel-loader.css";
import "@/styles/responsive.css";
import "@/styles/select.css";
import "@/styles/date-picker.css";
import "@/styles/dialog.css";
import "@/styles/guide.css";

const heading = localFont({
  src: [
    { path: "../../public/fonts/bricolage-latin-base.woff2", weight: "200 800" },
    { path: "../../public/fonts/bricolage-latin.woff2", weight: "200 800" },
    { path: "../../public/fonts/bricolage-latin-ext.woff2", weight: "200 800" },
  ],
  variable: "--font-heading",
  display: "swap",
});
const body = localFont({
  src: [
    { path: "../../public/fonts/figtree-latin.woff2", weight: "300 900" },
    { path: "../../public/fonts/figtree-latin-ext.woff2", weight: "300 900" },
  ],
  variable: "--font-body",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "BoardPrep",
  description: "Board exam practice for Class 10 and Class 12: previous-year questions, timed mock tests and revision.",
};

const THEME_INIT_SCRIPT = [
  "try{",
  "var r=document.documentElement,",
  "s=localStorage.getItem('boardprep.theme'),",
  "t=(s==='dark'||s==='light')?s:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');",
  "r.dataset.theme=t;",
  "r.style.colorScheme=t;",
  "var n=navigator,c=n.connection||{},v=localStorage.getItem('boardprep.lite'),",
  "low=c.saveData||(!n.brave&&((n.deviceMemory&&n.deviceMemory<=4)||(n.hardwareConcurrency&&n.hardwareConcurrency<=2)));",
  "if(v==='1'||(v!=='0'&&low))r.dataset.lite='1';",
  "}catch(e){}",
].join("");

/*
 * The browser needs the Supabase address and public key before the app starts. They are normally built in, so nothing has to be
 * fetched. Only a build made without them (a Docker image configured later) asks the server, which holds up the first paint.
 */
const PUBLIC_ENV_BUILT_IN = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_ANON_KEY);

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable}`} suppressHydrationWarning>
      <head>
        {/* Critical pre-paint theme ground prevents browser white flash before stylesheets hydrate */}
        <style
          id="boardprep-theme-paint"
          dangerouslySetInnerHTML={{
            __html:
              "html,body{background-color:#000000;color-scheme:dark}html[data-theme='light'],html[data-theme='light'] body{background-color:#fbf6f2;color-scheme:light}",
          }}
        />
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        {!PUBLIC_ENV_BUILT_IN && <script src="/api/env" />}
        <script id="boardprep-theme" dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script
          id="boardprep-entry"
          dangerouslySetInnerHTML={{
            __html:
              "try{if(sessionStorage.getItem('boardprep.entry')||document.documentElement.dataset.lite==='1'||/^\\/offline/.test(location.pathname)||matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.dataset.entrySeen='1'}catch(e){}",
          }}
        />
      </head>
      <body>
        <LazyBgDoodles />
        <div className="above">{children}</div>
        <EntryIntro />
        <OfflineGate />
        <RegisterSW />
        <FxLoader />
        <InspectLock />
        <ThemeGate />
      </body>
    </html>
  );
}
