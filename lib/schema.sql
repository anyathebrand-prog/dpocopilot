-- DPO Copilot V1 schema. Trimmed from DPO-Copilot-backend-schema.md.
-- ponytail: tenancy enforced in app layer (lib/auth.ts can*/require*); add RLS policies as the second layer before production (TRD §4).

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  password_hash text not null,
  platform_role text not null default 'none' check (platform_role in ('none','secretary')),
  status text not null default 'active' check (status in ('active','deactivated')),
  mfa_secret text, -- ponytail: stored plain in the DB; encrypt at app level (schema §2) before production
  mfa_enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  mfa_ok boolean not null default true, -- false until the second factor is passed
  expires_at timestamptz not null
);

create table if not exists firms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null references users,
  created_at timestamptz not null default now()
);

-- Firm (DPCO) profile, used on audit reports (lib/car-report.ts).
alter table firms add column if not exists address text;
alter table firms add column if not exists website text;
alter table firms add column if not exists email text;
alter table firms add column if not exists phone text;
alter table firms add column if not exists ndpc_licence_no text;
alter table firms add column if not exists signatory_name text;
alter table firms add column if not exists signatory_credentials text;
alter table firms add column if not exists signatory_title text;

create table if not exists memberships (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  user_id uuid not null unique references users,
  role text not null check (role in ('firm_admin','lead_consultant','associate')),
  status text not null default 'active' check (status in ('active','deactivated')),
  created_at timestamptz not null default now()
);

create table if not exists clients (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  name text not null,
  sector text,
  size text,
  status text not null default 'onboarding' check (status in ('onboarding','active')),
  mi_class text check (mi_class in ('major_importance','not_major_importance')),
  classified_by uuid references users,
  classified_at timestamptz,
  car_filing_due_on date,
  gaps_checked_at timestamptz,
  archived_at timestamptz,
  created_by uuid not null references users,
  created_at timestamptz not null default now()
);

create table if not exists client_assignments (
  client_id uuid not null references clients on delete cascade,
  membership_id uuid not null references memberships on delete cascade,
  primary key (client_id, membership_id)
);

create table if not exists client_contacts (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  user_id uuid unique references users,
  name text not null,
  email text not null,
  phone text,
  status text not null default 'invited' check (status in ('invited','active','invite_revoked')),
  created_at timestamptz not null default now(),
  unique (client_id, email)
);

create table if not exists invitations (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid references clients,
  contact_id uuid references client_contacts,
  email text not null,
  role text not null check (role in ('firm_admin','lead_consultant','associate','client_contact')),
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending','accepted','revoked')),
  invited_by uuid not null references users,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check ((role = 'client_contact') = (client_id is not null))
);

-- Onboarding & data mapping
create table if not exists questionnaires (
  client_id uuid primary key references clients,
  firm_id uuid not null references firms,
  status text not null default 'not_sent' check (status in ('not_sent','sent','in_progress','completed')),
  assigned_contact_id uuid references client_contacts,
  sent_at timestamptz,
  completed_at timestamptz
);

create table if not exists answers (
  client_id uuid not null references clients,
  question_key text not null,
  answer jsonb not null,
  updated_by uuid not null references users,
  updated_at timestamptz not null default now(),
  primary key (client_id, question_key)
);

create table if not exists inventory_items (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  item_type text not null check (item_type in ('data_subject','data_category','system','purpose','recipient','transfer')),
  name text not null,
  is_sensitive boolean not null default false,
  source text not null default 'questionnaire' check (source in ('questionnaire','manual','import')),
  archived_at timestamptz
);

create table if not exists mi_assessments (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  result text not null check (result in ('likely','unlikely')),
  reasoning jsonb not null,
  criteria_version text not null,
  created_at timestamptz not null default now()
);

create table if not exists ropa_entries (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  state text not null default 'proposed' check (state in ('proposed','active','archived')),
  purpose text not null,
  lawful_basis text check (lawful_basis in ('consent','contract','legal_obligation','vital_interest','public_interest','legitimate_interest')),
  data_subjects text,
  data_categories text,
  involves_sensitive boolean not null default false,
  recipients text,
  has_transfer boolean not null default false,
  transfer_safeguard text,
  retention_period text,
  security_measures text,
  system_owner text,
  is_high_risk boolean not null default false,
  source text not null default 'manual' check (source in ('questionnaire','manual','import')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Department that owns the activity, from the client's onboarding list (org_departments).
alter table ropa_entries add column if not exists department text;

-- Approvable content: DPIAs, documents, breach notifications, DSAR responses share content_versions.
create table if not exists dpias (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  title text not null,
  review_date date,
  created_by uuid not null references users,
  created_at timestamptz not null default now()
);

-- DPIA assessment year (expand + backfill from the creation date in WAT; idempotent).
alter table dpias add column if not exists assessment_year int check (assessment_year between 2019 and 2100);
update dpias set assessment_year = extract(year from created_at at time zone 'Africa/Lagos')::int where assessment_year is null;
alter table dpias alter column assessment_year set not null;

create table if not exists dpia_ropa (
  dpia_id uuid not null references dpias on delete cascade,
  ropa_entry_id uuid not null references ropa_entries,
  primary key (dpia_id, ropa_entry_id)
);

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  template_key text check (template_key in ('privacy_notice','data_retention_policy','consent_form')),
  title text not null,
  ndpa_refs text,
  reference_tags text,
  created_by uuid not null references users,
  created_at timestamptz not null default now()
);

create table if not exists breaches (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  reported_via text not null check (reported_via in ('firm','portal')),
  reported_by uuid not null references users,
  reporter_phone text,
  aware_at timestamptz not null,
  deadline_at timestamptz not null,
  description text not null,
  data_affected text,
  subjects_affected text,
  est_count int check (est_count >= 0),
  containment text,
  remediation text,
  severity text check (severity in ('low','medium','high')),
  notification_required text not null default 'unknown' check (notification_required in ('yes','no','unknown')),
  not_required_reason text,
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(),
  check (aware_at <= created_at + interval '1 minute'),
  check (notification_required <> 'no' or not_required_reason is not null)
);

create table if not exists breach_notifications (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  breach_id uuid not null references breaches,
  audience text not null check (audience in ('regulator','data_subjects')),
  sent_at timestamptz,
  sent_method text,
  sent_to text,
  recorded_by uuid references users,
  unique (breach_id, audience)
);

create table if not exists dsars (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  source text not null check (source in ('firm','portal')),
  logged_by uuid not null references users,
  request_type text not null check (request_type in ('access','rectification','erasure','objection','portability')),
  received_on date not null,
  period_days int not null,
  deadline_on date not null,
  requester_name text not null,
  requester_contact text,
  details text,
  id_status text not null default 'not_verified' check (id_status in ('not_verified','verified','failed')),
  status text not null default 'open' check (status in ('open','closed')),
  response_sent_at timestamptz,
  response_sent_method text,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists dsar_ropa (
  dsar_id uuid not null references dsars on delete cascade,
  ropa_entry_id uuid not null references ropa_entries,
  primary key (dsar_id, ropa_entry_id)
);

create table if not exists content_versions (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  parent_type text not null check (parent_type in ('dpia','document','breach_notification','dsar')),
  parent_id uuid not null,
  version_no int not null check (version_no >= 1),
  status text not null default 'draft' check (status in ('draft','in_review','approved','awaiting_client_signoff','client_signed_off')),
  body text not null default '',
  ai_generated boolean not null default false,
  ai_proposal text, -- pending AI draft awaiting Accept / Discard (C02)
  submitted_by uuid references users,
  submitted_at timestamptz,
  approved_by uuid references users,
  approved_at timestamptz,
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  unique (parent_type, parent_id, version_no),
  check (status in ('draft','in_review') or approved_by is not null)
);

-- FR5.3 / FR14.4: once a version leaves draft its body is frozen; edits create a new version.
create or replace function freeze_content() returns trigger language plpgsql as $$
begin
  if old.status <> 'draft' and new.body is distinct from old.body then
    raise exception 'content version % is locked', old.id;
  end if;
  return new;
end $$;
drop trigger if exists content_versions_freeze on content_versions;
create trigger content_versions_freeze before update on content_versions for each row execute function freeze_content();

create table if not exists signoff_requests (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  version_id uuid not null references content_versions,
  status text not null default 'pending' check (status in ('pending','signed','cancelled')),
  requested_by uuid not null references users,
  created_at timestamptz not null default now()
);

create table if not exists otp_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users,
  request_id uuid not null references signoff_requests,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0 check (attempts <= 5),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists signatures (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  request_id uuid not null references signoff_requests,
  version_id uuid not null references content_versions,
  contact_id uuid not null references client_contacts,
  user_id uuid not null references users,
  typed_name text not null,
  content_sha256 text not null,
  otp_channel text not null check (otp_channel in ('email','sms')),
  signed_at timestamptz not null default now(),
  ip text,
  user_agent text
);

-- Evidence & CAR readiness
create table if not exists car_template_items (
  id uuid primary key default gen_random_uuid(),
  category_key text not null check (category_key in ('governance','technology','accountability_risk','cross_border_transfer','data_processors')),
  text text not null,
  position int not null,
  auto_link_rule text check (auto_link_rule in ('approved_policies','dpias','ropa_lawful_basis','ropa_transfers','ropa_recipients','ropa_current')),
  status text not null default 'draft' check (status in ('draft','published','retired')),
  retire_pending boolean not null default false
);

-- Schedule 2 template (lib/car-template.ts): a sixth part, question priority and Part 4 sub-sections.
alter table car_template_items drop constraint if exists car_template_items_category_key_check;
alter table car_template_items add constraint car_template_items_category_key_check
  check (category_key in ('governance','principles','technology','accountability_risk','cross_border_transfer','data_processors'));
alter table car_template_items add column if not exists priority text check (priority in ('high','medium','low'));
alter table car_template_items add column if not exists section text;

create table if not exists client_car_items (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  template_item_id uuid not null references car_template_items,
  category_key text not null,
  item_text text not null,
  position int not null,
  auto_link_rule text,
  status text not null default 'missing' check (status in ('complete','in_progress','missing','not_applicable')),
  na_reason text,
  is_new boolean not null default false,
  link_state text check (link_state in ('confirmed','dismissed')),
  updated_by uuid references users,
  check (status <> 'not_applicable' or na_reason is not null)
);

-- CAR readiness extras: the audit year being prepared (per client) and the consultant's recommendation per item.
alter table clients add column if not exists car_audit_year int check (car_audit_year between 2019 and 2100);
alter table client_car_items add column if not exists recommendation text;
-- Copied from the template item, plus the consultant's answer ("Yes / No / Facts") and evidence noted for the item.
alter table client_car_items add column if not exists priority text check (priority in ('high','medium','low'));
alter table client_car_items add column if not exists section text;
alter table client_car_items add column if not exists answer text;
alter table client_car_items add column if not exists evidence_notes text;

-- One CAR checklist per client per audit year (expand + backfill; idempotent, runs on every start).
-- clients.car_audit_year is the ACTIVE year: dashboard, portal, gaps and evidence read that year's checklist.
-- Rollback while each client still has a single year: restore unique (client_id, template_item_id) and ignore audit_year.
update clients set car_audit_year = extract(year from now())::int - 1 where car_audit_year is null;
alter table client_car_items add column if not exists audit_year int;
update client_car_items i set audit_year = c.car_audit_year from clients c where c.id = i.client_id and i.audit_year is null;
alter table client_car_items alter column audit_year set not null;
alter table client_car_items drop constraint if exists client_car_items_client_id_template_item_id_key;
create unique index if not exists client_car_items_year on client_car_items (client_id, audit_year, template_item_id);

create table if not exists evidence_requests (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  title text not null,
  description text,
  due_on date,
  car_item_id uuid references client_car_items,
  status text not null default 'open' check (status in ('open','submitted','accepted','rejected')),
  created_by uuid not null references users,
  created_at timestamptz not null default now()
);

create table if not exists files (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  evidence_request_id uuid references evidence_requests,
  original_name text not null,
  mime text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  sha256 text not null,
  storage_path text not null unique,
  scan_status text not null check (scan_status in ('clean','unscanned')),
  uploaded_by uuid not null references users,
  created_at timestamptz not null default now()
);

create table if not exists evidence_decisions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references evidence_requests,
  decision text not null check (decision in ('accepted','rejected')),
  comment text,
  decided_by uuid not null references users,
  created_at timestamptz not null default now(),
  check (decision <> 'rejected' or comment is not null)
);

-- Work
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  title text not null,
  assignee_membership_id uuid references memberships,
  due_on date,
  status text not null default 'open' check (status in ('open','done')),
  created_by uuid not null references users,
  created_at timestamptz not null default now()
);

create table if not exists gap_findings (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  rule_key text not null,
  severity text not null check (severity in ('high','medium','low')),
  fingerprint text not null,
  message text not null,
  next_action text not null,
  link text not null,
  state text not null default 'open' check (state in ('open','resolved','not_applicable')),
  na_reason text,
  resolved_by uuid references users,
  unique (client_id, fingerprint)
);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  recipient_user_id uuid not null references users,
  kind text not null check (kind in ('breach_reported','dsar_logged','evidence_submitted','signed_off','questionnaire_completed','car_due')),
  message text not null,
  link text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);


-- One row per CAR reminder stage sent (lib/reminders.ts). Keyed on the due date, so a new date starts a fresh cycle.
create table if not exists car_reminders (
  client_id uuid not null references clients on delete cascade,
  due_on date not null,
  days_before int not null,
  sent_at timestamptz not null default now(),
  primary key (client_id, due_on, days_before)
);

create table if not exists outbound_messages (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('email','sms')),
  recipient text not null,
  template_key text not null,
  status text not null default 'queued' check (status in ('queued','sent','failed')),
  created_at timestamptz not null default now()
);

create table if not exists audit_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  firm_id uuid,
  client_id uuid,
  actor_user_id uuid,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'
);

-- FR14.5: the activity log is append-only.
create or replace function audit_append_only() returns trigger language plpgsql as $$
begin raise exception 'audit_events is append-only'; end $$;
drop trigger if exists audit_events_no_change on audit_events;
create trigger audit_events_no_change before update or delete on audit_events for each row execute function audit_append_only();

create table if not exists ai_generations (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  client_id uuid,
  requested_by uuid not null,
  kind text not null check (kind in ('draft','qa_answer')),
  model text not null,
  status text not null check (status in ('done','failed','not_covered')),
  created_at timestamptz not null default now()
);

-- Platform content (Secretary). Firms read published rows only.
create table if not exists reg_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  doc_type text not null check (doc_type in ('act','regulation','directive','guidance','other')),
  version_label text not null,
  status text not null default 'draft' check (status in ('draft','published','retired')),
  retire_pending boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists reg_sections (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references reg_documents on delete cascade,
  section_ref text not null,
  heading text,
  body text not null,
  position int not null,
  tsv tsvector generated always as (to_tsvector('english', coalesce(section_ref,'') || ' ' || coalesce(heading,'') || ' ' || body)) stored
);
create index if not exists reg_sections_tsv on reg_sections using gin (tsv);

create table if not exists mi_criteria (
  id uuid primary key default gen_random_uuid(),
  description text not null,
  question_key text not null,
  op text not null check (op in ('gte','yes','includes')),
  value text,
  source_ref text not null,
  position int not null,
  status text not null default 'draft' check (status in ('draft','published','retired')),
  retire_pending boolean not null default false
);

create table if not exists platform_settings (
  key text primary key,
  published_value text not null,
  draft_value text
);

create table if not exists publish_events (
  id uuid primary key default gen_random_uuid(),
  summary text not null,
  published_by uuid not null references users,
  published_at timestamptz not null default now()
);

create table if not exists import_jobs (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid references clients,
  import_type text not null check (import_type in ('clients_contacts','ropa_entries')),
  rows jsonb not null,
  status text not null default 'ready' check (status in ('ready','completed','cancelled')),
  created_by uuid not null references users,
  created_at timestamptz not null default now()
);

create index if not exists cv_parent on content_versions (parent_type, parent_id, version_no desc);
create index if not exists cv_review on content_versions (firm_id, status);
create index if not exists audit_firm on audit_events (firm_id, occurred_at desc);

-- Public site: "Request pilot access" submissions, read by DPO Copilot staff in the Secretary console.
create table if not exists pilot_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  firm text not null,
  client_count text,
  phone text,
  message text,
  created_at timestamptz not null default now()
);

-- Public blog, written in the Secretary console (lib/blog.ts). Cover image kept in the row: small, public, no client data.
create table if not exists blog_posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  summary text not null default '',
  body text not null default '',
  cover bytea,
  cover_mime text,
  status text not null default 'draft' check (status in ('draft','published')),
  published_at timestamptz,
  created_by uuid not null references users,
  updated_at timestamptz not null default now()
);

-- CAR readiness: other high-risk findings and observations outside the Schedule 2 questions, per client and audit year.
create table if not exists car_findings (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  audit_year int not null,
  observation text not null,
  risk text not null default 'high' check (risk in ('high','medium','low')),
  recommendation text,
  status text not null default 'open' check (status in ('open','resolved')),
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists car_findings_client_year on car_findings (client_id, audit_year);

-- CAR audit report details per client and audit year: the consultant's narrative and sign-off inputs.
create table if not exists car_reports (
  client_id uuid not null references clients,
  audit_year int not null,
  background text,
  conclusion_notes text,
  verified_on date,
  maturity_override int check (maturity_override between 1 and 5),
  updated_by uuid references users,
  updated_at timestamptz not null default now(),
  primary key (client_id, audit_year)
);

-- Remediation tracker (lib/remediation.ts): one action per open CAR item or open finding, per client and audit year.
-- Built from the audit; owner, target date, status, evidence and date closed are then maintained here. "Overdue" is derived.
create table if not exists remediation_actions (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  audit_year int not null,
  source text not null check (source in ('item','finding')),
  source_key text not null,
  audit_part text not null,
  control_area text not null,
  non_conformity text not null,
  recommendation text not null,
  priority text not null check (priority in ('high','medium','low')),
  owner text,
  target_date date,
  status text not null default 'not_started' check (status in ('not_started','in_progress','completed')),
  evidence text,
  date_closed date,
  position int not null,
  updated_by uuid references users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, audit_year, source, source_key)
);

-- Legitimate interest assessments (LIA) and cross-border transfer risk assessments (TIA), linked to a RoPA activity.
create table if not exists assessments (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  kind text not null check (kind in ('lia','tia')),
  title text not null,
  assessment_year int not null,
  ropa_entry_id uuid references ropa_entries,
  answers jsonb not null default '{}',
  likelihood int check (likelihood between 1 and 5),
  impact int check (impact between 1 and 5),
  outcome text,
  status text not null default 'draft' check (status in ('draft','approved')),
  created_by uuid not null references users,
  approved_by uuid references users,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Files attached to an assessment (e.g. transfer evidence: contract clauses, certifications, adequacy decisions).
alter table files add column if not exists assessment_id uuid references assessments;

-- Client invoices: line items are chosen from the DPCO service scope (lib/invoice.ts) with amounts in naira.
create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  number text not null,
  issued_on date not null,
  due_on date,
  lines jsonb not null,
  vat_rate numeric not null default 0,
  notes text,
  status text not null default 'unpaid' check (status in ('unpaid','paid','cancelled')),
  paid_on date,
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  unique (firm_id, number)
);

-- Firm logo for invoices (data URL, small PNG/JPEG) and invoice email tracking.
alter table firms add column if not exists logo text;
alter table firms add column if not exists logo_w int;
alter table firms add column if not exists logo_h int;
alter table invoices add column if not exists sent_at timestamptz;

-- Receipt issued automatically when an invoice is marked paid (kept if the invoice is reopened and paid again).
alter table invoices add column if not exists receipt_no text;

-- Capacity building plan: scheduled training sessions per client, with evidence files (schedules, attendance, photos, videos).
create table if not exists trainings (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  kind text not null check (kind in ('management','dpo_certification','cpd','champion','general_staff','role_based')),
  title text,
  starts_on date not null,
  ends_on date,
  start_time text,
  mode text,
  venue text,
  facilitator text,
  audience text,
  planned_participants int check (planned_participants >= 0),
  actual_participants int check (actual_participants >= 0),
  status text not null default 'scheduled' check (status in ('scheduled','completed','cancelled')),
  completed_on date,
  notes text,
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table files add column if not exists training_id uuid references trainings;
alter table files add column if not exists evidence_kind text;
-- Videos may be up to 100 MB (other files stay at 25 MB, enforced in lib/files.ts).
alter table files drop constraint if exists files_size_bytes_check;
alter table files add constraint files_size_bytes_check check (size_bytes > 0 and size_bytes <= 104857600);

-- Tasks have a start date as well as a due date, and record when they were done (project plan).
alter table tasks add column if not exists start_on date;
alter table tasks add column if not exists done_on date;

-- Proposals to prospective clients (not yet clients): scope, fees, terms, and the prospect's colours and logo.
create table if not exists proposals (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  number text not null,
  client_name text not null,
  address text not null,
  email text not null,
  contact_name text,
  contact_title text,
  sector text,
  primary_color text not null default '#0D1F4A' check (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  secondary_color text not null default '#2A7DE1' check (secondary_color ~ '^#[0-9A-Fa-f]{6}$'),
  logo text,
  logo_w int,
  logo_h int,
  lines jsonb not null,
  vat_rate numeric not null default 0,
  payment_terms text,
  validity_days int not null default 30 check (validity_days between 1 and 365),
  start_on date,
  duration_weeks int check (duration_weeks between 1 and 104),
  notes text,
  status text not null default 'draft' check (status in ('draft','sent','accepted','declined')),
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, number)
);

-- Proposal in the programme format (blog/UNIBEN-Data-Protection-Compliance-Proposal.pdf): organisation profile and costed model.
alter table proposals add column if not exists departments text;
alter table proposals add column if not exists staff_count int;
alter table proposals add column if not exists subjects_count int;
alter table proposals add column if not exists tier text;
alter table proposals add column if not exists accountable_title text;
alter table proposals add column if not exists duration_months int;
alter table proposals add column if not exists fin jsonb not null default '{}';
-- The client's company profile (its text only, for drafting) and website, and the "About the client" overview drafted from them.
alter table proposals add column if not exists client_website text;
alter table proposals add column if not exists website_text text;
alter table proposals add column if not exists profile_name text;
alter table proposals add column if not exists profile_text text;
alter table proposals add column if not exists client_overview text;

-- Firm RC (CAC registration) number, printed on letterheads.
alter table firms add column if not exists rc_number text;

-- Subscription plan per firm (pricing page): Solo DPO has one seat and no spreadsheet import; DPCO Firm has everything.
alter table firms add column if not exists plan text not null default 'firm';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'firms_plan_check') then
    alter table firms add constraint firms_plan_check check (plan in ('solo','firm'));
  end if;
end $$;

-- Data processor / third-party risk assessments (TPRA) join LIAs and transfer assessments.
alter table assessments drop constraint if exists assessments_kind_check;
alter table assessments add constraint assessments_kind_check check (kind in ('lia','tia','tpra'));

-- Login and MFA throttle, kept in the database so it survives restarts and is shared by every app instance.
create table if not exists login_attempts (
  key text primary key,
  n int not null default 0,
  since timestamptz not null default now()
);

-- Professional fee payable to the assignee for a task (visible to the assignee, Firm Admins and Lead Consultants).
alter table tasks add column if not exists fee numeric check (fee >= 0);

-- Auditor's observation per control of a department's CAR audit work plan (Section B), per audit year.
create table if not exists workplan_observations (
  client_id uuid not null references clients,
  audit_year int not null,
  dept text not null,
  ref text not null,
  observation text not null,
  updated_by uuid not null references users,
  updated_at timestamptz not null default now(),
  primary key (client_id, audit_year, dept, ref)
);

-- Tasks: project name and sub-activity (title is the Activity).
alter table tasks add column if not exists project_name text;
alter table tasks add column if not exists sub_activity text;

-- Data Protection Audit Readiness Letter, drafted automatically when an invoice is marked paid (one per invoice); editable.
create table if not exists readiness_letters (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  invoice_id uuid unique references invoices,
  our_ref text not null,
  your_ref text,
  letter_date date not null default current_date,
  audit_year int not null,
  commencement_on date,
  addressee text not null,
  salutation text not null,
  copy_to text,
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Compliance Audit Notification Letter per client and audit year, with the engagement invoice attached; visible in the portal once sent.
create table if not exists audit_notices (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  audit_year int not null,
  invoice_id uuid references invoices,
  our_ref text not null,
  letter_date date not null default current_date,
  sent_at timestamptz,
  created_by uuid not null references users,
  created_at timestamptz not null default now(),
  unique (client_id, audit_year)
);

-- DSAR identity verification and the executing department, recorded by the client in the portal.
alter table dsars add column if not exists id_method text;
alter table dsars add column if not exists id_notes text;
alter table dsars add column if not exists id_checked_by uuid references users;
alter table dsars add column if not exists id_checked_at timestamptz;
alter table dsars add column if not exists department text;

-- Outbound email body and attached files (data subject request emails carry their text and evidence).
alter table outbound_messages add column if not exists body text;
alter table outbound_messages add column if not exists attachments jsonb;
-- DSAR: executing department's email, when it was notified, and the response evidence files.
alter table dsars add column if not exists department_email text;
alter table dsars add column if not exists department_notified_at timestamptz;
alter table dsars add column if not exists requester_email text;
alter table files add column if not exists dsar_id uuid references dsars;

-- DSAR response period: 72 hours (3 days from the date received), applied once to existing installs; the Secretary can still change it.
do $$ begin
  if not exists (select 1 from platform_settings where key = 'migr_dsar_72h') then
    update platform_settings set published_value = '3', draft_value = null where key = 'dsar_response_days';
    insert into platform_settings (key, published_value) values ('migr_dsar_72h', 'done');
  end if;
end $$;

-- Client's Data Privacy Incident Register (blog/Data_Privacy_Incident_Register.xlsx): one row per incident, fields in data.
create table if not exists incidents (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients,
  number text not null,
  data jsonb not null,
  created_by uuid not null references users,
  updated_by uuid not null references users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, number)
);

-- DSAR response period back to 30 days (reverses migr_dsar_72h), applied once; the Secretary can still change it.
do $$ begin
  if not exists (select 1 from platform_settings where key = 'migr_dsar_30d') then
    update platform_settings set published_value = '30', draft_value = null where key = 'dsar_response_days';
    insert into platform_settings (key, published_value) values ('migr_dsar_30d', 'done');
  end if;
end $$;

-- Per-client country (law, regulator, currency, VAT, breach rule). Existing clients keep the install's default (NG).
alter table clients add column if not exists country text not null default 'NG';
-- Invoice currency fixed at creation (ISO code); null = install currency (invoices before per-client country).
alter table invoices add column if not exists currency text;

-- Checkout per client (Paystack): the fee is fixed on the client when it is added; its portal invitations wait until paid.
-- checkout_amount null = no checkout needed (clients added before checkout existed, or no fee set for its size).
alter table clients add column if not exists checkout_amount numeric(14,2);
create table if not exists client_payments (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients on delete cascade,
  reference text not null unique,
  amount numeric(14,2) not null,
  currency text not null default 'NGN',
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  paid_at timestamptz,
  created_by uuid references users,
  created_at timestamptz not null default now()
);
insert into platform_settings (key, published_value) values ('client_fee_small','0'), ('client_fee_medium','0'), ('client_fee_large','0') on conflict do nothing;
-- Sizing for the onboarding fee: the band (clients.size) is worked out from these (lib/client-size.ts).
alter table clients add column if not exists data_subjects_count int check (data_subjects_count >= 0);
alter table clients add column if not exists departments_count int check (departments_count >= 0);

-- Public website visit counts (no cookies, no IPs, nothing personal): page views per day, page and traffic source.
-- landings = page loads from outside the site (a new visit), views = every page shown.
create table if not exists page_views (
  day date not null,
  path text not null,
  source text not null,
  views int not null default 0,
  landings int not null default 0,
  primary key (day, path, source)
);

-- Renewal notices generated by the system every 1 November (lib/renewal-notices.ts) have no creating user.
alter table audit_notices alter column created_by drop not null;

-- A Solo DPO works under one DPCO firm registered on the platform, chosen at first sign-in; only the Secretary can change it.
alter table firms add column if not exists dpco_firm_id uuid references firms;

-- Solo DPO approval by their chosen DPCO, and the DPCO's review of a Solo DPO's proposals before they reach the client.
alter table firms add column if not exists dpco_status text check (dpco_status in ('pending','approved','declined'));
alter table proposals add column if not exists review_status text check (review_status in ('submitted','approved','returned'));
alter table proposals add column if not exists review_note text;
alter table proposals add column if not exists reviewed_by uuid references users;
alter table proposals add column if not exists reviewed_at timestamptz;

-- Solo DPO professional details from sign-up, shown to the DPCO they ask to work under.
create table if not exists solo_profiles (
  firm_id uuid primary key references firms on delete cascade,
  phone text not null,
  state text not null,
  years_experience int not null check (years_experience between 0 and 60),
  certification text not null,
  ndpc_number text,
  linkedin text,
  cert_file bytea not null, cert_mime text not null, cert_name text not null,
  cv_file bytea, cv_mime text, cv_name text,
  created_at timestamptz not null default now()
);

-- Wallets: what DPCO staff and Solo DPOs have earned (task fees, their % of paid client invoices) and withdrawn.
-- The DPCO pays withdrawals from its own bank and marks them paid; no money passes through DPO Copilot.
alter table memberships add column if not exists earning_pct numeric(5,2) not null default 0 check (earning_pct between 0 and 100);
alter table firms add column if not exists solo_share_pct numeric(5,2) not null default 0 check (solo_share_pct between 0 and 100);
alter table users add column if not exists bank_name text;
alter table users add column if not exists bank_account_number text;
alter table users add column if not exists bank_account_name text;
create table if not exists wallet_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users,
  payer_firm_id uuid not null references firms,
  kind text not null check (kind in ('task_fee','invoice_share')),
  source_id uuid not null,
  amount numeric(14,2) not null check (amount > 0),
  description text not null,
  created_at timestamptz not null default now(),
  unique (kind, source_id, user_id)
);
create table if not exists withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users,
  payer_firm_id uuid not null references firms,
  amount numeric(14,2) not null check (amount > 0),
  bank_name text not null, bank_account_number text not null, bank_account_name text not null,
  status text not null default 'pending' check (status in ('pending','paid','rejected')),
  note text,
  decided_by uuid references users,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
-- The one notifications kind list. When adding a new notification kind, edit this one list; never add another drop/add pair below it.
-- (schema.sql re-runs on every start: an older, shorter list re-added later fails on existing rows and stops the app.)
alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in ('breach_reported','dsar_logged','evidence_submitted','signed_off','questionnaire_completed','car_due','renewal_notices','solo_request','solo_decision','proposal_review','proposal_decision','withdrawal_request','withdrawal_decision','subscription','ropa_updated','dpco_request'));

-- The firm identity printed on documents. A Solo DPO approved by a DPCO prints the DPCO's branding (name, logo, address,
-- website, NDPC licence, RC number) with their own signatory and contact details (set on My details); everyone else, as is.
-- Recreated on every start (a view holds no data), so its columns can change freely.
drop view if exists doc_firms;
create view doc_firms as
select f.id, f.created_by, f.created_at, f.plan, f.dpco_firm_id, f.dpco_status, f.solo_share_pct,
  case when s then d.name else f.name end as name,
  case when s then d.address else f.address end as address,
  case when s then d.website else f.website end as website,
  case when s then d.ndpc_licence_no else f.ndpc_licence_no end as ndpc_licence_no,
  case when s then d.rc_number else f.rc_number end as rc_number,
  case when s then d.logo else f.logo end as logo,
  case when s then d.logo_w else f.logo_w end as logo_w,
  case when s then d.logo_h else f.logo_h end as logo_h,
  coalesce(f.email, case when s then d.email end) as email,
  coalesce(f.phone, case when s then d.phone end) as phone,
  f.signatory_name, f.signatory_credentials, f.signatory_title
from firms f left join firms d on d.id = f.dpco_firm_id
cross join lateral (select f.plan = 'solo' and f.dpco_status = 'approved' and d.id is not null as s) x;

-- DPCO annual subscription (Paystack). subscription_ends null = not paid yet: the firm can sign in but only reaches /subscription.
-- After the end date: 7 days' read-only grace, then locked until renewed. Solo DPOs follow their DPCO's subscription.
alter table firms add column if not exists subscription_ends date;
create table if not exists firm_subscription_payments (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  reference text not null unique,
  amount numeric(14,2) not null,
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  period_end date,
  paid_at timestamptz,
  created_by uuid references users,
  created_at timestamptz not null default now()
);
-- One row per reminder sent, so the daily job never repeats one.
create table if not exists firm_subscription_reminders (
  firm_id uuid not null references firms,
  period_end date not null,
  stage text not null,
  sent_at timestamptz not null default now(),
  primary key (firm_id, period_end, stage)
);
insert into platform_settings (key, published_value) values ('dpco_annual_fee', '500000') on conflict do nothing;
-- Once: DPCO firms that existed before subscriptions (the pilot firms) get their first year free.
do $$ begin
  if not exists (select 1 from platform_settings where key = 'migr_dpco_pilot_year') then
    update firms set subscription_ends = ((now() + interval '1 hour')::date + interval '1 year')::date where plan = 'firm' and subscription_ends is null;
    insert into platform_settings (key, published_value) values ('migr_dpco_pilot_year', 'done');
  end if;
end $$;

-- Client annual subscription: starts when the client's onboarding fee is paid and runs a year; the client's DPCO (Admin or Lead
-- Consultant) renews it through Paystack at the fee for the client's size, or the Secretary renews it by hand. After the end date the
-- client portal is read-only for 7 days, then paused until renewed. subscription_ends null = no subscription (no fee when added).
alter table clients add column if not exists subscription_ends date;
alter table client_payments add column if not exists period_end date;
create table if not exists client_subscription_reminders (
  client_id uuid not null references clients on delete cascade,
  period_end date not null,
  stage text not null,
  sent_at timestamptz not null default now(),
  primary key (client_id, period_end, stage)
);
-- Once: clients already onboarded (paid, or added before checkout existed) start with a year from now.
do $$ begin
  if not exists (select 1 from platform_settings where key = 'migr_client_sub_year') then
    update clients c set subscription_ends = ((now() + interval '1 hour')::date + interval '1 year')::date
      where c.subscription_ends is null and c.archived_at is null
        and (c.checkout_amount is null or exists (select 1 from client_payments p where p.client_id = c.id and p.status = 'paid'));
    insert into platform_settings (key, published_value) values ('migr_client_sub_year', 'done');
  end if;
end $$;

-- A client a DPCO added to a Solo DPO's workspace (Solo DPOs page). If the Solo DPO leaves that DPCO, the client goes back to it.
alter table clients add column if not exists added_by_dpco uuid references firms;
update clients c set added_by_dpco = (e.details->>'added_by_dpco')::uuid from audit_events e
  where c.added_by_dpco is null and e.entity_type = 'client' and e.action = 'create' and e.entity_id = c.id::text and e.details ? 'added_by_dpco';

-- Instalment payments on an invoice: each confirmed payment (a % of the invoice total) gets its own receipt.
-- The invoice becomes 'paid' when the payments reach 100%. Paid invoices from before this table get one 100% payment.
create table if not exists invoice_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices on delete cascade,
  firm_id uuid not null references firms,
  percent numeric not null check (percent > 0 and percent <= 100),
  amount numeric not null,
  receipt_no text not null,
  paid_on date not null,
  created_by uuid references users,
  created_at timestamptz not null default now()
);
create index if not exists invoice_payments_invoice on invoice_payments (invoice_id);
insert into invoice_payments (invoice_id, firm_id, percent, amount, receipt_no, paid_on, created_by)
  select i.id, i.firm_id, 100, 0, i.receipt_no, coalesce(i.paid_on, i.issued_on), i.created_by from invoices i
  where i.status = 'paid' and i.receipt_no is not null and not exists (select 1 from invoice_payments p where p.invoice_id = i.id);

-- DPIA: the system it assesses, and its supporting documents (architecture and data flow diagrams, policies, …).
alter table dpias add column if not exists system_name text;
alter table files add column if not exists dpia_id uuid references dpias on delete set null;
alter table files add column if not exists text_content text; -- readable text of a DPIA document, for analysis

-- Third-party risk (TPRA): Impact × Likelihood model with knock-outs (lib/tpra-model.ts). Firms can version their own
-- model; each assessment keeps a copy of the version it was scored under. Evidence items are sized to the impact tier,
-- remediation tasks track conditions, the client signs off in the portal (typed name + email code), and reviews recur.
create table if not exists tpra_models (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  version int not null,
  model jsonb not null,
  note text,
  created_by uuid references users,
  created_at timestamptz not null default now(),
  unique (firm_id, version)
);
alter table assessments add column if not exists model jsonb;
alter table assessments add column if not exists rating text;
alter table assessments add column if not exists residual int;
alter table assessments add column if not exists next_review date;
alter table assessments add column if not exists history jsonb not null default '[]';
alter table assessments add column if not exists ropa_ids uuid[] not null default '{}';
alter table assessments add column if not exists evidence_requested_at timestamptz;
alter table assessments add column if not exists client_signed_at timestamptz;
alter table assessments add column if not exists client_signed_name text;
alter table assessments add column if not exists client_signed_by uuid references users;
alter table assessments add column if not exists client_signed_sha text;
alter table files add column if not exists evidence_item int; -- TPRA: index into the evidence checklist
alter table files add column if not exists remediation_action_id uuid references remediation_actions; -- documents uploaded with a remediation action's Evidence / comments
create table if not exists tpra_evidence (
  assessment_id uuid not null references assessments on delete cascade,
  item int not null,
  status text not null default 'outstanding' check (status in ('outstanding','received','not_applicable')),
  expires_on date,
  verdict text check (verdict in ('accepted','insufficient')),
  primary key (assessment_id, item)
);
create table if not exists tpra_tasks (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references assessments on delete cascade,
  gap text not null,
  action text,
  owner text,
  deadline date,
  status text not null default 'open' check (status in ('open','in_progress','done')),
  created_at timestamptz not null default now()
);
alter table otp_challenges alter column request_id drop not null;
alter table otp_challenges add column if not exists assessment_id uuid references assessments on delete cascade;

-- Transfer risk (cross-border transfer risk assessment, lib/tia-model.ts) reuses the TPRA evidence and task tables:
-- tpra_evidence items index lib/tia-model DOCS, and tpra_tasks rows are the mitigation plan, with a priority.
alter table tpra_tasks add column if not exists priority text;

-- CAR readiness Part 4: "Were new technologies or processing introduced in the last year?" comes before the DPIA question.
-- Swaps the two positions in the template and in every client checklist (each year). Idempotent: it only swaps while the
-- DPIA question is still first. Rollback: run the same swap with the comparison reversed.
with p as (
  select d.id as did, d.position as dp, n.id as nid, n.position as np from car_template_items d join car_template_items n on n.category_key = d.category_key
  where d.text = 'Has a Data Privacy Impact Assessment (DPIA) been conducted?' and n.text = 'Were new technologies or processing introduced in the last year?'
    and d.status <> 'retired' and n.status <> 'retired' and d.position < n.position)
update car_template_items t set position = case when t.id = p.did then p.np else p.dp end from p where t.id = p.did or t.id = p.nid;
with p as (
  select d.id as did, d.position as dp, n.id as nid, n.position as np from client_car_items d
    join client_car_items n on n.client_id = d.client_id and n.audit_year = d.audit_year and n.category_key = d.category_key
  where d.item_text = 'Has a Data Privacy Impact Assessment (DPIA) been conducted?' and n.item_text = 'Were new technologies or processing introduced in the last year?'
    and d.position < n.position)
update client_car_items t set position = case when t.id = p.did then p.np else p.dp end from p where t.id = p.did or t.id = p.nid;

-- CAR Performance Trend (lib/car-perf-model.ts): yearly snapshots of twelve KPIs, scored per CAR category and overall.
-- KPI definitions are platform constants in code. Draft snapshots refresh their auto values from the modules; a locked
-- snapshot keeps its values, scores and the weights used, so history never shifts when settings change.
create table if not exists car_perf_settings (
  client_id uuid primary key references clients on delete cascade,
  firm_id uuid not null references firms,
  weights jsonb not null,
  tolerances jsonb not null,
  updated_by uuid references users,
  updated_at timestamptz not null default now()
);
create table if not exists car_perf_snapshots (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  client_id uuid not null references clients on delete cascade,
  car_year int not null check (car_year between 2019 and 2100),
  filing_date date,
  filing_status text not null default 'not_filed' check (filing_status in ('on_time','late','not_filed')),
  score_gov numeric(5,1), score_sec numeric(5,1), score_acc numeric(5,1), score_cbt numeric(5,1), score_dpr numeric(5,1),
  overall_score numeric(5,1),
  rating_band text check (rating_band in ('Green','Amber','Red')),
  weights_used jsonb,
  tolerances_used jsonb,
  status text not null default 'draft' check (status in ('draft','locked')),
  locked_by uuid references users,
  locked_at timestamptz,
  summary text,
  summary_status text not null default 'none' check (summary_status in ('none','draft','approved')),
  summary_approved_by uuid references users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, car_year)
);
create index if not exists car_perf_snapshots_firm on car_perf_snapshots (firm_id);
create table if not exists car_perf_values (
  snapshot_id uuid not null references car_perf_snapshots on delete cascade,
  firm_id uuid not null references firms,
  kpi_code text not null,
  numerator numeric,
  denominator numeric,
  raw_value text,
  score numeric(5,1),
  source text not null default 'auto' check (source in ('auto','manual','import')),
  override_reason text,
  updated_by uuid references users,
  updated_at timestamptz not null default now(),
  primary key (snapshot_id, kpi_code),
  check (source <> 'manual' or coalesce(trim(override_reason), '') <> '')
);
create table if not exists car_perf_targets (
  firm_id uuid not null references firms,
  client_id uuid not null references clients on delete cascade,
  car_year int not null,
  scope text not null check (scope in ('kpi','category','overall')),
  ref_code text not null,
  target_value numeric(5,1) not null check (target_value between 0 and 100),
  primary key (client_id, car_year, scope, ref_code)
);

-- DPCO firm plans (lib/firm-tiers.ts): Starter (3 seats), Growth (10 seats), Firm (unlimited), each with its own yearly fee.
-- Seats are active members plus pending team invitations. Existing DPCO firms start on the smallest plan that seats their current
-- active team, so nobody loses access. Solo DPO practices have no tier (one seat, set by plan = 'solo').
alter table firms add column if not exists tier text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'firms_tier_check') then
    alter table firms add constraint firms_tier_check check (tier is null or tier in ('starter','growth','firm'));
  end if;
end $$;
update firms f set tier = case when n.k <= 3 then 'starter' when n.k <= 10 then 'growth' else 'firm' end
from (select f2.id, (select count(*) from memberships m where m.firm_id = f2.id and m.status = 'active') as k from firms f2) n
where n.id = f.id and f.plan = 'firm' and f.tier is null;
insert into platform_settings (key, published_value) values ('dpco_fee_starter', '500000'), ('dpco_fee_growth', '1500000'), ('dpco_fee_firm', '3000000') on conflict do nothing;
-- Each subscription payment records the plan it buys: a year ('year') or a move up a plan part-way through the year ('upgrade').
alter table firm_subscription_payments add column if not exists tier text;
alter table firm_subscription_payments add column if not exists kind text not null default 'year';

-- Messages from the public Contact page (app/(site)/contact). A copy is emailed to info@dpocopilot.ng; the Secretary sees them on the console home.
create table if not exists contact_messages (
  id uuid primary key default gen_random_uuid(),
  topic text not null,
  name text not null,
  email text not null,
  organisation text,
  phone text,
  message text not null,
  created_at timestamptz not null default now()
);

-- Two-step sign-in by email: a Firm Admin without an authenticator app gets a 6-digit code by email after their password.
create table if not exists login_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists login_codes_user on login_codes (user_id, created_at desc);
-- "Trust this device for 30 days": the browser holds a random token; only its hash is stored.
create table if not exists trusted_devices (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
-- A DPCO firm sign-up waiting for its email to be confirmed with a 6-digit code. The user and firm are created only once
-- the code is entered; the browser holds a random token (only its hash is stored). Rows expire after a day.
create table if not exists pending_signups (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  email text not null,
  name text not null,
  firm text not null,
  team_size int not null,
  password_hash text not null,
  code_hash text not null,
  code_expires_at timestamptz not null,
  attempts int not null default 0,
  sends int not null default 1,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
-- Solo DPO sign-ups wait for the email code too, with their professional details and uploaded certificate and CV.
alter table pending_signups add column if not exists plan text not null default 'firm' check (plan in ('firm','solo'));
alter table pending_signups alter column team_size drop not null;
alter table pending_signups add column if not exists solo jsonb; -- phone, state, years_experience, certification, linkedin
alter table pending_signups add column if not exists cert_file bytea;
alter table pending_signups add column if not exists cert_mime text;
alter table pending_signups add column if not exists cert_name text;
alter table pending_signups add column if not exists cv_file bytea;
alter table pending_signups add column if not exists cv_mime text;
alter table pending_signups add column if not exists cv_name text;

-- DPCO sign-up is checked against NDPC's public list of licensed DPCOs (services.ndpc.gov.ng/repo/?flp=dpco).
-- active = listed with an Active licence; expired = listed, licence Expired (allowed, flagged to the Secretary);
-- unverified = NDPC couldn't be reached at sign-up; not_listed = a later check didn't find it. Null: firms from before the check.
alter table pending_signups add column if not exists ndpc_status text;
alter table pending_signups add column if not exists ndpc_name text;
alter table firms add column if not exists ndpc_dpco_status text;
alter table firms add column if not exists ndpc_dpco_name text;
alter table firms add column if not exists ndpc_checked_at timestamptz;

-- Proposal templates: the standard Private company and Government (MDA) formats, or a firm's own uploaded proposal
-- (its text only), which AI rewrites for each new client into custom_text (editable before download).
create table if not exists proposal_templates (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  name text not null,
  file_name text not null,
  body text not null,
  created_by uuid references users,
  created_at timestamptz not null default now()
);
alter table proposals add column if not exists template text not null default 'private';
do $$ begin
  alter table proposals add constraint proposals_template_check check (template in ('private','government','custom'));
exception when duplicate_object then null; end $$;
alter table proposals add column if not exists template_id uuid references proposal_templates on delete set null;
alter table proposals add column if not exists custom_text text;

-- Website privacy check (cookie Accept/Reject, consent screens, privacy notice) of a client's website and of a DPCO's own;
-- only the latest result is kept, as JSON (lib/site-privacy.ts WebsiteCheck). Null while a check is running or with no website.
alter table clients add column if not exists website text;
alter table clients add column if not exists website_check jsonb;
alter table firms add column if not exists website_check jsonb;

-- Team members get a system-made password by email when they accept their invitation; set until they change it.
alter table users add column if not exists password_emailed_at timestamptz;
-- Forgot password: a one-time link emailed to the user (1 hour). Only the token's hash is stored; a new request,
-- or using a link, cancels every other open link for that user.
create table if not exists password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists password_resets_user on password_resets (user_id, created_at desc);
-- Extra Large clients (16+ departments) are priced by quote: set when the DPCO adds one while checkout is on. The
-- Secretary then sets checkout_amount (the quote); the client is unpaid, with invitations held, until it's paid.
alter table clients add column if not exists quote_requested_at timestamptz;

-- Guided tour: set when a user finishes or skips it, so it starts by itself only once (Help -> Take the tour replays it).
alter table users add column if not exists tour_seen_at timestamptz;

-- The Secretary can archive a firm (its team and its clients' contacts can't sign in; nothing is deleted; it can be restored)
-- and then delete it (sign-in accounts removed and email addresses freed; records kept for the audit trail, hidden from everyone).
alter table firms add column if not exists archived_at timestamptz;
alter table firms add column if not exists deleted_at timestamptz;

-- Companies on their own: a company signs up for the client portal, pays its own client fee and adds its DPCO later.
-- Until then its client sits in a firm of its own (plan 'company', no team); when a DPCO accepts, the client and its records move to the DPCO.
alter table firms drop constraint if exists firms_plan_check;
alter table firms add constraint firms_plan_check check (plan in ('solo','firm','company'));
alter table pending_signups drop constraint if exists pending_signups_plan_check;
alter table pending_signups add constraint pending_signups_plan_check check (plan in ('firm','solo','company'));
alter table pending_signups add column if not exists company jsonb; -- sector, departments, data_subjects, website
create table if not exists dpco_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients,
  company_firm_id uuid not null references firms,
  dpco_firm_id uuid references firms,            -- null until an invited DPCO signs up
  invite_email text,                             -- a DPCO invited by email
  invite_name text,
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  requested_by uuid not null references users,
  decided_by uuid references users,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (dpco_firm_id is not null or invite_email is not null)
);
create index if not exists dpco_requests_dpco on dpco_requests (dpco_firm_id) where status = 'pending';

-- NDPC updates: news posts and documents (PDFs) found on ndpc.gov.ng by the daily check (lib/ndpc-updates.ts).
-- The Secretary is emailed about new ones and can start a blog draft or a library entry from each.
create table if not exists ndpc_updates (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('news','document')),
  source_id bigint not null,
  title text not null,
  url text not null,
  excerpt text not null default '',
  published_at timestamptz not null,
  found_at timestamptz not null default now(),
  blog_post_id uuid references blog_posts on delete set null,
  unique (kind, source_id)
);

-- Secretary changing their sign-in email (app/account/email-change.tsx): the new address is confirmed with a 6-digit code
-- emailed to it before users.email changes. Only the code's hash is stored.
create table if not exists email_change_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  new_email text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists email_change_codes_user on email_change_codes (user_id, created_at desc);
