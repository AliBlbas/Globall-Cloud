# Existing customer WhatsApp groups (pilot)

This is not a group messaging API. The existing GC group name/ID stays unchanged.
A Super Admin opens Customers, chooses the exact GC record, pastes a verified
WhatsApp invitation URL and confirms the same code. An existing link can be
changed or cleared separately; no customer/profile/contact/password/activation
change occurs. URLs are private bearer invitations, not evidence of membership.
Use WhatsApp's group-admin joining approval to prevent forwarded invitations
from admitting unintended people. Keep one link per GC. Never publish invite
URLs in Git, CSV downloads or screenshots; no automatic lookup by group name.

The signed-in active customer can request only their linked directory record's
invitation in Settings. Link reads are on demand, no-store, no external API or
automated send. The Staff cargo detail can open the exact GC invitation separately
from the existing Copy/Share text/photo functions; staff verifies the group
title and sends manually in WhatsApp. Opening an invitation does not prove delivery.
The existing individual opt-in notification runbook remains separate and disabled
unless configured and authorized. Do not use a global group ID as a destination.

Pilot first with fictional links for two accounts (one inactive). Verify access
is scoped, links are unique, revocation works, exact GC confirmation is required,
and no notifications or account activation occur. Next use two operator-verified
real links only after release approval and identity review. Do not migrate real
records, enable an API, open invitations or send messages during tests.

For a later bulk-link import, prepare a private mapping of exact GC code and
verified invite URL. Preview only initially: reject missing/duplicate codes,
duplicate invites and mismatches; no overwrite by default. Do not infer group
count from the highest code or build links from GC codes. Existing WhatsApp app
groups are not discovered by the Meta Cloud API.

The Super Admin roster review accepts up to 2000 group titles, one per line, even with a separated suffix. It checks exact matching directory codes without storing titles, exposing contacts, or creating or activating accounts. Duplicate, ambiguous, malformed and missing codes remain separate from the matched rows. This helps reconcile a WhatsApp roster before collecting invitations; it cannot enumerate WhatsApp groups.
The optional CSV download contains only source row, GC code, review status, account flags and a blank invitation column for private preparation. It does not export real links or customer details.

For a verified mapping, paste GC + invite pairs or paste the filled review CSV. The preview rejects duplicate codes/URLs, missing customers, conflicting legacy identities, existing different links and links assigned to other customers. Open each ready invitation to verify the WhatsApp title yourself. Explicitly check only verified rows (up to 25 per batch); a fresh review digest and one atomic insert enforce new-only saving. No overwrite, activation, staff invitation, or WhatsApp message. Re-review after a save or uncertainty. Real links must stay in the private authorized Staff interface.

GCN identifies distinct China customers, not aliases of GC. The roster matches full codes, including the prefix. A missing GCN can be registered individually by Super Admin in Customers > GCN, using a verified name, exact code twice and explicit confirmation. The dedicated path writes an inactive directory record only, with no Auth user or invitation. A database constraint prevents activation/linking Auth until a separate reviewed rollout covers login, warehouse scan and cargo/finance contracts. After registration a verified private group link can be saved for this exact inactive record. Ambiguous or multiple-code and non-code-first titles remain review-only (no exportable candidate code). The CSV retains exact reviewed code and status. Paste accepts comma, tab or semicolon delimiters; link preview row numbers are positions in the pasted list, not original roster rows.
Submitted GC codes are looked up in 100-code batches with at most four directory reads in flight. The 1,150-code fixture uses 12 exact queries; actual production speed remains unmeasured.
