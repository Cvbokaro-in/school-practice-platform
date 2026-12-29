import Link from "next/link";
import type { ReactNode } from "react";
import MathText from "@/components/MathText";

/*
 * Makes an AI answer easy to read. The model often answers with markdown and LaTeX, such as **bold**, $$2x = 8$$, \\frac{8}{2},
 * and internal navigation links like [Upload Revision Sheets](/professor/revision).
 * This turns bold into real bold, links into clickable Next.js Links, and draws the maths.
 */
export function formatAnswer(raw: string): ReactNode[] {
  const cleaned = raw.replace(/(^|\n)#{1,4}\s+/g, "$1");
  const tokens = cleaned.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(\/(?!\/)[a-zA-Z0-9_\-/?.=&]+\))/g);

  return tokens.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={i}><MathText text={part.slice(2, -2)} /></strong>;
    }
    const linkMatch = /^\[([^\]]+)\]\((\/(?!\/)[a-zA-Z0-9_\-/?.=&]+)\)$/.exec(part);
    if (linkMatch) {
      return (
        <Link key={i} href={linkMatch[2]}>
          {linkMatch[1]}
        </Link>
      );
    }
    return part ? <MathText key={i} text={part} /> : null;
  });
}
