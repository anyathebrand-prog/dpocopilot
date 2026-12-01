import { redirect } from "next/navigation";
import { verifyMfa, resendLoginCode } from "@/lib/auth-actions";
import { pendingMfaUser } from "@/lib/auth";
import { Flash, Field } from "@/components/ui";
import { Submit } from "@/components/client";
import { INSTALL } from "@/lib/install";

/** "a.okafor@firm.ng" → "a•••••r@firm.ng": enough to recognise the inbox without showing the whole address. */
const masked = (email: string) => email.replace(/^(.)(.*)(.)@/, (_, a, mid, z) => `${a}${"•".repeat(Math.min(mid.length, 6))}${z}@`);

export default async function Verify({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const p = await pendingMfaUser();
  if (!p) redirect("/sign-in");
  const sp = await searchParams;
  const app = !!p.mfa_enabled, secretary = p.platform_role === "secretary";
  return (
    <main id="main" className="auth">
      <h1>{app ? "Two-step sign-in" : "Check your email"}</h1>
      {!app && <p>We sent a 6-digit code to <b>{masked(p.email)}</b>. It expires in 10 minutes.</p>}
      <Flash sp={sp} />
      <form action={verifyMfa} className="panel">
        <Field label="6-digit code" help={app ? `Open your authenticator app and enter the code for ${INSTALL.name}.` : "Enter the code from the email. Check your spam folder if it hasn't arrived."}>
          <input name="code" className="otp" inputMode="numeric" autoComplete="one-time-code" pattern="\s*\d{3}\s?\d{3}\s*" maxLength={8} required autoFocus />
        </Field>
        {!secretary && <label className="check"><input type="checkbox" name="trust" />Trust this device for 30 days. Don&apos;t tick this on a shared computer.</label>}
        <Submit>Verify</Submit>
      </form>
      {!app && <form action={resendLoginCode} style={{ marginTop: 12 }}><Submit className="btn secondary">Send a new code</Submit></form>}
      <p className="meta" style={{ marginTop: 16 }}>{app ? "Lost your device? Contact your firm administrator." : "Not your email address? Contact your firm administrator."}</p>
    </main>
  );
}
