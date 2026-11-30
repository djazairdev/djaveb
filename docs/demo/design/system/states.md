# Screen and page state inventory

This is the shared M04 state inventory. It guides screen-specific design tickets; it does not claim these states are implemented. Each later screen ticket must create its own brief, source target, state sheet, approval, and rendered QA evidence before release.

All surfaces support Arabic RTL, French and English, readable numbers/IDs, accessible focus and screen-reader semantics, and loading, failure, and recovery states where they apply. Use bottom sheets for contextual choices; do not hide the primary safe action or imply success without evidence.

| ID | Purpose and audience | Entry → exit | Primary action | States and acceptance |
|---|---|---|---|---|
| S01 | Welcome and language for a new or returning operator | Install/open → device setup/readiness checklist | Continue to setup | First/returning visit, saved language or supported Android system locale as initial preference, then market default and Arabic fallback, explicit language choice, prerequisites, call-mode disclosure; no account gate and no browser `Accept-Language`. |
| S02 | One-screen device setup and readiness checklist | Welcome → template catalog after each initial check resolves or times out; live calls remain gated | Resolve an incomplete row, recheck all statuses, or continue to catalog | Shizuku installed/service/permission, cellular feature, active SIM/selection, RX/TX physical test evidence, Cloud API reachability; current evidence only, unknown/not-tested/unsupported distinct from pass. An incomplete setup does not block catalog browsing or actual API-backed no-call actions. |
| S03 | Merged into S02; stable ID retained, no separate route | No separate entry or exit | None | Former Shizuku setup states are covered by S02; do not reuse this screen ID. |
| S04 | Merged into S02; stable ID retained, no separate route | No separate entry or exit | None | Former readiness/SIM-selection states belong to S02; do not reuse this screen ID. |
| S05 | Home and workflow catalog | Readiness checklist → template detail/settings | Browse an available workflow | Loading, populated, empty, unavailable template, quota state, error; catalog browsing does not imply call readiness, actual call actions stay gated, show actual allowance, use bento only for dense metrics. |
| S06 | Collect validated workflow inputs | Catalog → review | Continue to review | Empty, editing, invalid, valid, sample-filled; use fictional examples, explain errors, never request real patient/order records. |
| S07 | Review call details and capture explicit consent | Inputs → authorized call or back | Confirm the authorized test call | Review, missing consent, invalid/unverified destination, denied authorization, authorized; mask destination, show costs/AI disclosure, no live action before server authorization. |
| S08 | Show actual call progress and stop control | Authorized call → result | Stop call | Starting, connecting, connected, unknown, disconnected, stopped, technical failure; reflect actual device/provider state, keep stop visible, no fake waveform or success. |
| S09 | Explain the terminal outcome | Actual call completion → history or new run | Review the actual result or start a new explicit run | Verified outcome, cancellation, technical failure, unknown; product UI displays only actual backend/device outcomes and never presents test fixtures or model guesses as a call result. |
| S10 | Show minimal recent call history | Result/catalog → selected result | Open a recent result | Loading, empty, populated, unavailable, error; scoped records only, no raw transcript by default, clear local data as specified. |
| S11 | Collect optional feedback or pilot interest | Result/settings → confirmation | Submit voluntarily | Not started, editing, invalid, consent, submitting, durable success, retry/error; no lead content in analytics and no fake success. |
| S12 | Language, privacy, help, and device controls | Any main route → prior route or support | Change one setting or request help | Current language, connected/disconnected/revoked device, paused, help available/unavailable, privacy request pending/success/failure; local stop/disconnect must reconcile offline. |
| S13 | Recover from blocking conditions | Owning flow → safe recovery route | Take the next safe recovery action | Quota exhausted, denied permission, unsupported device, network loss, update/reboot required; no auto-dial, show a recovery path, use bottom sheet unless the task truly blocks the full screen. |
| L01 | Explain the product and current release state to a business visitor | Landing → download or access request | Try the demo when released; otherwise request access | Pre-release/released, Arabic RTL/FR/EN, real proof available/unavailable; no unsupported claims, fake endorsements, or fake call proof. |
| L02 | Provide the approved app download and setup instructions | Landing → install/help | Download the current approved release | Available, blocked, unavailable, stale version, checksum visible, download error; show only verified package, signature, version, requirements, and recovery instructions. |
| L03 | Collect optional pilot interest | Landing → durable confirmation | Submit pilot request | Blank, editing, invalid, consent, submitting, durable success, failure/retry; collect minimum qualified information and keep marketing consent separate. |
| L04 | Receive feedback or support requests | Footer/help → confirmation | Submit a support request | Category, sanitized description, optional reply contact, validation, submitting, durable success, failure; discourage sensitive attachments and never leak text into analytics/URLs. |
| L05 | Explain privacy, terms, data rights, and acceptable use | Footer → related page or support | Open the relevant legal/data-rights information | Localized content, loading, missing/unreviewed page; publish only reviewed operational disclosures and provide a safe fallback. |
| L06 | Confirm durable form outcomes and recover from missing pages | Form/error/unknown URL → useful route | Continue, retry, or return | Durable success, failure, retryable, 404; never claim success before persistence and provide one clear next step. |

## Cross-screen interaction rules

- A primary action is visible and reachable in the thumb zone. Secondary actions are quieter and do not compete.
- The floating glass dock is for main navigation; transient decisions and details use partial bottom sheets, not full-screen modal dialogs.
- Inline AI nudges reference the current observed state and have a clear reason/action. They never become generic chatbot bubbles.
- Bento tiles summarize real readiness or usage data. They do not become a card for every feature or a substitute for a readable list.
- Product UI displays only actual backend/device state; test-harness synthetic records and adapter results never appear as an app call or count as product completion.
