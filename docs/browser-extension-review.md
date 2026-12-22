# Testing the Kryptris browser extension

As of December 22, 2026. This page is for the reviewers of the Chrome Web Store and Microsoft Edge
Add-ons. The test instructions in both stores link here.

The extension is the browser part of Kryptris, a local, open source password manager for Windows
(https://github.com/Kryptris/Kryptris). It needs the Kryptris desktop app on the same Windows PC.
There is no online account and no server. Without the app, the extension fills in nothing.

## Test build of Kryptris

Released versions of Kryptris cannot connect to the extension yet. The first release that can,
Kryptris 2.2.0, will be published before the extension is submitted for review.

> **Not available yet.** The Kryptris build for this review has not been published. Before the
> extension is submitted for review, this note will be replaced by the version of the test build
> and the address to download it from. Until then, please do not look for a download elsewhere.

Requirements:

- Windows 10 or Windows 11, 64-bit (x64), or Windows 11 on ARM64.
- Chrome or Edge, version 133 or later.
- No administrator rights and no internet connection are needed for Kryptris.

## Test steps

The quoted texts are those of the English interface. Kryptris starts in English when the display
language of Windows is not German; otherwise choose “English” in the language menu in the title bar
of the first screen. The extension shows English unless the browser's language is German.

1. Install the test build with its installer: choose “Only for me” and keep the suggested folder.
   The browser connection works only in a version installed this way, not in the ZIP version.
2. Start Kryptris and set up a profile: keep the suggested vault name and enter any master
   password of at least 12 characters in both password fields. To skip the recovery key, untick
   “Create recovery key”. Click “Set up profile securely”. Close the introduction “Welcome to
   Kryptris” with “Skip introduction”.
3. Click “New entry”, keep the type “Logins” and fill in:
   - “Title”: `Test`
   - “Username or email”: `tester`
   - “Password”: `test-password`
   - “Website”: the https address of a login page you can open, for example
     `https://github.com/login` (while signed out of GitHub in that browser)

   Click “Save”. Kryptris matches the exact origin only (https, host and port); the path does not
   matter.

4. In Kryptris, open “Settings”, tab “Security”, section “Browser connection (Chrome and Edge)”,
   and switch on “Browser connection”. In the window “Switch on the browser connection?”, enter
   the master password and click “Switch on”. Kryptris must stay unlocked for the following steps.
5. Install the extension and open the login page from step 3 in the browser. Click the extension's
   icon. The popup shows “This extension is not connected to Kryptris yet.” Click “Connect to
   Kryptris”; a new tab of the extension opens.
6. Switch to Kryptris (its taskbar button flashes). It shows the window “Connect browser
   extension?” with the line “Enter this code in the Kryptris extension:” and a code. Enter the
   code in the extension's tab and click “Confirm”. In Kryptris, optionally fill in “Name of this
   browser”, then click “Connect”. The extension's tab shows “Connected to Kryptris.”
7. Go back to the login page and click the extension's icon. The popup lists “Test” with the
   username `tester`. Click “Fill in”. The username and password are filled in and the popup shows
   “Login details filled in. Kryptris does not submit the form.”
8. Optional: on the same page, press Ctrl+Shift+L, if the browser assigned this shortcut (see the
   browser's keyboard shortcuts page for extensions). With exactly one matching entry, the
   extension fills it in directly; otherwise it opens the popup.

## Messages you may see

- Without the app, or with the browser connection switched off: “Kryptris program not found.
  Please switch on the browser connection in Kryptris.”
- While Kryptris is locked or not running: “Kryptris is locked or not running. Please open and
  unlock Kryptris.”
- No entry for the page's exact origin: “No entries for” followed by the host.
- On a page over http: “This page does not use HTTPS.” and “Kryptris does not fill anything in
  here.”
- On a page without exactly one visible password field: “No single visible password field on this
  page. Nothing was filled in.”

## Network and permissions

The extension makes no network requests. Its only channel is native messaging to the host
`org.kryptris.browser`, which the Kryptris app registers when the browser connection is switched
on. The permissions are `nativeMessaging`, `activeTab` and `scripting`; there are no host
permissions and no remote code.

More:

- [Privacy policy of the extension](browser-extension-privacy.md#privacy-policy-of-the-browser-extension)
- [Design of the browser connection](architecture/adr-0012-browser-bridge.md) (German)
- [Source code](https://github.com/Kryptris/Kryptris)
