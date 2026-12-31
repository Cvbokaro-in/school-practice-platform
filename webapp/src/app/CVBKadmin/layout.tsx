import "@/styles/admin.css";
import AppShell from "@/components/session";
import FloatingFormulas from "@/components/FloatingFormulas";
import AdminShell from "@/components/admin/AdminShell";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <FloatingFormulas />
      <AppShell role="admin">
        <AdminShell>{children}</AdminShell>
      </AppShell>
    </>
  );
}
