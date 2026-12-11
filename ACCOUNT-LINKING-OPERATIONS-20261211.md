# Customer Auth account linking — 11 December 2026

## Purpose

A customer can authenticate successfully while the Customer Portal cannot load their records if the signed-in Supabase Auth user is not linked to the matching active `customer_directory` row. Ownership must not be inferred from a GC code or phone number alone.

## Approved workflow

1. A Super Admin opens Staff OS → Customers and locates the exact active customer row.
2. Verify the customer's identity and ownership of the login email using the company's established verification process, outside the form.
3. Re-enter the exact GC code and tick the identity-verification confirmation.
4. For an existing login, enter the email used by that Auth account. The backend links it only when the email is confirmed in Supabase Auth, the identity is not a staff account, and it is not already linked to another customer.
5. Linking an existing Auth user does not reset its password, change its email, or revoke its sessions. The customer refreshes the portal or signs in again.
6. Leave the existing-email field blank only when the customer needs a new GC login. The system creates a fresh Auth user and returns a one-time temporary password to the Super Admin. Deliver it privately and ask the customer to change it.
7. If the customer directory row is inactive, stop. Reactivation is a separate reviewed action and is not part of account linking.

## Integrity controls

- Only Super Admin can run the linking endpoint.
- Exact GC confirmation and an explicit identity-verification step are required.
- An existing email must be confirmed in Supabase Auth.
- Staff identities cannot be attached to customer records.
- One Auth identity cannot be reused by another customer; the database unique constraint on `customer_directory.auth_user_id` remains enforced.
- The update is conditional on the customer still being active and unlinked. Competing changes fail closed.
- Shipment membership synchronization, eligible receipt notifications, and an activity-log record run after the link.
- No bulk account creation or automatic customer-row linking is permitted.

## Production baseline checked

At the time this runbook was added, `customer_directory` contained 826 rows: 817 active unlinked, 4 active linked, and 5 inactive. These are aggregate counts only. Each active unlinked row requires its own identity verification; inactive rows must be reviewed separately.
