# S05 state inventory

| State | Entry | UI and behavior | Recovery / exit |
|---|---|---|---|
| Loading | Catalog route mounts or retry is tapped | Show a labeled progress indicator and localized loading text. | Request completion, failure, or leaving the route aborts or invalidates stale work. |
| Populated | Typed API returns catalog entries | Show trial allowance only when present, a clear unavailable call notice, the featured first template, and remaining templates with localized descriptions and server availability. Rows have no call action. | Back returns to S02. A future detail route requires its own approved implementation. |
| Empty | Valid API response contains no entries | Show localized empty copy; do not imply that a template exists. | Back returns to S02. The current Worker publishes the four W03 entries. |
| Unavailable template | A template's route, executor, or required capability lacks verified evidence | Show localized “Unavailable” status. No action is attached to the card. | Availability changes only when server evidence changes. |
| Quota unavailable | API has no quota source | Show “Trial allowance unavailable”; do not show a numeric balance. | A future quota service must provide validated actual allowance data before the number changes. |
| Error | Network, HTTP, or response-schema validation fails | Show a localized alert and 48 dp retry control. Do not fall back to local catalog data. | Retry issues a fresh typed API request. Back returns to S02. |
| Arabic RTL | Locale is `ar` | All labels and card copy use RTL direction; back chevron mirrors. | Locale change is picked up from the app-level locale state on next render. |
| French / English LTR | Locale is `fr` or `en` | All labels and card copy use LTR direction. | Same as Arabic. |

All interactive controls have accessible labels and at least 48 dp touch height. Card rows are informational and are not announced as buttons. No call, receptionist, or quota action is represented as ready.
