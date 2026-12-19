# System owner access review

Globall Cloud has one optional organization owner appointment. It is separate from the operational roles in the staff directory. The holder must already be an active, verified, all-branch Super Admin. There is no default holder, automatic claim, shared login or client role switch.

## Using the console

1. In Staff settings, set up two-factor authentication with an authenticator app. Keep the recovery method and the device secure. Never share the setup key, QR image or a verification code.
2. Following independent verification, a project administrator may record a single pending appointment for the existing account. This does not change a staff role. The approval is bound to already verified authenticators.
3. The nominee opens **Settings → System owner**, verifies again with their approved authenticator, and explicitly accepts within 24 hours. The accepted factor is required for later reviews.
4. Use **Review access** to see other administrators and their operational access. The owner cannot change their own role here. Changes require a reason, a current row version, a recent verification and explicit confirmation. Promotion is limited to an active, all-branch Admin with a matching confirmed login, no customer-account link and a verified authenticator.
5. **Change history** shows the latest 50 owner review events in Erbil time. A failed response can occur after a successful save. Refresh and check the history before trying again.

The role directory does not publish the additional appointment. The operator and the appointee can verify it. Owner actions remain attributable through the ordinary staff activity log. Reasons stay in the private review history. Project administrators with database privileges remain responsible for oversight and recovery.

## Scope and recovery

The server checks the active staff profile, account, live session, current factor and a recent authenticated TOTP proof. Review access expires after 15 minutes. Removal of the accepted authenticator locks reviews. New factors do not automatically inherit access. A custodian must independently verify identity before withdrawing or replacing an appointment. An expired invitation also needs a new appointment. Verification codes and passwords must never be collected by support.

The owner review records the current actor and the before and after access states in the same transaction as the existing Super Admin operation. Failed validation or logging rolls the operation back. It does not grant access to credentials or change branch, financial, messaging or customer data rules. The review adds no global triggers or revocations. Other administrative interfaces retain their own existing permissions. This review history covers actions through the owner review and does not certify all legacy paths.

## Isolated validation

Use a clean disposable local PostgreSQL cluster with no application data and a Unix socket. Run `createdb gc_owner_test` and then `psql -Xq -d gc_owner_test -f tests/organization-owner.sql`. The fixture checks its database name and connection, uses synthetic identities, and rolls back the entire transaction.

The browser fixture `tests/staff-access.browser.mjs` uses the staff test harness and blocks real Auth, database and notification calls. It covers the three locales, mobile layouts, stale reviews, expiry, losing a response, and switching away from sensitive views.
