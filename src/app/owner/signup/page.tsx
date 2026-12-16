import { redirect } from "next/navigation";

export default function OwnerSignup() {
  redirect("/owner/login?mode=signup");
}
