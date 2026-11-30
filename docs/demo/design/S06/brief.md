# S06 — Order template input

## Purpose

Let the operator review a fictional order-confirmation input using the actual M09 catalog metadata and W10a shared input schema. S06 validates only; it does not submit a request, create a workflow run, or make a call.

## Required behavior

- Open only the implemented `order-confirmation` template from its S05 card, even while call availability is unavailable.
- Render fields from the API catalog metadata and use the shared `OrderConfirmationInputSchema` through `libs/api-client`.
- Provide a sample-fill action sourced from that catalog entry; reject invalid or unsupported sample metadata.
- Validate required values, malformed localized numbers, money precision and bounds, quantity bounds, string bounds, and unexpected/missing schema fields.
- Display localized field errors, an explicit fictional-data warning, and a persistent disclosure that calls are unavailable and none will start here.
- Support Arabic RTL and French/English LTR, keyboard traversal, screen-reader labels and error announcements, and touch targets of at least 48dp.
- Keep every result local to the form. A successful validation message must say that data was not sent and no call started.

## Exit criteria

Focused form and navigation tests pass; mobile, i18n, and API-client type, test, and lint targets pass; an Android build is checked when tooling permits. Record native visual evidence or its exact blocker in [qa.md](qa.md).
