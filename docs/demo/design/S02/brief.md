# S02 device setup and readiness — screen brief

## Purpose

Give the operator one scrollable screen that checks the phone's setup state and exposes the exact next action for each incomplete requirement. This replaces the separate Shizuku setup (S03) and readiness/SIM selection (S04) routes.

## Audience and flow

- Audience: Android business operators entering from S01.
- Entry: the current M06 build opens directly to S02. M05 will connect S01 Continue to this real screen. Recheck relevant native/service/network facts when the screen opens and when the app resumes after Shizuku or Android settings.
- Layout: one mobile route with a compact status row per requirement. Rows may open Shizuku, an Android permission/settings page, an in-app selection/test action, or a retry; returning to S02 refreshes status.
- Exit: a checked row means only the named requirement has current evidence. M06 provides a Recheck action and no Continue control because the catalog route does not yet exist. M09 integrates Continue to its real catalog after every first check reaches a result or bounded deadline, even when setup is incomplete. Catalog browsing and actual API-backed actions that do not place calls remain available; do not offer an offline synthetic call or fabricated call outcome. Any live-call action remains gated by all required device evidence, approved G1 RX/TX evidence, and later call authorization. S02 never shows a call-ready summary while a required fact is unknown or blocked.
- Viewport: 390 × 844 dp reference, Android app content only; the checklist may scroll on small screens or larger font settings.

## Checklist evidence and actions

| Requirement | Observable evidence | Incomplete-row action |
|---|---|---|
| Shizuku installed | Android package query for the exact official Shizuku package; E02 confirms whether narrow package visibility is required. | If absent, open official install guidance. If the query errors, keep status unknown and offer retry plus package-visibility troubleshooting; never label an error as not installed. |
| Shizuku service running | Fresh live binder from the reviewed Shizuku API/provider, with binder-death listener. | Open Shizuku app/setup guide; on return check again. The user starts the service. |
| Djaveb authorized in Shizuku | Shizuku API reports this app's grant while the binder is live. | Explain access, then request permission only after an explicit tap. |
| Cellular telephony feature | M18 reports Android `FEATURE_TELEPHONY`. This is a radio/data system feature only. | If Android does not report it, show unsupported and explain that no app setting can change this result. If querying fails, offer retry/troubleshooting. Never infer an active SIM or call audio. |
| Active SIM selected | `SubscriptionManager.getActiveSubscriptionInfoList` reports visible active subscriptions; the operator selects the authorized business SIM. | After owner approval, request `READ_PHONE_STATE` just in time. If denied, show permission required/denied, not “no SIM.” If Android will not show the prompt again, offer an explicit app-permission-settings action with a rationale; never open settings automatically. Display only a minimal slot/carrier label; never collect phone number or ICCID. |
| Call audio received (RX) | Approved physical test receives the known remote signal through the intended cellular call path. | Show “Not tested.” The row action opens test requirements/instructions only; enable a functional test action only after an approved route and explicit test authorization exist. No setting or static permission proves RX. |
| Call audio sent (TX) | Approved physical test proves the known local signal reaches the remote endpoint through the intended cellular call path. | Show “Not tested.” The row action opens test requirements/instructions only; enable a functional test action only after an approved route and explicit test authorization exist. Speaker playback alone is not TX evidence. |
| Cloud API reachable | HTTPS request to the configured API origin returns the expected `/api/health` response. | Retry or open network troubleshooting. Label only API reachability; this does not prove device enrollment, D1/provider health, or a live control channel. |

## Truth and permission rules

- A semantic success-teal check appears only after the corresponding current evidence passes. Every non-passing row has a labeled action icon that opens its real setup, permission request, retry, troubleshooting explanation, or test instructions. A functional RX/TX test action stays unavailable until its route and authorization exist; M06 must not create or imply a call/media path.
- Keep loading, ready, action required, denied, error, unsupported, and not-tested states distinct. Stale results are never checked.
- Do not initiate a call automatically. RX/TX can become verified only after an owner-authorized physical test with an explicit user action and known remote endpoint. G1 remains the gate for live calls.
- Shizuku readiness means only fresh live binder plus this app's granted Shizuku permission. It does not prove cellular audio support.
- The existing API `/api/health` returns a static Worker `ok`; it proves only that the endpoint answered. Persistent device connectivity requires the later enrollment/heartbeat protocol.
- Do not emit phone numbers, ICCID, SIM identifiers, Shizuku package/permission detail, or device identifiers in analytics.

## Implementation references

- Android defines `FEATURE_TELEPHONY` as a telephony radio with data communication support; it is not proof of call audio. See the [PackageManager reference](https://developer.android.com/reference/android/content/pm/PackageManager#FEATURE_TELEPHONY).
- Android's [SubscriptionManager reference](https://developer.android.com/reference/android/telephony/SubscriptionManager) requires `READ_PHONE_STATE` or carrier privileges for the active subscription list.
- Android's [package visibility guide](https://developer.android.com/training/package-visibility/declaring) documents narrow package queries on modern Android versions.
- Shizuku's [wireless-debugging guide](https://shizuku.rikka.app/guide/setup/) says service startup repeats after reboot on Android 11+ and pairing is normally one-time. Its [API guide](https://github.com/RikkaApps/Shizuku-API) documents binder lifecycle, provider setup, and explicit permission requests; E02 audits the exact artifacts before use.
- Android requires `CAPTURE_AUDIO_OUTPUT` for voice-call uplink/downlink capture and reserves it for system components; see the [AudioSource reference](https://developer.android.com/reference/android/media/MediaRecorder.AudioSource) and [permission reference](https://developer.android.com/reference/android/Manifest.permission#CAPTURE_AUDIO_OUTPUT). Therefore RX/TX cannot be green based on configuration alone.

## Visual direction

![S02 one-screen device setup and readiness checklist](source.png)

Use the user-provided readiness list as the layout reference, grounded in the approved M04/S01 system: one dark graphite glass list panel, restrained white hairlines, purple setup actions, and the semantic success teal token. Keep the list compact and scannable; display setup-incomplete state and explicitly show that RX/TX need an approved G1 test route. The image is an illustrative sample state and is not evidence about the user's phone. The generated CTA retains slight tonal variation and the wordmark is concept-only; implementation uses the flat solid `#7C3AED` action token and approved brand assets only.

## Approval gate

The single-screen checklist target and required permission/dependency decisions are approved in [approval.md](approval.md). M06 implementation is recorded there; M06 remains partially verified until M09 adds real catalog navigation and the outstanding physical-device/staging evidence is collected.
