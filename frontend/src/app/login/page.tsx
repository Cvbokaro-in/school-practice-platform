import { redirect } from "next/navigation";

/* The public sign-in is for students only. Teachers have their own front page at /teacher. */
export default function LoginPage() {
  redirect("/student/login");
}
