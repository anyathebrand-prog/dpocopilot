import Link from "next/link";
import { CircleAlert, ArrowRight } from "lucide-react";
import { resetPassword } from "@/lib/auth-actions";
import { one } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { Submit } from "@/components/client";
import { DarkHeader } from "@/components/dark-header";
import { HomeFX, SplitHeading } from "@/components/home-motion";
import { Reveal } from "@/components/reveal";
import "@/components/site-base.css";
import "@/components/homepage.css";
import "@/components/site-pages.css";
import { INSTALL, headerBrand } from "@/lib/install";

// The link's token is in this page's address: never send it on as a referrer, never index it.
export const generateMetadata = () => ({ title: `Choose a new password · ${INSTALL.name}`, robots: { index: false }, referrer: "no-referrer" as const });

/** Opening the page only shows the form (email scanners that follow links don't use it up); submitting it does. */
export default async function ResetPassword({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string>> }) {
  const { token } = await params;
  const sp = await searchParams;
  const r = await one<{ email: string }>("select u.email from password_resets r join users u on u.id = r.user_id where r.token_hash = $1 and r.used_at is null and r.expires_at > now() and u.status = 'active'", [sha256(token)]);
  return (
    <div className="bh" style={{ minHeight: "100dvh" }}>
      <HomeFX />
      <div className="bh-top"><DarkHeader brand={headerBrand} /></div>
      <main id="main" className="hp-card hp-bare hp-grid-bg">
        <div className="hp-inner">
          <div className="hp-head">
            <Reveal><span className="hp-kicker">Workspace</span></Reveal>
            {r
              ? <SplitHeading as="h1" className="hp-h2 big" line1="Choose" line2="a new password" />
              : <SplitHeading as="h1" className="hp-h2 big" line1="This link" line2="has expired" />}
            <Reveal delay={0.3}><p className="hp-sub">{r
              ? <>For <b>{r.email}</b>. You&apos;ll be signed out everywhere, then sign in with the new password.</>
              : <>A password reset link works once, for 1 hour, and only the latest one you asked for works.</>}</p></Reveal>
          </div>

          {r ? (
            <Reveal delay={0.25} className="sp-card sp-narrow">
              {sp.error && <div className="sp-error" role="alert"><CircleAlert aria-hidden />{sp.error}</div>}
              <form action={resetPassword}>
                <input type="hidden" name="token" value={token} />
                <input type="email" name="email" value={r.email} autoComplete="username" readOnly hidden />
                <label className="sp-field"><span>New password (at least 10 characters)</span><input type="password" name="password" autoComplete="new-password" minLength={10} required autoFocus /></label>
                <label className="sp-field"><span>Type it again</span><input type="password" name="confirm" autoComplete="new-password" minLength={10} required /></label>
                <div className="sp-submit"><Submit className="btn-cta">Save new password <ArrowRight aria-hidden /></Submit></div>
              </form>
            </Reveal>
          ) : (
            <Reveal delay={0.25} className="sp-card sp-narrow">
              <div className="sp-submit"><Link href="/sign-in/forgot" className="btn-cta">Ask for a new link <ArrowRight aria-hidden /></Link></div>
              <p className="sp-alt" style={{ marginTop: 14 }}><Link href="/sign-in">Back to sign in</Link></p>
            </Reveal>
          )}
        </div>
      </main>
    </div>
  );
}
