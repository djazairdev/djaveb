# S07 state inventory

| State | Expected behavior |
| --- | --- |
| Entry | Available only after S06 local validation succeeds and the catalog entry has valid `unavailable` availability. S07 receives no template or form payload. |
| Unavailable | Show the localized unavailable status, explain that nothing was sent and no call started, and provide only a return-to-catalog action. |
| Available, unknown, malformed, or missing availability | Do not enter a positive call flow. Stay on S06; no destination, consent, or call action is exposed. |
| Return | Navigate to the API-backed template catalog. The user may reopen the order form there. |
| Insets unavailable | Reserve safe scroll space and show the localized inset fallback notice. |

Arabic uses RTL direction; French and English use LTR. Status is announced to assistive technology and the return action has a 52dp minimum height.
