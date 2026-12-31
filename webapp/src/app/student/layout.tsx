import "@/styles/student-dashboard.css";
import "@/styles/study-tools.css";
import "@/styles/folders.css";
import AppShell from "@/components/session";
import StudentBackdrop from "@/components/StudentBackdrop";

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <StudentBackdrop />
      <AppShell role="student">{children}</AppShell>
    </>
  );
}
