import Link from "next/link";
import { CircleAlert, ArrowRight } from "lucide-react";
import { requestPasswordReset } from "@/lib/auth-actions";
import { Submit } from "@/components/client";
import { DarkHeader } from "@/components/dark-header";
import { HomeFX, SplitHeading } from "@/components/home-motion";
import { Reveal } from "@/components/reveal";
import "@/components/site-base.css";
import "@/components/homepage.css";
import "@/components/site-pages.css";
import { INSTALL, headerBrand } from "@/lib/install";

export const generateMetadata = () => ({ title: `Forgot password · ${INSTALL.name}`, robots: { index: false } });

export default async function ForgotPassword({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  return (
    <div className="bh" style={{ minHeight: "100dvh" }}>
      <HomeFX />
      <div className="bh-top"><DarkHeader brand={headerBrand} /></div>
      <main id="main" className="hp-card hp-bare hp-grid-bg">
        <div className="hp-inner">
          <div className="hp-head">
            <Reveal><span className="hp-kicker">Workspace</span></Reveal>
            <SplitHeading as="h1" className="hp-h2 big" line1="Forgot" line2="your password?" />
            <Reveal delay={0.3}><p className="hp-sub">Enter the email you sign in with. We&apos;ll email you a link to choose a new password.</p></Reveal>
          </div>

          <Reveal delay={0.25} className="sp-card sp-narrow">
            {sp.error && <div className="sp-error" role="alert"><CircleAlert aria-hidden />{sp.error}</div>}
            <form action={requestPasswordReset}>
              <label className="sp-field"><span>Email</span><input type="email" name="email" autoComplete="email" required autoFocus /></label>
              <div className="sp-submit"><Submit className="btn-cta">Email me a link <ArrowRight aria-hidden /></Submit></div>
            </form>
          </Reveal>

          <Reveal delay={0.35}>
            <p className="sp-alt">Remembered it? <Link href="/sign-in">Back to sign in</Link>.</p>
          </Reveal>
        </div>
      </main>
    </div>
  );
}
