// What Vic (components/vic.tsx) says on each part of a client's file, in the order of the client menu.
// Vic walks a DPCO through them one by one after a client is added (or imported) and paid for; parts the client's menu
// doesn't show (CAR pages for a non-Nigerian client, for example) are skipped.
export type VicModule = { path: string; name: string; say: string };

export const CLIENT_MODULES: VicModule[] = [
  { path: "/onboarding", name: "Onboarding", say: "This is where it starts. Send the onboarding questionnaire to the client's contact: they answer it on the portal (or you fill it in for them), and the answers build the data inventory and RoPA." },
  { path: "/data-inventory", name: "Data inventory", say: "The client's personal data items, built from the questionnaire. Check them and save the Major Importance classification." },
  { path: "/ropa", name: "RoPA", say: "One entry for each processing activity. Entries proposed from the questionnaire wait here: open each one, complete it and select Accept and save. Mark high-risk processing to start a DPIA for it." },
  { path: "/dpias", name: "DPIAs", say: "Data Protection Impact Assessments for high-risk processing. Work through the steps and score the risks, then submit for approval and send for the client to sign." },
  { path: "/assessments/lia", name: "LIAs", say: "Legitimate Interest Assessments, for processing that relies on legitimate interest." },
  { path: "/assessments/tia", name: "Transfer risk", say: "One assessment for each transfer of personal data outside Nigeria: the recipient, the safeguards and the risk." },
  { path: "/assessments/tpra", name: "Third-party risk", say: "One assessment for each processor or vendor, scored with your firm's risk model." },
  { path: "/gaps", name: "Gaps", say: "Run the gap check: it finds what's missing in the client's file, and each gap links to where it's fixed." },
  { path: "/car-readiness", name: "Compliance Audit Returns", say: "The NDPC audit checklist for the year. Set each item's status and evidence, then generate the audit report and the documents for filing." },
  { path: "/car-performance", name: "CAR Performance", say: "How the client has done in its audits over the years: twelve KPIs scored into a rating band." },
  { path: "/remediation", name: "Remediation", say: "The corrective action plan, built from the audit. Give each action an owner and a target date; the client can update them on the portal too." },
  { path: "/documents", name: "Documents", say: "Policies and notices generated from the data map. Edit and approve them, then send them for the client to sign." },
  { path: "/evidence", name: "Evidence", say: "Ask the client for documents and file the ones they send. Accepting evidence can complete a checklist item." },
  { path: "/breaches", name: "Breaches", say: "Personal data breaches and the 72-hour notice to the NDPC. A breach the client reports on the portal alerts your team at once." },
  { path: "/settings", name: "Settings", say: "Invite more of the client's contacts, choose who on your team works on the client and edit the client's details." },
  { path: "/training", name: "Training plan", say: "The client's data protection training: schedule sessions, record who attended and export the Capacity Building Plan." },
];

/** The module a client page belongs to: the longest module path the page's path starts with. */
export function moduleAt(suffix: string) {
  let best: VicModule | null = null;
  for (const m of CLIENT_MODULES) if ((suffix === m.path || suffix.startsWith(m.path + "/")) && (!best || m.path.length > best.path.length)) best = m;
  return best;
}

// The client portal, in the order of its menu. Vic walks a client contact through it page by page.
export const PORTAL_MODULES: VicModule[] = [
  { path: "/portal", name: "Home", say: "Your home page: your compliance score, what your DPCO is waiting for from you, your website privacy check and the Semi-Annual Report." },
  { path: "/portal/car", name: "CAR checklist", say: "Your Compliance Audit Return readiness: where each audit question stands for this year." },
  { path: "/portal/performance", name: "CAR performance", say: "Your audit score and rating band over the years, with a PDF summary to download." },
  { path: "/portal/ropa", name: "Data inventory (RoPA)", say: "Your Records of Processing Activities: each activity, why you do it, the data, who receives it and how long you keep it. Edit anything that has changed." },
  { path: "/portal/deadlines", name: "Deadlines", say: "What's coming up: evidence due dates, data request deadlines, training and the CAR filing date." },
  { path: "/portal/documents", name: "Documents", say: "Policies and notices your DPCO has prepared for you. Read them and sign with a code we email to you." },
  { path: "/portal/c/dpias", name: "DPIAs", say: "Impact assessments for your high-risk processing. Upload the documents your DPCO asks for and sign the approved assessments." },
  { path: "/portal/c/assessments/lia", name: "LIAs", say: "Legitimate Interest Assessments, where you rely on legitimate interest to use people's data." },
  { path: "/portal/c/assessments/tia", name: "Transfer risk", say: "Assessments of personal data you send outside Nigeria. Upload what's asked for and sign the approved ones." },
  { path: "/portal/c/assessments/tpra", name: "Third-party risk", say: "Assessments of your processors and vendors. Upload what's asked for and sign the approved ones." },
  { path: "/portal/c/remediation", name: "Remediation", say: "The action plan from your audit. Update each action and upload the proof as you close it." },
  { path: "/portal/c/training", name: "Training plan", say: "Your data protection training schedule and the record of sessions held." },
  { path: "/portal/evidence", name: "Evidence", say: "Documents your DPCO asks for. Open a request and upload the file, or take a photo." },
  { path: "/portal/invoices", name: "Invoices", say: "Your invoices and audit notification letters. Pay online; a receipt follows each payment." },
  { path: "/portal/questionnaire", name: "Onboarding answers", say: "Questions about how your organisation uses personal data. Each section saves on its own, so come back any time; your DPCO builds your data map from your answers." },
  { path: "/portal/report-breach", name: "Report a breach", say: "A personal data breach must reach the NDPC within 72 hours. Report it here and your DPCO is alerted at once." },
  { path: "/portal/incidents", name: "Incident register", say: "Your own log of personal data incidents, with the 72-hour deadline worked out for you." },
  { path: "/portal/log-request", name: "Log a data request", say: "When someone asks about their personal data, log the request here as soon as it arrives." },
  { path: "/portal/requests", name: "Verify & assign requests", say: "Confirm the requester's identity, choose the department that will deal with it, then send the response within the deadline shown." },
  { path: "/portal/help", name: "Help", say: "The full guide to the portal, to read here or download as PDF or Word. Ask Vic brings me back any time." },
];

/** The portal page a path belongs to: Home only on /portal itself, otherwise the longest matching page path. */
export function portalModuleAt(path: string) {
  if (path === "/portal") return PORTAL_MODULES[0];
  let best: VicModule | null = null;
  for (const m of PORTAL_MODULES.slice(1)) if ((path === m.path || path.startsWith(m.path + "/")) && (!best || m.path.length > best.path.length)) best = m;
  return best;
}
