import Link from "next/link";
import { redirect } from "next/navigation";
import { verifySignUp, resendSignUpCode, pendingSignUp } from "@/lib/auth-actions";
import { Flash, Field } from "@/components/ui";
import { Submit } from "@/components/client";

export const metadata = { title: "Confirm your email" };

/** "a.okafor@firm.ng" → "a•••••r@firm.ng" */
const masked = (email: string) => email.replace(/^(.)(.*)(.)@/, (_, a, mid, z) => `${a}${"•".repeat(Math.min(mid.length, 6))}${z}@`);

/** Step 2 of a DPCO firm or Solo DPO sign-up: the 6-digit code emailed to the address on the form. The account is created once it's entered. */
export default async function VerifySignUp({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const p = await pendingSignUp();
  const sp = await searchParams;
  if (!p) redirect("/sign-up");
  return (
    <main id="main" className="auth">
      <h1>Check your email</h1>
      <p>To finish creating {p.plan === "solo" ? "your Solo DPO account" : p.plan === "company" ? <><b>{p.firm}</b>&apos;s account</> : <b>{p.firm}</b>}, enter the 6-digit code we sent to <b>{masked(p.email)}</b>. It expires in 10 minutes.</p>
      <Flash sp={sp} />
      <form action={verifySignUp} className="panel">
        <Field label="6-digit code" help="Check your spam folder if it hasn't arrived.">
          <input name="code" className="otp" inputMode="numeric" autoComplete="one-time-code" pattern="\s*\d{3}\s?\d{3}\s*" maxLength={8} required autoFocus />
        </Field>
        <label className="check"><input type="checkbox" name="trust" />Trust this device for 30 days, so you won&apos;t need a code to sign in here. Don&apos;t tick this on a shared computer.</label>
        <Submit>{p.plan === "solo" ? "Create my account" : p.plan === "company" ? "Create my company account" : "Create my firm account"}</Submit>
      </form>
      <form action={resendSignUpCode} style={{ marginTop: 12 }}><Submit className="btn secondary">Send a new code</Submit></form>
      <p className="meta" style={{ marginTop: 16 }}>Wrong email address? <Link href={p.plan === "firm" ? "/sign-up" : `/sign-up?plan=${p.plan}`}>Start again</Link>.</p>
    </main>
  );
}
