# Security review: changingireland.ie, 18 December 2026

Follow-up to [the 18 November audit](../security-audit-2026-11-18.md), covering what changed since: image and video uploads, the image library, the page cache and the restored September work. Scope: code review, local tests of the built Worker, read-only checks of the live site, DNS and zone settings. No ZAP scan or load test.

**No Critical or High findings.**

## Checked and sound

- Every `/admin` and `/api/admin` address is behind the default-locked gate (`src/lib/cms/admin-gate.ts`), and each route keeps its own role check.
- Requests with a session cookie never use the page cache.
- A cross-site upload is refused (403). Uploads need an editor session, have size limits and are served with `nosniff`. SVG is not accepted.
- Search uses bound parameters and returns live articles only.
- Security headers were present on a page, a PDF, a 404, the login page and an admin redirect. CSS, `robots.txt` and `security.txt` carry all of them except CSP, which only matters for documents.

## Fixed in this release

- Image uploads were checked by file name only. The file's contents are now checked too.
- The admin area had no default-locked gate.
- Build and test tool advisories (`wrangler`, `ws`, `happy-dom`): no High or Critical left in `npm audit`.

## Open findings

| ID | Severity | Finding | Status |
| -- | -------- | ------- | ------ |
| M3 | Medium | No DMARC record. SPF lists Blacknight but not Titan, which handles the mail, so genuine mail can fail SPF. DKIM is published. | Open, parked 18/12 |
| M4 | Medium | `ftp.changingireland.ie` still points at the old Blacknight server | Open, parked 18/12 |
| M5 | Medium | No two-factor sign-in; 38 accounts, 3 signed in within 90 days | Planned January 2027 |
| M6 | Medium | TLS 1.0 and 1.1 accepted; Always Use HTTPS off (the Worker redirects HTTP) | Open, parked 18/12 |
| L11 | Low | No CAA records or DNSSEC | Open |
| L13 | Low | Worker logs now on; no offline copy of uploaded files | Partly fixed |
| N1 | Low | Video uploads trust the declared file type (editors only) | Open |
| N2 | Low | `/api/search` has no rate limit; uncached searches scan article text | Open |
| N3 | Low | Unsaved drafts stay in the editor's browser for up to 7 days, readable on a shared computer | Accepted |
| N4 | Low | Idle sign-out raised from 1 hour to 4 | Accepted by owner |
| N5 | Low | `quill` 2.0.3 HTML-export advisory (saved HTML is sanitised on the server); moderate advisories in build-time packages | Open |
