import "@/styles/dash-backdrop.css";
import "@/styles/student-dashboard.css";
import "@/styles/study-tools.css";
import "@/styles/folders.css";
import AppShell from "@/components/session";
import DashBackdrop from "@/components/DashBackdrop";
import FloatingFormulas from "@/components/FloatingFormulas";

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <DashBackdrop />
      <FloatingFormulas />
      <AppShell role="student">{children}</AppShell>
    </>
  );
}
