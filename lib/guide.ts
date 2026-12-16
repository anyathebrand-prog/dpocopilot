// "How DPO Copilot works": the user guide for each audience, shown on the Help pages and downloadable as PDF or Word.
// firm = DPCO firms and Solo DPOs (the workspace); client = client contacts (the compliance portal).
// Keep it in step with the app: when a module's steps change, change them here.
import { CSS as BASE } from "./car-report";
import { fmtDate, todayWAT } from "./rules";

type Item = { name: string; what: string; steps?: string[]; note?: string };
type Section = { title: string; intro?: string; items: Item[] };
export type Guide = { key: "firm" | "client"; title: string; audience: string; intro: string; sections: Section[] };

const FIRM: Guide = {
  key: "firm",
  title: "How DPO Copilot works: DPCO and Solo DPO guide",
  audience: "DPCO firms (Firm Admins, Lead Consultants, Associates) and Solo DPOs",
  intro: "DPO Copilot is the workspace where your firm runs each client's data protection compliance under the Nigeria Data Protection Act (NDPA) 2023 and the GAID 2025: from onboarding and the data map, through assessments and the Compliance Audit Return, to evidence, breaches, training and reporting. Each client also gets a compliance portal where their own people answer questions, upload evidence, sign documents and report incidents. This guide walks through every module in the order you will usually use them.",
  sections: [
    { title: "Getting started", items: [
      { name: "Joining a firm", what: "A Firm Admin invites you from Team; you get an email.", steps: [
        "Open the link in the invitation, enter your name and select Accept invitation. You are signed in straight away.",
        "We email you a password. Use it with your email to sign in next time.",
        "Change it to your own any time: open My account (your name at the top of the page) and use Change password, entering the emailed password as the current one."] },
      { name: "Signing in", what: "Sign in with your email and password.", steps: [
        "Firm Admins (and Solo DPOs) then enter a 6-digit code we email to them. It expires in 10 minutes; use Send a new code if it doesn't arrive.",
        "Tick Trust this device for 30 days to skip the code on that computer. Don't tick it on a shared computer.",
        "If you prefer an authenticator app, set it up from Account; you will then use the app's code instead of the email.",
        "Lead Consultants and Associates sign in with email and password only."] },
      { name: "Forgot your password", what: "Choose a new password from the sign-in page.", steps: [
        "On the sign-in page select Forgot your password?, enter the email you sign in with and select Email me a link.",
        "Open the link in the email within 1 hour and choose a new password (at least 10 characters). The link works once; asking again cancels the earlier link.",
        "You are signed out everywhere and trusted devices are forgotten. Sign in with the new password; Firm Admins still enter their 6-digit code.",
        "We also email you to say the password was changed. If you didn't do it, reset it again straight away and tell your Firm Admin."] },
      { name: "Vic, your guide", what: "Vic, your Pilot, says hello the first time you open the dashboard and walks you through getting started.", steps: [
        "Choose Import existing clients, Add a new client or Exit to dashboard. (Import is for Firm Admins; Associates and Solo DPOs are offered a tour instead.)",
        "Vic follows you page by page: a card in the corner says what to do next and a pulsing ring marks what to select. The page works as normal.",
        "Once the client is added and paid for, Vic congratulates you and takes you through each part of its file in order: Onboarding, Data inventory, RoPA, the assessments, Gaps, the CAR pages, Remediation, Documents, Evidence, Breaches, Settings and the Training plan. Select the ringed item or Next.",
        "Minimise Vic to a button in the corner, or Exit guide to close it. If you go elsewhere, Back to the guide returns you to where you were.",
        "Call Vic back any time from Help → Ask Vic. Help → Take the tour is a short tour of the whole workspace that moves on by itself."] },
      { name: "Companies asking you to be their DPCO", what: "Companies that signed up on their own can ask you to look after their compliance.", steps: [
        "Requests appear at the top of your Clients page for Firm Admins and Lead Consultants, with the company's size, departments, data subjects, website and how long it has paid for. You're also notified and emailed.",
        "Select Accept: the company becomes your client with everything it has recorded (onboarding answers, data inventory, incidents, requests), and you're assigned to it. Its contacts keep using the portal.",
        "The subscription it paid for carries over; you renew it after that, as for any client.",
        "Select Decline to turn it down; the company is told and can ask another DPCO."] },
      { name: "Roles", what: "What each person in a DPCO firm can do.", steps: [
        "Firm Admin: everything, including the team, firm profile, subscription, payouts, import, risk model and activity log.",
        "Lead Consultant: works on all clients and approves documents, DPIAs and Solo DPO work.",
        "Associate: works on the clients assigned to them; their drafts go to a Lead Consultant or Firm Admin for approval."] },
      { name: "Creating a DPCO firm account", what: "Only DPCOs on NDPC's list of licensed DPCOs (services.ndpc.gov.ng) can create a firm workspace.", steps: [
        "Enter your firm's name as it appears on NDPC's list. Ltd or Limited, capitals and punctuation don't matter.",
        "If the name isn't listed, sign-up stops and shows any listed names that look like it, so you can enter the exact one.",
        "A firm whose NDPC licence shows Expired can still sign up; renew it with NDPC."] },
      { name: "Subscription", what: "A DPCO firm's workspace opens once the subscription for its team size is paid.", steps: [
        "Firm Admins open Subscription, choose the team size and pay online.",
        "Renewal reminders are emailed before the end date; after it, there is a short grace period before the workspace pauses."] },
      { name: "Solo DPOs", what: "A Solo DPO works on their own clients under one DPCO firm registered on DPO Copilot.", steps: [
        "Sign up as a Solo DPO, confirm your email with the code, then choose your DPCO. The DPCO approves you before your workspace opens.",
        "While waiting, or once approved but before the DPCO has given you any work, you can change DPCO from the waiting page or My details.",
        "Your documents carry your DPCO's branding with your own name and contact details (set them on My details)."] },
    ] },
    { title: "Clients", items: [
      { name: "Add a client", what: "Clients → Add client.", steps: [
        "Enter the organisation's name, sector, number of departments or units, number of data subjects (optional), its website (optional) and the client contact's name and email.",
        "The number of departments or units sets the client's size and fee: Small 1 to 5, Medium 6 to 10, Large 11 to 15. Extra Large (16 and above) is priced by quote: we email you the amount, then you pay it on the client's checkout page.",
        "The contact is emailed an invitation to the client portal.",
        "If a fee applies, complete the client's checkout before their workspace opens."] },
      { name: "Client overview", what: "The client's home page in your workspace.", steps: [
        "Next step tells you what to do next (invite a contact, send onboarding, review RoPA, generate documents, run the gap check, collect CAR evidence).",
        "Active breaches show with their NDPC deadline countdown.",
        "Open gaps, items waiting for approval or client sign-off, overdue tasks and outstanding evidence are listed.",
        "Generate Semi-Annual Report: choose the half-year and who it is submitted to, then PDF or Word. It is filled from the client's records; anything not recorded is left in [brackets] to complete."] },
      { name: "Website privacy check", what: "On the client overview (and, for your own website, on Firm profile). Checks the client's public website against three rules.", steps: [
        "Website cookies (GAID Art. 19): the cookie banner must offer both Accept and Reject. Trackers such as Google Analytics or the Meta Pixel with no banner, or a banner with only Accept, Got it or Dismiss, fail.",
        "Consent screens (NDPA s.26): sign-up and contact forms must not pre-tick consent boxes, bundle the terms with marketing in one box, or record consent in a hidden field.",
        "Privacy notice before sign-up (NDPA s.27): a privacy notice must be linked from the home and sign-up pages, read clearly, refer to the NDPA 2023, and say who the organisation is, the lawful basis and purposes, who data is shared with, how long it is kept, the data subject's rights, the right to complain to the NDPC, automated decisions and transfers outside Nigeria.",
        "Each check shows a green tick (Adequate), a red cross (Not adequate) or an amber ? (Check by hand), with what was found.",
        "The check runs when a website is added or changed; enter a website and select Save and check, or Check again, at any time.",
        "It reads the public pages only. A banner or form drawn by script after the page loads can't be seen, so anything marked Check by hand needs a look in a browser."] },
      { name: "Client settings", what: "Settings tab on the client.", steps: [
        "Invite more client contacts, send an invitation again, or revoke one.",
        "Choose which team members are assigned to the client.",
        "Edit the client's details, including its website; archive a client to make it read-only."] },
    ] },
    { title: "Set up the data map", items: [
      { name: "Onboarding questionnaire", what: "The questions that build the client's data map: organisation details, the DPO, whose data they hold, the types of data, purposes, systems, recipients, transfers, retention and security.", steps: [
        "Send it to the client contact, who answers it on the portal and can save and come back.",
        "You can also fill it in on the client's behalf.",
        "When it's complete, update the data inventory and RoPA from the answers."] },
      { name: "Data inventory", what: "The client's personal data items and the Major Importance classification.", steps: [
        "Add, edit or archive items.",
        "Check the major-importance indicator and save the classification (Major Importance or not)."] },
      { name: "RoPA (Records of Processing Activities)", what: "One entry per processing activity: purpose, lawful basis, data subjects, data categories, recipients, transfers, retention, security, system owner and department.", steps: [
        "Entries proposed from the questionnaire wait for review: open each, complete it and Accept and save.",
        "Mark high-risk or sensitive processing; Start DPIA for this entry links a DPIA to it.",
        "Export the RoPA as PDF or Word (all departments or one), with a cover letter."] },
    ] },
    { title: "Assess", items: [
      { name: "DPIAs", what: "Data Protection Impact Assessments, by assessment year.", steps: [
        "Start DPIA (from a RoPA entry or the DPIAs page), name the system and year, then work through the steps; Save and continue.",
        "Score each risk by likelihood × impact (the scoring guide is on the page) and record mitigations, owners and target dates.",
        "Upload the client's documents and Analyse documents and update steps to fill the steps from them.",
        "Submit for approval; a Lead Consultant or Firm Admin approves; then send it for client sign-off.",
        "Generate the DPIA report (PDF or Word) and the DPIA Readiness Document (per system: title, department and system name)."] },
      { name: "LIAs (Legitimate Interest Assessments)", what: "For processing that relies on legitimate interest.", steps: [
        "Add and assess the processing; generate the LIA Readiness Document to request the client's documents.",
        "Approve when complete and export the LIA report."] },
      { name: "Transfer risk (cross-border transfers)", what: "One assessment per transfer of personal data outside Nigeria.", steps: [
        "Add a transfer: recipient, destination, data, purpose, systems, sub-processors and the transfer mechanism.",
        "Send a document or evidence request to the client; their uploads attach to the assessment.",
        "Score inherent and residual risk; approve; the client's management signs it on the portal.",
        "Export the transfer register (Excel), the Transfer Readiness Document and each assessment report."] },
      { name: "Third-party risk (processors)", what: "One assessment per processor or vendor, scored with your firm's risk model.", steps: [
        "Add a processor (or import a list), score the impact factors and control domains, and record the data processing agreement status.",
        "Request evidence from the client; approve; the client signs on the portal.",
        "Export the processor register (Excel) and each assessment report."] },
      { name: "Gaps", what: "An automatic check of the client's file for compliance gaps (for example high-risk processing without a DPIA, requests near their deadline, missing policies).", steps: [
        "Run gap check; each gap links to where it is fixed.",
        "Mark a gap Resolved, or Not applicable with a reason. Open gaps count against the compliance score."] },
      { name: "Compliance Audit Returns (CAR)", what: "The NDP Audit Questionnaire (GAID Schedule 2) checklist for an audit year, the audit report and the documents for filing.", steps: [
        "Start the year's checklist. For each item set the status (Complete, In progress, Missing, Not applicable), the answer or facts, the evidence and a recommendation; Save.",
        "Upload documents on an item: they are filed as accepted evidence for it. Request evidence asks the client for it instead.",
        "Confirm or dismiss suggested evidence found in the platform's records.",
        "Add other findings and observations; fill in the report details (background, conclusion, maturity).",
        "Generate the audit report (PDF or Word), the Compliance Audit Returns Document and the department audit work plans.",
        "The active year is the one the dashboard, portal, gaps and evidence requests use."] },
      { name: "CAR Performance", what: "The client's CAR performance trend over the years: twelve KPIs scored into a rating band.", steps: [
        "Add a CAR year and Calculate from the modules, or import past years.",
        "Override a value with a reason where needed; set targets and the filing date.",
        "Approve to lock the year; export the PDF summary or CSV. The client sees the trend on the portal."] },
      { name: "Remediation tracker", what: "The corrective action plan for an audit year, built from the audit.", steps: [
        "Build tracker from the audit: one action per open checklist item and finding. Update from audit adds new ones and keeps your edits.",
        "For each action set the control area, owner, target date, status, evidence / comments and date closed; upload documents with it; Save.",
        "The client can update actions and upload documents on the portal too.",
        "Download the Excel tracker or the remediation plan (PDF or Word, with cover letter).",
        "DPCO firms: Generate Prior Year Audit Assessment Report shows which of that year's findings are Closed, Partially Closed or Open."] },
    ] },
    { title: "Documents and evidence", items: [
      { name: "Documents", what: "The client's policies and notices (privacy notice, data retention policy, consent form and others), generated from the data map.", steps: [
        "Generate document, edit the draft and submit for approval.",
        "A Lead Consultant or Firm Admin approves it; then Send for client sign-off.",
        "The client reviews and signs on the portal with a code emailed to them; every version is kept.",
        "Also here: the NDPA mapping and the Data Protection Audit Readiness Letters."] },
      { name: "Evidence", what: "Documents you need from the client, and documents you file for them.", steps: [
        "New evidence request: title, what is needed, due date and (optionally) the checklist item it supports. The client uploads on the portal.",
        "Accept, or Reject with a comment the client sees; accepting can mark the checklist item Complete.",
        "Upload on the client's behalf, or Upload documents without a request (filed as accepted)."] },
    ] },
    { title: "Respond", items: [
      { name: "Breaches", what: "Personal data breaches and the 72-hour NDPC notification (NDPA s.40).", steps: [
        "Breaches reported by the client on the portal alert the team at once; you can also log one.",
        "Record the incident details, severity and whether notification is required (with the reason if not).",
        "Generate notification drafts for the NDPC and data subjects, approve them and Record as sent. The countdown shows the deadline."] },
      { name: "Data subject requests", what: "Access, rectification, erasure, objection and portability requests, with their statutory deadline.", steps: [
        "The client logs requests on the portal (or your team logs them), verifies the requester's identity, assigns the department and sends the response with evidence.",
        "Open a request from the Calendar to see it and its response. Requests near or past their deadline also appear in Gaps; on-time answers count in the compliance score and reports."] },
    ] },
    { title: "Capacity building", items: [
      { name: "Training plan", what: "The client's data protection training: management, DPO certification, CPD, champions, general staff and role-based.", steps: [
        "Schedule a training (type, dates, mode, venue, facilitator, audience, planned participants).",
        "After it is held, Record that it was held with the number who attended, and attach evidence (attendance, materials).",
        "Export the Capacity Building Plan (PDF or Word, with cover letter)."] },
    ] },
    { title: "Across all clients", items: [
      { name: "Tasks and calendar", what: "Work across your clients.", steps: [
        "New task: client, title, assignee, start and due dates (and a fee for a Solo DPO or team member, if any).",
        "Filter by client or assignee. The calendar shows task due dates, breach notification and data subject request deadlines, evidence due dates, DPIA review dates and CAR filing dates.",
        "Generate project plan for a client (PDF or Word)."] },
      { name: "Proposals", what: "Proposals for prospective clients.", steps: [
        "New proposal: pick a template, then the prospect's details, programme, services and fees, and branding.",
        "Templates: Private company (addressed to management and the Board of Directors) or Government (MDA) (addressed to the Accounting Officer, with procurement and payment terms for MDAs). Both list the Federal Government circulars and directives on data protection that apply.",
        "Or upload your own template: a past proposal as Word or PDF. We rewrite it for this client, keeping your structure and wording, and put the text in Proposal text for you to check and edit; [[FEES]] marks where the fee table goes. It stays under Your templates for next time; Rewrite from the template redoes the text after you change the details or fees.",
        "Optionally add their website and upload their company profile, then draft the 'About the client' overview from them.",
        "Solo DPOs Submit for approval to their DPCO; DPCO reviewers approve or return it for changes.",
        "Download PDF or Word, email the proposal and cover letter to the prospect, then add them as a client or create an invoice."] },
      { name: "Invoices", what: "Client invoices and receipts.", steps: [
        "Create invoice, send it; the client sees and pays it on the portal.",
        "Receipts are issued per payment; paid invoices feed shares and the wallet."] },
      { name: "Audit notices", what: "Compliance Audit Notification Letters, each with its invoice, for the audit season (DPCO firms).", steps: [
        "Generate the letters for your clients, review them (PDF or Word) and Send all unsent. Clients open theirs on the portal."] },
      { name: "Solo DPOs (DPCO firms)", what: "Solo DPOs who work under your firm.", steps: [
        "Approve or decline requests to work under you; set their share of invoices.",
        "Add a client for a Solo DPO; review the proposals they submit (approve or return for changes)."] },
      { name: "Wallet and payouts", what: "Earnings from task fees and shares of paid invoices.", steps: [
        "Team members and Solo DPOs see their earnings in Wallet, add bank details and Withdraw to my bank.",
        "Firm Admins see withdrawal requests in Payouts, pay from the firm's bank, then Mark as paid (or Reject)."] },
      { name: "Library, Ask and NDPC check", what: "Reference tools.", steps: [
        "Library: the published regulatory documents (NDPA, GAID and NDPC guidance), downloadable as PDF or Word.",
        "Ask: a question answered from the library, with the sources cited. Guidance, not legal advice.",
        "NDPC check: check a prospect against the NDPC's public list of organisations that filed a compliance audit."] },
      { name: "Firm administration", what: "Firm Admins only.", steps: [
        "Firm profile: name, logo, address, NDPC licence, signatory and contact details printed on every document. Your firm's own website gets the same website privacy check as clients' websites.",
        "Team: invite members (Firm Admin, Lead Consultant, Associate; when they accept, we email them a password they can change), assign clients, set invoice shares, change roles, deactivate, reactivate or delete a deactivated member.",
        "Import: clients and contacts, or a client's RoPA entries, from a spreadsheet (checked before anything is saved). The clients template has name, sector, number of departments (sets each client's size and fee, as on Add client), number of data subjects, website, contact name and contact email.",
        "After Upload and check, the check page shows each client's fee: Import and pay to pay and begin onboarding, or Save without paying and pay later under Import → Pay for clients (or from the client, marked Waiting for payment). Contacts are invited to the portal once their client is paid.",
        "Risk model: the weights used to score processors; each change is saved as a new version.",
        "Activity log: who did what, filterable."] },
    ] },
  ],
};

const CLIENT: Guide = {
  key: "client",
  title: "How DPO Copilot works: client portal guide",
  audience: "People at a client organisation who use the compliance portal",
  intro: "Your Data Protection Compliance Organisation (DPCO) runs your data protection compliance on DPO Copilot. The compliance portal is your side of it: you answer questions about how your organisation uses personal data, upload the evidence your DPCO asks for, sign approved documents, report breaches and handle requests from the people whose data you hold. Only people at your organisation and your DPCO can see your information.",
  sections: [
    { title: "Getting in", items: [
      { name: "Your invitation", what: "Your DPCO invites you by email.", steps: [
        "Open the link in the email and create a password. The invitation is for your email address only.",
        "After that, sign in at any time with your email and password. Change your password from your account (your name at the top of the page)."] },
      { name: "Forgot your password", what: "Choose a new password from the sign-in page.", steps: [
        "On the sign-in page select Forgot your password?, enter your email and select Email me a link.",
        "Open the link in the email within 1 hour and choose a new password. Then sign in with it."] },
    ] },
    { title: "Vic, your guide", items: [
      { name: "Vic, your guide", what: "Vic, your Pilot, says hello the first time you open the portal and helps you get started.", steps: [
        "Choose Answer the onboarding questions, Show me around or Exit to dashboard.",
        "Answer the onboarding questions opens your questionnaire; when you're ready, Vic shows you around the rest of the portal.",
        "Show me around goes through each page in menu order: a card in the corner says what the page is for and a pulsing ring marks the next page in the menu. Select it or Next. The page works as normal.",
        "Minimise Vic to a button in the corner, or Exit guide to close it. If you go elsewhere, Back to the guide returns you to where you were.",
        "Call Vic back any time from Help → Ask Vic. Help → Take the tour is a short tour that moves on by itself."] },
    ] },
    { title: "On your own, then with your DPCO", items: [
      { name: "Sign up as a company", what: "A company can start on DPO Copilot without a DPCO and add one later.", steps: [
        "On the sign-up page select Sign up as a company. Enter your name, work email, a password, your company's name, sector, number of departments or units (this sets your size and yearly fee), and optionally your number of data subjects and website.",
        "Enter the 6-digit code we email you, then pay your yearly fee with Paystack. Extra Large organisations (16 departments or more) are priced by quote: we email you when it's ready.",
        "You then have the full portal: onboarding answers, data inventory, incident register, breach reports and data requests. Subscription in the menu shows when it ends and lets you renew."] },
      { name: "Add your DPCO", what: "A licensed DPCO prepares your documents and assessments, runs your audit and files your Compliance Audit Return.", steps: [
        "Select Add your DPCO in the menu.",
        "Choose a DPCO on DPO Copilot and select Send request, or enter your DPCO's name and email and select Send invitation. An invited DPCO creates its firm workspace with that email, and your request is waiting for it.",
        "We email you when the DPCO accepts or declines. While you wait you can Cancel request and ask another.",
        "When it accepts, everything you've recorded goes to your DPCO and you keep using this portal. The time you've paid for carries over; your DPCO renews it after that."] },
    ] },
    { title: "Home", items: [
      { name: "Compliance score", what: "How your organisation is doing, as a percentage.", steps: [
        "It averages the parts that can be measured: audit readiness (CAR checklist), risks fixed, the action plan, data requests answered on time and breaches reported to the NDPC on time.",
        "It updates as your DPCO records your compliance work."] },
      { name: "Website privacy check", what: "Checks your website for a cookie Accept and Reject choice (GAID Art. 19), consent screens that aren't pre-ticked, bundled or hidden (NDPA s.26) and a clear, accurate privacy notice before sign-up (NDPA s.27).", steps: [
        "Enter your website and select Save and check. Each check shows a green tick (Adequate), a red cross (Not adequate) or an amber ? (Check by hand), with what was found.",
        "Your DPCO sees the same result. Anything marked Check by hand needs a look in a browser."] },
      { name: "To do", what: "What your DPCO is waiting for from you.", steps: [
        "Answer the onboarding questions, review and sign documents, and upload requested evidence. Each item links straight to the page."] },
      { name: "Generate Semi-Annual Report", what: "The DPO Semi-Annual Report under the NDPA 2023 and GAID 2025, filled from your records.", steps: [
        "Choose the half-year and who it is submitted to (for example the Board), then PDF or Word.",
        "Anything not recorded in the portal is left in [brackets] for your DPO to complete."] },
    ] },
    { title: "Your compliance information", items: [
      { name: "Onboarding answers", what: "Questions about your organisation, your DPO, whose data you hold, the types of data, why you use it, where it is kept, who you share it with, transfers outside Nigeria, retention and security.", steps: [
        "Answer what you can and save; you can come back any time. Your DPCO builds your data map from the answers."] },
      { name: "Data inventory (RoPA)", what: "Your Records of Processing Activities: each activity, its purpose, lawful basis, data, recipients and retention.", steps: [
        "Review it and use Edit to correct anything that has changed."] },
      { name: "CAR checklist and CAR performance", what: "Your Compliance Audit Return readiness and the trend over the years.", steps: [
        "The checklist shows each audit question's status for the active year.",
        "CAR performance shows your score and rating band by year; download the PDF summary.",
        "Your DPCO files the Compliance Audit Return with the NDPC for you; the filing date shows on the home page."] },
      { name: "Deadlines", what: "Upcoming deadlines: evidence due dates, request deadlines, training and the CAR filing date." },
    ] },
    { title: "Documents and evidence", items: [
      { name: "Documents", what: "Policies and notices your DPCO has prepared and approved for you.", steps: [
        "Awaiting your sign-off: open the document, read it, then Sign this document. We email you a code to confirm it is you.",
        "Signed documents are kept with every version."] },
      { name: "Evidence", what: "Documents your DPCO asks for.", steps: [
        "Open a request, choose the file (or take a photo) and Upload. PDF, Word, Excel, CSV, text and photos, up to 25 MB each.",
        "If your DPCO asks you to upload again, their comment explains what is needed.",
        "Upload documents also lets you send documents without a request."] },
      { name: "Invoices", what: "Your invoices and Compliance Audit Notification Letters from your DPCO.", steps: [
        "Open or download an invoice and pay it online; receipts follow each payment."] },
    ] },
    { title: "Something happened", items: [
      { name: "Report a breach", what: "A personal data breach must be reported to the NDPC within 72 hours of becoming aware of it.", steps: [
        "Report a breach: when you became aware, what happened, what data was affected and a phone number.",
        "Your DPCO is alerted at once and handles the NDPC notification with you. You can see the status under What you've reported."] },
      { name: "Incident register", what: "Your own log of personal data incidents (the Data Privacy Incident Register).", steps: [
        "Log incident: dates, what happened, data and people affected, severity, containment, NDPC and data subject notification, remediation and status.",
        "The 72-hour deadline and notification status are worked out for you.",
        "Download the register (Excel) or Generate report for one incident (PDF or Word)."] },
      { name: "Data subject requests", what: "Requests from people about their personal data (access, rectification, erasure, objection, portability).", steps: [
        "Log a data subject request as soon as it arrives: type, date received and the requester.",
        "Verify & assign requests: 1. confirm the requester's identity and assign the department that will carry it out (they are emailed); 2. send the response with evidence. The request then closes and the requester is emailed.",
        "Answer within the statutory deadline shown."] },
    ] },
    { title: "Your compliance work (self-service)", intro: "These modules are shared with your DPCO: you can work on them directly for your own organisation.", items: [
      { name: "DPIAs", what: "Data Protection Impact Assessments for high-risk processing: view them, add documents and download the readiness document and report." },
      { name: "LIAs", what: "Legitimate Interest Assessments, where you rely on legitimate interest." },
      { name: "Transfer risk and Third-party risk", what: "Assessments of transfers outside Nigeria and of your processors and vendors.", steps: [
        "Respond to document and evidence requests by uploading what is asked.",
        "When your DPCO approves an assessment, your management signs it here."] },
      { name: "Remediation", what: "The corrective action plan from your audit.", steps: [
        "Update each action's owner, target date, status and evidence / comments, and upload documents with it; Save. Your DPCO is notified of uploads.",
        "Download the Excel tracker or the plan."] },
      { name: "Training plan", what: "Your data protection training schedule and evidence of the sessions held." },
    ] },
  ],
};

export const GUIDES = { firm: FIRM, client: CLIENT };

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The guide's sections as HTML (used on the Help page and in the download). */
export function guideBody(g: Guide) {
  return g.sections.map((s, i) => `<h2>${i + 1}. ${esc(s.title)}</h2>${s.intro ? `<p>${esc(s.intro)}</p>` : ""}
${s.items.map((it) => `<h3>${esc(it.name)}</h3><p>${esc(it.what)}</p>${it.steps?.length ? `<ul>${it.steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${it.note ? `<p class="note">${esc(it.note)}</p>` : ""}`).join("\n")}`).join("\n");
}

/** The downloadable guide: title page, contents, sections. */
export function guideHtml(g: Guide) {
  const body = `
<h1 style="color:#1F3864">${esc(g.title)}</h1>
<p><b>For:</b> ${esc(g.audience)}<br><b>Updated:</b> ${esc(fmtDate(todayWAT()))}</p>
<p>${esc(g.intro)}</p>
<h2>Contents</h2>
<ol>${g.sections.map((s) => `<li>${esc(s.title)}: ${esc(s.items.map((i) => i.name).join(", "))}</li>`).join("")}</ol>
<div class="break">${guideBody(g)}</div>
<p class="note" style="margin-top:24px">Questions or something not working as described? Contact your ${g.key === "client" ? "DPCO" : "DPO Copilot support at info@dpocopilot.ng"}.</p>`;
  const css = BASE(g.title) + `h2 { color: #1F3864; break-after: avoid; } h3 { color: #2F5496; margin-top: 14px; break-after: avoid; } ul { margin: 4px 0 10px; } li { margin: 3px 0; }`;
  return { title: g.title, body, css };
}
