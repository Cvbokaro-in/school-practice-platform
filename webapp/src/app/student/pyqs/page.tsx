import Link from "next/link";
import Icon from "@/components/Icon";

const CARDS = [
  { href: "/student/pyqs/cbse", title: "CBSE PYQ", note: "Original CBSE board papers, by class and subject", icon: "questions" as const, tone: "blue" },
  { href: "/student/pyqs/practice", title: "PRACTISE PYQ", note: "Papers added by your teachers. Answer them and get marked by AI", icon: "mock" as const, tone: "highlight" },
];

export default function PyqHome() {
  return (
    <div className="stack" style={{ gap: "1.5rem" }}>
      <div>
        <h1 style={{ fontSize: "1.8rem" }}>Previous-year papers</h1>
        <p style={{ margin: 0 }}>Pick where you want to practise.</p>
      </div>
      <div className="sd-offers two">
        {CARDS.map((c) => (
          <Link key={c.href} href={c.href} className={`offer tinted a-${c.tone}`}>
            <span className="offer-ico"><Icon name={c.icon} /></span>
            <span>
              <strong>{c.title}</strong>
              <small>{c.note}</small>
            </span>
            <span className="chev"><Icon name="chevron" size={18} /></span>
          </Link>
        ))}
      </div>
    </div>
  );
}
