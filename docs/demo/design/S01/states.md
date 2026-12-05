# S01 welcome and language — state inventory

| State | Entry | Required behavior | Exit |
|---|---|---|---|
| Initial locale resolution | First launch | Resolve saved choice, then supported Android system locale, market default, and Arabic fallback in that order. Do not flash copy in a different locale. | Welcome content renders in resolved locale and direction. |
| Language selection | User selects Arabic, French, or English | Update translated copy and RTL/LTR alignment immediately; persist the explicit choice in app-private storage. | User may continue or choose another locale. |
| Restored locale | App is restarted after a choice | Load the saved language before rendering S01; do not infer from a browser header. | Welcome renders in the saved locale. |
| Prerequisite disclosure | Welcome content | Clearly identify the Android phone, user-selected Djaveb default-phone role, approved recipient for the supervised M20 POC01 call-control probe, and possible carrier charges. Shizuku is required only for later M19 RX/TX media tests. Make no unsupported compatibility promise. | User continues to S02 or exits the app. |
| Continue | User activates the single primary CTA | Navigate to the real S02 device setup/readiness checklist. Keep the button unavailable until that destination is implemented and integrated. | S02 owns TelecomManager/ROLE_DIALER call readiness, Shizuku diagnostics, M19 media evidence, SIM/network status, and recovery states. |
| Analytics | Locale-resolved S01 entry | Record one `onboarding_started` event per welcome-screen entry with `step: welcome` and the effective locale. A new process launch that shows S01 is a new entry; re-renders during the same visit do not duplicate it. The event contains no user-entered data. | Local debug analytics sink records or rejects the event according to its schema. |

All states require Arabic RTL and French/English LTR checks, screen-reader labels, 48 dp touch targets, small-screen layout, and readable text at larger font scales. Loading or storage errors must not silently select a false saved preference.
