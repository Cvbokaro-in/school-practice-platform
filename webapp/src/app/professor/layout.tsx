import "@/styles/teacher.css";
import "@/styles/study-tools.css";
import AppShell from "@/components/session";
import FloatingFormulas from "@/components/FloatingFormulas";
import TeacherShell from "@/components/teacher/TeacherShell";

export default function TeacherRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <FloatingFormulas />
      <AppShell role="teacher">
        <TeacherShell>{children}</TeacherShell>
      </AppShell>
    </>
  );
}
