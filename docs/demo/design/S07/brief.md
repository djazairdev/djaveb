# S07 — Call availability review

## Purpose

Show the unavailable-only M11 branch after S06 has successfully validated its fields locally. The screen uses the availability state already returned by the M09 API catalog and provides a safe route back to the template catalog.

## Required behavior

- Open only after successful S06 local validation and a structurally valid API-backed `unavailable` result for the selected template.
- Fail closed for `available`, unknown, malformed, or missing availability data. The app has no verified call route or server authorization.
- State clearly that calling is unavailable, no details were sent, and no call started.
- Keep the S07 route payload-free. Do not transfer or retain the S06 form draft, sample input, destination, consent, or call state in S07.
- Offer only a safe return to the template catalog. The order template can be reopened from there.
- Localize all copy for Arabic RTL, French LTR, and English LTR, with accessible labels, status announcement, and actions of at least 48dp.

## Explicit boundary

This is only the unavailable branch. Full M11 destination entry, consent, masking, authorization, and call action remain gated on A07/A08 and W06 provider-route evidence. S07 has no call or mutation API and does not imply that a local input check authorizes a call.

## Design direction

Inherit the approved M04/M05 dark-purple mobile system and the S05/S06 card and disclosure treatment. No separate visual option or new user selection is claimed.
