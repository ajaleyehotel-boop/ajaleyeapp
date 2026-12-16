import { OwnerLoginForm } from "@/components/OwnerLoginForm";
import { OwnerSignupForm } from "@/components/OwnerSignupForm";

export default async function OwnerLogin({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  return <main className="login-page exact-login">
    <section className="login-story exact-story" aria-label="Ajaleye — One Property. Total Control."/>
    <section className="login-side">
      {mode === "signup" ? <OwnerSignupForm/> : <OwnerLoginForm/>}
    </section>
  </main>;
}
