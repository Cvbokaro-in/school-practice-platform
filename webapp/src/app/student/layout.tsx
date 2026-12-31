import "@/styles/student-dashboard.css";
import "@/styles/study-tools.css";
import "@/styles/folders.css";
import AppShell from "@/components/session";
import FloatingFormulas from "@/components/FloatingFormulas";

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <FloatingFormulas />
      <AppShell role="student">{children}</AppShell>
    </>
  );
}
