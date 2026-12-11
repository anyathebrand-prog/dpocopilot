// The guided tour: steps that walk a new user through the workspace or the client portal.
// Each step opens a page (path) and points at something on it (target, a CSS selector); no target shows the step in the middle.
// Keep the conditions in step with the nav in app/app/layout.tsx and app/portal/layout.tsx, and the wording with lib/guide.ts.
import { isAdmin, canApprove, type User } from "./auth";

export type TourStep = { path?: string; target?: string; title: string; body: string };

const nav = (href: string) => `.sidebar .nav a[href="${href}"]`;
const page = (href: string, title: string, body: string): TourStep => ({ path: href, target: nav(href), title, body });

/** The workspace tour for a DPCO team member or Solo DPO; shows only what their role and plan can open. */
export function firmTour(u: User, o: { subscription: boolean; clientId: string | null }): TourStep[] {
  const solo = u.plan === "solo", admin = isAdmin(u), firmAdmin = admin && !solo;
  const s: TourStep[] = [
    { path: "/app", title: "Welcome to DPO Copilot", body: "This short tour takes you through each part of your workspace. It moves on by itself; pause it, go back or skip it at any time. You can take it again from Help." },
    page("/app", "Clients", solo
      ? "The organisations you work for. Clients come from your accepted proposals, or your DPCO adds them for you. Open a client to work on its compliance."
      : "Every organisation your firm manages. Add client sets its size from its number of departments or units, then the client contact is invited to their compliance portal. Open a client to work on its compliance."),
  ];
  if (o.clientId) s.push({ path: `/app/clients/${o.clientId}`, target: ".client-nav", title: "Inside a client", body: "Each client's work is grouped here: set up the data map (onboarding, data inventory, RoPA), assess (DPIAs, LIAs, transfer and third-party risk, gaps, Compliance Audit Returns, remediation), documents and evidence, breaches and training. The overview always shows the next step." });
  s.push(
    page("/app/tasks", "Tasks", "Work across all your clients: who is doing what and by when. Filter by client or assignee, and generate a project plan for a client."),
    page("/app/calendar", "Calendar", "Every deadline in one place: task due dates, breach notifications, data subject requests, evidence due dates, DPIA reviews and CAR filing dates."),
    page("/app/proposals", "Proposals", "Write proposals for prospective clients from a template or your own past proposal, download them as PDF or Word and email them. An accepted proposal becomes a client or an invoice."),
    page("/app/billing", "Invoices", "Create and send client invoices; clients see and pay them on their portal, and receipts are issued for each payment."),
  );
  if (!solo && canApprove(u)) s.push(page("/app/solo-dpos", "Solo DPOs", "Solo DPOs who work under your firm: approve their requests, set their share of invoices and review the proposals they submit."));
  s.push(page("/app/wallet", "Wallet", "Your earnings from task fees and shares of paid invoices. Add your bank details and withdraw to your bank."));
  if (firmAdmin) s.push(page("/app/payouts", "Payouts", "Withdrawal requests from your team and Solo DPOs. Pay them from the firm's bank, then mark them as paid."));
  if (!solo) s.push(page("/app/audit-notices", "Audit notices", "Generate the Compliance Audit Notification Letters, each with its invoice, for the audit season and send them to your clients."));
  s.push(
    page("/app/library", "Library", "The published regulatory documents: the NDPA, the GAID and NDPC guidance, downloadable as PDF or Word."),
    page("/app/verify", "NDPC check", "Check a prospect against the NDPC's public list of organisations that filed a compliance audit."),
    page("/app/ask", "Ask", "Ask a question and get an answer from the library, with the sources cited. Guidance, not legal advice."),
  );
  if (firmAdmin) s.push(
    page("/app/import", "Import", "Bring in clients and contacts, or a client's RoPA entries, from a spreadsheet. Everything is checked before anything is saved."),
    page("/app/settings/firm", "Firm profile", "Your firm's name, logo, address, NDPC licence, signatory and contact details, printed on every document."),
    page("/app/settings/team", "Team", "Invite Firm Admins, Lead Consultants and Associates, assign them clients, set invoice shares and change roles."),
  );
  if (solo) s.push(page("/app/settings/me", "My details", "Your name and contact details, printed on your documents under your DPCO's branding."));
  if (firmAdmin && o.subscription) s.push(page("/subscription", "Subscription", "Your firm's plan and team size, with renewal online before the end date."));
  if (admin) s.push(
    page("/app/settings/risk-model", "Risk model", "The weights used to score processors and vendors in third-party risk assessments. Each change is saved as a new version."),
    page("/app/settings/activity", "Activity log", "Who did what in your workspace, filterable."),
  );
  s.push(
    { target: ".topbar .notif", title: "Notifications", body: "Alerts about your clients land here, such as a breach reported on a portal, evidence uploaded or a document signed." },
    { target: ".topbar .cx-user", title: "Your account", body: "Change your password, set up an authenticator app and manage trusted devices." },
    { ...page("/app/help", "Help", "The full guide to every module, downloadable as PDF or Word. Take this tour again from here at any time. That's the tour!") },
  );
  return s;
}

/** The compliance portal tour for a client contact. */
export function portalTour(): TourStep[] {
  return [
    { path: "/portal", title: "Welcome to your compliance portal", body: "Your DPCO runs your data protection compliance on DPO Copilot; this portal is your side of it. This short tour moves on by itself; pause it, go back or skip it at any time. You can take it again from Help." },
    page("/portal", "Home", "Your compliance score, what your DPCO is waiting for from you, your website privacy check and the Semi-Annual Report."),
    page("/portal/car", "CAR checklist", "Your Compliance Audit Return readiness: each audit question's status for the active year."),
    page("/portal/performance", "CAR performance", "Your score and rating band over the years, with a PDF summary to download."),
    page("/portal/ropa", "Data inventory (RoPA)", "Your Records of Processing Activities: each activity, its purpose, lawful basis, data, recipients and retention. Edit anything that has changed."),
    page("/portal/deadlines", "Deadlines", "What's coming up: evidence due dates, request deadlines, training and the CAR filing date."),
    page("/portal/documents", "Documents", "Policies and notices your DPCO has prepared for you. Read them and sign with a code we email to you."),
    page("/portal/c/dpias", "Your compliance work", "DPIAs, LIAs, transfer risk, third-party risk, remediation and the training plan are shared with your DPCO: upload what's asked for, update actions and sign approved assessments."),
    page("/portal/evidence", "Evidence", "Documents your DPCO asks for. Open a request and upload the file, or take a photo."),
    page("/portal/invoices", "Invoices", "Your invoices and audit notification letters from your DPCO. Pay online; receipts follow each payment."),
    page("/portal/questionnaire", "Onboarding answers", "Questions about how your organisation uses personal data. Save and come back any time; your DPCO builds your data map from the answers."),
    page("/portal/report-breach", "Report a breach", "A personal data breach must reach the NDPC within 72 hours. Report it here and your DPCO is alerted at once."),
    page("/portal/incidents", "Incident register", "Your own log of personal data incidents, with the 72-hour deadline worked out for you."),
    page("/portal/log-request", "Log a data request", "Log a request from a person about their personal data as soon as it arrives."),
    page("/portal/requests", "Verify & assign requests", "Confirm the requester's identity, assign the department that will carry it out, then send the response within the deadline shown."),
    { target: ".topbar .cx-user", title: "Your account", body: "Change your password here." },
    page("/portal/help", "Help", "The full guide to the portal, downloadable as PDF or Word. Take this tour again from here at any time. That's the tour!"),
  ];
}
