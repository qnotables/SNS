-- Store cumulative Stripe refunds independently from webhook ordering. Refund
-- notifications may arrive before the matching subscription invoice notification.
alter table donations add column if not exists amount_refunded integer;

create table if not exists stripe_refunds (
  charge_id text primary key,
  donation_id text,
  payment_intent_id text,
  amount integer not null,
  amount_refunded integer not null,
  livemode boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists stripe_refunds_payment_intent_idx on stripe_refunds (payment_intent_id, livemode);
