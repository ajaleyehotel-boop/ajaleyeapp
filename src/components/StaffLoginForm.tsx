"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, Info, LockKeyhole, ShieldCheck, Smartphone, UserRound } from "lucide-react";
import { staffLogin } from "@/app/actions/auth";
import { StaffBrand } from "@/components/StaffSidebar";

export function StaffLoginForm() {
  const [state, action, pending] = useActionState(staffLogin, {});
  const [showPassword, setShowPassword] = useState(false);

  return <div className="staff-login-form">
    <StaffBrand/>
    <div className="staff-login-heading">
      <h1>POS Centre Sign In</h1>
      <p>Sign in with this POS point’s account. Staff verify separately for every sale or booking.</p>
    </div>

    <form action={action}>
      <label>POS Centre ID
        <span className="staff-login-field"><UserRound/><input name="identifier" autoComplete="username" placeholder="RCP-01, IBR-01 or LNG-01" required /></span>
      </label>
      <label>POS Password
        <span className="staff-login-field"><LockKeyhole/><input name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" minLength={8} placeholder="Enter your password" required /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff/> : <Eye/>}</button></span>
      </label>
      {state.error && <p className="staff-login-error" role="alert">{state.error}</p>}
      <div className="staff-login-options"><label><input type="checkbox" name="remember" defaultChecked /> <span>Keep me signed in on this device</span></label><Info aria-label="Sessions are monitored"/></div>
      <button className="staff-login-submit" disabled={pending}>{pending ? "Signing in…" : <>Sign In <ArrowRight/></>}</button>
    </form>

    <button type="button" className="staff-forgot" title="Password resets are managed by an authorised manager">Forgot password?</button>
    <Link className="staff-forgot" href="/kitchen/login">Open the separate Kitchen Station →</Link>
    <div className="staff-secure-divider"><span/><ShieldCheck/><span/></div>
    <div className="staff-login-notes">
      <article><span><LockKeyhole/></span><div><b>Managed POS Account</b><p>POS accounts are set up by management, not individual servers.<br/>All staff actions are attributed and logged.</p></div></article>
      <article><span><Smartphone/></span><div><b>Individual Staff Verification</b><p>Every order, reservation and booking action requires the staff member’s own ID and four-digit PIN. Employees are never kept signed in.</p></div></article>
    </div>
  </div>;
}
