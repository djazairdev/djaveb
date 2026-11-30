# M06 dependency and artifact evidence

## Shizuku SDK

Resolved from the official Shizuku API coordinates at the approved pinned version:

- Direct: `dev.rikka.shizuku:api:13.1.5`, `dev.rikka.shizuku:provider:13.1.5`.
- Transitive from API: `dev.rikka.shizuku:aidl:13.1.5`, `dev.rikka.shizuku:shared:13.1.5`, and `androidx.annotation:annotation:1.3.0`.
- Transitive from provider: `dev.rikka.shizuku:api:13.1.5` and `androidx.annotation:annotation:1.3.0`.
- Transitive from shared: `dev.rikka.shizuku:aidl:13.1.5` and `androidx.annotation:annotation:1.3.0`.
- No Shizuku UserService, manager application code, or reference-project source was added.
- The four Shizuku POMs declare MIT. The official Shizuku-API MIT text is recorded in [the license notice](../../../licenses/third-party/shizuku-api/LICENSE-MIT.txt); the manager app license is separate.
- The official [provider manifest](https://github.com/RikkaApps/Shizuku-API/blob/master/provider/src/main/AndroidManifest.xml) declares `moe.shizuku.manager.permission.API_V23` and `moe.shizuku.client.V3_SUPPORT`. The provider manifest contributes only the matching `uses-permission` declaration and provider metadata. The merged app manifest does not define this permission or request broad Shizuku privileges; the exact SDK permission is included in the reviewed APK allowlist because it is required for the approved Shizuku API integration.

## SHA-256 of resolved Shizuku Maven files

Hashes below were computed from the Gradle-resolved artifacts and POMs in the local Gradle cache after `:app:assembleDebug` succeeded.

| Coordinate file | SHA-256 |
|---|---|
| `dev.rikka.shizuku:api:13.1.5` AAR | `4def9bde498ef8626614c2fc5db9af4749c86f16f6c33e3f5658d35e70bab59b` |
| `dev.rikka.shizuku:api:13.1.5` POM | `1e9d3b6f3a9b95580433f0486f3debb84c42f250e1fdc43a9fdcf121e14bd751` |
| `dev.rikka.shizuku:provider:13.1.5` AAR | `b0f18cd9812464ec171c53cac93a819fe411718a3965c311f01eb4de265381b3` |
| `dev.rikka.shizuku:provider:13.1.5` POM | `3413e9812ea3c3842212aa6eb04b8a785dfc25a2e114a972a0cead1ca003cd46` |
| `dev.rikka.shizuku:shared:13.1.5` AAR | `4659642c9339be0a26e9c65bb8648f7ad6d8f4a465f557993ccbc78802381635` |
| `dev.rikka.shizuku:shared:13.1.5` POM | `90a416caf523964cec3e533c0f2e9a96ecd5edc0f66888758fd80c285a2f1f7e` |
| `dev.rikka.shizuku:aidl:13.1.5` AAR | `33fe7191cdd69fcb66d649264f3b0c47acb2f3d6343afc05b98dbbff6f221963` |
| `dev.rikka.shizuku:aidl:13.1.5` POM | `068afe284102d3629562e6807423f6d1c8a4eb3dfa62fe241c7163633daaef3a` |

## Build and integration limits

- Gradle debug build resolved and compiled the Shizuku bridge successfully.
- The build's resolved dependency report also includes pre-existing Expo/Kotlin artifacts. This record focuses on the newly introduced Shizuku dependency graph.
- The release APK permission allowlist includes the provider's exact `moe.shizuku.manager.permission.API_V23` SDK declaration and READ_PHONE_STATE. The manifest does not define API_V23 or request any Shizuku manager/system signature permission. The APK permission checker passes.
- On the API 35 arm64 emulator, the actual readiness UI reports the exact Shizuku package is not installed, service is not running, app permission is unknown, telephony feature is present, SIM listing is awaiting READ_PHONE_STATE, and RX/TX are not tested. This is an emulator absent-Shizuku negative path; no permission request was triggered because the rationale action was not confirmed.
- The live staging `/api/health` smoke remains unverified: `curl` failed with DNS resolution error 6 (`Could not resolve host: staging.ksarjs.com`). The local API Worker `/api/health` integration passes in Miniflare/workerd.
- No physical-device Shizuku lifecycle/grant/SIM observation has been captured, and the emulator does not establish behavior on the user's phone.
- The app has no template/catalog route yet. Catalog continuation remains a downstream integration gate for M05/M09; this screen does not add a placeholder route.
