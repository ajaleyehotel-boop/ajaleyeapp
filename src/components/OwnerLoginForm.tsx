"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { googleLogin, login } from "@/app/actions/auth";
import { Eye, EyeOff, LockKeyhole, UserRound, ShieldCheck } from "lucide-react";

function GoogleMark(){return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.8 3-4.3 3-7.3Z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.2H3.1v2.6A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.4 13.9a6 6 0 0 1 0-3.8V7.5H3.1a10 10 0 0 0 0 9l3.3-2.6Z"/><path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.8A9.7 9.7 0 0 0 3.1 7.5l3.3 2.6C7.2 7.7 9.4 5.9 12 5.9Z"/></svg>}

export function OwnerLoginForm(){
  const [state, action, pending] = useActionState(login, {}); const [show, setShow] = useState(false);
  return <div className="login-panel reference-panel">
    <div className="help">Need help? <span>?</span></div>
    <div className="login-heading reference-heading"><h1>Welcome Back</h1><p>Sign in to your Ajaleye account</p></div>
    <form action={action}>
      <label>Username or Email<div className="field"><UserRound/><input name="identifier" autoComplete="username" placeholder="Enter your username or email" required/></div></label>
      <label>Password<div className="field"><LockKeyhole/><input name="password" type={show?"text":"password"} autoComplete="current-password" placeholder="Enter your password" required/><button type="button" aria-label="Show password" onClick={()=>setShow(!show)}>{show?<EyeOff/>:<Eye/>}</button></div></label>
      {state.error&&<p className="form-error" role="alert">{state.error}</p>}
      <div className="login-options"><label><input type="checkbox" name="remember" defaultChecked/> Keep me signed in</label></div>
      <button className="gold-button sign-in" disabled={pending}>{pending?"Signing in…":"Sign In  →"}</button>
    </form>
    <div className="or"><span/>or<span/></div>
    <form action={googleLogin}><button className="google-button"><GoogleMark/><span>Sign in with Google<small>For existing owner accounts</small></span></button></form>
    <nav className="owner-account-links account-password-links" aria-label="Owner account options">
      <Link href="/account-password?portal=owner&mode=recover">Reset password</Link>
      <Link href="/owner/login?mode=signup">Create owner account</Link>
      <Link href="/account-password?portal=owner">Set / change password</Link>
    </nav>
    <div className="secure"><ShieldCheck/><span><b>Secure Login</b><small>Your data is protected with industry-standard security.</small></span></div>
  </div>;
}
