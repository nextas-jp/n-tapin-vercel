import { redirect } from "next/navigation";

export default function SignupRedirectPage() {
  const hubBaseUrl = (
    process.env.NEXT_PUBLIC_SUPABASE_HUB_URL || "http://localhost:3001"
  ).replace(/\/+$/, "");

  redirect(`${hubBaseUrl}/signup?from=tapin`);
}