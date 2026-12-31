import "@/styles/dash-backdrop.css";
import "@/styles/admin.css";
import AppShell from "@/components/session";
import DashBackdrop from "@/components/DashBackdrop";
import FloatingFormulas from "@/components/FloatingFormulas";
import AdminShell from "@/components/admin/AdminShell";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <DashBackdrop />
      <FloatingFormulas />
      <AppShell role="admin">
        <AdminShell>{children}</AdminShell>
      </AppShell>
    </>
  );
}
