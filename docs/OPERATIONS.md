# Operations runbook

## Environments

| Environment | Database | Auth secret |
|---|---|---|
| Production | Neon `main` branch via integration-managed `DATABASE_URL` | `BETTER_AUTH_SECRET` |
| Preview + Development | Neon `dev` branch via `SNS_DATABASE_URL` | `SNS_AUTH_SECRET` |

`lib/db/index.ts` and `lib/auth.ts` prefer the `SNS_*` overrides when present. Production has no overrides, so it is unaffected by preview or local work.

## Database migrations

Migrations live in `db/migrations/*.sql`, are additive, and are recorded in `schema_migrations`.

```bash
pnpm db:migrate                         # dev branch (SNS_DATABASE_URL)
pnpm db:migrate --production --dry-run  # list what production would apply
pnpm db:migrate --production            # apply to production
```

Scripts refuse to touch production unless `--production` is passed.

**Release order for this change:** run `pnpm db:migrate --production` **before** merging, because the new code reads the new tables (`staff_members`, `audit_log`, `stripe_events`, `rate_limits`, `rateLimit`).

## Donation reconciliation

```bash
pnpm donations:reconcile --production          # dry run: counts only, no donor data printed
pnpm donations:reconcile --production --apply  # update pending rows to match Stripe
```

Rows are only updated, never deleted. Run after migrating.

## Stripe webhook

Register `https://www.shepherdsnotsheep.org/api/stripe/webhook` in the Stripe Dashboard (in each mode you use) with these events, then set its signing secret as `STRIPE_WEBHOOK_SECRET` for Production:

`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`

## Staff access

`ADMIN_EMAIL` is always the owner. Everyone else must be invited before they can create an account:

```bash
pnpm staff:grant person@example.org case_manager --production
pnpm staff:grant person@example.org --revoke --production
```

| Role | Inquiries | Notes | Archive / export | Donations | Email | Audit log |
|---|---|---|---|---|---|---|
| owner | yes | yes | yes | yes | yes | yes |
| case_manager | yes | yes | no | no | yes | no |
| finance | no | no | no | yes | no | no |
| editor | no | no | no | no | no | no |

## Backup and recovery

- Neon keeps point-in-time history for the project. To recover, create a branch from a timestamp before the incident in the Neon console, verify it, then restore.
- Archived inquiries are soft-deleted (`deleted_at`) and can be restored with `update inquiries set deleted_at = null, deleted_by = null where id = '…'`.

## Rollback

1. Use Vercel **Instant Rollback** to the previous production deployment.
2. The migration is additive, so the previous code keeps working against the migrated schema. Leave it in place.
3. If you remove `SNS_DATABASE_URL` / `SNS_AUTH_SECRET`, Preview and Development fall back to production. Do not remove them without replacing them.
