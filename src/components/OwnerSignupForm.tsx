"use client";

import { PersonNameInput } from "@/components/PersonNameInput";
import Link from "next/link";
import { useActionState } from "react";
import { Mail, UserRound } from "lucide-react";
import { signup } from "@/app/actions/auth";

export function OwnerSignupForm() {
  const [state, action, pending] = useActionState(signup, {});

  return <div className="login-panel reference-panel signup-panel">
    <div className="login-heading reference-heading">
      <h1>Create Owner Account</h1>
      <p>Verify your authorized email address to unlock the Password and Confirm password fields.</p>
    </div>
    <form action={action}>
      <label>Full name<div className="field"><UserRound/><PersonNameInput name="name" autoComplete="name" required/></div></label>
      <label>Email address<div className="field"><Mail/><input name="email" type="email" autoComplete="email" required/></div></label>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      <button className="gold-button sign-in" disabled={pending}>{pending ? "Checking…" : "Continue to email verification"}</button>
    </form>
    <p className="signup-link">Already have an account? <Link href="/owner/login">Sign in</Link></p>
    <p className="signup-link"><Link href="/account-password?portal=owner&mode=recover">Reset your password</Link></p>
  </div>;
}
