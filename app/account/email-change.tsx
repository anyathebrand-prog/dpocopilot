// "Change email" on the Account page, for the Secretary only. The new address is confirmed with a 6-digit code emailed
// to it before the sign-in email changes; the old address is told. Other users' emails are changed by their DPCO or not at all.
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getUser, mfaRequired, audit, send, type User } from "@/lib/auth";
import { q, one, tx } from "@/lib/db";
import { verifyPassword, sha256, newOtp } from "@/lib/crypto";
import { str, flash } from "@/lib/form";
import { INSTALL } from "@/lib/install";
import { Field } from "@/components/ui";
import { Submit } from "@/components/client";

const BACK = "/account";
const codeHash = (userId: string, email: string, code: string) => sha256(`${userId}:${email}:${code}`);
const fail = (msg: string): never => redirect(flash(BACK, msg, "error"));

async function secretary() {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (mfaRequired(u)) redirect("/setup/mfa");
  if (u.kind !== "secretary") redirect(BACK);
  return u;
}

const pending = (userId: string) => one<{ id: string; new_email: string; code_hash: string; attempts: number }>(
  "select id, new_email, code_hash, attempts from email_change_codes where user_id = $1 and consumed_at is null and expires_at > now() order by created_at desc limit 1", [userId]);
const taken = async (email: string, userId: string) => !!(await one("select 1 from users where lower(email) = $1 and id <> $2", [email, userId]));

async function startChange(fd: FormData) {
  "use server";
  const u = await secretary();
  const email = str(fd, "email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Enter a valid email address.");
  if (email === u.email.toLowerCase()) fail("That's already your sign-in email.");
  const row = await one<{ password_hash: string }>("select password_hash from users where id = $1", [u.id]);
  if (!verifyPassword(String(fd.get("current") ?? ""), row!.password_hash)) fail("Your current password is incorrect.");
  if (await taken(email, u.id)) fail("That email is already used by another account. Use a different one.");
  const recent = (await one<{ n: number }>("select count(*)::int as n from email_change_codes where user_id = $1 and created_at > now() - interval '15 minutes'", [u.id]))!.n;
  if (recent >= 5) fail("Too many codes requested. Wait 15 minutes and try again.");
  const code = newOtp();
  await q("update email_change_codes set consumed_at = now() where user_id = $1 and consumed_at is null", [u.id]);
  await q("insert into email_change_codes (user_id, new_email, code_hash, expires_at) values ($1,$2,$3, now() + interval '10 minutes')", [u.id, email, codeHash(u.id, email, code)]);
  await send("email", email, "email_change_code", `Your ${INSTALL.name} code to make this your sign-in email is ${code}. It expires in 10 minutes. If you didn't ask for this, ignore this email; nothing changes.`);
  await audit(u, "request", "email_change", u.id, { firm_id: null, details: { to: email } });
  redirect(flash(BACK, `We emailed a 6-digit code to ${email}. Enter it below to finish.`));
}

async function confirmChange(fd: FormData) {
  "use server";
  const u = await secretary();
  const c = await pending(u.id);
  if (!c) fail("That code has expired. Start again.");
  const p = c!, code = str(fd, "code").replace(/\s/g, "");
  if (p.attempts >= 5 || p.code_hash !== codeHash(u.id, p.new_email, code)) {
    await q("update email_change_codes set attempts = attempts + 1 where id = $1", [p.id]);
    if (p.attempts + 1 >= 5) { await q("update email_change_codes set consumed_at = now() where id = $1", [p.id]); fail("Too many wrong codes. Start again."); }
    fail("That code didn't work. Check the email and try again.");
  }
  if (await taken(p.new_email, u.id)) fail("That email is now used by another account. Use a different one.");
  const old = u.email, token = (await cookies()).get("sid")?.value ?? "";
  await tx(async (t) => {
    await t.query("update users set email = $2 where id = $1", [u.id, p.new_email]);
    await t.query("update email_change_codes set consumed_at = now() where id = $1", [p.id]);
    await t.query("delete from sessions where user_id = $1 and token_hash <> $2", [u.id, sha256(token)]); // sign out elsewhere
  });
  await audit(u, "update", "user", u.id, { firm_id: null, details: { email_changed: true, from: old, to: p.new_email } });
  await send("email", old, "email_changed", `The sign-in email for your ${INSTALL.name} Secretary account was changed from ${old} to ${p.new_email}. If you didn't make this change, contact whoever manages your ${INSTALL.name} installation straight away.`);
  await send("email", p.new_email, "email_changed", `This is now the sign-in email for your ${INSTALL.name} Secretary account. From now on, sign in with ${p.new_email}.`);
  redirect(flash(BACK, `Email changed. From now on, sign in with ${p.new_email}. Other sessions were signed out.`));
}

async function cancelChange() {
  "use server";
  const u = await secretary();
  await q("update email_change_codes set consumed_at = now() where user_id = $1 and consumed_at is null", [u.id]);
  redirect(flash(BACK, "Email change cancelled. Your sign-in email is unchanged."));
}

export async function EmailChange({ u }: { u: User }) {
  if (u.kind !== "secretary") return null;
  const p = await pending(u.id);
  return (
    <section className="panel">
      <h3>Change email</h3>
      {p ? (
        <>
          <p>We emailed a 6-digit code to <b>{p.new_email}</b>. Enter it to make that your sign-in email. The code expires 10 minutes after it was sent.</p>
          <form action={confirmChange}>
            <Field label="Code"><input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required /></Field>
            <Submit>Confirm new email</Submit>
          </form>
          <form action={cancelChange} style={{ marginTop: 8 }}><Submit className="btn quiet">Cancel</Submit></form>
        </>
      ) : (
        <form action={startChange}>
          <p className="meta">You sign in with {u.email}. We&apos;ll email a code to the new address to confirm it before anything changes.</p>
          <Field label="New email"><input type="email" name="email" autoComplete="email" required /></Field>
          <Field label="Current password"><input type="password" name="current" autoComplete="current-password" required /></Field>
          <Submit className="btn secondary">Send code</Submit>
        </form>
      )}
    </section>
  );
}
