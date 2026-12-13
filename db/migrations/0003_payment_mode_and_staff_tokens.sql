-- Additive only. No existing column is altered or dropped, and no row is deleted.

-- Stripe mode classification. NULL means "unknown" and is never counted as revenue.
alter table donations add column if not exists livemode boolean;

-- Backfill from verified source: Stripe only issues Checkout Session IDs prefixed
-- `cs_test_` in test mode and `cs_live_` in live mode. Every production row created
-- before this migration was made with a test-mode key and has a `cs_test_` session.
update donations set livemode = false where livemode is null and stripe_session_id like 'cs\_test\_%';
update donations set livemode = true where livemode is null and stripe_session_id like 'cs\_live\_%';
create index if not exists donations_livemode_status_idx on donations (livemode, status);

-- Single-use, expiring tokens for staff invitations and email verification.
-- Only a SHA-256 hash of each token is stored; the raw token exists only in the email.
create table if not exists staff_tokens (
  id text primary key,
  purpose text not null check (purpose in ('invite', 'verify_email')),
  email text not null,
  role text check (role is null or role in ('owner', 'case_manager', 'finance', 'editor')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists staff_tokens_email_purpose_idx on staff_tokens (email, purpose);

-- Non-production mail sink: Preview and Development write messages here instead of
-- emailing anyone, so tests can never reach real donors, veterans, or staff.
create table if not exists mail_outbox (
  id text primary key,
  to_email text not null,
  subject text not null,
  text_body text not null,
  purpose text not null,
  created_at timestamptz not null default now()
);
