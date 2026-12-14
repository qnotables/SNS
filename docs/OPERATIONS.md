# Operations runbook

> Never paste passwords, connection strings, tokens, or API keys into chat, tickets, pull requests, or logs.
> Scripts in this repo print hostnames only.

## Production GO / NO-GO

| Decision | Status | Blocking items |
|---|---|---|
| Merge PR #19 | **NO-GO** until the PR is ready, the backup is confirmed, and production migrations are applied | The code-review blockers are fixed on the working branch. Password reset and production redeploy completed 2026-12-13. PR #19 remains Draft; migrations 0001–0004 still need an approved dry run and application. |
| Accept live donations | **NO-GO** | Live keys split per environment, live webhook registered, `STRIPE_WEBHOOK_SECRET_LIVE` set, `DONATIONS_ENABLED=true`, and a successful $1 live gift plus refund. |

## Environments and credentials

| Environment | Database | DB role | Auth secret | Stripe |
|---|---|---|---|---|
| Production | Neon `main` | Runtime/data prefer `SNS_DATABASE_URL` when Option B is configured; migrations use owner `DATABASE_URL` | `BETTER_AUTH_SECRET` | **live only**; currently a test key, so donations stay closed |
| Preview | Neon `dev` | `sns_preview_app` (DML only) via `SNS_DATABASE_URL` [preview] | `SNS_AUTH_SECRET` [preview] | **test only**; live keys are refused in code |
| Development | Neon `dev` | `sns_development_app` (DML only) via `SNS_DATABASE_URL` [development] | `SNS_AUTH_SECRET` [development] | **test only** |
| Dev migrations | Neon `dev` | `sns_dev_migrator` (owns dev tables) via `SNS_MIGRATION_DATABASE_URL` [development] | — | — |

Verified on 2026-12-09:
- Each non-production role connects to `dev`.
- Each non-production role is **rejected by the production host**.
- The two app roles cannot run DDL.

## Credential rotation (production database). Main branch completed 2026-12-13.

**Why:** the dev branch inherited the production `neondb_owner` password, and that value appeared in an AI chat transcript on 2026-12-09. Here is what the investigation found:
- **Database objects:** no unexpected roles, functions, triggers, or schemas.
- **Records:** no record was created or updated after the exposure.
- **Neon control plane:** only compute start and suspend events, plus the `dev` branch creation.

The Neon free plan keeps no connection or query logs, so read-only access can't be ruled out. The production `main` role password was reset on 2026-12-13, the Vercel Neon integration was limited to Production, and the current production deployment was redeployed successfully. The separate `dev` branch owner password reset remains pending.

**Affected:**
- **Production variables:** the Vercel Neon integration variables `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `POSTGRES_URL`, `POSTGRES_URL_NON_POOLING`, `POSTGRES_URL_NO_SSL`, `POSTGRES_PRISMA_URL`, `PGPASSWORD`, `POSTGRES_PASSWORD`. `PGUSER` and the host variables don't change.
- **Consumers:** the production deployment and operator scripts run with `--production`. Preview and Development now use the isolated `SNS_DATABASE_URL`; older preview deployments that retained the old password can no longer authenticate.
- **Not affected:** `BETTER_AUTH_SECRET`, the Stripe keys, and the Resend keys. None of them were ever displayed.

**Sequence (Option A: fastest; expect up to ~2 minutes of failed new connections):**
1. In Vercel → **Storage** → the Neon database → **Projects**, limit the connection to the **Production** environment only. This stops production credentials from reaching Preview and Development, which already use `SNS_DATABASE_URL`.
2. In the Neon Console → Branches → `main` → **Create branch** `pre-rotation-YYYYMMDD` (an instant backup).
3. Choose a low-traffic moment. In the Neon Console → `main` → **Roles** → `neondb_owner` → **Reset password**. Connections that are already open keep working.
4. Confirm the integration synced the change: `vercel env ls production` should show a new updated time on `DATABASE_URL`. If it didn't, go to Neon Console → **Integrations** → Vercel → **Manage** → **Save** to force a resync.
5. In Vercel → Deployments → the current production deployment → **Redeploy**. New instances read the new password.
6. Verify: the homepage, `/donate`, and admin sign-in all load. The old password must now be rejected; test it with the old local `.env` before pulling the new one, and print only the result.
7. Reset `neondb_owner` on the **dev** branch as well (Neon Console → `dev` → Roles). It still holds the old production value. Nothing in Vercel uses it.

**Option B (zero downtime, after PR #19 merges; also fixes M3):**
1. Create a `sns_prod_app` role on `main` with least-privilege DML grants for every table the deployed app uses, including `stripe_refunds`, `donations`, `rate_limits`, and the audit/mail tables.
2. Verify read/insert/update behavior against the migrated schema before switching credentials; the migration runner itself continues to use the separate owner URL.
3. Set Production `SNS_DATABASE_URL` to `sns_prod_app` and redeploy. The app and data scripts prefer this DML-only URL in Production; migration scripts continue to use `DATABASE_URL` for the owner role. Preview/Development require their own isolated `SNS_DATABASE_URL`.
4. Keep `neondb_owner` for migrations only and rotate it separately.

**Recovery if production can't connect after a reset:**
1. Check the integration sync (step 4).
2. Force a resync and redeploy.
3. After PR #19 merges, set a Production `SNS_DATABASE_URL` for a separately created role as a bypass.

A reset password can't be changed back to the old value, so recovery always moves forward to the new credential.

## Database migrations

```bash
pnpm db:migrate  # Development branch only: SNS_MIGRATION_DATABASE_URL, then SNS_DATABASE_URL
```

Production migrations are run by the Vercel Production build runner; do not pull `DATABASE_URL` into a local file or GitHub.

**Vercel Production runner:** `pnpm build` invokes `scripts/vercel-build.ts`. Only a Vercel Production build from `main` can use the Production migration URL. It performs a read-only preflight before Next.js builds. If there are pending migrations and `PRODUCTION_MIGRATION_APPROVAL` is unset or does not exactly match the comma-separated pending filenames, the build fails before deployment and applies nothing. After the backup and explicit review, set that non-secret allowlist in Vercel Settings → Vars → Production and redeploy the same `main` commit. The runner applies only that exact set, verifies no migrations remain, then builds the app. Remove the allowlist after the successful deployment; any later migration set will fail closed until separately approved. The rotated `DATABASE_URL` remains a Vercel Production secret and is never copied to GitHub or a local env file. Preview, Development, and local builds skip the Production runner.

For data scripts, `scripts/target-database.ts` prefers Production `SNS_DATABASE_URL` (the DML-only role from Option B) and falls back to `DATABASE_URL` until that role exists. Preview/Development require `SNS_DATABASE_URL` and never fall back to Production.

**Dry-run semantics:** `--dry-run` sets the PostgreSQL session read-only, reads the `schema_migrations` ledger, and runs preflight checks before listing pending filenames. Preflight verifies baseline/created table columns and types, checks duplicate non-null `stripe_invoice_id` values before 0002's unique index, checks existing refund/index shape, and rejects obvious `DROP`/`TRUNCATE`/`DELETE` migration statements. It does not execute migration SQL, prove all DDL will succeed, test app-role grants, or prevent races with concurrent writers; review the SQL and run grants checks separately. The approved Production build repeats preflight before applying each pending file in its own transaction, records successful filenames, then verifies the ledger is clear.

- All migrations are additive. 0003 backfills `livemode = false` on rows whose Checkout Session ID starts with `cs_test_`. All 12 historical production rows match, and none start with `cs_live_`.
- 0004 adds cumulative per-charge Stripe refund tracking and `donations.amount_refunded`; it maps recurring refunds even when the refund webhook arrives before its invoice webhook.
- The previous release's SQL keeps working against the migrated schema (covered by an automated test).
- Incident note: before 2026-12-09, `--dry-run` created an empty `schema_migrations` table in production. It's harmless and unchanged, and the runner is now fixed.

## Deployment sequence (after GO)

1. Rerun `pnpm test` and `pnpm test:integration`.
2. Confirm the production credential rotation (Option A) is complete and the current deployment is healthy; reset the dev branch owner password as a separate step.
3. Create and verify a Neon backup branch `pre-pr19` from `main` before any production migration.
4. Merge PR #19 after review. The first Vercel Production build runs the read-only preflight. If migrations are pending without an approval allowlist, it fails before deployment and leaves the current production deployment serving.
5. Review the pending filenames in the build log. After confirming the backup and approving that exact list, set `PRODUCTION_MIGRATION_APPROVAL` in Vercel Production Vars and redeploy the same `main` commit. The runner applies the allowlisted migrations, verifies none remain, and only then builds/deploys the app. Remove the allowlist after the successful deployment.
6. Smoke-test production:
   - homepage and crisis bar;
   - `/donate` shows **"Online giving is opening soon"** (production has a test key);
   - admin sign-in goes to `/admin/verify-email`; the emailed link (sent through Resend) confirms the address, and the dashboard opens;
   - the audit log shows `staff.verification.*`.
7. After deployment, run the donation reconciliation dry run in a protected Production context and review its summary. It prefers Production `SNS_DATABASE_URL` after Option B, otherwise uses `DATABASE_URL`. Applying reconciliation writes production donation rows and requires separate explicit approval; it classifies the historical rows as test, keeping live revenue at $0.00.
8. Later: Option B app role, then the live-mode launch.

## Going live with Stripe

1. **Split the Stripe variables by environment.**
   - Production gets live `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`.
   - Preview and Development keep the test keys.
   - The code refuses a live key outside production, but split the variables anyway.
2. **Register the live webhook.** Use `https://www.shepherdsnotsheep.org/api/stripe/webhook` with these events:
   - `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`
   - `invoice.paid`, `invoice.payment_failed`
   - `customer.subscription.updated`, `customer.subscription.deleted`
   - `charge.refunded`

   Set its signing secret as `STRIPE_WEBHOOK_SECRET_LIVE` (Production only). Preview uses `STRIPE_WEBHOOK_SECRET_TEST`, falling back to the legacy `STRIPE_WEBHOOK_SECRET`.
3. **Activate.** Set `DONATIONS_ENABLED=true` for Production, redeploy, and make a $1 live gift. Confirm it shows as **Live / paid** on `/admin/donations`, then issue partial and full refunds and confirm the refund amount and net total update correctly.

Guarantees enforced in code:
- **Webhook mode check:** events whose `livemode` doesn't match the environment are rejected with a 400 and never recorded.
- **Revenue definition:** only live-mode gifts count; refunded gifts are excluded, and partial refunds reduce the live total by `amount_refunded`. Test and unclassified rows are excluded from totals and receipts and labeled on the dashboard.
- **Reconciliation:** the script refuses a production run with a test key unless `--allow-test-mode` is passed, then classifies those rows as test. It skips any row whose recorded mode conflicts with Stripe.

## Staff access

`ADMIN_EMAIL` is always the owner. Accounts can only be created with a **single-use invitation token** emailed to that exact address:
- Tokens are 256-bit, stored as SHA-256 hashes only, and expire after 72 hours.
- A new invitation cancels any earlier one for the same address.
- Accepting an invitation verifies the email.

Staff whose email isn't verified can sign in but only reach `/admin/verify-email`. They receive a 30-minute single-use link, rate-limited to 3 per hour per user. Confirming uses a POST, so email link scanners can't use up the token.

```bash
pnpm staff:grant person@example.org case_manager --production    # invite (emailed via Resend)
pnpm staff:grant person@example.org --revoke --production        # revoke and cancel pending links
pnpm staff:grant person@example.org --mark-verified --confirm --production   # break-glass, audited
```

Use break-glass only if Resend can't deliver **and** you have confirmed the person's identity out of band. Outside production, all staff email goes to the `mail_outbox` table and never reaches a real inbox.

| Role | Inquiries | Notes | Archive / export | Donations | Email | News | Audit log |
|---|---|---|---|---|---|---|---|
| owner | yes | yes | yes | yes | yes | yes | yes |
| case_manager | yes | yes | no | no | yes | no | no |
| finance | no | no | no | yes | no | no | no |
| editor | no | no | no | no | no | yes | no |

## News editor access

`/admin/news` and `/admin/news/editor` are protected by `news:manage` (`owner` or `editor`). In Preview, the Blog Editor link uses the separate CMS gateway at port 3030: it requires a one-use, five-minute ticket issued by the authorized admin page, then a 15-minute HttpOnly session. In Production, `/admin/news/editor` submits validated Markdown/frontmatter to the GitHub Connect app connector (`github/sns-production-cms-prs`) and opens a reviewable PR against `main`; it never writes directly to `main`. Only merging the PR publishes an entry. The `POST /api/admin/news/pull-request` endpoint is Production-only, same-origin, rate-limited, and requires `contents:write` plus `pull_requests:write` through Vercel Connect. The repository is public, so draft branches and PR content are visible before merge; never include private veteran, donor, or staff information. Production image uploads are not enabled; use an HTTPS image URL or an existing `/v0-cms/` asset. Direct CMS gateway access without a valid ticket returns 401; non-production admin email sends go to `mail_outbox` and are not delivered.

## Abuse protection

| Endpoint | BotID | Rate limit | If the limiter's database is down |
|---|---|---|---|
| Assistance requests (`/api/inquiries`, type `assistance`) | yes | 5 / 10 min per IP | **open**, so a veteran is never blocked |
| Contact and volunteer forms | yes | 5 / 10 min per IP | closed |
| Notification emails from intake | — | 60 / hour globally (the record is always saved) | closed |
| Admin email compose | — | 100 recipients / hour per staff; 500 / hour globally | closed; non-production writes to `mail_outbox` |
| Donation checkout (server action on `/donate`) | yes | 10 / 10 min per IP | closed |
| Sign-in and sign-up (`/api/auth/*/email`) | yes | Better Auth database limiter (10 / 5 min, 5 / hour) | closed |
| Invitation acceptance and email verification | yes | 10 / 10 min per IP (+ 3 / hour per user for sends) | closed |

BotID is invisible and has no CAPTCHA, so it doesn't affect screen-reader or keyboard users. When BotID blocks a submission, the message includes the Crisis Line and the contact email.

## Backup and recovery

- **Current coverage:** Neon free plan with a **6-hour** restore window (`history_retention_seconds = 21600`, verified).
- **Options:**
  - **Launch plan:** up to a 7-day window. Restore history costs $0.20/GB-month; the database is about 33 MB, so roughly cents per month plus usage-based compute.
  - **Scale plan:** up to 30 days.
  - Snapshot branches are free within the 10-branch limit.
- **Recommended:** a 7-day restore window, a manual snapshot branch before every migration or rotation, and a nightly **encrypted** logical backup.
  - The backup would be `pg_dump`, encrypted with `age` using a public key whose private key the owner holds offline, uploaded to private storage, and kept for 30 days.
  - Unencrypted exports are never made.
  - Nightly encrypted backups are not implemented yet; they need a backup key and your approval.
- **Restore drill (tested 2026-12-09 on `dev`):**
  1. Created branch `restore-test` from `dev`.
  2. Wrote a sentinel row to `dev` afterward.
  3. Confirmed the copy matched the snapshot across 7 tables plus a donation checksum, and didn't contain the later write.
  4. Deleted the branch.

  The production steps are the same: create a branch from `main` at the incident timestamp (Neon Console → Branches → Create branch → "Point in time"), verify it, then use **Restore** on `main` from that branch.
- Archived inquiries can be restored by setting `deleted_at` back to null.

## Tests

```bash
pnpm test               # unit tests: test/live policy, refund math, tokens, rate-limit failure modes
SNS_CMS_TEST_BASE_URL=http://localhost:3030 pnpm test:integration  # needs Next dev + the protected CMS gateway; production-host probe needs DATABASE_URL
```

The integration suite covers:
- production isolation, environment-specific DB/auth credential selection, read-only migration preflight against the dev schema, and backward compatibility with the previous release's SQL;
- direct CMS access denial, one-use editor ticket redemption, and session access;
- recipient-weighted admin email limits and non-production mail sink behavior;
- webhook mode mismatch, mode conflict, duplicate events, out-of-order checkout/invoice events, recurring invoice payment-intent linkage, early and partial/full refunds, and forged signatures;
- invitation abuse: no token, a token used for another address, reuse, expiry, and reissue;
- verification: unverified redirect, single-use, and expiry;
- live-only revenue on the dashboard;
- bootstrap owner access, including break-glass recovery.

## Rollback

- **Code:** Vercel Instant Rollback to the previous production deployment. The schema changes are additive, so no database rollback is needed.
- **Data:** restore from the `pre-pr19` branch.
- **Classification:** `update donations set livemode = null where …` returns rows to unclassified. They're still excluded from revenue.
- Don't delete the `SNS_*` variables without replacing them. Preview and Development fail closed if their isolated database URL or auth secret is missing; they never fall back to Production integration credentials.

## Operating costs

| Item | Monthly |
|---|---|
| Vercel BotID (basic), Better Auth, rate limiting, test suites | $0 |
| Resend (invitations, verification, notifications) | $0 within the free tier |
| Neon Launch plan for a 7-day restore window | Usage-based; history about $0.20/GB-month. Check the current plan minimum on neon.com/pricing |
| Encrypted nightly backups (GitHub Actions + private storage) | $0 to a few cents at this size |

## Remaining items

- **Production DB password rotation:** completed for `main` on 2026-12-13; the integration now targets Production only and the current production deployment was redeployed.
- **App role privileges:** production still connects as the owner role (fixed by Option B after merge).
- **Credentials outside Vercel:** reset the `neondb_owner` password on the dev branch; it still holds the pre-rotation value.
- **Production schema:** migrations 0001–0004 remain pending; take the pre-migration backup and apply them after approval.
- **Code-review blockers:** addressed on the working branch. Database and auth credentials fail closed by environment; the CMS gateway requires a one-use editor ticket (5-minute ticket, 15-minute session); admin email sends are recipient-weighted and capped per staff member and globally.
- **Older preview deployments:** the integration no longer targets Preview or Development; `SNS_DATABASE_URL` remains set for the isolated dev branch.
- **Email domain:** DMARC is `p=none`. Add an `rua` reporting address, then move to `quarantine`.
- **Staff MFA:** none yet. Better Auth `twoFactor` is recommended for owners and case managers.
- **Firewall:** no Vercel Firewall custom rules yet. The CSP is report-only.
- **Duplicate host:** `veterans.shepherdsnotsheep.org` serves a duplicate site and should redirect to `www`.
- **Unused variables and schema:** remove `STRIPE_MCP_KEY`, `API_KEY`, `VITE_NEON_AUTH_URL`, `NEON_AUTH_BASE_URL`, and `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL`. The unused `neon_auth` schema exists in production.
