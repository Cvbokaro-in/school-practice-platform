import FlowWaves from "@/components/FlowWaves";
import FloatingFormulas from "@/components/FloatingFormulas";

/* Moving background for the student pages, dark theme only (CSS hides it in light). */
export default function StudentBackdrop() {
  return (
    <div className="dark-backdrop">
      <FloatingFormulas />
      <FlowWaves />
    </div>
  );
}
