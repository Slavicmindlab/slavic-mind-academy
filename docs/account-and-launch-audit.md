# Account and launch audit — 2026-12-15

Audited repository base: `9eef77a0535058851c15ce3692d74bf69ffb95b9`.
The existing Lovable project reports the same commit, so these refer to the same
application, not a second implementation. No production data was changed by
this code audit. The user authorized a Google sign-in test with their account.

## Confirmed OAuth blocker: provider code exchange

A real browser test from the Cloudflare `/auth` page reached Google's account
chooser, device verification, and consent. After the user approved verification
and consent, the Lovable broker returned to `/auth` with:

```
error=server_error
error_description=failed to exchange authorization code
```

The application then rendered its existing safe error message and stayed signed
out. The test did not establish a successful session. The incident trace was
`e23e963ad733c62b74635824c79dd42f` (not an authorization code or token).

The previously documented return-URL rejection was not reproduced in this test.
The live Google settings were subsequently inspected: Google sign-in is enabled
and **Your own credentials** is selected, not **Managed by Lovable** as the old
setup notes assumed. Both displayed callback-URI confirmation boxes are checked,
which does not independently verify Google Cloud configuration. No client secret
was read or changed.

The failing stage is now the broker's server-side code exchange. The browser
cannot identify its exact cause: the provider client credentials, callback
configuration, and broker service logs must be inspected by the managed auth
operator. Do not put a Google client secret in Vite variables or replace the
database to work around this error.

`src/lib/google-sign-in.ts` uses the existing Lovable broker. Switching it to
direct Supabase OAuth without configuring that provider is not a verified fix.

## Primary domain needs verification

The owner identified `https://slavicmind.com` as the desired public domain.
That URL failed to load in the audit browser with `ERR_HTTP2_PROTOCOL_ERROR`.
This does not prove a global outage or identify a DNS/TLS cause. The Cloudflare
Workers hostname loaded the main learning pages successfully.

The committed Wrangler config has no custom-domain route, but dashboard-managed
routes can exist independently. Verify domain ownership, DNS, TLS and the
Worker's custom-domain mapping in Cloudflare before changing anything. Then
verify the exact `/auth` return URL on that domain in Lovable's auth allowlist.
Canonical URLs and the sitemap still use the Workers address; update them only
when the production domain actually serves this app.

## Fixes in this branch

- Failed Supabase reads/writes during a guest merge no longer silently consume
  guest progress. The local guest copy is removed only after successful writes.
- Guest daily XP, activity date, and daily quest counters are retained on merge.
  Merge maxima are idempotent when a failed multi-table merge is retried.
- Guest quest results preserve higher remote scores, attempts, completed
  kingdoms, and boss defeats instead of overwriting them with lower values.
- Signing out or changing accounts immediately removes the old realtime
  subscription. Responses from an obsolete account binding are ignored.
- An older `getSession` response cannot overwrite a newer auth event. Rejected
  restoration no longer leaves the header indefinitely loading.
- Email account recovery includes sending a reset link, handling
  `PASSWORD_RECOVERY`, and updating the password before redirecting away.
- Login return paths reject backslashes, control characters, external targets
  and `/auth` loops. Email addresses are trimmed before submission.
- Homepage copy describes existing guided practice instead of an absent AI
  tutor. A Bulgarian story title and a misleading folklore learning-path label
  are corrected. The reading page discloses browser-local saved/read markers.

## Pages, shelves, and data inspected

The live Cloudflare home, Polish course, vocabulary, grammar, games, dashboard,
Word Lab, and stories pages loaded their main headings. This is a navigation
smoke check, not proof every exercise works or that mobile layout is correct.
Only extension-origin console errors appeared in the inspected console sample.

Automated content integrity checks cover 493 vocabulary entries, four stories,
six etymology passports and one Word Hub topic containing 176 items: unique IDs,
required translations, parallel story paragraphs, valid answer indexes, and
presence/shape of source URLs. This is structural validation, not a full
linguistic or source-link audit.

`src/lib/story-state.ts` stores saved/read story markers only in localStorage.
They do not sync across devices and are not separated by signed-in account.
A real personal cloud reading shelf needs a user-owned table and policies,
plus a migration/import flow; no unverified schema was deployed here.

`src/lib/quest.ts` reconstructs `totalXp` from best kingdom scores on remote
load, while local play adds awarded XP. Those are different quantities. This
remains a separate data-model issue, not fixed by relabeling historical values.

## Access and verification limits

The Supabase connector returned no projects for its connected account. The
Lovable connector found the correct project and confirmed its Supabase-backed
cloud database is enabled, but both metadata-query attempts returned
`UNAVAILABLE`. The browser was subsequently signed in to Lovable with the owner's selected
Google method, allowing the provider settings inspection described above. Live
table contents, RLS policies and server logs have not been verified. The repository migration defines user ownership policies, but that
is not proof of the current production schema.

Typecheck, changed-file lint, a production build, and the isolated regression
suites passed locally. The auth and sync tests use deterministic doubles; they
do not call production or prove email delivery, a real password reset, a
successful Google session, live RLS, or concurrent multi-device writes.
The cloud browser could not reach the local development preview, so the
modified forms have not received a rendered browser check.

The existing npm lockfile is out of sync with package.json (`npm ci` fails).
CI currently uses the committed Bun lockfile. Local verification installed
with npm without committing its unrelated lockfile rewrite. Dependency-lock
cleanup is a separate follow-up.

## Next verification order

1. Inspect the managed OAuth exchange logs/settings and repair the actual
   server-side cause; repeat Google login through to a signed-in dashboard.
2. Verify and map the requested public domain; repeat its own sign-in callback.
3. Run email signup, confirmation, sign-in, recovery and logout using a test
   account; verify the new recovery form on a deployed preview.
4. Verify live table policies with two disposable users and test guest import,
   reload, sign-out/in, another device and intermittent connectivity.
5. Implement account-owned reading shelves and reconcile quest XP storage.

These code changes are prepared for review, not a claim that the production
OAuth incident or the full platform launch is complete.
