# S06 state inventory

| State | Expected behavior |
| --- | --- |
| Initial | Blank order form, fictional-data warning, and call-unavailable disclosure. |
| Sample filled | Catalog sample values fill the fields; no network request is made. |
| Required or malformed value | Keep the form in place, mark the relevant field, announce its localized error, and focus the first invalid field after validation. |
| Schema boundary failure | Reject empty/overlong strings, malformed money, excess money precision, and quantity outside 1–99. |
| Unsupported or invalid catalog sample | Do not fill an approximate sample; explain that the sample could not be validated. Unsupported fields fail closed. |
| Validation succeeds | Show localized confirmation that data was not sent and no call started. |
| Back | Return to the catalog without starting work. |

Arabic uses RTL direction. French and English use LTR. Inputs can be traversed with the next/done keyboard actions, and all controls meet the 48dp minimum target.
