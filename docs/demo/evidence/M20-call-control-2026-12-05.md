# M20 supervised call-control evidence — 2026-12-05

## Scope

The founder authorized one additional, one-shot M20 call-control test on the founder-managed OPPO CPH2203 using Djezzy SIM 1 and the previously approved owner-controlled destination. The call recipient confirmed readiness and answered promptly. The recipient was asked to remain silent. This test did not use AI, an AI provider, audio capture or injection, recording, transcripts, SMS, staging APIs, or visitor dispatch. No retry was attempted.

## Preflight and preservation

- Installed debug app: `dev.djaveb.app`, version `0.1.0`; the OPPO reported Android 13/API 33.
- Djaveb held Android's default-dialer role. The debug screen reported local call readiness, and its dialer showed Djezzy for the selected human-visible SIM slot 1.
- The final confirmation showed the previously approved destination and Djezzy SIM 1. The number was entered only in the transient UI and is not included in this record.
- Before opening the debug readiness screen, the production ledger was schema v1 with one completed historical attempt. The app migrated it to schema v2, retained one row in `call_attempt_v1_archive`, and copied that row into the v2 ledger as `ended_confirmed`. No ledger reset or history deletion occurred.

## Result

Android Telecom recorded one outgoing Djezzy call:

| Event | Africa/Algiers time |
| --- | --- |
| Telecom dialing | 16:53:16.388 |
| Telecom active (answered) | 16:53:29.437 |
| Telecom disconnected | 16:55:15.238 |

Telecom's dialing-to-disconnected interval was 118.850 seconds; answer latency was 13.049 seconds, and connected duration was 105.801 seconds. The monotonic ledger records dispatch at `1330085816` ms, a watchdog `disconnect_requested` event with reason `total_deadline` at `1330205059` ms, and `finished` / `ended_confirmed` at `1330205080` ms. Thus the recorded deadline request occurred 119.243 seconds after dispatch, and terminal confirmation followed 21 ms later. Telecom's local disconnect record and the ledger's deadline/terminal events agree. A manual end-key command was issued after Telecom had already recorded disconnection; it did not end this call.

The watchdog ended this call within the 120-second total limit on this handset/build. The 30-second unanswered timeout was not exercised because the recipient answered in about 13 seconds. This single run does not prove recovery after process death/reboot, behavior on other OEMs, or repeated-call reliability. No additional call is authorized without fresh approval.

The existing `call_attempts.db` is now schema v2 with the v1 archive retained and the new attempt in `ended_confirmed`. The call destination is not stored in the app ledger. No identifiers or phone numbers are copied into this evidence.

## Operational note

During the run, Android logcat emitted two `SQLiteConnectionPool` leaked-connection warnings for `call_attempts.db`. The call still reached the confirmed terminal state, but this resource-lifecycle warning must be investigated before claiming repeated-run reliability. It was not changed as part of this test.
