import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { CircleHelp, House, ListChecks, Database, CalendarClock, FileText, Upload, Receipt, ClipboardList, ShieldAlert, UserSearch, BadgeCheck, NotebookPen, Menu, LogOut, Building, Globe, TrendingUp, FileSearch, Scale, Wrench, GraduationCap, Handshake } from "lucide-react";
import { requireContact } from "@/lib/auth";
import { one } from "@/lib/db";
import { signOut } from "@/lib/auth-actions";
import { NavLink } from "@/components/client";
import "@/components/console.css";
import { INSTALL } from "@/lib/install";
import { Banner } from "@/components/ui";
import { fmtDate, todayWAT } from "@/lib/rules";
import { Tour } from "@/components/tour";
import { Vic } from "@/components/vic";
import { portalTour } from "@/lib/tour";

/** Client portal in the same frame as the firm workspace: navy sidebar with icon nav, top bar with account and sign out. */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const u = await requireContact();
  const subEnds = (await one<{ e: string | null }>("select subscription_ends::text as e from clients where id = $1", [u.client_id]))?.e ?? null;
  const inGrace = !!subEnds && subEnds < todayWAT(); // past the end date but not paused yet (requireContact pauses after 7 days)
  const c = await one(`select c.name,
      (select count(*)::int from evidence_requests e where e.client_id = c.id and e.status in ('open','rejected')) as evidence,
      (select count(*)::int from signoff_requests s where s.client_id = c.id and s.status = 'pending') as signoffs,
      (select count(*)::int from invoices i where i.client_id = c.id and i.status = 'unpaid' and i.sent_at is not null) as invoices,
      (select count(*)::int from assessments a where a.client_id = c.id and a.kind = 'tpra' and ((a.status = 'approved' and a.client_signed_at is null) or (a.status = 'draft' and a.evidence_requested_at is not null))) as processors,
      (select count(*)::int from assessments a where a.client_id = c.id and a.kind = 'tia' and ((a.status = 'approved' and a.client_signed_at is null) or (a.status = 'draft' and a.evidence_requested_at is not null))) as transfers,
      (select count(*)::int from dsars d where d.client_id = c.id and d.status = 'open' and (d.id_status = 'not_verified' or d.department is null)) as unverified
    from clients c where c.id = $1`, [u.client_id]);
  const seen = (await one<{ s: string | null }>("select tour_seen_at as s from users where id = $1", [u.id]))?.s ?? null;
  const badge = (n: number) => (n ? <span className="chip neutral num" aria-label={`${n} need attention`}>{n}</span> : null);
  return (
    <div className="shell cx">
      {/* Inter, as on the public site. React hoists this into <head>. */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap" precedence="default" />
      <aside className="sidebar">
        <details open>
          <summary className="brand">
            <span className="cx-brand-row">
              {/* eslint-disable-next-line @next/next/no-img-element -- small static PNG */}
              <img src={INSTALL.logo} alt={INSTALL.name} />
              <span className="menu-toggle cx-menu" aria-label="Menu"><Menu aria-hidden /></span>
            </span>
            <span className="cx-pill">{c!.name}</span>
            <span className="meta" style={{ display: "block", marginTop: 4, fontSize: 12 }}>Compliance portal · {u.no_dpco ? "No DPCO yet" : u.firm_name}</span>
          </summary>
          <nav className="nav" aria-label="Main">
            <NavLink href="/portal" exact><House aria-hidden />Home</NavLink>
            <NavLink href="/portal/car"><ListChecks aria-hidden />CAR checklist</NavLink>
            <NavLink href="/portal/performance"><TrendingUp aria-hidden />CAR performance</NavLink>
            <NavLink href="/portal/ropa"><Database aria-hidden />Data inventory (RoPA)</NavLink>
            <NavLink href="/portal/deadlines"><CalendarClock aria-hidden />Deadlines</NavLink>
            <NavLink href="/portal/documents"><FileText aria-hidden /><span>Documents</span>{badge(c!.signoffs)}</NavLink>
            <span className="cx-nav-h">Your compliance work</span>
            <NavLink href="/portal/c/dpias"><FileSearch aria-hidden />DPIAs</NavLink>
            <NavLink href="/portal/c/assessments/lia"><Scale aria-hidden />LIAs</NavLink>
            <NavLink href="/portal/c/assessments/tia"><Globe aria-hidden /><span>Transfer risk</span>{badge(c!.transfers)}</NavLink>
            <NavLink href="/portal/c/assessments/tpra"><Building aria-hidden /><span>Third-party risk</span>{badge(c!.processors)}</NavLink>
            <NavLink href="/portal/c/remediation"><Wrench aria-hidden />Remediation</NavLink>
            <NavLink href="/portal/c/training"><GraduationCap aria-hidden />Training plan</NavLink>
            <span className="cx-nav-h">More</span>
            <NavLink href="/portal/evidence"><Upload aria-hidden /><span>Evidence</span>{badge(c!.evidence)}</NavLink>
            <NavLink href="/portal/invoices"><Receipt aria-hidden /><span>Invoices</span>{badge(c!.invoices)}</NavLink>
            <NavLink href="/portal/questionnaire"><ClipboardList aria-hidden />Onboarding answers</NavLink>
            <NavLink href="/portal/report-breach"><ShieldAlert aria-hidden />Report a breach</NavLink>
            <NavLink href="/portal/incidents"><NotebookPen aria-hidden />Incident register</NavLink>
            <NavLink href="/portal/log-request"><UserSearch aria-hidden />Log a data request</NavLink>
            <NavLink href="/portal/requests"><BadgeCheck aria-hidden /><span>Verify &amp; assign requests</span>{badge(c!.unverified)}</NavLink>
            {u.no_dpco && <NavLink href="/portal/dpco"><Handshake aria-hidden />Add your DPCO</NavLink>}
            {u.no_dpco && <NavLink href="/company-checkout"><Receipt aria-hidden />Subscription</NavLink>}
            <NavLink href="/portal/help"><CircleHelp aria-hidden />Help</NavLink>
          </nav>
        </details>
      </aside>
      <div className="main">
        <header className="topbar">
          <span className="cx-top">Compliance portal</span>
          <Link href="/account" className="cx-user">{u.name} · Client contact</Link>
          <form action={signOut}><button className="cx-signout"><LogOut aria-hidden />Sign out</button></form>
        </header>
        <main id="main" className="content">{inGrace && <Banner kind="warn">Your organisation&apos;s subscription ended on {fmtDate(subEnds!)}. The portal is read-only until {u.no_dpco ? <><Link href="/company-checkout">you renew it</Link></> : <>{u.firm_name} renews it</>}.</Banner>}{children}</main>
      </div>
      {/* Vic says hello on Home until answered once (tour_seen_at); Help → Take the tour is the automatic tour. */}
      <Tour steps={portalTour()} autoStart={false} />
      <Suspense fallback={null}><Vic who={u.id} area="portal" welcome={!seen} /></Suspense>
    </div>
  );
}
