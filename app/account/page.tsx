import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser, home, audit, mfaRequired, forgetDevices } from "@/lib/auth";
import { q, one } from "@/lib/db";
import { hashPassword, verifyPassword, sha256 } from "@/lib/crypto";
import { signOut } from "@/lib/auth-actions";
import { cookies } from "next/headers";
import { str, flash } from "@/lib/form";
import { Flash, Field } from "@/components/ui";
import { Submit } from "@/components/client";
import { ArrowLeft } from "lucide-react";
import "@/components/console.css";
import { INSTALL } from "@/lib/install";
import { EmailChange } from "./email-change";

async function saveName(fd: FormData) {
  "use server";
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (str(fd, "name")) await q("update users set name = $2 where id = $1", [u.id, str(fd, "name")]);
  redirect(flash("/account", "Profile saved"));
}

async function changePassword(fd: FormData) {
  "use server";
  const u = await getUser();
  if (!u) redirect("/sign-in");
  const row = await one("select password_hash from users where id = $1", [u.id]);
  if (!verifyPassword(String(fd.get("current") ?? ""), row!.password_hash)) redirect(flash("/account", "Your current password is incorrect.", "error"));
  const next = String(fd.get("next") ?? "");
  if (next.length < 10) redirect(flash("/account", "Use a new password of at least 10 characters.", "error"));
  const token = (await cookies()).get("sid")?.value ?? "";
  await q("update users set password_hash = $2, password_emailed_at = null where id = $1", [u.id, hashPassword(next)]);
  await q("delete from sessions where user_id = $1 and token_hash <> $2", [u.id, sha256(token)]);
  await forgetDevices(u.id);
  await audit(u, "update", "user", u.id, { details: { password_changed: true } });
  redirect(flash("/account", "Password changed. Other sessions were signed out and trusted devices forgotten."));
}

async function turnOffMfa() {
  "use server";
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.kind === "secretary") redirect(flash("/account", "Two-step sign-in is required for your role.", "error"));
  await q("update users set mfa_enabled = false, mfa_secret = null where id = $1", [u.id]);
  await audit(u, "update", "user", u.id, { details: { mfa_enabled: false } });
  redirect(flash("/account", u.role === "firm_admin" ? "Authenticator app removed. We'll email you a code when you sign in." : "Two-step sign-in turned off"));
}

export default async function Account({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (mfaRequired(u)) redirect("/setup/mfa");
  const sp = await searchParams;
  const emailed = (await one<{ at: Date | null }>("select password_emailed_at as at from users where id = $1", [u.id]))?.at;
  return (
    <div className="cx cx-portal">
      {/* Inter, as on the public site. React hoists this into <head>. */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap" precedence="default" />
      <header className="portal-top">
        <div className="inner">
          <div className="cx-portal-id">
            <Link href="/" className="cx-logo-pill" aria-label={`${INSTALL.name} home`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- small static PNG */}
              <img src={INSTALL.logo} alt={INSTALL.name} />
            </Link>
            <div><b>{u.name}</b><div className="cx-portal-firm">{u.email}</div></div>
          </div>
          <Link href={home(u)} className="cx-signout"><ArrowLeft aria-hidden />Back to your home</Link>
        </div>
      </header>
    <main id="main" className="portal">
      <h1>Account</h1>
      <Flash sp={sp} />
      <form action={saveName} className="panel">
        <Field label="Name"><input name="name" defaultValue={u.name} /></Field>
        <Field label="Email" help={u.kind === "secretary" ? "To change it, use Change email below." : undefined}><input value={u.email} readOnly /></Field>
        <Submit className="btn secondary">Save profile</Submit>
      </form>
      <EmailChange u={u} />
      <form action={changePassword} className="panel">
        <h3>Change password</h3>
        {emailed && <p className="meta">You&apos;re using the password we emailed you. Enter it as your current password and choose your own.</p>}
        <Field label="Current password"><input type="password" name="current" autoComplete="current-password" required /></Field>
        <Field label="New password" help="At least 10 characters."><input type="password" name="next" autoComplete="new-password" minLength={10} required /></Field>
        <Submit className="btn secondary">Change password</Submit>
      </form>
      <section className="panel">
        <h3>Two-step sign-in</h3>
        {u.mfa_enabled ? (
          <form action={turnOffMfa}><p>On, with an authenticator app.</p>{u.kind === "secretary" ? <p className="why">Required for your role, so it can&apos;t be turned off.</p> : <Submit className="btn secondary">{u.role === "firm_admin" ? "Use emailed codes instead" : "Turn off"}</Submit>}</form>
        ) : u.role === "firm_admin"
          ? <p>On, by email: after your password we email you a 6-digit code. Prefer an app on your phone? <Link href="/setup/mfa">Use an authenticator app instead</Link>.</p>
          : <p>Off. You sign in with your email and password. For extra protection, <Link href="/setup/mfa">set up two-step sign-in</Link>.</p>}
      </section>
      <form action={signOut} style={{ marginTop: 16 }}><Submit className="btn secondary">Sign out</Submit></form>
    </main>
    </div>
  );
}
