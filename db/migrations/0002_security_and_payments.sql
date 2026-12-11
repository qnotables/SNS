-- Additive only: new tables, new nullable columns, and indexes.
-- No existing column is altered, renamed, or dropped, and no row is deleted.

create table if not exists staff_members (
  email text primary key,
  role text not null check (role in ('owner', 'case_manager', 'finance', 'editor')),
  invited_by text,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists audit_log (
  id text primary key,
  actor_user_id text,
  actor_email text,
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb,
  ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_created_at_idx on audit_log (created_at desc);
create index if not exists audit_log_target_idx on audit_log (target_type, target_id);

create table if not exists stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

create table if not exists rate_limits (
  key text primary key,
  count integer not null,
  window_start timestamptz not null
);

-- Storage for Better Auth's built-in rate limiter (sign-in / sign-up throttling).
create table if not exists "rateLimit" (
  "id" text primary key,
  "key" text not null unique,
  "count" integer not null,
  "lastRequest" bigint not null
);

alter table inquiries add column if not exists deleted_at timestamptz;
alter table inquiries add column if not exists deleted_by text;
create index if not exists inquiries_created_at_idx on inquiries (created_at desc);

alter table donations add column if not exists stripe_invoice_id text;
alter table donations add column if not exists subscription_status text;
alter table donations add column if not exists amount_received integer;
alter table donations add column if not exists status_reason text;
alter table donations add column if not exists parent_donation_id text;
create unique index if not exists donations_stripe_invoice_id_key on donations (stripe_invoice_id);
create index if not exists donations_created_at_idx on donations (created_at desc);
create index if not exists donations_subscription_idx on donations (stripe_subscription_id);
create index if not exists donations_payment_intent_idx on donations (stripe_payment_intent_id);
