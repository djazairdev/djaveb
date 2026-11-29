# ISO 4217 currency fallback snapshot

The shared currency validator uses `Intl.supportedValuesOf('currency')` when the runtime provides it. Hermes on supported Android builds may not implement that API, so the validator falls back to the checked-in alphabetic codes in `libs/core/src/iso-4217-currency-codes.ts`.

The fallback is a snapshot of SIX, the ISO 4217 Maintenance Agency, **List One: Current Currency & Funds**, XML published **2026-09-17**. The snapshot contains 178 distinct alphabetic codes with a `Ccy` entry. The list includes current currency and funds codes, including ISO special codes; historical-only codes are excluded. Validation remains exact and case-sensitive, so a well-formed but unlisted code such as `ZZZ`, lowercase input such as `dzd`, and historical `BGN` are rejected by the fallback.

Source: [SIX Financial Data Standards — current List One XML](https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml). SIX identifies itself as the ISO 4217 Maintenance Agency and publishes this list as the current currency and funds list.

Refresh the fallback from the published List One when Android Hermes or other supported runtimes lack `Intl.supportedValuesOf`. Keep the published date and code count current, and retain tests for runtime-supported and fallback paths.
