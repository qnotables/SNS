-- Baseline: documents the schema that existed before versioned migrations.
-- Every statement is IF NOT EXISTS, so applying it to the existing production
-- database is a no-op. It exists so a fresh database can be built from scratch.

create table if not exists "user" (
  "id" text primary key,
  "name" text not null,
  "email" text not null unique,
  "emailVerified" boolean not null default false,
  "image" text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists "session" (
  "id" text primary key,
  "expiresAt" timestamptz not null,
  "token" text not null unique,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  "ipAddress" text,
  "userAgent" text,
  "userId" text not null
);

create table if not exists "account" (
  "id" text primary key,
  "accountId" text not null,
  "providerId" text not null,
  "userId" text not null,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope" text,
  "password" text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists "verification" (
  "id" text primary key,
  "identifier" text not null,
  "value" text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists donations (
  id text primary key,
  stripe_session_id text unique,
  stripe_payment_intent_id text,
  stripe_customer_id text,
  stripe_subscription_id text,
  donor_name text,
  donor_email text,
  amount integer not null,
  currency text not null default 'usd',
  donation_type text not null,
  program text,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists inquiries (
  id text primary key,
  inquiry_type text not null,
  name text,
  email text,
  phone text,
  city text,
  subject text,
  need text,
  role text,
  skills text,
  availability text,
  heard_from text,
  message text not null,
  created_at timestamptz not null default now()
);

create table if not exists inquiry_replies (
  id text primary key,
  inquiry_id text not null,
  recipient_email text not null,
  subject text not null,
  message text not null,
  status text not null default 'sent',
  resend_id text,
  error_message text,
  sent_at timestamptz not null default now()
);

create table if not exists inquiry_notes (
  id text primary key,
  inquiry_id text not null,
  note text not null,
  created_at timestamptz not null default now()
);

create table if not exists outbound_emails (
  id text primary key,
  resend_id text unique,
  from_email text not null,
  to_emails text not null,
  cc_emails text,
  subject text not null,
  text_body text,
  html_body text,
  status text not null default 'sent',
  error_message text,
  sent_at timestamptz not null default now()
);

create table if not exists received_emails (
  id text primary key,
  resend_id text not null unique,
  from_email text not null,
  to_emails text not null,
  cc_emails text,
  subject text not null,
  text_body text,
  html_body text,
  message_id text,
  received_at timestamptz not null default now()
);
