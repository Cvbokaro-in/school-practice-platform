import { useState, useSyncExternalStore } from "react";
import "@/styles/login.css";
import Logo from "@/components/Logo";
import DeskLamp from "@/components/DeskLamp";
import PendantLamp from "@/components/PendantLamp";
import { switchTheme } from "@/lib/themeSwitch";

/* Laptops and PCs get the desk lamp beside the form; phones and narrow windows get the hanging lamp above it. */
const WIDE = "(min-width: 900px)";
const watchWide = (changed: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

// Kept between the sign-in and code pages, so the lamp is not switched off again on the way. Only clicks write these.
let lampChoice: boolean | null = null;
let colourChoice = 0; // the desk lamp's light: see data-colour in login.css

export default function AuthShell({
  title,
  onSubmit,
  mustShow = false,
  bare = false,
  children,
}: {
  title: string;
  onSubmit?: (e: React.FormEvent) => void;
  /** The children bring their own card (the code page's domino field): no form, heading or card of ours around them. */
  bare?: boolean;
  /** Something the person has to read, such as a suspension notice: the lamp stays on. */
  mustShow?: boolean;
  children: React.ReactNode;
}) {
  const wide = useSyncExternalStore(watchWide, () => window.matchMedia(WIDE).matches, () => false);
  const [choice, setChoice] = useState(lampChoice);
  const [colour, setColour] = useState(colourChoice);
  // The desk lamp starts switched off; the hanging lamp starts lit.
  const lit = mustShow || (choice ?? !wide);
  const toggleLamp = () => {
    lampChoice = !lit;
    setChoice(lampChoice);
  };
  const nextColour = () => {
    colourChoice = (colour + 1) % 3;
    setColour(colourChoice);
  };

  return (
    <div
      className="center-page auth-page"
      data-kind={wide ? "desk" : "pendant"}
      data-colour={wide ? colour : undefined}
      data-lit={lit}
      style={{ position: "relative" }}
    >
      <div className="lamp-wall" aria-hidden="true" />
      <div className="lamp-tools">
        <button type="button" className="lamp-hud" aria-pressed={lit} onClick={toggleLamp}>
          Lamp: {lit ? "On" : "Off"}
        </button>
        <button
          type="button"
          className="lamp-hud"
          onClick={(e) => switchTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light", e.currentTarget)}
        >
          <span className="to-light">Light theme</span>
          <span className="to-dark">Dark theme</span>
        </button>
      </div>
      <div className="auth-lit">
        {wide ? (
          <DeskLamp lit={lit} onToggle={toggleLamp} onColour={nextColour} />
        ) : (
          <PendantLamp lit={lit} onToggle={toggleLamp} />
        )}
        {bare ? (
          <div className="auth-card auth-bare" inert={wide && !lit}>
            <h1 className="sr-only">{title}</h1>
            {children}
          </div>
        ) : (
        <form className="auth-card" onSubmit={onSubmit} noValidate inert={wide && !lit}>
          <div className="auth-head">
            <p className="auth-brand">
              <Logo />
            </p>
            <h1 className="auth-title">{title}</h1>
          </div>
          <div className="auth-body">{children}</div>
        </form>
        )}
      </div>
    </div>
  );
}
