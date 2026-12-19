# ADR 0013: Sprachen der Oberfläche

- Status: angenommen; nach der Abnahme des Projektinhabers in
  [docs/acceptance.md](../acceptance.md) und der Freigabe der Sicherheitsaussagen ist
  `LANGUAGE_CHOICE_AVAILABLE` seit dem 19. Dezember 2026 auch in der Release-Variante eingeschaltet
- Datum: 18. Dezember 2026
- Bezug: Entscheidung des Projektinhabers „Deutsch und Englisch für die ganze App“; ADR 0004,
  0008, 0009, 0012

## Problem

Kryptris ist bisher nur deutsch. Jeder Text steht als Literal im Quelltext: in den Komponenten
des Renderers, in den Fehlermeldungen des Main-Prozesses, in Dialogen, Benachrichtigungen, im
Infobereich, in den Texten zur Passwortstärke und im Installer. Der Projektinhaber hat
entschieden:

- Sprachen sind Deutsch und Englisch. Die englischen Texte schreiben wir selbst.
- Übersetzt wird die ganze App: Oberfläche, Fehlermeldungen aus Main, Dialoge,
  Windows-Benachrichtigungen, Infobereich, Passwortstärke und der NSIS-Installer. Dokumentation,
  README und die Metadaten des Pakets bleiben deutsch.
- Beim ersten Start wählt Kryptris die Anzeigesprache von Windows vor (deutsches Windows ergibt
  Deutsch, jede andere Sprache Englisch). Schon der erste Bildschirm zeigt eine Sprachauswahl.
- Die Einstellungen bekommen einen Sprachschalter.
- Eine weitere Sprache soll später eine Katalogdatei und wenige Listeneinträge kosten.

## Entscheidung

### Kataloge

Je Sprache gibt es einen typisierten TypeScript-Katalog in `src/shared/i18n/`:

- `de.ts` legt die Form fest (`as const satisfies CatalogueTree`), `en.ts` ist als `Messages`
  typisiert. Ein fehlender oder zusätzlicher englischer Schlüssel, ein Parameter mit anderem Typ
  und ein zusätzlicher Parameter sind Fehler von `pnpm typecheck`. Eine Funktion mit weniger
  Parametern kompiliert; sie findet der Katalogtest, der die Zahl der Parameter vergleicht.
- Werte sind Zeichenketten oder einfache Funktionen `(parameter) => string`. Es gibt keine
  Nachrichtensyntax, keinen Parser, kein `eval` und keine neue Abhängigkeit.
- Jeder Katalog trägt `meta` mit `endonym` (Name der Sprache in ihr selbst), `locale` (Formate)
  und `chromiumLang` (Sprachpaket von Chromium).
- Zugriff ist ein Eigenschaftszugriff wie `messages().errors.vault.notFound`, voll typisiert.
  `messages()` wird erst aufgerufen, wenn der Text gebraucht wird, nie beim Laden eines Moduls.
  Eine ESLint-Regel meldet den Aufruf in einer Variablen- oder Exportdeklaration auf oberster
  Ebene.
- Kataloge enthalten keine Arrays. Was über eine Zahl ausgewählt wird, etwa die Stufen der
  Passwortstärke, ist ein Objekt mit den Schlüsseln `0` bis `4`.
- Mehrzahl über `Intl.PluralRules` (`pluralFor` in `shape.ts`). Deutsch und Englisch verlangen
  die Formen `one` und `other`; fehlt eine, kompiliert der Katalog nicht. Unterschiedliche Fälle im
  Deutschen („nach 3 Tagen“, „3 Tage“) sind getrennte Schlüssel.
- Zahlen in Sätzen formatiert der Katalog mit seinem eigenen Gebietsschema.
- Anführungszeichen gehören in den Text („…“ im Deutschen, “…” im Englischen), nie in den Code.
- Sätze mit eingebetteten Elementen (Links, Schaltflächen) nutzen Platzhalter `{name}`, die der
  Renderer durch React-Knoten ersetzt. Beide Sprachen haben dieselben Platzhalter.
- Ein Text, der auf einen Ort der App verweist („Einstellungen › Sicherheit“), bekommt dessen
  Namen als Parameter aus denselben Schlüsseln, aus denen Navigation, Reiter und Seitentitel ihn
  zeigen. So heißt ein Ort im Hinweis immer so wie in der Oberfläche.
- Die aktuelle Sprache ist Modulzustand in `src/shared/i18n/index.ts`, eine Instanz je Prozess,
  Standard `de`. Datum, Zahl, Größe und Aufzählung („Ordner, Tags und Ansichten“) formatiert
  `src/shared/i18n/format.ts` mit `meta.locale` der aktuellen Sprache: `de-DE` und `en-GB`
  („18 Dec 2026, 15:20“, ausgeschriebener Monat, 24-Stunden-Uhr wie im Deutschen).

Der Preload importiert nie einen Katalog. `src/shared/ipc.ts` kennt `Language` nur als
`import type`, der Wert `LANGUAGES` erscheint nur in `schemas.ts`, und `shared/errors` bleibt im
Preload ein reiner Typimport. `scripts/check-preload-bundle.mjs` bleibt unverändert und fängt
Fehler ab. Der Renderer trägt beide Kataloge; das kostet einige hundert Kilobyte und ist
vertretbar.

### Texte aus Main

- **Main übersetzt beim Werfen:** `VaultaError.from(code, messages().errors.x)`. Ein
  Fehlereintrag im Katalog ist `{ message, action? }`; ohne `action` bleibt die Abhilfe `null`.
  Die Form über IPC bleibt gleich. Die 14 Fehlercodes sind für den Renderer zu grob, um daraus
  Texte zu machen; Fehler sind flüchtig, und das Fehlerprotokoll speichert keinen Text (ADR 0008).
- Main liest den Katalog erst, wenn der Text gebraucht wird. Modulkonstanten mit Text werden
  Nachschlagestellen; auch `toVaultaError()` in `shared/errors.ts` hält für Dateisystemfehler nur
  die Schlüssel der Einträge.
- Sätze, die heute aus deutschen Teilen zusammengesetzt werden, werden ganze Sätze als
  Funktionen. Ein übergebenes Etikett wird ein Katalogschlüssel, nie ein deutsches Substantiv.
- Anzeigetexte in DTOs (Feldbezeichnungen, Untertitel, Befunde, Hinweise der Datenqualität,
  Importwarnungen) erzeugt Main weiter in der aktuellen Sprache. Beim Umschalten leert Main seine
  Anzeigezwischenspeicher, und der Renderer lädt neu.
- **Passwortstärke** behält ihr DTO (`score`, `label`, `crackTime`). Main nimmt die Stufe aus dem
  Katalog und formatiert die Knackzeit aus den Sekunden, die zxcvbn liefert, mit denselben Stufen
  wie zxcvbn 4.3.0 (Monat = 31 Tage, gerundet). Die deutschen Texte stammen wörtlich aus
  `@zxcvbn-ts/language-de`; ein Test hält fest, dass die deutsche Ausgabe der von zxcvbn gleicht.
- Bewertung und Wörterbücher bleiben unverändert: kein `@zxcvbn-ts/language-en` (5,45 MB, andere
  Bewertungen, eigene Sicherheitsentscheidung). Passphrasen nutzen weiter die deutsche Wortliste,
  und die englische Oberfläche sagt dort „German words“.
- Dateidialoge, Wiederherstellungsrückfrage, Absturzdialog, Fehler beim Start, Infobereich,
  Benachrichtigungen (auch die Übergabe an den Browser aus ADR 0012) und Hinweise aus dem
  Hintergrund entstehen, wenn sie gezeigt werden. Ein Hinweis, der vor dem Umschalten entstand und
  nach einem Neuladen der Seite erneut gesendet wird, behält seine Sprache. Das ist selten und
  flüchtig und wird hingenommen. Die vorgeschlagenen Dateinamen der Speicherdialoge sind übersetzt
  („Kryptris-Tresor-…“ / „Kryptris-vault-…“), die Dateiendungen bleiben im Code. „Kryptris“ als
  Titel von Absturzdialog und Benachrichtigung ist der Produktname und bleibt.
- Texte, die heute als Logik verglichen werden, bekommen vorher eine sprachfreie Kennung: die
  nicht lesbare Tresordatei in `vault-service.ts` und die Ladefehler der Seitenleiste. Den Fehler
  einer fehlenden oder beschädigten Tresordatei erkennt die Tresorliste an
  `reason: 'unavailable-vault'`, nicht mehr an seiner Abhilfe. `reason` bleibt in Main;
  `serialize()` sendet weiter nur Code, Meldung und Abhilfe.

### Bestätigungswörter

Die getippten Bestätigungen („EXPORTIEREN“, „PRIVATEN SCHLÜSSEL EXPORTIEREN“, englisch „EXPORT“,
„EXPORT PRIVATE KEY“) kommen aus dem Katalog. Main akzeptiert das Wort **jedes** Katalogs. Es ist
eine Prüfung der Absicht, die in Main bleibt; ein Umschalten zwischen Tippen und Absenden darf sie
nicht scheitern lassen. Das zod-Limit von 64 Zeichen bleibt. Renderer und Main ändern sich im
selben Commit. Main prüft mit `isPhraseOfAnyLanguage()` aus `src/shared/i18n/index.ts`; die
Oberfläche gibt das Absenden frei, sobald das Wort der angezeigten Sprache getippt ist. Die Wörter
beim Ersetzen oder Erstellen des Wiederherstellungsschlüssels („ERSETZEN“, „ERSTELLEN“, englisch
„REPLACE“, „CREATE“) prüft nur die Oberfläche; Main erhält sie nie. Sie kommen ebenfalls aus dem
Katalog und gelten in der angezeigten Sprache.

### Speicherort der Sprache

Die Sprache steht in `<Sitzungsordner>\preferences.json` (`{"version":1,"language":"de"}`).
Sitzungsordner heißt `path.dirname(rootDir)`: `userData` in der App (`%APPDATA%\Kryptris`, im
Testbuild `%APPDATA%\Kryptris-Experimentell`), `KRYPTRIS_E2E_DATA_DIR` in E2E-Läufen.

- Die Datei liegt außerhalb von `data\`, gehört nicht in Backups und ist nie ein Feld von
  `VaultaSettings`. Sie muss vor dem Entsperren und vor dem ersten Profil lesbar sein.
- Nach ADR 0009 schreibt Kryptris nur in den Ordner der eigenen Sitzung. Main liest
  `userData` erst nach dem `setPath`-Block, legt keinen Ordner an und schreibt nie in einen fest
  verdrahteten Pfad. Geschrieben wird erst in eine temporäre Datei, dann umbenannt, mit Rechten
  `0o600`.
- Die Datei zieht mit dem Umbenennen von `Vaulta` nach `Kryptris` mit um wie
  `data-folder-note.json`. Die Schritte B1 und B2 in `windows-release.yml` starten die
  installierte App im echten `%APPDATA%`; seit der Freigabe entsteht dabei `preferences.json` im
  jeweiligen Sitzungsordner. Die Schritte prüfen nur `preserve.sentinel`, die Sperrdatei und das
  Fehlerprotokoll und bleiben unverändert.
- Eine fehlende, beschädigte oder unbekannte Datei ergibt „keine gespeicherte Sprache“.
- Eine Datei, die sich nicht lesen lässt (etwa weil Defender, die Indizierung oder OneDrive sie
  kurz sperrt, oder weil der Zugriff verweigert wird), gilt nicht als fehlend: Sie kann eine Wahl
  enthalten. Kryptris entscheidet für diese Sitzung wie beim ersten Start, schreibt aber nichts
  und protokolliert den Fehler unter `startup.language`. Der nächste Start liest die Datei erneut.

### Erster Start und Umschalten

- Fehlt die Datei, liegen aber Tresordaten im Sitzungsordner (`holdsVaultData`, also ein Update
  von 2.0), gilt `de`.
- Fehlt die Datei und gibt es keine Tresordaten, ist das ein echter erster Start: Kryptris liest
  einmal `app.getPreferredSystemLanguages()[0]`. Ist dessen Hauptsprache in `LANGUAGES`, gilt
  diese Sprache, sonst `en`. Bei leerer Liste oder einer Ausnahme hilft `app.getLocale()`, danach
  `en`. Die Datei wird sofort geschrieben. Ein Fehler beim Schreiben wird einmal unter dem
  Diagnosebereich `startup.language` protokolliert; der nächste Start entscheidet dann neu.
- Ein späterer Wechsel der Windows-Sprache ändert die Sprache von Kryptris nicht.
- Der Renderer fragt vor jedem Zustand `system.getLanguage()` ab und setzt danach
  `<html lang>`. So sind Ladeanzeige und Fehlerseite beim Start schon in der richtigen Sprache.
  Es gibt kein Feld `AppState.language`. Der Renderer liest nie `navigator.language`.
- Umgeschaltet wird sofort, ohne Neustart, über `system.setLanguage({ language })`. Das geht auch
  gesperrt und ohne Profil, verlangt kein Master-Passwort und schreibt nichts ins
  Aktivitätsprotokoll. Scheitert das Schreiben der Datei, bleibt die Sprache unverändert.
  Scheitert nach dem Speichern nur die Antwort, fragt der Renderer `system.getLanguage()` und
  folgt Main, denn das Menü im Infobereich und der nächste Start tun das auch.
- Ein Wechsel verwirft in Main die Caches mit Anzeigetexten. Eine lokale Auswertung, die beim
  Wechsel noch läuft, wird nicht abgebrochen: Sie liefert ihr Ergebnis an die Anfragen von vor dem
  Wechsel, landet aber nicht im Cache, und eine Anfrage danach rechnet neu.
- Die Auswahl bleibt bedienbar, während Main speichert, damit der Fokus der Tastatur und des
  Screenreaders auf ihr bleibt. Ein weiterer Wechsel in dieser Zeit wird ignoriert.
- Die Sprachauswahl steht in der Titelleiste jeder Anmeldeseite (Einrichtung, Entsperren,
  beschädigte Daten, Wiederherstellung), damit keine Karte höher wird, und in den Einstellungen
  unter „Erweitert“ direkt nach dem Fehlerprotokoll. Ihre Einträge nennen jede Sprache in ihr selbst
  („Deutsch“, „English“); ihr zugänglicher Name lautet in jeder Sprache „Sprache / Language“.
- Nach einem Wechsel fragt der Renderer die Liste, den geöffneten Eintrag und die Übersicht neu ab,
  weil Main deren Texte schreibt. Ordner, Tags und gespeicherte Ansichten sind Texte der Nutzerin
  oder des Nutzers und bleiben stehen.
- Was Kryptris selbst zeichnet, folgt sofort. Die Steuerelemente von Chromium (Datumsauswahl,
  Hinweise der Formularprüfung) folgen `--lang`. Main setzt den Schalter vor `ready` aus der
  gespeicherten Sprache, also erst ab dem nächsten Start. Die Einstellungen sagen das.
- Meldungen (Toasts) und eine offene Importvorschau bleiben, wie sie sind.

### Daten bleiben in ihrer Sprache

Gespeicherte Daten werden nie umgeschrieben. Es gibt keine Migration und kein Risiko bei einer
Rückstufung.

| Daten                                                                                     | Regel                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aktivitätsprotokoll                                                                       | Gespeichert wird weiter der deutsche Text (`catalogue('de').auditLog.summaries`). Angezeigt wird nach Typ in der aktuellen Sprache, auch im Ereignis, das `record()` zurückgibt; ein unbekannter Typ zeigt seinen Text. |
| erster Tresorname, Ordner, Tags, Feldbezeichnungen, Name eines Sicherheitsschlüssels      | Daten der Nutzerin oder des Nutzers. Vorgaben nehmen die Sprache, die beim Anlegen gilt.                                                                                                                                |
| „Importierter Eintrag N“, Feldbezeichnungen beim Import, TOTP-Konto, WebAuthn-Anzeigename | Sprache beim Anlegen. Erkennungen (etwa Platzhaltertitel in der Datenqualität) akzeptieren die Form jedes Katalogs.                                                                                                     |
| `warning` im JSON-Export                                                                  | Sprache beim Export.                                                                                                                                                                                                    |
| WLAN-Sicherheit `Offen`/`Andere`                                                          | gespeicherter Wert (`WIFI_SECURITY_VALUES` in `models.ts`), in Main verglichen; er bleibt, eine Anzeigetabelle übersetzt ihn.                                                                                           |
| Spaltennamen, die der CSV-Import erkennt (deutsch, französisch, spanisch, …)              | Namen in den Exporten anderer Programme; sie gelten unabhängig von der Sprache der Oberfläche.                                                                                                                          |
| `kryptris-fehler.jsonl`, Produktname, Datenordner, Kennungen von Windows Hello, `appId`   | Identitäten, nie übersetzt.                                                                                                                                                                                             |
| Bestätigungswörter                                                                        | nicht gespeichert; Main akzeptiert jedes Katalogwort.                                                                                                                                                                   |

Sortierung, Groß- und Kleinschreibung, Tag-Schlüssel, Suche und Dublettenerkennung bleiben fest auf
`de` beziehungsweise `en-US`. Nur die Anzeige folgt der Sprache. Die Identität gespeicherter Daten
darf nicht von der Sprache der Oberfläche abhängen.

Der Schnellzugriff (Strg+K) findet jeden Befehl über Bezeichnung und Stichwörter aller Sprachen,
angezeigt wird die Bezeichnung in der aktuellen Sprache. „papierkorb“ findet also auch in der
englischen Oberfläche „Trash“.

### Solange der Schalter aus ist

`LANGUAGE_CHOICE_AVAILABLE` war bis zum 19. Dezember 2026 in der Release-Variante `false` und ist
in `experimental` und `e2e-flags` `true`. Seit der Abnahme ist er auch in der Release-Variante
`true`; `check-build-variant.cjs --release-features` verlangt ihn dort an, und
`tests/unit/language-release-main.test.ts` prüft den Release-Main. Ist er aus, gilt:

- Kryptris ist immer deutsch. Es liest und schreibt keine `preferences.json` und setzt kein
  `--lang`.
- Es gibt keine Sprachauswahl. `system.getLanguage()` antwortet `de`, `system.setLanguage()`
  antwortet mit `FEATURE_DISABLED`.

Die Texte zogen Bereich für Bereich in die Kataloge um, während der Schalter aus war. Main blieb so
jederzeit veröffentlichbar, und eine halb übersetzte englische Oberfläche erreichte nie ein Release.
Der zweisprachige Installer und das Einschalten gehen im **selben Release** hinaus, als zwei Commits
am Ende. Beide stehen seit dem 19. Dezember 2026 auf `main`.

### Installer

- `build.nsis.installerLanguages: ["en_US", "de_DE"]`, ohne Sprachdialog. NSIS nimmt die
  Anzeigesprache von Windows, wenn sie in der Liste steht, sonst eine Sprache mit derselben
  Hauptsprache (`de-AT` und `de-CH` also Deutsch); so steht es im Abschnitt 4.10 „Multiple
  Languages“ der NSIS-Dokumentation. Sonst nimmt NSIS die Sprache, die das Skript als erste
  anlegt. Das ist Englisch, weil electron-builder die Texte aus `messages.yml` und
  `assistedMessages.yml` vor `addLangs` einbindet und dort jeweils zuerst die englische
  `LangString` (1033) schreibt; die Reihenfolge in `installerLanguages` entscheidet das nicht. Seit
  dem 19. Dezember 2026 in `package.json`; `tests/unit/release-metadata.test.ts` prüft die Liste
  und dass die erste erzeugte `LangString` englisch ist.
- Zwischen dem zweisprachigen Installer und dem Einschalten von `LANGUAGE_CHOICE_AVAILABLE` im
  Release geht kein Release hinaus (siehe `docs/release.md`, Vorbereiten). Seit dem 19. Dezember
  2026 ist beides auf `main`; der zweisprachige Installer und die Sprachauswahl gehen also im
  selben Release hinaus.
- `language: "1031"` bleibt. Es wählt nur den Block der Versionsinformationen;
  `Assert-VersionInfo` in `windows-release.yml` bleibt gültig.
- Bekannte Grenze (Metadaten bleiben deutsch): Die `FileDescription` der Setup.exe ist die
  deutsche Beschreibung aus `package.json`.
- `build/installer.nsh` bindet electron-builder im Kopf des Skripts ein, **vor** `addLangs`.
  `${LANG_GERMAN}` und `${LANG_ENGLISH}` sind dort noch nicht definiert. Sichtbarer Text dort nutzt
  deshalb numerische LCIDs (`LangString kryptrisX 1033 "…"` und `LangString kryptrisX 1031 "…"`)
  oder wird in `!macro customHeader` definiert, das nach `addLangs` läuft.
- Die Browser-Erweiterung aus ADR 0012 nutzt Chromes `_locales/de` und `_locales/en` und folgt
  der Sprache des Browsers.

### Glossar

Ein Begriff je Konzept. `tests/unit/user-copy.test.ts` prüft das deutsche Glossar auf allen
deutschen Texten und ein englisches auf `en.ts`; dieselbe Tabelle steht oben in `en.ts`.

| Deutsch                                     | Englisch                   |
| ------------------------------------------- | -------------------------- |
| Tresor                                      | vault                      |
| Eintrag, Einträge                           | entry, entries             |
| Zugangsdaten                                | logins                     |
| Anmeldedaten (an einen Browser übergeben)   | login details              |
| Master-Passwort                             | master password            |
| Wiederherstellungsschlüssel                 | recovery key               |
| Sicherheitsschlüssel                        | security key               |
| Direktentsperrung                           | key unlock                 |
| Zugang & Faktoren                           | Access & factors           |
| sperren, entsperren                         | lock, unlock               |
| Papierkorb                                  | trash                      |
| Backup, wiederherstellen                    | backup, restore            |
| Integritätsprüfung                          | integrity check            |
| Datenleckliste, Datenleckabgleich           | breach list, breach check  |
| Datenqualität, Dubletten                    | data quality, duplicates   |
| Klartextexport                              | unencrypted export         |
| Zwischenablage                              | clipboard                  |
| Aktivitätsprotokoll, Fehlerprotokoll        | activity log, error log    |
| Infobereich                                 | notification area          |
| Autostart                                   | start with Windows         |
| Strg                                        | Ctrl                       |
| EXPORTIEREN, PRIVATEN SCHLÜSSEL EXPORTIEREN | EXPORT, EXPORT PRIVATE KEY |
| du                                          | you                        |

Englische Texte nennen Windows-Einstellungen mit ihren englischen Namen („Settings > Accounts >
Sign-in options“). Die Rechtschreibung ist britisch wie das Datumsformat („minimise“, „licence“,
„colour“).
„Wiederherstellen“ heißt englisch „restore“, wenn ein Backup eingespielt wird, und „recover“
(„recovery“), wenn der Wiederherstellungsschlüssel das Profil mit einem neuen Master-Passwort
öffnet. So unterscheiden sich die beiden Wege auf dem Sperrbildschirm.

### Sicherheitsaussagen

Texte, die etwas über Schutz, Wiederherstellung, Grenzen oder Daten versprechen, tragen in beiden
Katalogen den Kommentar `// Sicherheitsaussage`. Das betrifft etwa die Rückfrage vor dem
Wiederherstellen, Wiederherstellungsschlüssel und Master-Passwort, Windows Hello und
Direktentsperrung, den Klartextexport, die Offline-Zusagen und die Backup-Texte.

- Zahlen darin kommen als Parameter aus den echten Konstanten (Versuchsgrenzen, 7 Tage,
  30 Sekunden, 12 Zeichen), nie als Ziffern im Text.
- Main und Renderer teilen sich die Schlüssel, wo sie dasselbe sagen.
- Vor dem Einschalten liest der Projektinhaber die Liste aller Sicherheitsaussagen nebeneinander
  (Deutsch neben Englisch, aus einer Suche über `de.ts` und `en.ts`) und gibt sie frei. Ein
  geänderter Satz mit dieser Markierung, gleich in welcher Sprache, braucht dieselbe Durchsicht. Die
  Liste steht in [i18n-sicherheitsaussagen.md](../i18n-sicherheitsaussagen.md);
  `scripts/security-statements.mjs` erzeugt sie, und `tests/unit/security-statements.test.ts`
  schlägt fehl, wenn sie nicht mehr zu den Katalogen passt.

### Schutz vor Rückfällen

- `tests/unit/user-copy.test.ts` zählt je Quelldatei die deutsch wirkenden Literale (Umlaute, ß,
  „, deutsche Wörter, Wortformen wie „-ung“ oder „ent-“ und Zusammensetzungen mit deutschen
  Wortstämmen wie „-name“ oder „Tresor-“) und vergleicht mit
  `tests/fixtures/i18n-pending.json`. Mehr als dort steht scheitert („neuer Text: in den
  Katalog“), weniger auch („Grundlinie senken“). Die Datei schrumpft also nur. Vor dem Einschalten
  muss sie `{}` sein. Ausgenommen sind die Kataloge, erzeugte Dateien, Literaltypen, Argumente
  von `new Error(…)` und die zod-Meldungen in `schemas.ts` (Eigenschaft `message`, Meldung von
  `.refine(…)`); die beiden letzten kommen nie bei der Nutzerin oder dem Nutzer an. Ebenfalls
  ausgenommen sind Daten in ihrer eigenen Sprache (siehe oben): die gespeicherten WLAN-Werte in
  `WIFI_SECURITY_VALUES` und die Spaltennamen, die `import-service.ts` in fremden Exporten
  erkennt (die Namen für `column(…)` und die Namenslisten für `readFirst(…)`, etwa „Favorit“).
  Testattrappen und die deutsche Wortliste liest der Test ohnehin nicht.
- Ein Test vergleicht die Kataloge: gleiche Schlüsselpfade, keine leeren Texte, gleiche Zahl der
  Parameter, gleiche Platzhalter, Mehrzahl für 0, 1, 2 und 1000 und vollständiges `meta`.
  `user-copy.test.ts` prüft `en.ts` mit dem englischen Glossar und darauf, dass nichts darin
  deutsch wirkt. Englische Wörter, die die Erkennung für deutsch hält (etwa „Forgotten“), stehen
  dort in einer kurzen Ausnahmeliste, jedes mit Grund.
- Ein UI-Test (`tests/ui/english-smoke.test.tsx`) rendert die Ansichten auf Englisch und sucht
  mit derselben Erkennung (`tests/unit/german-text.ts`) deutsche Wörter in Texten und
  vorgelesenen Attributen. Ein Test in Main prüft ebenso die Texte, die Main erzeugt: Menü im
  Infobereich, Stufen der Passwortstärke, Feldbezeichnungen der Eintragsansicht,
  Benachrichtigungen und Dialoge.
- Die Erkennung deutscher Texte ist eine Heuristik. Sie übersieht einzelne deutsche Wörter, eine
  leere Grundlinie beweist also nicht, dass kein Deutsch mehr im Quelltext steht. Vor dem
  Einschalten gelten deshalb drei Bedingungen: Die Grundlinie ist `{}`, die englischen Tests von
  Renderer und Main bestehen, und die Liste aller übrigen Literale mit Buchstaben außerhalb der
  Kataloge (ohne Kennungen, aus demselben Durchlauf über den Quelltext) ist einmal von Hand
  durchgesehen.
- Unit-Tests laufen deutsch: Der Standard ist `de`, `tests/setup.ts` setzt nach jedem Test auf
  `de` zurück, Testattrappen von `getLanguage` antworten `de`, und der E2E-Aufbau legt
  `preferences.json` mit `de` an. Das Produkt enthält dafür keinen Testhaken.

### Eine weitere Sprache

1. Katalogdatei `xx.ts` anlegen.
2. Je einen Eintrag in `LANGUAGES` und `CATALOGUES` ergänzen.
3. Das Chromium-Sprachpaket in `electronLanguages` aufnehmen.
4. Die Sprache in `installerLanguages` von NSIS aufnehmen.

`--lang` ändert auch das ICU-Standardgebietsschema von Main und Renderer. Etwa ein Dutzend
`localeCompare`-Aufrufe in Main haben kein Gebietsschema; sie vergleichen ASCII-Kennungen,
ISO-Zeitstempel und Pfade. Deutsch und Englisch sortieren diese gleich, und sie folgen schon heute
dem Gebietsschema von Windows. Eine Sprache mit anderer Grundsortierung (etwa Schwedisch) muss
diese Aufrufe vorher auf ein festes Gebietsschema setzen.

## Nicht geprüft

Diese Annahmen prüft nur die Handabnahme unter Windows ([docs/acceptance.md](../acceptance.md)). Die
ersten beiden hat der Projektinhaber am 19. Dezember 2026 bestätigt (Zeilen 1 bis 3 und 6); die
dritte ist weiter nicht beobachtet, zu Zeile 8 ist kein Ergebnis für `de-AT` oder `de-CH` notiert:

- dass `getPreferredSystemLanguages()[0]` der Anzeigesprache von Windows entspricht. `getLocale()`
  nimmt unter Windows die erste bevorzugte Sprache, für die ein Sprachpaket mitkommt, und ist
  deshalb nur Rückfall;
- dass `appendSwitch('lang', …)` vor `ready` unter Windows wirkt. Wirkt er nicht, entfällt er; nur
  die Datumsauswahl von Chromium wäre betroffen;
- dass NSIS auf einem Windows mit `de-AT` oder `de-CH` Deutsch wählt. Die NSIS-Dokumentation sagt
  es so (siehe „Installer“); beobachtet ist es nicht.

## Verworfen

- Eine Bibliothek mit Nachrichtensyntax (ICU MessageFormat, i18next): neue Abhängigkeit, ein
  Parser zur Laufzeit und keine Typprüfung der Parameter.
- Fehlertexte aus den Codes im Renderer erzeugen: 14 Codes sind zu grob.
- `AppState.language`: Nur der Renderer ändert die Sprache, und `getLanguage` beim Start reicht.
- Eine zweisprachige Ladeanzeige oder Fehlerseite: unschön und überflüssig, weil die Sprache vor
  dem Zustand feststeht.
- Englisches zxcvbn-Wörterbuch: siehe oben.
- Ein Sprachdialog im Installer und ein Befehl im Schnellzugriff: nicht verlangt; Auswahl auf dem
  ersten Bildschirm und in den Einstellungen genügt.
- Gespeicherte Texte (Aktivitätsprotokoll, Vorgabenamen) beim Umschalten umschreiben: eine
  Migration ohne Nutzen und ein Risiko bei der Rückstufung.
