import OfferGrid, { type Offering } from "@/components/OfferGrid";

const CARDS: Offering[] = [
  { href: "/student/pyqs/cbse", label: "CBSE PYQ", note: "Original CBSE board papers, by class and subject", icon: "questions", doodle: "book" },
  { href: "/student/pyqs/practice", label: "PRACTISE PYQ", note: "Papers added by your teachers. Answer them and get marked by AI", icon: "mock", doodle: "clip" },
];

export default function PyqHome() {
  return (
    <div className="stack sd-home" style={{ gap: "1.5rem" }}>
      <div>
        <h1 style={{ fontSize: "1.8rem" }}>Previous-year papers</h1>
        <p style={{ margin: 0 }}>Pick where you want to practise.</p>
      </div>
      <OfferGrid items={CARDS} two />
    </div>
  );
}
