import LoginForm from "@/components/LoginForm";

// Cloudflare keeps this page for as long as this says (cache rule "use cache-control header"), so a deploy shows within 2 minutes.
export const revalidate = 120;

export default function LoginPage() {
  return <LoginForm />;
}
