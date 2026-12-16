import Link from "next/link";
import { CircleAlert, ArrowRight } from "lucide-react";
import { notFound } from "next/navigation";
import { signUp } from "@/lib/auth-actions";
import { signUpOpen } from "@/lib/install";
import { Submit } from "@/components/client";
import { DarkHeader } from "@/components/dark-header";
import { HomeFX, SplitHeading } from "@/components/home-motion";
import { Reveal } from "@/components/reveal";
import "@/components/site-base.css";
import "@/components/homepage.css";
import "@/components/site-pages.css";
import { INSTALL, headerBrand } from "@/lib/install";
import { NG_STATES } from "@/lib/solo-profile";
import { TeamSizeField } from "@/components/team-size-field";
import { tierFees } from "@/lib/subscription";
import { PRICED_SIZES, SIZES, QUOTE_SIZE, feeFor, paymentsOn } from "@/lib/checkout";
import { money } from "@/lib/country";

// Pricing-page plan buttons link here with ?plan=starter|growth|firm; each starts the team size at a size that plan seats.
const TEAM_FOR_PLAN: Record<string, number> = { starter: 3, growth: 10, firm: 11 };

export const generateMetadata = () => ({ title: `Create a firm account · ${INSTALL.name}` });

// FLAG-1: sign-up is open in V1 by default. Make it invite-only here if pilot firms are set up by hand.
export default async function SignUp({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  if (!(await signUpOpen(sp.token ?? ""))) notFound();
  const solo = sp.plan === "solo", company = sp.plan === "company" && !INSTALL.singleFirm;
  const fees = company ? await Promise.all(PRICED_SIZES.map(([k]) => feeFor(k))) : [];
  const req = <><em className="req" aria-hidden="true">*</em><span className="sr-only">(required)</span></>;
  return (
    <div className="bh" style={{ minHeight: "100dvh" }}>
      <HomeFX />
      <div className="bh-top"><DarkHeader brand={headerBrand} /></div>
      <main id="main" className="hp-card hp-bare hp-grid-bg">
        <div className="hp-inner">
          <div className="hp-head">
            <Reveal><span className="hp-kicker">Create account</span></Reveal>
            <SplitHeading as="h1" className="hp-h2 big" line1="Create your" line2={company ? "company account" : solo ? "Solo DPO account" : "firm workspace"} />
            <Reveal delay={0.3}><p className="hp-sub">{company
              ? "Start your data protection compliance on your own: your compliance portal, data inventory, breach and request logs. Add your DPCO whenever you're ready."
              : solo
              ? "Next you'll choose the DPCO firm you work under. They see these details and approve you before you start."
              : <>You&apos;ll be the firm&apos;s first Firm Admin, and can invite your team once you&apos;re in.</>}</p></Reveal>
          </div>

          <Reveal delay={0.25} className="sp-card sp-narrow">
            {sp.error && <div className="sp-error" role="alert"><CircleAlert aria-hidden />{sp.error}</div>}
            <form action={signUp}>
              {sp.token && <input type="hidden" name="token" value={sp.token} />}
              <label className="sp-field"><span>Your full name <em className="req" aria-hidden="true">*</em><span className="sr-only">(required)</span></span><input name="name" autoComplete="name" required /></label>
              <label className="sp-field"><span>Work email <em className="req" aria-hidden="true">*</em><span className="sr-only">(required)</span></span><input type="email" name="email" autoComplete="email" required /></label>
              <label className="sp-field"><span>Password <em>(required, at least 10 characters)</em></span><input type="password" name="password" autoComplete="new-password" minLength={10} required /></label>
              {company && (
                <>
                  <input type="hidden" name="plan" value="company" />
                  <label className="sp-field"><span>Company name {req}</span><input name="company" autoComplete="organization" required /></label>
                  <label className="sp-field"><span>Sector</span><input name="sector" list="sectors" /></label>
                  <datalist id="sectors">{["Financial services", "Health", "Education", "Telecoms", "Government", "Retail or e-commerce", "Technology"].map((x) => <option key={x} value={x} />)}</datalist>
                  <label className="sp-field"><span>Number of departments or units {req} <em>(sets your size and yearly fee)</em></span><input type="number" name="departments_count" min={0} inputMode="numeric" required /></label>
                  <label className="sp-field"><span>Number of data subjects <em>(optional: customers, staff, patients… approximate)</em></span><input type="number" name="data_subjects_count" min={0} inputMode="numeric" /></label>
                  <label className="sp-field"><span>Website <em>(optional; we check it for a cookie choice and privacy notice)</em></span><input name="website" placeholder="example.com" inputMode="url" /></label>
                  {paymentsOn() && <p className="sp-alt" style={{ textAlign: "left", margin: "0 0 12px" }}>Yearly fee by size: {PRICED_SIZES.map(([k, l], i) => `${l} ${fees[i] ? money(fees[i]) : "no fee"}`).join(" · ")} · {SIZES.find(([k]) => k === QUOTE_SIZE)![1]} by quote. You pay after confirming your email.</p>}
                </>
              )}
              {!solo && !company && <label className="sp-field"><span>Firm name {req}</span><input name="firm" autoComplete="organization" required /></label>}
              {!solo && !company && <TeamSizeField initial={TEAM_FOR_PLAN[sp.plan ?? ""] ?? 3} fees={await tierFees()} />}
              {solo && (
                <>
                  <input type="hidden" name="plan" value="solo" />
                  <label className="sp-field"><span>Phone number {req}</span><input type="tel" name="phone" autoComplete="tel" required /></label>
                  <label className="sp-field"><span>State {req}</span><select name="state" required defaultValue=""><option value="" disabled>Choose…</option>{NG_STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
                  <label className="sp-field"><span>Years of experience in data protection {req}</span><input type="number" name="years_experience" min={0} max={60} required /></label>
                  <label className="sp-field"><span>Certification {req}</span><input name="certification" required placeholder="e.g. CDPO, NDPC-recognised DPO training" /></label>
                  <label className="sp-field"><span>Certificate {req} <em>(PDF, PNG or JPEG, up to 5 MB)</em></span><input type="file" name="cert_file" accept=".pdf,.png,.jpg,.jpeg" required /></label>
                  <label className="sp-field"><span>CV <em>(PDF, PNG or JPEG, up to 5 MB; or give your LinkedIn below)</em></span><input type="file" name="cv_file" accept=".pdf,.png,.jpg,.jpeg" /></label>
                  <label className="sp-field"><span>LinkedIn profile <em>(or upload your CV above)</em></span><input type="url" name="linkedin" placeholder="https://www.linkedin.com/in/…" /></label>
                </>
              )}
              <div className="sp-submit"><Submit className="btn-cta">{solo || company ? "Create account" : "Create firm"} <ArrowRight aria-hidden /></Submit></div>
            </form>
          </Reveal>

          <Reveal delay={0.35}>
            {!solo && !company && !sp.token && <p className="sp-alt">Working on your own? <Link href="/sign-up?plan=solo">Join as a Solo DPO instead</Link></p>}
            {!company && !sp.token && !INSTALL.singleFirm && <p className="sp-alt">A company looking after your own compliance? <Link href="/sign-up?plan=company">Sign up as a company</Link></p>}
            {company && <p className="sp-alt">A DPCO or a DPO? <Link href="/sign-up">Create a firm workspace</Link> or <Link href="/sign-up?plan=solo">join as a Solo DPO</Link></p>}
            <p className="sp-alt">Already have an account? <Link href="/sign-in">Sign in</Link></p>
          </Reveal>
        </div>
      </main>
    </div>
  );
}
