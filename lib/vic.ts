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
