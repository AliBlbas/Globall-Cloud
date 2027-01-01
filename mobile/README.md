# Globall Cloud for Android, iPhone and iPad

One install offers a customer account, staff sign-in, public tracking and branch contacts. It uses the existing Globall Cloud service. No mobile database, service key, seeded user, bundled staff password or offline queue is required. **The account screens connect to live data.** Use isolated reviewers and non-operational test data when validating a release.

## What ships

| Surface | Responsibility |
| --- | --- |
| [Home screen installation](https://globallcloud.com/) | Existing web app with the original sign-in, tracking tab, language controls and staff link |
| `android/` | Android Studio app, API 28 or later, target 36, Java, AndroidX Activity and ZXing core |
| `ios/` | Xcode app for iOS and iPadOS 17 or later, SwiftUI, WebKit and AVFoundation |
| `shared/` | Three-language content, public configuration generator and offline bridge checks |

### Direct launch

Open `https://globallcloud.com/`. The app keeps the existing visuals and the website’s language selector. The original **کۆنسۆڵی ستاف** link in the sign-in footer opens the existing `/staff` page in a separate profile. Tap Back on Android or swipe from the left edge on iOS to leave the console. Save your changes first. Returning to the customer portal does not sign out staff.

After first launch, supported devices offer optional shortcuts by long-pressing the app icon. Staff, public tracking with camera, branch contacts and the device lock use the device language. Shortcuts depend on launcher support. The site's sign-in page and tracking tab work independently of these shortcuts. Safari and Chrome can also install the existing web app using the operating system's Add to Home Screen command.

Keep Android System WebView up to date for account access. The account pages use Object.hasOwn, and staff sessions require AbortSignal.timeout. The minimum supported Chromium engine for these screens is 103. A device still reporting an older Chromium engine offers an update hint and a user-initiated link to the corresponding sign-in page in a separate browser. Public tracking and branch information run independently. Browser sessions use their own storage. Sign out there separately on shared devices.

The web build publishes the `app/` web assets. It excludes the native projects, signing material and install artifacts. The app shell uses a native camera scanner for public tracking, native tracking results, an offline branch directory, contact and map links, a system share sheet and optional device authentication. The full customer portal and staff console use the existing HTTPS service, with live authorisation, branch permissions and staff verification. Warehouse scan and photo intake stay on those staff screens.

### Account and data boundaries

- Customer and staff open separate website data stores. Android uses a private process and a WebView data directory per role. Apple uses two persistent website identifiers. Changing the selected role never copies credentials or grants privileges. Leaving a screen keeps its existing session. Log out of **both** workspaces before handing over a shared device.
- Optional account lock asks the OS to verify the device owner. It does not change online sign-in, multi-factor checks or staff permissions. Anyone authorised to unlock that device can pass this additional check.
- The public tracker accepts a number or a supported Globall Cloud tracking link. It never launches arbitrary scanned URLs. Review the proposed number and tap Search. The query sends the number to the existing public tracking endpoint. Customer codes need account sign-in. Both native trackers use the delivery proof step or timestamp even if a shipment still carries an older status. A cancellation takes precedence.
- Only allow camera, location or files when performing the relevant task. The public scanner reads the barcode locally. Staff intake may store photos with the parcel. Dispatch can request an accurate or approximate point while in use. No background location service is registered.
- A user opens a system chooser for each share. Check the intended recipient, group and customer code. System hand-off cannot prove delivery. A batch supports at most 25 files and 48 MiB through the native fallback. The cargo workflow can split a larger receipt into batches. Android grants temporary access to selected files and prunes stale cache files. iOS clears temporary files on completion or dismissal.
- Staff can preview a receipt, carton labels or an invoice before printing. The active page and the reserved print window both use the system print dialog. The generated document travels in bounded chunks of 48 KiB, up to 12 MiB in total. It opens in a separate layout view without network or script access. The native app never chooses a printer or automatically sends a job. Recheck the printer, paper size and scale for thermal labels. If a run exceeds the limit, split it or print from the browser.
- Public pages are available for [privacy](https://globallcloud.com/app/privacy/) and [account deletion](https://globallcloud.com/app/delete/). Use the dedicated link on the deletion page to open the request form. Normal portal visits do not add controls. The signed-in form uses the existing authenticated support channel and starts a new thread only on confirmation. No records are automatically erased. If a response cannot be verified, check Messages before contacting support. Before release, operations must confirm the identity check, deletion procedure, time estimate and record-specific retention requirements.

## Building and checking a change

From the repository root, use Node 22 or later and Python 3.

```sh
python3 mobile/shared/prepare.py --check
node mobile/shared/checks.mjs
npm run build
npm run test:contracts
npm test
```

For the browser checks, use the existing Playwright setup and a local build. Run `bash scripts/test-warehouse-release.sh` to check both engines. The mobile print test uses synthetic staff actions with simulated operating system messages. It checks the barcode graphics, logo pixels, receipt and invoice rendering, page counts in Chromium, cancellation and a page that was closed before printing. A physical printer still requires a device test.

Edit `shared/labels.json` for text and the Android assets copy of `share.js` for bridge changes. Run `python3 mobile/shared/prepare.py` to regenerate both language files, the two public tracking configurations and the iOS bridge asset. The generator reads only the website's publishable client configuration. Review changes before committing. The browser suite `tests/mobile-app.browser.mjs` runs with the warehouse release harness and synthetic sessions. It covers account isolation, installation, small screens, languages, consent, ambiguous replies, offline recovery and logout.

### Android Studio

Use a JDK compatible with the Android Gradle Plugin (17 recommended), Android SDK Platform 36 and Build Tools 36.0.0. Open `mobile/android` as a project. The checked-in wrapper pins Gradle 8.13 by SHA-256. Dependencies are from Google Maven and Maven Central.

```sh
cd mobile/android
./gradlew :app:testDebugUnitTest :app:assembleDebug :app:assemblePreview :app:bundleRelease :app:lintRelease
```

On Windows use `gradlew.bat`. Debug has the suffix `.debug`. Preview is a non-debuggable build with the suffix `.preview`. Sign preview APKs with a separate test key. Preview, debug and production installations do not share account sessions. The release bundle in `app/build/outputs/bundle/release/` needs the organisation's upload key. In Android Studio use **Build → Generate Signed Bundle / APK → Android App Bundle**. Keep the upload key, passwords and recovery material in company-controlled storage outside Git. Use Play App Signing and upload to an internal test track first. Check the package and version code in Play Console before upload.

The independent scanner checks use the same ZXing core 3.5.3 dependency. After the Android build, run from `mobile/android` with JDK 17 or later.

```sh
cache="${GRADLE_USER_HOME:-$HOME/.gradle}/caches/modules-2/files-2.1"
zxing=$(find "$cache/com.google.zxing/core/3.5.3" -name core-3.5.3.jar -print -quit)
source=app/src/main/java/com/globallcloud/mobile
mkdir -p build/checks
javac -encoding UTF-8 -d build/checks -cp "$zxing" "$source/BarcodeReader.java" "$source/TrackCode.java" checks/ScanChecks.java
java -cp "build/checks:$zxing" com.globallcloud.mobile.ScanChecks
```

### iPhone and iPad

Use a Mac and Xcode 26 or a later version accepted by App Store Connect. Open `ios/GloballCloud.xcodeproj`, select the GloballCloud scheme, configure the organisation team and check the bundle identifier. The scheme has no external package dependencies.

```sh
cd mobile/ios
swiftc -parse-as-library GloballCloud/{Words,DeliveryProgress}.swift checks/ProgressChecks.swift -o "$TMPDIR/check-progress"
"$TMPDIR/check-progress"
xcodebuild -project GloballCloud.xcodeproj -scheme GloballCloud -configuration Debug -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

Run on an iPhone and an iPad, then choose a connected or generic iOS device and **Product → Archive**. Validate the archive, upload to App Store Connect and test through TestFlight. WKWebView requires Apple platforms. A SwiftUI WebAssembly compilation can check shared views only. Xcode must check native APIs, signing and device behaviour.

## Before submission

Confirm an active organisation membership and the availability of `com.globallcloud.mobile` in each store. Initial version 1.0, build 1. If an existing listing already uses that identifier, check its ownership, signing history and next version before proceeding. Supply reviewer credentials only in the appropriate private review fields. Give reviewers access to isolated sample data, including a role that can use the scanner without touching actual consignments.

On physical devices, test all three languages, both account sessions, cancelled and successful device authentication, logout, changing staff privileges, camera denial, photo picker cancellation, readable and damaged labels, absent network during a save, foreground trip permissions, an invoice PDF, cancelled sharing, account deletion requests and the support reply. Check large fonts, rotation, colour contrast and screen reader navigation. Review the final legal entity, App Privacy and Play Data safety responses, permitted data retention, support contacts, age ratings, export questions and genuine device screenshots. A successful build does not confer either store's approval.
