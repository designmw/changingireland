# Security audit: changingireland.ie, 18 November 2026

Scope: the code in this repo, plus read-only checks of the live site (headers, TLS, DNS, exposed paths), dependencies, and Cloudflare config as far as `wrangler.jsonc` shows it. Context: Astro on Cloudflare Workers (D1, R2, KV), GDPR, already live, news and publishing.

Fixes were deployed as Worker version `abb93733-1432-495f-96ba-77a87162238c`.

## Executive summary

**Overall:** the site was mostly well protected, but two serious holes would have let any editor account take over the whole admin area. Both are fixed and live. Six items remain that need a Cloudflare dashboard or DNS change, or a decision.

**Top 3 risks:**

1. **An editor account could take over the site (fixed).** The article HTML filter could be bypassed, and so could the search-engine data block, so an editor could save script that ran as an admin. 36 editor accounts exist, with no two-factor login.
2. **Anyone can send email pretending to be @changingireland.ie (open).** There's no DMARC record, and the SPF record doesn't match the Titan mailbox.
3. **The old Blacknight hosting account is still live (open).** `ftp.changingireland.ie` → 78.153.216.15 has plaintext FTP open.

| Severity | Found | Fixed | Open |
| -------- | ----- | ----- | ---- |
| High     | 2     | 2     | 0    |
| Medium   | 7     | 3     | 4    |
| Low      | 13    | 11    | 2    |
| Info     | 5     | –     | 5    |

A clean result doesn't guarantee the site is secure, so keep monitoring it.

## Findings

### High

**H1. Article sanitiser bypass: stored XSS (CWE-79). Fixed.**

- **Where:** `src/lib/sanitize.ts`.
- **Bypasses:** quote breakout in attribute values (`alt='" onerror="…'`), entity-encoded schemes (`javascript&colon;`), and comment, CDATA or `<!x>` smuggling.
- **Exploit:** an editor bypasses Quill by POSTing to `/admin/news/edit`. An admin views the article, and the script promotes the attacker through `/admin/users`.
- **Fix:** the engine was swapped from ultrahtml to `sanitize-html` with the same allowlists. Magazine descriptions (`admin/magazines/edit.astro`) now go through it too.
- **Production data:** a read-only scan of all 1,043 posts found no malicious content. The only hits were 9 imported X widget scripts, which the CSP blocks, and 1 WordPress playlist JSON block.

**H2. JSON-LD `</script>` breakout (CWE-79). Fixed.**

- **Where:** every schema component and `Breadcrumbs.astro`.
- **Exploit:** a headline, author or category containing `</script><script>…` ran as script on the public page.
- **Fix:** the new `src/utils/json-ld.ts` (`jsonLd()`) escapes `<`, `>`, `&`, U+2028 and U+2029. All 7 places use it.

### Medium

- **M1. Open redirect at login (CWE-601). Fixed.**
  - `/login?redirect=/\evil.com` sent editors off-site after sign-in.
  - `safePath()` in `src/lib/auth.ts` now resolves the URL and checks the origin. It is used by login and logout.
- **M2. HTTP not upgraded to HTTPS (CWE-319). Fixed in code.**
  - The middleware now 301s `http:` to `https:` for changingireland.ie.
  - Still to do: turn on Cloudflare **Always Use HTTPS**.
- **M3. Email spoofing (CWE-290). Open.** Change these in Cloudflare DNS:
  - SPF: `v=spf1 include:spf.titan.email ~all`, plus any other senders.
  - DKIM: enable it in Titan.
  - DMARC: `_dmarc` TXT `v=DMARC1; p=quarantine; rua=mailto:editor@changingireland.ie`.
- **M4. Legacy Blacknight host exposed. Open.**
  - `ftp` A record → 78.153.216.15 shows a 2016 default page, with plaintext FTP on port 21.
  - Fix: remove the DNS record and cancel the hosting if it's unused.
- **M5. No MFA on admin. Open.**
  - 38 accounts, 2 of them admins.
  - Fix: put Cloudflare Access (free for up to 50 users) in front of `/admin` and `/login`, and remove stale editor accounts.
- **M6. TLS 1.0 and 1.1 accepted (CWE-327). Open.**
  - Fix: Cloudflare → SSL/TLS → Edge Certificates → Minimum TLS 1.2.
- **M7. Vulnerable dependencies (CWE-1395). Mostly fixed.**
  - `npm audit fix` updated astro 7.2.1 → 7.4.12, which clears the critical AVIF flaw. That flaw was build-time only here.
  - Remaining: `picomatch` ReDoS (build tooling only) and `quill` (low severity, already the latest version, and its output is sanitised server-side).

### Low

| #   | Issue                                                   | Status / fix                                                                                     |
| --- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| L1  | Login timing reveals which usernames exist              | Fixed: a dummy hash is verified when the user isn't found (`DUMMY_HASH`)                          |
| L2  | Logout via GET (cross-site logout)                      | Fixed: logout is POST-only, and GET just redirects home                                           |
| L3  | Own password change kept other sessions                 | Fixed: other sessions are deleted (`admin/users/edit.astro`)                                     |
| L4  | Login rate limit per IP only                            | Fixed: there's also an `acct:` key per account                                                    |
| L5  | Dev auth bypass relied on `DEV` alone                   | Fixed: also needs a localhost hostname and `user.id === 0`; `deploy` runs `npm run build`         |
| L6  | Magazine description not sanitised                      | Fixed                                                                                            |
| L7  | Ad link allowed `//evil.com`                            | Fixed                                                                                            |
| L8  | Contact auto-reply put the full name in the To: header  | Fixed: truncated to 60 characters                                                                |
| L9  | `.gitignore` missed `.env.*` and `.dev.vars`            | Fixed                                                                                            |
| L10 | `*.workers.dev` was a duplicate public origin           | Fixed: `workers_dev: false`                                                                      |
| L11 | No CAA records, no DNSSEC                               | **Open:** turn on DNSSEC; add CAA records for letsencrypt.org, pki.goog and digicert.com        |
| L12 | No `security.txt`                                       | Fixed: `public/.well-known/security.txt`, which expires 18/11/2027                              |
| L13 | No logging or backup plan                               | **Open:** turn on Workers Logs; confirm D1 Time Travel; keep an offline R2 copy                  |

### Info

- `/api/contact` is unused (there's no form on `/contact`) and unconfigured: the Worker has no secrets set, so it returns 503. Remove it, or configure Brevo and Turnstile if a form is added later.
- The CSP allows `'unsafe-inline'` scripts, so server-side sanitising is the main protection against injected scripts.
- 9 imported articles embed X widget scripts that the CSP blocks, so those embeds don't render.
- Existing lint and type errors are unrelated to this audit: `[...page].astro` no-useless-assignment, the nav `MenuLink` types in `PageLayout` and `LandingLayout`, and a possible null at `admin/news/edit.astro:415`.
- Account review: 38 users, 2 admins, 9 live sessions at the time of the audit.

## Roadmap

- **Phase 1, done:** H1, H2, M1, M2, M7, L1–L10, L12.
- **Phase 2, this week (Cloudflare dashboard and DNS):**
  - M6: set minimum TLS to 1.2
  - turn on Always Use HTTPS
  - M3: fix SPF and DKIM, add DMARC
  - M4: remove the `ftp` record and cancel the Blacknight hosting
- **Phase 3, this month:**
  - M5: set up Cloudflare Access and remove unused editor accounts
  - L11: turn on DNSSEC and add CAA records
  - L13: turn on logs and set up backups
- **Phase 4, ongoing:**
  - run `npm audit` monthly
  - review accounts every quarter
  - renew `security.txt` before it expires
  - tighten the CSP if the build setup allows it

## Lessons

1. Never trust the editor's browser; sanitise on the server with a maintained library.
2. Leftover infrastructure (old hosts, DNS records, `workers.dev`) is unwatched attack surface.
3. Validate redirects by resolving them as a full URL, not with string checks.
4. Email security lives in DNS; without DMARC, anyone can borrow the domain.
5. Make dev-only shortcuts fail safe, with more than one condition.

## Reusable pre-launch checklist

- [ ] Every admin route checks the user's role before reading or writing
- [ ] Rich text is sanitised server-side with a maintained library; JSON-LD is escaped
- [ ] Login has per-IP and per-account rate limits, equal timing for failures, and safe redirects
- [ ] Logout and all state changes are POST-only
- [ ] Idle sign-out is on; sessions end when a password changes
- [ ] HTTPS is enforced, HSTS is set, and the minimum TLS version is 1.2
- [ ] Security headers and CSP are present on HTML pages
- [ ] SPF, DKIM and DMARC are set; CAA records exist; DNSSEC is on
- [ ] No leftover subdomains, old hosts or `workers.dev` copies
- [ ] `npm audit` is clean for anything that runs in production
- [ ] No secrets in git; `.gitignore` covers every env file
- [ ] Logs and backups are on, and a restore has been tested
- [ ] `security.txt` is published
- [ ] Admin accounts use MFA, and unused accounts are removed
