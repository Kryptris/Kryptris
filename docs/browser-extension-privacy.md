# Datenschutz der Browser-Erweiterung

Stand: 21. Dezember 2026. [English version below](#privacy-policy-of-the-browser-extension).

Diese Seite gilt für die Kryptris-Erweiterung für Google Chrome und Microsoft Edge. Für Kryptris
selbst gilt der Abschnitt [Datenschutz](../README.md#datenschutz) im README. Die Erweiterung
arbeitet nur zusammen mit Kryptris auf demselben Windows-PC
([ADR 0012](architecture/adr-0012-browser-bridge.md)).

## Was die Erweiterung verarbeitet

Die Erweiterung wird nur tätig, wenn du auf ihr Symbol klickst oder Strg+Umschalt+L drückst. Dann
verarbeitet sie:

- die https-Origin des Tabs, der gerade angezeigt wird (zum Beispiel `https://login.example.com`).
  Sie gibt sie an Kryptris auf diesem PC weiter, damit Kryptris die passenden Einträge findet.
- Titel und Benutzernamen der passenden Einträge, die Kryptris zurückgibt. Sie zeigt sie nur in
  ihrem Fenster an.
- das Passwort des Eintrags, den du auswählst, oder beim Tastenkürzel des einzigen passenden
  Eintrags. Sie trägt es einmal mit dem Benutzernamen in die Anmeldefelder dieser Seite ein und
  schickt das Formular nicht ab.
- beim Verbinden den Code, den Kryptris anzeigt und den du in der Erweiterung eingibst.

Auf der Seite sucht sie nur die Anmeldefelder, um sie zu füllen. Deinen Verlauf, Cookies oder
andere Tabs liest sie nicht.

## Was die Erweiterung speichert

Nur die Kennung der Kopplung mit Kryptris und einen Schlüssel dazu, den der Browser nicht
herausgibt, in ihrer eigenen IndexedDB. Sie speichert nie Einträge, Benutzernamen, Passwörter oder
Websites.

Löschen: Wenn du die Erweiterung aus dem Browser entfernst, löscht der Browser auch diese Daten.
„Trennen“ unter „Verbundene Browser“ in Kryptris beendet die Kopplung sofort; die in der
Erweiterung gespeicherte Kennung ist danach wertlos und wird beim nächsten Verbinden ersetzt.

## Weitergabe

- Die Erweiterung spricht nur über Native Messaging des Browsers mit Kryptris auf demselben PC.
  Kryptris nimmt dafür nur lokale Verbindungen desselben Windows-Benutzers an, und nur, solange die
  Browser-Anbindung eingeschaltet und Kryptris entsperrt ist.
- Die Erweiterung stellt selbst keine Netzwerkanfragen. Sie enthält keine Analyse, keine Werbung
  und keinen nachgeladenen Code.
- Nichts geht an den Entwickler oder an Dritte, nichts wird verkauft, und niemand liest die Daten.
- Nur der Browser selbst fragt, wie bei jeder Erweiterung aus dem Chrome Web Store
  beziehungsweise von Edge-Add-ons, nach Updates. Diese Anfrage enthält keine Tresordaten.

Die Erweiterung verwendet die Daten nur für ihren einen Zweck: Anmeldedaten aus Kryptris in die
angezeigte Website einzutragen. Die Bestätigung zu den Limited-Use-Anforderungen des Chrome Web
Store steht im englischen Teil unten.

## Kontakt

Fragen zu dieser Seite: [GitHub Issues](https://github.com/Kryptris/Kryptris/issues).
Sicherheitslücken bitte nur vertraulich melden, wie in [SECURITY.md](../SECURITY.md) beschrieben.

## Privacy policy of the browser extension

As of December 21, 2026. This English section has the same content as the German one above.

This page covers the Kryptris extension for Google Chrome and Microsoft Edge. For Kryptris itself,
see the section [Datenschutz](../README.md#datenschutz) in the README (German). The extension only
works together with Kryptris on the same Windows PC.

### What the extension handles

The extension only acts when you click its icon or press Ctrl+Shift+L. It then handles:

- the https origin of the tab that is shown (for example `https://login.example.com`). It passes
  it to Kryptris on this PC so that Kryptris can find the matching entries.
- the titles and usernames of the matching entries that Kryptris returns. It only shows them in
  its window.
- the password of the entry you choose or, with the shortcut, of the only matching entry. It puts
  it, with the username, into the login fields of that page once and does not submit the form.
- when connecting, the code that Kryptris shows and that you enter in the extension.

On the page it only looks for the login fields, to fill them. It does not read your history,
cookies or other tabs.

### What the extension stores

Only the ID of its pairing with Kryptris and a key for it that the browser does not hand out, in
its own IndexedDB. It never stores entries, usernames, passwords or websites.

Deletion: when you remove the extension from the browser, the browser deletes this data as well.
"Disconnect" under "Connected browsers" in Kryptris ends the pairing at once; the ID stored in the
extension is useless afterwards and is replaced the next time you connect.

### Sharing

- The extension only talks to Kryptris on the same PC, through the browser's native messaging.
  Kryptris only accepts local connections of the same Windows user for this, and only while the
  browser connection is switched on and Kryptris is unlocked.
- The extension makes no network requests itself. It contains no analytics, no advertising and no
  remotely loaded code.
- Nothing goes to the developer or to third parties, nothing is sold, and no one reads the data.
- Only the browser itself checks for updates, as for every extension from the Chrome Web Store or
  from Edge Add-ons. That request contains no vault data.

The extension uses the data only for its single purpose: filling login data from Kryptris into the
website that is shown. The use of information received by the Kryptris browser extension adheres
to the Chrome Web Store User Data Policy, including the Limited Use requirements.

### Contact

Questions about this page: [GitHub Issues](https://github.com/Kryptris/Kryptris/issues). Please
report security vulnerabilities only confidentially, as described in [SECURITY.md](../SECURITY.md).
