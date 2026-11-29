# S02 screen approval

- **Status:** APPROVED FOR IMPLEMENTATION — 2026-11-28.
- **Source target:** [source.png](source.png), revised to a single device setup/readiness checklist based on the user's reference image.
- **Approved shared system:** [M04 approval](../system/approval.md); use M04 dark glass and purple setup actions with semantic success teal only for confirmed checks.
- **Approved scope:** one scrollable screen for exact Shizuku installation, live service and this app's grant, cellular capability, active SIM selection, RX/TX evidence, and real Cloud API reachability; each incomplete row has an applicable setup, permission, retry, troubleshooting, or test-instructions action.
- **Illustrated sample state:** sample values only; no check in the visual is evidence about the user's phone. In production, each status is populated only from current native/API/test evidence.
- **Truth limits:** RX/TX remain not tested until approved physical evidence passes; Cloud API reachable does not mean device enrolled or ready for calls. No global “ready for calls” status before G1 and the relevant authorization gates.
- **Visual implementation note:** Use the shared semantic success teal for verified rows and flat solid `#7C3AED` for the primary action. The generated CTA retains slight tonal variation; it and the wordmark are concept-only, and implementation uses approved brand assets only.
- **Owner decisions:** approved requesting `READ_PHONE_STATE` only after an in-app rationale and explicit tap; approved the official Shizuku API/provider 13.1.5 SDK after E02 artifact/license review; approved adding the existing `@djaveb/api-client` and `@djaveb/i18n` workspace packages. Mobile API origin is fixed to `https://staging.ksarjs.com` with a bounded request and no same-origin or localhost fallback.
- **Owner decision:** Approved the single-screen target and listed permission/dependency choices on 2026-11-28; no further owner design approval is pending.
- **Remaining evidence gates:** The API 35 emulator absent-Shizuku negative path passed. Physical-device Shizuku grant/SIM lifecycle validation and live A01 staging health smoke remain outstanding; do not treat them as passes.
- **Independent design review:** Implementation review is tracked separately from owner design approval; no pending owner selection blocks implementation.
- **Code gate:** Owner design, permission, SDK, and workspace-package decisions are approved. M09 has integrated Browse templates to the real catalog after both initial checks resolve or time out. M06 remains PARTIALLY_VERIFIED while physical-device and staging evidence are outstanding.
- **Owner response:** Approved the single-screen target and the listed permission/dependency choices.
