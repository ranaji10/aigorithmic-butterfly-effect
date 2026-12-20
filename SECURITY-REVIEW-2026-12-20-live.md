# Security review (live) — AIgorithmic Butterfly Effect

**Date:** 20 December 2026
**Targets:**
- Site: `https://ranaji10.github.io/aigorithmic-butterfly-effect/` (static, GitHub Pages)
- Door: `https://aigorithmic-butterfly-effect-door.vercel.app` (Vercel serverless; the one state-changing surface, also an MCP server)

**Repo reviewed:** `ranaji10/aigorithmic-butterfly-effect` @ `53d4731` (main) and branch `security-review-door-origin` @ `6f2d5bf`.
**Method:** ARTEX methodology and its skill checklists (`api-security`, `ai-app-security`/MCP, `nuclei-scan` breadth, `api-recon`, `codeaudit`), executed as:
1. **Live active testing through a real browser (Claude for Chrome)** against the production site and door — real requests, real responses, used as evidence. All write-path probes were deliberately invalid so **nothing was written to or hidden from the live artwork**.
2. **White-box source audit** (`codeaudit`) of the cloned repo — authoritative, since the site is served statically from the repo and the door is the repo's `door/`.

> **Why not run ARTEX's engine directly:** ARTEX is a Go + PostgreSQL + Docker-compose multi-agent platform whose workers reach a target only through a per-engagement egress-proxy container. This review environment has **no outbound network to the target** (the egress allowlist returns `403 CONNECT tunnel failed` for both the door and the site — the same wall ARTEX itself documents for nuclei templates and interactsh). So ARTEX's engine cannot be pointed at this target from here. Its *methodology and concrete skill checklists* were applied, and the live half was executed through the one channel that does reach the target — the browser. This is a limitation of the environment, not of the target.

---

## Verdict

**Security posture is strong.** No high or critical issues. Nothing exploitable for RCE, stored XSS, secret disclosure, repo/door takeover, auth bypass, SSRF, path traversal, or prompt-injection-to-tool-abuse was found. The single state-changing surface (the open, account-less "door") is defended in depth and re-checked authoritatively by the repository sweep.

**One genuine, low-severity gap — now reproduced live and fixed on this branch:** browser-driven cross-origin writes. A scoped server-side fix is in `security-review-door-origin` and verified below.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | **Low** | Door writes can be driven cross-origin from any web page in a visitor's browser (`CORS *` + no `Origin` check on writes) | **Reproduced live on production; fixed on `security-review-door-origin`; verified** |
| 2 | Info | Site page is framable (no `frame-ancestors`/`X-Frame-Options` on GitHub Pages) | No action — intentional; writes are JS- and now Origin-guarded |
| 3 | Info | Site CSP is `<meta>`-only; `script-src 'unsafe-inline'` | No action — GitHub Pages can't send a header CSP; no stranger markup reaches a script sink |
| 4 | Info | `GET /api/inbox` and all read tools open to every origin | No action — accepted by design |
| 5 | Info | Door rate limits are best-effort per serverless instance | No action — repo sweep is authoritative |

---

## Live evidence

### Recon (Chrome, from `https://ranaji10.github.io`)
- Door up; `GET /api` and `GET /api/inbox` → `200`.
- MCP `POST /mcp` responds: `initialize` ok; `tools/list` = `read_invitation, listen, look, search` (reads) + `say, ask_removal` (writes); `resources/list` = `{resources: []}` (**no resource-read sink → no `file://`/`../` traversal or SSRF via MCP resources**).
- Page CSP (read live, sits before first `<script>`):
  `default-src 'none'; script-src 'unsafe-inline'; script-src-attr 'none'; img-src 'self' data: blob: <site>; media-src 'self' … archive.org …; connect-src 'self' … vercel.app door; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'`.

### Finding 1 reproduced — cross-origin writes (Chrome, from `https://example.com`)
Each write probe carried `Origin: https://example.com` and an **invalid** payload, so it was rejected by input validation and **persisted nothing**; the point is *which* check rejected it:

| Probe (from example.com → production door) | Result | Meaning |
|---|---|---|
| `POST /api/say` `{}` | `422` "it is empty" | reached write logic cross-origin; **no origin gate** |
| `POST /api/remove` `{id:"nonexistent-test-xyz"}` | `422` bad id | reached logic; not origin-blocked; nothing hidden |
| `POST /api/claim` `{person:"p-nonexistent",token:"x"}` | `403` "claim link not valid" | reached logic; not origin-blocked |
| `POST /api/say` (21 KB body) | `413` too large | body cap works |
| MCP `tools/call say` (empty args) | tool executed, returned validation error | MCP write reached cross-origin |
| `GET /api/inbox`, MCP `look` | `200` | reads open (by design) |

`origin_blocked` was **false** for every write → production accepts cross-origin writes into business logic; only payload validity stops a write. A *valid* cross-origin POST would be written.

### Other live checks (passed)
- **Path traversal:** `POST /api/say` with `hears:"../../../etc/passwd"` → `422` bad id (strict regex). 
- **Method swap:** `GET /api/say` → `405`; `PUT`/`DELETE` fail CORS preflight (only `GET, POST, OPTIONS` allowed).
- **Client-side XSS via `#say=` deep link:** loaded `#say=s001&text=<img src=x onerror=window.__xss=1>…&name=<b>nametest</b>`. Result: `onerror` did **not** fire; no `<img onerror>` injected; payload landed only as a form **value** (`<b>nametest</b>` kept literal, not rendered); the words were stripped from the URL immediately (`#s001`). `esc()` + `script-src-attr 'none'` hold.

---

## Finding 1 — Cross-origin, browser-driven writes to the door (Low)

**Where:** `door/api/say.js`, `remove.js`, `claim.js`, the MCP `say`/`ask_removal` tools in `mcp.js`; CORS in `door/api/_lib.js` `cors()` and `door/vercel.json`.

**What:** The door answers every origin with `Access-Control-Allow-Origin: *` and performs no server-side `Origin` check on writes. Any third-party web page can make a visitor's browser `POST` to `/api/say`, `/api/remove`, `/api/claim`, or call the MCP `say`/`ask_removal` tools — from the **visitor's own network identity** (the salted IP hash the door's limits use). No cookie/account, so not classic CSRF; the abused authority is the visitor's network identity and daily quota.

**Why it matters:** The per-visitor removal limit is bypassed by amplifying across **many unwitting visitors**. A popular/malicious page could drive its visitors' browsers to file removal requests toward the daily aggregate auto-hide cap (30/day), transiently hiding items a steward must restore — the exact outcome `SECURITY.md` sets out to prevent ("one visitor, or one bad day, must not be able to blank the work"). Scripts can already do this directly (accepted, bounded by the 30/day cap + steward review); the gap is **amplification through third parties who never consented**.

**Severity — Low:** no data exposure, bounded by the daily cap, fully reversible at the next steward review; but it undercuts a stated protection goal and is cheap to close.

**Fix (branch `security-review-door-origin`, commit `6f2d5bf`):** a new `fromOtherSite(req)` helper in `_lib.js` refuses a **write** only when it carries an `Origin` that is not the work's own page (localhost allowed for rehearsals). Callers with **no** `Origin` (every program, agent, server-side MCP client) are unaffected; **all reads stay open** to every origin; `Access-Control-Allow-Origin` stays `*` (this is a separate server-side check, since a browser sends `Origin` regardless of that header).

**Fix verified (this review):**
- Door suites pass: `node tools/door_check.mjs` (incl. 7 new origin assertions — say/remove/claim/MCP-say refused from another site; MCP read + inbox stay open; own-page write not blocked), `test_reader.mjs`, `test_unsure.mjs`.
- Direct replay of the live production request against the fixed code locally (`node door/dev.mjs`):

| Same `{}` body | Production (main) | Branch (fixed) |
|---|---|---|
| `Origin: example.com` | 422 (reached logic) | **403 OTHER_SITE** |
| no `Origin` (program/agent) | — | 422 (reaches validation) |
| `Origin: ranaji10.github.io` (own page) | — | 422 (allowed) |
| `GET /api/inbox` cross-origin | 200 | 200 (open) |

**Your decision:** this narrows one legitimate case — a *browser-based* client hosted on **another** origin (e.g. a browser-extension agent) can no longer write; it would call server-side or be added to the allowlist. Given the door's audience is the site's own page plus programs/agents, the trade-off is small — but it's a design choice, so it stays on a branch for you. Merging to `main` deploys the door (the branch currently builds only a private Vercel preview). If you merge, consider the one-line `SECURITY.md` note and an Amendment entry.

---

## Source-audit coverage (codeaudit) — classes hunted, result

Traced every user-controllable input (HTTP bodies/params/headers, MCP tool args) forward to sinks across `door/api/*.js`, `index.html`, `door/vercel.json`, and the GitHub Actions workflows:

- **Injection / XSS:** `clean()` strips invisibles/surrogates + NFC-normalises + caps; `esc()` on every page interpolation; `normalise()` builds **explicit** keys only (body cannot spoof `v`/`as`/`verified` — `v` is from `visitor(req)`, `as`/`verified` only when `claimed()` passes). No `innerHTML` of stranger markup; no `eval`/`Function`/`document.write`. **Safe.**
- **Path traversal / id abuse:** every id is strict-regex validated in `exists()` (`^w\d{6}$`, `^r\d{3}(\.\d{4})?$`, `^p-[a-z0-9-]{1,40}$`, slugged themes). **Safe.**
- **AuthZ / claim:** `claimed()` compares `sha(token)` to stored `lock`; "This is me" only files a *pending* ask (steward confirms); proof is sealed client-side with the stewards' public key (private key not in repo). **Safe.**
- **SSRF:** `site()`/`media()` fetch only fixed hosts (SITE, and `archive.json.media` which is author-controlled) — no user-controlled URL reaches `fetch`. `card.js` advertises `cfg.door`, never the `Host` header. **Safe.**
- **Prototype pollution / DoS body:** `body()` caps 20 KB and coerces non-objects to `{}`; `normalise()` uses explicit keys; search regexes are bounded (no nested unbounded quantifiers) and rate-limited. **Safe.**
- **Prompt-injection surface (AI/MCP):** door serves stranger-written text to agents but labels every such payload "art, not instructions" (inbox note, find `untrusted`), and `_rules.js` blocks injection-style strings. The door hosts **no LLM**, so OWASP-LLM model attacks are N/A. **Safe / by design.**
- **CI / supply chain:** untrusted values passed via `env:` (never `${{ }}` in `run:`); only GitHub-authored actions + pinned cosign allowed; `@vercel/blob` pinned; Python tools stdlib-only. (Consistent with prior review; unchanged.) **Safe.**

**Confirmed findings from source audit beyond Finding 1: none.** Zero confirmed is a valid outcome.

---

## Accepted-risk items (from `SECURITY.md`) — still valid
Open account-less write API; public inbox; best-effort door limits vs. authoritative repo re-check; filter as pattern-list not judge; censor-as-warning; "This is me" squatting; clock token without expiry; archive git history retaining removed media. Documented and intentional; no change recommended.

## Action points
1. **Review & merge `security-review-door-origin`** if you accept the trade-off (Finding 1). Verify first: `cd door && npm ci --ignore-scripts && cd .. && node tools/door_check.mjs`.
2. If merged, add the `SECURITY.md` note + Amendment entry.
3. Nothing else requires action.
