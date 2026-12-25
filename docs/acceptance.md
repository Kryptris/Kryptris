# Produktabnahme Kryptris – Welle 0 bis 12

Stand: 13. August 2026

Dieses Dokument bildet die verbindlichen Wellen, Produktentscheidungen und produktweiten Kriterien
aus `docs/concept.md` auf Implementierung und reproduzierbare Nachweise ab. Es trennt den fertigen
Produktstand bewusst von Prüfungen, die nur auf GitHub Actions, frischen Windows-Profilen oder echter
FIDO2-Hardware ausgeführt werden können.

## Welle 0 – Sicherheitsfundament und Prototyp

**Bestanden.** Electron/React/TypeScript/pnpm, Windows-CI, fünf ADRs, Argon2id/HKDF/AES-GCM,
manipulationsgeschützte Container, strikt typisierte IPC-Schemas und der deutsche
teal-violette Drei-Spalten-Workspace sind umgesetzt. Renderer-Isolation, Sender-/Origin-Prüfung und
fehlender direkter Node-/Dateizugriff werden automatisiert geprüft.

## Welle 1 – Nutzbarer lokaler Tresor

**Bestanden.** Setup und Master-Passwort, mehrere kryptografisch getrennte Tresore, Zugangsdaten und
sichere Notizen, CRUD/Papierkorb, Suche, Ordner, Tags, Favoriten, Generator, Auto-Lock, Maskierung,
Main-Prozess-Clipboard sowie transaktionale Writes und Recovery sind vollständig angebunden.

## Welle 2 – Datentypen und Anhänge

**Bestanden.** Alle neun vereinbarten Eintragstypen, freie Felder, chunkverschlüsselte Anhänge,
Größenlimit, Preview-Allowlist und Offline-TOTP funktionieren im gemeinsamen import-/exportneutralen
Datenmodell. Roundtrip-, Manipulations- und 100-MB-Grenztests sind enthalten.

## Welle 3 – Wiederherstellung und Datensicherheit

**Bestanden.** Einmaliger gruppierter Recovery-Key, natives verschlüsseltes Backup, Rotation,
vollständige semantische Restore-Prüfung, verschlüsseltes redigiertes Audit und eine crash-sichere
Mehrdatei-Migrationsinfrastruktur sind umgesetzt. Backup- und Migrations-Commits prüfen unmittelbar
vor dem Austausch nochmals Live-Dateisatz und Hashes; nicht terminale Migrationen werden bytegenau
zurückgerollt. Details: [Format-Baseline](data-migrations.md).

## Welle 4 – Import, Export und Sicherheitscheck

**Bestanden.** Bitwarden, 1Password, LastPass, KeePass, Proton Pass, Browser-CSV sowie generisches
CSV/JSON werden mit Vorschau, Auswahl, Feldzuordnung, Fehlern und Dubletten verarbeitet. Klartext
JSON/CSV verlangt Warnung, Bestätigungsphrase, Zielwahl und Master-Passwort. Der vollständig lokale
Check deckt schwache, wiederverwendete, alte, unvollständige und SSH-bezogene Befunde ab.

## Welle 5 – Faktoren und Härtung

**Bestanden.** WebAuthn-Signaturprüfung, echter PRF-Wrap, sichtbarer Presence-Fallback, lokale
TOTP-Sperre mit ehrlicher Einschränkung, Content Protection, gehärtete Electron-Fuses,
CSP-/Navigation-/Permission-Härtung, Security-Matrix, NSIS und beide portablen ZIPs sind umgesetzt.
Faktor-Wrap und öffentliche/geschützte Metadaten werden atomar in einer Profilgeneration geändert.

## Welle 6 – Zukunftsfunktionen

**Bestanden.** Die [Passkey-Untersuchung](passkey-research.md) begründet das V1-No-Go,
wiederverwendbare Vorlagen und erweiterte lokale Berichte sind verschlüsselt umgesetzt. Der Release
bleibt wie festgelegt unsigniert; SmartScreen-Hinweis und späterer Signaturpfad sind dokumentiert.

## Welle 7 – Produktivität und Organisation

**Bestanden.** Die Eintragsliste unterstützt explizite Strg-/Umschalt-Mehrfachauswahl und alle
definierten Batch-Aktionen. Endgültiges Löschen verlangt Master-Passwort und Anzahl; Tresorwechsel
schreiben Einträge und Anhänge unter neuen IDs und Zielschlüsseln. Ein crash-fester
Mehrdatei-Koordinator hält Quell- und Zielcontainer samt Anhängen bei Fehler, Abbruch und Neustart
atomar. Gespeicherte Ansichten liegen in geschützten Profilmetadaten, intelligente Ansichten und
zentrale Tag-Normalisierung sind aktiv. Die Strg+K-Befehlsliste (seit Stufe 5 der Schnellzugriff),
lokale Hilfe, Fokus-/Escape-Regeln und die festgelegten Kürzel sind per Renderer-Tests abgedeckt.
Nachweis: 42 Testdateien/217 Tests sowie Build und drei lokale E2E-Smokes grün; echter Electron-E2E
sandboxbedingt übersprungen.

Beim Re-Audit am 26. Juli wurde zusätzlich bestätigt, dass die redigierten Auditdatensätze der
schreibenden Batch-, Cross-Vault- und Purge-Flows innerhalb derselben Mehrdatei-Transaktion
committed werden. Der kombinierte Welle-8-Nachweis unten enthält sämtliche Welle-7-Tests.

## Welle 8 – Datenqualität, Dubletten und Lebenszyklus

**Bestanden.** Import und Datenpflege verwenden denselben Main-only-Dublettendienst mit
normalisierten, HMAC-abgeleiteten Vergleichsmerkmalen. Globale und tresorbezogene Scans sind
revisionsgebunden, koalesziert, fortschrittsfähig und abbrechbar. Die UI begründet Kandidaten,
ermöglicht getrenntes Behalten, optimistisch abgesichertes Verschieben in den Papierkorb sowie
feld- und sammlungsweisen Merge. Merge und Attachment-Neuverschlüsselung werden authentifiziert
verifiziert und gemeinsam mit dem redigierten Audit atomar committed.

Lebenszyklusfelder für Rotation, lokale 2FA-Klassifizierung und Ablaufhinweise werden als
VaultDocument V2 gespeichert; die Vorwärtsmigration V1 → V2 besitzt Snapshot, Mehrdatei-Rollback,
V1-/V2-Fixtures, Idempotenz-, Future-Version- und Abbruchtests. Der lokale Datenqualitätsreport gibt
nur technische Referenzen und Befundcodes aus. Korrekturen verlangen eine Vorschau und ein
kurzlebiges, einmalig verwendbares Main-only-Token. Die optionale Papierkorbfrist steht
standardmäßig auf „nie“, verlangt eine sichtbare Backup-Bestätigung und läuft nur während einer
durchgehend entsperrten Frist ohne Nachholen.

Nachweis des Welle-8-Gates: `corepack pnpm verify` mit 57 Testdateien/307 Tests, Produktionsbundle,
der echte Electron-Flow für Setup, CRUD, Navigation-Härtung und Fresh-Restore sowie vier visuelle
Chromium-Smoke-Flows einschließlich Datenpflege, kleinem Fenster und 200-%-Skalierung.

## Welle 9 – Sicherheitszentrale und lokale Vorsorge

**Bestanden.** Die Sicherheitszentrale bündelt acht klar als lokale Indikatoren bezeichnete Kacheln
für Zugangsdaten, Datenqualität, Faktoren, Backup, Recovery, KDF, Integrität und die optionale
Offline-Datenleckliste. Der Recovery-Bereitschaftstest entschlüsselt ausschließlich den Profil-Gate-
Key im Main-Prozess, speichert nur Zeitpunkt und Erfolg und drosselt Fehlversuche auch dann, wenn
der nachfolgende Status-/Audit-Commit fehlschlägt.

Die vollständige Integritätsprüfung liest Profil, Tresore, Audit, Attachment-Chunks und fachliche
Referenzen frisch vom Datenträger, gibt bei großen Referenzmengen an den Event-Loop ab und wird durch
Lock oder Abbruch sofort invalidiert. Redigierte Befunde überleben bewusst einen beschädigten Profil-
oder Auditcontainer, obwohl ihr optionaler Status dann nicht persistiert werden kann. Bei
erfolgreichem Commit sind Status und Audit atomar; eine gemeinsame Writer-Sperre über alle Tresore,
Profil und Audit schließt das Race zwischen Endprüfung und Commit. Der Cache wird auf die durch den
eigenen Commit erzeugte Revision umgebunden. Der kurzlebige Berichtsexport verweigert direkte und
kanonisch aufgelöste Junction-/Symlink-Pfade unter dem Datenordner.

Die Datenleckfunktion bleibt optional und vollständig offline. Sie akzeptiert nur das dokumentierte
binäre `sha1-count-v1`-Eingabeformat, prüft Struktur, Sortierung, Prüfsumme und Größenlimits,
speichert keinen Passwort-Hash in UI, Audit oder Bericht und lässt Scan, Import und Entfernen nicht
parallel gegeneinander laufen. Index, Profilmanifest und Audit werden atomar installiert bzw.
entfernt; der Index wird weder gesichert noch restauriert und muss nach einem Restore erneut
importiert werden.

Nachweis des Welle-9-Gates: `corepack pnpm verify` mit 72 Testdateien/390 Tests und
`corepack pnpm test:e2e` mit Produktionsbuild sowie 6/6 Playwright-Flows (ein echter Electron-Flow,
fünf visuelle Chromium-Smokes einschließlich Sicherheitszentrale bei 200-%-Skalierung).

## Welle 10 – Backup, Restore und Transfer

**Bestanden.** Das Main-only-Backup-Gesundheitscenter authentifiziert berücksichtigte Backups vor
der Statusberechnung und zeigt nur Zielerreichbarkeit, Größen-/Generationenwerte,
Tresor-/Anhangszahlen, Zeitpunkte und technische Fehlercodes. Es speichert keine Pfade,
Backupnamen oder ursprünglichen Fehlermeldungen und warnt bei einem Sicherungsziel auf demselben
Laufwerk. Die Berechnung ist revisionsgebunden, koalesziert und beim Sperren invalidiert.

Der Restore-Probelauf ist ein einzelner, abbrechbarer Main-Prozess-Job. Er entschlüsselt nur in einen
eigenen temporären Arbeitsbereich, prüft Header, Manifest und semantischen Zustand und entfernt den
Bereich bei Erfolg, Fehler, Abbruch oder Sperre. Der Staging-Baum und seine Verzeichnishierarchie
werden gegen Symlinks/Junctions und Pfadwechsel geprüft; die Staging-Profile, Vaults und Audits
laufen dabei im reinen Leseprüfmodus.

Das portable `.kryptris-vault`-Paket hat einen eigenen zufälligen 256-Bit-Paket-Schlüssel, ein
separates Argon2id-Exportpasswort, AES-256-GCM-Records und ein verschlüsseltes, versioniertes
Manifest. Vorschau und Namenskonfliktprüfung erfolgen vor dem Import. Der Import prüft die
Paketidentität erneut, remappt alle technischen IDs, verschlüsselt optionale Anhänge unter dem
frischen Zielschlüssel und committet Profil-Registry, Vault, Anhänge und Audit gemeinsam. Das
Anhangs-Staging ist eine Main-only-Capability mit kanonischen Verzeichnis- und Dateiidentitäten;
Schreib-, Transaktionslese- und nichtrekursive Bereinigungspfade verweigern direkte oder später
eingehängte Symlink-/Junction-Aliasse. Temporäre Anhangsbuffer werden auf jedem Erfolgs-, Fehler-
und Bereinigungspfad überschrieben. Nach dem bestätigten Commit bleibt das Importergebnis auch bei
einem konkurrierenden Lock oder einer nichtkritischen UI-/Bereinigungsstörung erfolgreich; neue
entschlüsselte Caches werden dann nicht publiziert.

Dashlane-, NordPass- und RoboForm-CSV werden nur anhand dokumentierter Inhalts-Signaturen erkannt
und gegen anonymisierte Fixtures geprüft. Enpass bleibt absichtlich beim generischen CSV-Mapper, da
kein belastbar dokumentiertes natives Layout als sichere Grundlage vorliegt. CSV-Zuordnungsprofile
enthalten nur Namen und Spaltenselektoren, nicht importierte Werte. Drag-and-drop verwendet einen
preload-eigenen, kurzlebigen Einmal-Token; der Renderer kann keinen Dateipfad an die Main-Operation
geben. Der Main-Prozess liest die Datei descriptor-gebunden und verweigert ausgetauschte, symbolisch
verlinkte, zu große oder während des Lesens veränderte Quellen. Die Importzusammenfassung umfasst neue,
übersprungene, doppelte, warnende und fehlerhafte Zeilen; nach dem Import sind die betroffenen
Einträge für die Dubletten-Zentrale verfügbar.

Der Nachweis umfasst gezielte Unit- und Integrationssuiten für Sicherungsstatus, Restore-Probelauf,
Paketformat/-Import, Mapping-Snapshots, Hersteller-Fixtures und den sicheren Quelldateileser sowie
IPC-/Preload- und Renderer-Tests für den Drop-Token. Das Welle-10-Gate bestand mit
`corepack pnpm verify` (81 Testdateien/443 Tests) und `corepack pnpm test:e2e` (Produktionsbuild,
6/6 Playwright-Flows: ein echter Electron-Flow und fünf visuelle Chromium-Smokes).

## Welle 11 – Windows-Integration, Bedienbarkeit und Barrierefreiheit

**Implementiert; die releaseweite Gesamtabnahme wird mit Welle 12 geführt.** Geschützte
Profileinstellungen steuern Minimize-to-Tray, Close-to-Tray, den reversiblen Windows-Autostart und
den minimierten Start. Ein minimierter Windows-Start öffnet keinen entschlüsselten Tresor. Das
Main-Prozess-Tray enthält ausschließlich den Status „gesperrt“ oder „entsperrt“ sowie die Aktionen
„Öffnen“, „Jetzt sperren“ und „Beenden“; es kennt keine Tresor-, Eintrags- oder Geheimdaten. Beim
Schließen in den Infobereich sperrt Kryptris vor dem Verbergen.

Die optionalen lokalen Erinnerungen lesen nur im entsperrten Zustand technische Fälligkeitszählungen
und zeigen einen allgemeinen lokalen Hinweis ohne Titel, Tresorname, Pfad oder Geheimwert. Beim Klick
wird vor dem Öffnen gesperrt; Sperren, Dispose und eine geänderte Erinnerungspräferenz invalidieren
Timer und späte Ergebnisse.

Fokusmodus reduziert Listensubtitel, Tags und Vorschauaktionen und wird ausdrücklich nicht als
kryptografischer Schutz beschrieben. Die UI ergänzt lokale Hilfe, überspringbares Onboarding,
semantische Navigation, sichtbare Fokuszustände, Live-Regionen und eine Einstellung für reduzierte
Bewegung. Unit- und Renderer-Tests decken Tray-/Reminder-Policy, Settings, Onboarding sowie
Tastatur-/Fokuspfade ab; die finale manuelle 200-%-Windows-Prüfung bleibt Teil der Release-Gates.

## Welle 12 – Leistung, Wartbarkeit und Release-Qualität

**Implementiert mit bewusst getrennten Abnahmegrenzen.** Der echte Controller-Entsperrtest startet
mit zwei V1-Tresoren, erhält einen verschlüsselten Anhang und TOTP-Faktordaten, prüft Idempotenz und
rollt einen zwischen zwei Vault-Ersetzungen unterbrochenen Commit beim nächsten Start zurück. Eine
Zukunftsversion wird vor Snapshot und Write abgelehnt. V1-/V2-Fixtures sowie Klartext-Canaries in
Journal und Rollback-Sidecars sind Teil des Nachweises.

Die Eintragsliste verwendet ein virtualisiertes, tastaturbedienbares Fenster statt tausender
gleichzeitiger DOM-Zeilen. Die Suche wird 200 ms entprellt, und eine Renderer-Anfragengeneration
verwirft veraltete Antworten. Main-Prozess-Listen arbeiten mit Autorisierungscheckpoints und
revisionsgebunden koaleszierten Sicherheitsreports; Sperren leert Caches und Pending-Reports, sodass
eine verspätete Auswertung keine neue geheime Anzeige publizieren kann.

Der Artefaktscanner behandelt zusätzlich bekannte Cache-, Bericht-, Restore-/Import-Staging- und
Transaktionspfade sowie verschachtelte ZIP-/ASAR-Inhalte fail-closed. Die einzige bewusst enge
Ausnahme ist ein exakt strukturvalidierter `KRYBRCH1`-Header des öffentlichen Offline-
Datenleckindexes in einem Rollback-Sidecar; sie akzeptiert keine beliebigen Klartextdateien und keine
Fachwerte.

Der [Leistungsnachweis](performance-benchmark.md) dokumentiert einen einzelnen, rein synthetischen
Main-Prozess-Lauf auf einem AMD Ryzen 5 7600X mit Node.js v24.14.0. Bei 10.000 Einträgen wurden
9.968,047 ms für die kalte Liste, 30,710 ms für eine Suche mit warmem Sicherheitsreport,
9.875,643 ms für den vollständigen Sicherheitscheck und 153,253 ms für den vollständigen
Dublettenscan aufgezeichnet. Die Messung umfasst weder Renderer-Frames noch den Zeitpunkt des ersten
sichtbaren UI-Feedbacks, IPC-/Structured-Clone-Kosten oder echte 200-%-Windows-Skalierung. Die
Roadmap-Ziele „unter 200 ms bis zum ersten sinnvollen UI-Feedback“ und „kein blockierter
Renderer-Frame über 100 ms“ sind daher ausdrücklich **nicht als bestanden markiert**.

Der aktuelle Quelltest `corepack pnpm verify` bestand mit 87 Testdateien und 487 Tests. Das
Produktions-Dependency-Audit war ohne Befund, die Lizenz-Allowlist akzeptierte 154
Produktionspakete und der aktuelle `dist`-Artefaktscan fand in 143 Dateien keine bekannte Canary.
`corepack pnpm test:e2e` bestand mit 7/7 Flows: einem echten Electron-Flow und sechs visuellen
Chromium-Smokes. Der finale `make`-Lauf erzeugte x64- und ARM64-NSIS-Installer sowie ZIPs mit
`buildUniversalInstaller: false` und `SHA256SUMS.txt`; beide unpacked EXEs bestanden die Fuse-Prüfung.
Der Release-Scan fand in 29.682 Dateien keine Canary. Der installierte x64-NSIS-Payload bestand
Fuse- und Scan-Prüfung in 7.420 Dateien, der packaged Electron-CRUD-/Restore-Flow gegen eine
isolierte Kopie bestand 1/1, und die stille Deinstallation erhielt das Userdata-Sentinel.

## Stufe 5 – Optik und Navigation

Stand: 16. Dezember 2026

**Lokal umgesetzt; Windows-Prüfungen offen.** Stufe 5 ändert Aussehen und Navigation, nicht Format,
Kryptografie oder Funktionsumfang. Die Oberfläche folgt einem festen Satz von Design-Tokens in
`src/renderer/styles.css`; `tests/unit/design-tokens.test.ts` lässt außerhalb dieser Definitionen
keine eigenen Farben, Verläufe, Schriftgrößen, Schriftstärken, Schriftarten, Radien oder Schatten zu
und lehnt die alten Variablennamen ab. `tests/unit/user-copy.test.ts` lehnt Umschreibungen ohne Umlaute,
„Vaulta“ und die abgelösten Begriffe (zum Beispiel „Vault“, „2FA“, „Duplikat“, „Masterpasswort“,
„Testlauf“) in Benutzertexten ab.

### Navigation

Die Seitenleiste enthält Alle Einträge, Favoriten, Sicherheit, Papierkorb, die Ordner sowie unten
Werkzeuge, Einstellungen und die Sperranzeige. Werkzeuge bündelt Import, Sichern & Exportieren,
Tresore, Ordner, Tags, gespeicherte Ansichten, Vorlagen und das Aktivitätsprotokoll; Sicherheit hat
die Tabs Übersicht, Dubletten, Datenqualität und Bericht. `tests/ui/navigation-inventory.test.tsx`
führt jeden Ort der bisherigen Navigation auf und prüft, dass sein Ziel von der Eintragsliste aus in
höchstens zwei Klicks erreichbar ist, auch im schmalen Fenster mit eingeklappter Seitenleiste. Ein
zweiter Teil prüft, dass jedes dieser Ziele auch über einen Befehl im Schnellzugriff (Strg+K)
erreichbar ist; einzige Ausnahme ist das Einblenden der Seitenleiste, weil es nur ein Fensterelement
ist. Zusammen mit `tests/ui/QuickSwitcher.test.tsx` bestanden 110 Tests.

### Einstellungen ohne Speichern-Schaltfläche

Die Einstellungen haben vier Tabs: Sicherheit, Zwischenablage & Sichtschutz, Backups und Erweitert.
Jede Änderung gilt sofort als einzelne Änderung und wird mit „Gespeichert“ bestätigt; lehnt der
Main-Prozess sie ab, springt der Schalter zurück und die Meldung steht darunter. Schwächt eine
Änderung den Schutz ab, fragt Kryptris zuerst das Master-Passwort ab; das automatische Leeren des
Papierkorbs verlangt eine ausdrückliche Bestätigung. Ein Test ordnet jede Option einem der vier Tabs
zu.

### Messwerte der Oberfläche

Gemessen im Linux-Container im gebauten Workspace mit Chromium; „vorher“ ist der Stand vor Stufe 5.

| Wert bei 1440 × 900                              | vorher | nachher |
| ------------------------------------------------ | -----: | ------: |
| vollständig sichtbare Listenzeilen               |      5 |      13 |
| Höhe der Oberfläche über der Liste               | 371 px |  101 px |
| Bedienelemente im Fenster ohne Listenzeilen      |     48 |      32 |
| Seitenleiste passt ohne Scrollen                 |   nein |      ja |
| Schriftgrößen im Fenster / kleinste Schriftgröße | 15 / 9 |  5 / 12 |
| Schriftstärken im Fenster                        |      7 |       2 |
| abgeschnittene Texte / umbrochene Beschriftungen |  4 / 3 |   0 / 0 |
| Verläufe / Leuchteffekte                         | 19 / 3 |   0 / 0 |
| Kontrast-, Rand- und Fokusfehler                 |      2 |       0 |

Bei 1080 × 680 bleibt die Seitenleiste angedockt, alles passt ins Fenster und 9 Zeilen sind
sichtbar (vorher 3). Bei 1280 × 720 sind es 10 Zeilen, bei 1920 × 1080 16; abgeschnittene Texte gibt es in
keiner der vier Größen. Der Schnellzugriff bietet 55 Befehle (vorher 10). Zeilenhöhe und
Renderer-Zeiten stehen im [Leistungsnachweis](performance-benchmark.md#stufe-5-optik-und-navigation).

### Ablauf in Electron

In Electron 43.1.0 für Linux unter Xvfb bestand ein vollständiger Ablauf mit einem Profil mit 300
Einträgen und einem mit zehn Anhängen: Entsperren, Suchen, Öffnen, Passwort kopieren, Bearbeiten und
Speichern, in den Papierkorb verschieben und rückgängig machen, einen Schalter in den Einstellungen
umlegen, ein Backup mit einem absichtlich beschädigten Anhang erstellen und Sperren. Die Backup-Frage
nannte den beschädigten Anhang, der Fokus lag auf „Abbrechen“, und nach dem Bestätigen entstand das
Backup mit dem Hinweis, dass ein Anhang fehlt. Nach dem Sperren stand kein Eintragstitel mehr im
DOM. Das lokale Fehlerprotokoll enthielt nur die Kennung der Störung, keinen Titel, kein Passwort und
keinen Dateinamen.

### Offene Prüfungen unter Windows

Nichts aus Stufe 5 wurde unter Windows ausgeführt. Vor einem Release offen sind:

1. das Symbol im Infobereich;
2. Darstellung von Segoe UI Variable und Cascadia Mono und das Einrasten der Schriftstärken 400/600;
3. der Inhaltsschutz des Backup-Dialogs (OD6) bei Bildschirmaufnahmen;
4. „Fehlerprotokoll öffnen“ im Explorer, der Pfad unter `%APPDATA%` und gesperrte Dateien beim
   Fehlerprotokoll;
5. dass der Hinweis bei einem nicht startenden Ableitungs-Worker (OD8) gezeichnet wird, bevor der
   Main-Prozess die Ableitung blockiert;
6. erzwungene Farben und hoher Kontrast;
7. Skalierung mit 150 % bis 200 %;
8. der E2E-Ablauf `electron-vault-flow`, der nur auf dem Windows-Runner läuft.

## Stufe 6 – Veröffentlichung

Stand: 16. Dezember 2026

**Lokal unter Linux geprüft; Windows-Prüfungen offen.** Stufe 6 bereitet Kryptris 2.0.0 als erste
öffentliche Version vor: Lizenz GPL-3.0-or-later mit `LICENSE` und `THIRD_PARTY_NOTICES.txt` neben
`Kryptris.exe`, Electron 45.8.0 mit electron-builder 26.18.1, ein schlankeres `app.asar`, „Über
Kryptris“ vor und nach dem Entsperren sowie der einmalige Umzug des Datenordners von
`%APPDATA%\Vaulta` nach `%APPDATA%\Kryptris` ([ADR-0009](architecture/adr-0009-data-folder.md)).
Der Ablauf bis zum Release steht in [docs/release.md](release.md).

### Lokale Prüfungen

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck` und `pnpm build` bestanden.
- `pnpm test`: 155 Testdateien bestanden, 1 übersprungen; 1.585 Tests bestanden, 4 übersprungen
  (IPv6-Loopback fehlt im Container, drei Tests laufen nur unter Windows).
- `pnpm audit:prod`: 118 ausgelieferte Pakete einschließlich Electron, kein Hinweis der Stufe high
  oder critical.
- `pnpm licenses:prod`: 117 ausgelieferte Pakete unter erlaubten Lizenzen,
  `THIRD_PARTY_NOTICES.txt` aktuell.
- actionlint und der PowerShell-Parser fanden in beiden Workflows keinen Fehler.

### Linux-Paket und echter Ablauf in Electron 45.8.0

Gemessen mit einem Linux-`--dir`-Paket im Container; „vorher“ ist der Stand vor Stufe 6 mit
Electron 43.1.0.

| Wert                                            |       vorher |      nachher |
| ----------------------------------------------- | -----------: | -----------: |
| Größe von `app.asar`                            | 54.101.307 B | 16.127.408 B |
| Dateien / Pakete in `app.asar`                  |    7.486/154 |     1.471/61 |
| Quellkarten in `app.asar`                       |        2.694 |            0 |
| nur von der Oberfläche genutzte Pakete im Paket |            9 |            0 |
| Sprachdateien von Chromium                      |           55 |            2 |
| `LICENSE.txt` und Drittanbieter-Hinweise        |         nein |           ja |
| Sicherheitsabläufe in Electron (300 / 1.000)    | 24/25, 24/25 | 25/25, 25/25 |

Die neun Fuses sind vor und nach dem Wechsel gleich gesetzt. Beide Profile ließen sich aus dem
gepackten `app.asar` mit einem Argon2-Worker entsperren. Der vorher fehlgeschlagene Ablauf
„Zwischenablage beim Beenden leeren“ besteht jetzt. Der E2E-Ablauf `electron-vault-flow` bestand
1/1. Bei 1.000 Einträgen gab es keinen Renderer-Task über 100 ms und keine Interaktion über
200 ms; die Importvorschau mit 1.000 Zeilen brauchte 1.431 ms.

Die Szenarien zum Datenordner bestanden 26/26: Umzug mit gleichem Inhalt und gleicher Inode,
Entsperren danach, Chromium-Zustand mitgezogen, genau eine Protokollzeile ohne Pfad, zweiter Start
ohne Änderung, Rückstufung auf 1.x, beide Ordner mit Daten samt Hinweis, laufende ältere Version,
gleichzeitige Starts, echter `EPERM` beim Umbenennen mit Rückfall auf den alten Ordner, ein
Kryptris-Ordner ohne Daten und kein zusätzlicher Ordner `kryptris`.

### Offene Prüfungen unter Windows

Nichts aus Stufe 6 wurde unter Windows ausgeführt. Vor dem Release prüfen `ci.yml` und
`windows-release.yml` auf `windows-2025` beziehungsweise von Hand:

1. NSIS-Installation und -Deinstallation, deutscher Installer ohne Lizenzseite, Datenerhalt nach der
   Deinstallation;
2. Versionsinformationen von `Kryptris.exe` und den Setup-Dateien, `Kryptris_wer.dll` statt
   `electron_wer.dll` und der 7z-Filter der Installer-Nutzlast;
3. der Umzug mit dem echten AppData-Ordner: blockierte Datei, Sperrdatei von Chromium, Groß- und
   Kleinschreibung unter NTFS;
4. dass der DPAPI-Schlüssel in `Local State` den Umzug übersteht (nicht automatisch geprüft);
5. die Zwischenablage mit Electron 45 unter Windows, auch mit Zwischenablageverlauf;
6. die echte Sandbox, SmartScreen, Smart App Control und der Start auf ARM64.

## Stufe 7-2 – Direktentsperrung mit Sicherheitsschlüssel

Stand: 19. Dezember 2026

**In Release-Builds eingeschaltet.** Ein registrierter FIDO2-Sicherheitsschlüssel mit PRF und
eigener PIN kann Kryptris ohne Master-Passwort und ohne Authenticator-Code entsperren
([ADR 0011](architecture/adr-0011-quick-unlock.md)). Bis zur Handabnahme unten war der Schalter
`KEY_UNLOCK_AVAILABLE` nur in den Varianten `experimental` und `e2e-flags` an; die Release-Variante
zeigte weder die Schaltfläche noch den Schalter, und alle fünf neuen Kanäle antworteten mit
`FEATURE_DISABLED`. Nach der bestandenen Handabnahme vom 19. Dezember 2026 hat ein eigener
Commit den Schalter auch in der Release-Variante eingeschaltet. Seitdem verlangt
`node scripts/check-build-variant.cjs --variant=release --release-features dist` dort diesen
Schalter an (seit der Freischaltung von Stufe 7-4 auch Windows Hello, seit der Freischaltung der
Sprachen auch die Sprachauswahl) und die Browser-Anbindung aus.

### Lokale Prüfungen

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` und
  `node scripts/check-build-variant.cjs --features-off dist` bestanden.
- `pnpm test`: 169 Testdateien bestanden, 1 übersprungen; 1.792 Tests bestanden, 4 übersprungen.
- Playwright in Electron 45.8.0 unter Linux mit dem virtuellen Authenticator des Chrome DevTools
  Protocol (CTAP 2.1, PRF, Benutzerverifikation):
  - Release-Build: keine Schaltfläche und kein Schalter, `FEATURE_DISABLED` auf allen fünf Kanälen,
    Entsperren mit Master-Passwort und Schlüssel unverändert (1/1);
  - `dist-e2e-flags`: Einrichtung mit Master-Passwort und zwei Berührungen, gesperrter Status nur
    mit `keyUnlock`, Antwort ohne UV-Bit abgelehnt, Entsperren ohne Master-Passwort, Ausschalten
    ohne Passwort, danach keine Schaltfläche mehr (1/1).
- Nicht belegt ist, ob der virtuelle Authenticator mit und ohne PIN verschiedene PRF-Ergebnisse
  liefert. Die kryptografische Bindung an die PIN prüft deshalb nur die Integration `key-unlock` mit
  einem nachgebildeten Schlüssel.
- Mit der Freischaltung (19. Dezember 2026): `pnpm format:check`, `pnpm lint`, `pnpm typecheck`,
  `pnpm build` und `node scripts/check-build-variant.cjs --variant=release --release-features dist`
  bestanden; `pnpm test`: 202 Testdateien bestanden, 1 übersprungen; 2.283 Tests bestanden,
  4 übersprungen. Playwright unter Linux: Einrichtung, Entsperren ohne Master-Passwort, Ablehnung
  ohne UV-Bit und Ausschalten jetzt auch im Release-Build (1/1) und weiter in `dist-e2e-flags`
  (1/1).

### Handabnahme mit echtem Schlüssel unter Windows

Mit einem experimentellen Build auf Windows 11 und einem FIDO2-Schlüssel mit PRF (zum Beispiel
YubiKey 5), dessen PIN gesetzt ist. Für die Zeile „ohne PIN“ ein zweiter Schlüssel ohne PIN oder ein
zurückgesetzter Schlüssel. Etwa 30 Minuten. Nach Schritt 1 ein Backup anlegen (für Zeile 11) und
bei beendetem Kryptris `profile.json` aus `%APPDATA%\Kryptris-Experimentell` kopieren (für Zeile
10); auch zum Zurücklegen Kryptris beenden.

| Nr. | Schritt                                                                                                      | Erwartung                                                                                                                                                  | Ergebnis                        |
| --- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| 1   | Schlüssel unter Einstellungen › Faktoren registrieren, „Mit diesem Schlüssel direkt entsperren“ einschalten  | Rückfrage mit Master-Passwort, danach zweimal Berührung und PIN; Meldung „Direktentsperrung eingerichtet“, Schalter an                                     | bestanden (Inhaber, 19.12.2026) |
| 2   | Sperren                                                                                                      | Sperrbildschirm zeigt „Mit Sicherheitsschlüssel entsperren“, aber keinen Schlüsselnamen                                                                    | bestanden (Inhaber, 19.12.2026) |
| 3   | „Mit Sicherheitsschlüssel entsperren“, berühren, PIN eingeben                                                | Tresor offen ohne Master-Passwort und ohne Authenticator-Code; im Protokoll „Mit Sicherheitsschlüssel entsperrt“                                           | bestanden (Inhaber, 19.12.2026) |
| 4   | Erneut sperren, falsche PIN eingeben                                                                         | Windows meldet die falsche PIN, Kryptris bleibt gesperrt; nach dem Abbrechen „Erneut versuchen“ und das Master-Passwort möglich                            | bestanden (Inhaber, 19.12.2026) |
| 5   | Einrichtung mit einem Schlüssel ohne PIN                                                                     | „Der Sicherheitsschlüssel hat keine PIN. Bitte richte zuerst eine PIN für den Schlüssel ein.“; kein Slot, Faktordaten Version 1                            | bestanden (Inhaber, 19.12.2026) |
| 6   | Schlüssel unter Faktoren entfernen, sperren                                                                  | keine Schaltfläche mehr; Entsperren nur mit Master-Passwort                                                                                                | bestanden (Inhaber, 19.12.2026) |
| 7   | Neu einrichten, Master-Passwort ändern, sperren, mit Schlüssel entsperren                                    | Direktentsperrung funktioniert weiter                                                                                                                      | bestanden (Inhaber, 19.12.2026) |
| 8   | Wiederherstellung mit dem Wiederherstellungsschlüssel                                                        | Slot entfernt, keine Schaltfläche; der Schlüssel muss neu registriert werden                                                                               | bestanden (Inhaber, 19.12.2026) |
| 9   | Schlüssel neu registrieren, Direktentsperrung einschalten und in den Einstellungen wieder ausschalten        | beim Ausschalten keine Passwortabfrage; Meldung „Direktentsperrung ausgeschaltet“                                                                          | bestanden (Inhaber, 19.12.2026) |
| 10  | Nach Schritt 9 die kopierte `profile.json` zurücklegen, mit Schlüssel öffnen                                 | öffnet weiter mit Schlüssel und PIN (bekannte Grenze, ADR 0011); in den Einstellungen so beschrieben; danach gilt wieder das Master-Passwort aus Schritt 1 | bestanden (Inhaber, 19.12.2026) |
| 11  | Ein Backup mit eingerichteter Direktentsperrung in der App mit dem Master-Passwort wiederherstellen, sperren | Slot entfernt, keine Schaltfläche „Mit Sicherheitsschlüssel entsperren“; Entsperren wie vor der Einrichtung                                                | bestanden (Inhaber, 19.12.2026) |

Der Projektinhaber hat alle elf Zeilen am 19. Dezember 2026 mit dem experimentellen Build
bestanden.

Bei verlorenem Schlüssel: Das Master-Passwort allein öffnet ein Profil mit PRF-Schlüssel nicht.
Mit einem zweiten registrierten Schlüssel entsperren und den verlorenen unter Faktoren entfernen;
ohne zweiten Schlüssel bleibt der Wiederherstellungsschlüssel, der alle Faktoren und die
Direktentsperrung entfernt.
Ältere Kopien des Datenordners bleiben mit diesem Schlüssel zu öffnen, bis eine spätere Stufe den
Profilschlüssel austauscht.

## Stufe 7-4 – Schnellentsperrung mit Windows Hello

Stand: 19. Dezember 2026

**In Release-Builds eingeschaltet.** Eine Windows-Hello-Geste (Gesicht, Fingerabdruck oder
Windows-PIN) ersetzt auf diesem PC und in diesem Windows-Konto das Master-Passwort, höchstens sieben
Tage nach dem letzten Entsperren mit dem Master-Passwort und auch nach einem Neustart (F2,
[ADR 0011](architecture/adr-0011-quick-unlock.md) Teil 2). Bis zur Handabnahme unten war der
Schalter `WINDOWS_HELLO_AVAILABLE` nur in den Varianten `experimental` und `e2e-flags` an; die
Release-Variante zeigte weder die Schaltfläche noch den Schalter, alle Windows-Hello-Kanäle
antworteten mit `FEATURE_DISABLED`, und der Main-Prozess lud das native Modul nicht, obwohl es
unsigniert unter `resources\native\kryptris_native.node` im Paket lag
([Release-Anleitung](release.md)). Nach der bestandenen Handabnahme vom 19. Dezember 2026 (Zeilen
1 bis 19) hat ein eigener Commit den Schalter auch in der Release-Variante eingeschaltet;
ausgeliefert wird das Modul unsigniert (F4, [Erweiterungsplan](extensions.md) Abschnitt 13.2).
Seitdem verlangt `node scripts/check-build-variant.cjs --variant=release --release-features dist`
dort Direktentsperrung und Windows Hello an (seit der Freischaltung der Sprachen auch die
Sprachauswahl) und die Browser-Anbindung aus. Zeile 0 mit dem Installer der Release-Variante hat
der Inhaber am selben Tag ebenfalls bestanden.

### Lokale Prüfungen

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`,
  `node scripts/check-build-variant.cjs --variant=release --features-off dist`, `pnpm audit:prod`
  und `pnpm licenses:prod` (mit den Rust-Crates) bestanden; ebenso `cargo fmt --check`,
  `cargo check` und `cargo clippy -D warnings` für `x86_64-pc-windows-msvc` und
  `aarch64-pc-windows-msvc` sowie `cargo deny check`.
- `pnpm test`: 177 Testdateien bestanden, 1 übersprungen; 1.925 Tests bestanden, 4 übersprungen.
  Darunter die Integration `windows-hello` mit nachgebildetem Hello-Adapter und Unit
  `windows-hello-release-main`: Der Release-Main lädt das Modul weder bei Ersteinrichtung,
  Faktorstatus, Passwortwechsel, Sperren, Entsperren und Beenden noch bei den abgelehnten
  Windows-Hello-Kanälen.
- Playwright in Electron 45.8.0 unter Linux mit dem nachgebildeten Hello-Adapter:
  - Release-Build: kein Schalter, keine Überschrift „Windows Hello“, `FEATURE_DISABLED` auf allen
    Kanälen (1/1);
  - `dist-e2e-flags`: Einrichtung mit Master-Passwort und zwei Abfragen, Entsperren ohne
    Master-Passwort, Pause nach fünf abgebrochenen Abfragen, Ende der Pause mit dem
    Master-Passwort, Pause nach sieben Tagen (Uhr des Main-Prozesses vorgestellt), Ausschalten
    ohne Passwort (1/1).
- `KRYPTRIS_BUILD_VARIANT=experimental pnpm build` und
  `check-build-variant --variant=experimental dist` bestanden.
- Nicht lokal geprüft: alles, was echtes Windows braucht. Das Laden des gepackten Moduls unter
  x64 und ARM64 prüft `windows-release.yml` (`tests/e2e/packaged-native.spec.ts`, ohne
  Hello-Abfrage); echte Abfragen, TPM-Nachweis, Vordergrund und Remotedesktop prüft nur die
  Tabelle unten.
- Mit der Freischaltung (19. Dezember 2026): `pnpm format:check`, `pnpm lint`, `pnpm typecheck`,
  `pnpm build`, `node scripts/check-build-variant.cjs --variant=release --release-features dist`,
  `pnpm audit:prod`, `pnpm licenses:prod` und die Rust-Prüfungen bestanden; `pnpm test`:
  202 Testdateien bestanden, 1 übersprungen; 2.284 Tests bestanden, 4 übersprungen. Darunter Unit
  `windows-hello-release-main`: Der Release-Main lädt das Modul aus `resources/native/`, keiner der
  drei Einstiege antwortet mit `FEATURE_DISABLED`, und ohne Windows Hello oder ohne ladbares Modul
  ist es nur nicht verfügbar. Playwright unter Linux: Im Release-Build steht Windows Hello in den
  Einstellungen, der Schalter ist als nicht verfügbar gesperrt, die Kanäle antworten mit
  `NOT_FOUND`, und das Master-Passwort entsperrt danach sofort (1/1); in `dist-e2e-flags` weiter
  Einrichtung, Entsperren, Pausen und Ausschalten (1/1).

### Handabnahme mit echtem Windows Hello

Mit dem ZIP-Testbuild aus `windows-release.yml` (Variante `experimental`, „Kryptris
Experimentell“) auf Windows 11 mit TPM 2.0 und eingerichtetem Windows Hello: Windows-PIN und, wenn
vorhanden, Gesicht oder Fingerabdruck. Für die Zeilen 15 und 16 eine Hyper-V-VM mit Windows 11, für
Zeile 14 ein zweiter PC oder eine VM mit Kryptris. Etwa 90 Minuten ohne die VM. Nur ein Testprofil mit erfundenen Daten verwenden. Die
Gerätedatei liegt in `%LOCALAPPDATA%\Kryptris-Experimentell\device`, das Profil in
`%APPDATA%\Kryptris-Experimentell`. Nach Schritt 1 ein Backup anlegen (für Zeile 14).

| Nr. | Schritt                                                                                                                                                                  | Erwartung                                                                                                                                                                                                                                                                                                     | Ergebnis                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| 0   | Release-Installer aus dem Probebau von `main` installieren, Windows Hello unter Einstellungen › Zugang & Faktoren einrichten, sperren und mit Windows Hello entsperren   | Abschnitt „Windows Hello“ mit dem Schalter; Einrichtung wie in Zeile 1, Entsperren wie in Zeile 3; die Gerätedatei liegt in `%LOCALAPPDATA%\Kryptris\device`, `resources\native\kryptris_native.node` im Programmordner                                                                                       | bestanden (Inhaber, 19.12.2026)         |
| 1   | Einstellungen › Zugang & Faktoren › „Schnell entsperren mit Windows Hello“ einschalten, Master-Passwort eingeben, „Windows Hello einrichten“                             | Windows fragt ein- oder zweimal nach Windows Hello; Meldung „Windows Hello eingerichtet“, Schalter an, Hinweis „Windows Hello gilt bis …“; im Protokoll „Schnellentsperrung mit Windows Hello eingerichtet“; im Ordner `device` liegt `windows-hello-<Profil-ID>.json`                                        | bestanden (Inhaber, 19.12.2026)         |
| 2   | Während Schritt 1 und bei jeder Abfrage unten auf das Fenster achten                                                                                                     | die Abfrage von Windows erscheint vor dem Kryptris-Fenster und nimmt Eingaben sofort an, ohne vorher hineinzuklicken                                                                                                                                                                                          | bestanden (Inhaber, 19.12.2026)         |
| 3   | Sperren, „Mit Windows Hello entsperren“, Geste bestätigen                                                                                                                | Tresor offen ohne Master-Passwort; im Protokoll „Mit Windows Hello entsperrt“. Mit eingerichtetem Authenticator-Code folgt danach der Codeschritt                                                                                                                                                             | bestanden (Inhaber, 19.12.2026)         |
| 4   | „Mit Windows Hello entsperren“ schnell zweimal klicken                                                                                                                   | nur eine Abfrage von Windows                                                                                                                                                                                                                                                                                  | bestanden (Inhaber, 19.12.2026)         |
| 5   | Kryptris über „Beenden“ im Infobereich schließen, neu starten; danach Windows neu starten und Kryptris öffnen                                                            | beide Male „Mit Windows Hello entsperren“ auf dem Sperrbildschirm, Entsperren wie in Zeile 3                                                                                                                                                                                                                  | bestanden (Inhaber, 19.12.2026)         |
| 6   | Bei Gesicht oder Fingerabdruck: in der Abfrage auf die Windows-PIN wechseln und sie eingeben                                                                             | Tresor offen wie in Zeile 3                                                                                                                                                                                                                                                                                   | bestanden (Inhaber, 19.12.2026)         |
| 7   | Sperren, die Abfrage fünfmal abbrechen („Erneut versuchen“ dazwischen)                                                                                                   | nach jedem Abbruch „Windows Hello wurde abgebrochen.“; nach dem fünften „Windows Hello pausiert nach 5 Versuchen ohne Erfolg. Entsperre Kryptris einmal mit dem Master-Passwort.“, Schaltfläche deaktiviert; nach dem Entsperren mit dem Master-Passwort und erneutem Sperren wieder nutzbar                  | bestanden (Inhaber, 19.12.2026)         |
| 8   | Sperren, „Mit Windows Hello entsperren“ und bei offener Abfrage „Beenden“ im Infobereich wählen; Kryptris neu starten                                                    | Kryptris endet nach höchstens wenigen Sekunden, die Abfrage von Windows schließt sich; nach dem Neustart ist Windows Hello weiter nutzbar; der Abbruch zählt wie in Zeile 7 als Versuch                                                                                                                       | bestanden (Inhaber, 19.12.2026)         |
| 9   | Windows Hello in Kryptris ausschalten, neu einrichten und bei offener Abfrage „Jetzt sperren“ im Infobereich wählen; mit dem Master-Passwort entsperren                  | Kryptris ist gesperrt, die Abfrage schließt sich; der Schalter ist danach aus, keine Schaltfläche auf dem Sperrbildschirm                                                                                                                                                                                     | bestanden (Inhaber, 19.12.2026)         |
| 10  | Neu einrichten; in Windows unter Konten › Anmeldeoptionen die PIN ändern; sperren und mit Windows Hello entsperren                                                       | Ergebnis notieren. Erwartet: Entsperren gelingt mit der neuen PIN. Meldet Kryptris stattdessen, Windows Hello sei entfernt worden, ist das sicher, aber in den Einstellungen zu erwähnen                                                                                                                      | bestanden (Inhaber, 19.12.2026)         |
| 11  | Auf dem Anmeldebildschirm von Windows „Ich habe meine PIN vergessen“ nutzen und eine neue PIN festlegen; Kryptris sperren und mit Windows Hello entsperren               | „Windows Hello wurde für Kryptris entfernt, weil der Schlüssel in Windows fehlt oder nicht mehr passt (zum Beispiel nach dem Zurücksetzen der Windows-PIN). …“; Gerätedatei gelöscht; nach dem Entsperren mit dem Master-Passwort ist der Schalter aus. Ergebnis notieren, falls Windows den Schlüssel behält | bestanden (Inhaber, 19.12.2026)         |
| 12  | Neu einrichten; in Windows Gesicht, Fingerabdruck und PIN entfernen; Kryptris sperren (bis zu 30 Sekunden warten); danach die PIN wieder einrichten und erneut versuchen | ohne Windows Hello: Schaltfläche deaktiviert mit „Windows Hello ist auf diesem PC nicht verfügbar. …“, nichts gelöscht. Mit neuer PIN: Meldung aus Zeile 11, weil der alte Schlüssel fehlt; behält Windows ihn, entsperrt Kryptris. Ergebnis notieren                                                         | bestanden (Inhaber, 19.12.2026)         |
| 13  | Neu einrichten, dann das Master-Passwort ändern und sperren                                                                                                              | gleich nach dem Wechsel Meldung „Windows Hello ausgeschaltet“ und Schalter aus; nach dem Sperren keine Schaltfläche „Mit Windows Hello entsperren“; im Protokoll „Schnellentsperrung mit Windows Hello entfernt“                                                                                              | bestanden (Inhaber, 19.12.2026)         |
| 14  | Das Backup aus Schritt 1 auf einem zweiten PC in einem neuen Kryptris mit dem Master-Passwort wiederherstellen und sperren                                               | keine Schaltfläche „Mit Windows Hello entsperren“; der Schalter ist aus und lässt sich dort neu einrichten                                                                                                                                                                                                    | bestanden (Inhaber, 19.12.2026)         |
| 15  | Hyper-V-VM ohne vTPM, Windows-PIN eingerichtet: Windows Hello in Kryptris einrichten                                                                                     | „Windows Hello ist auf diesem Gerät nicht nachweisbar an einen Sicherheitschip (TPM) gebunden und wird deshalb nicht unterstützt.“; Schalter bleibt aus, keine Gerätedatei                                                                                                                                    | bestanden (Inhaber, 19.12.2026)         |
| 16  | Hyper-V-VM mit vTPM: einrichten. Gelingt das, Zeitsynchronisierung mit dem Host ausschalten, Uhr der VM acht Tage vorstellen, Kryptris sperren                           | Ergebnis der Einrichtung notieren. Nach dem Vorstellen: „Windows Hello pausiert, weil Kryptris seit 7 Tagen nicht mit dem Master-Passwort entsperrt wurde. …“, Schaltfläche deaktiviert, keine Abfrage; nach dem Master-Passwort wieder nutzbar. Danach die Uhr zurückstellen                                 | bestanden (Inhaber, 19.12.2026)         |
| 17  | Am PC einrichten; per Remotedesktop anmelden, sperren, „Mit Windows Hello entsperren“, aus- und wieder einschalten versuchen; Sitzung trennen                            | Hinweis „Über Remotedesktop ist die Entsperrung mit Windows Hello nicht möglich.“; ein Klick zeigt ihn als Fehler, ohne Abfrage und ohne gezählten Versuch; die Einrichtung scheitert ebenso. Danach am PC selbst anmelden: Hinweis weg, Entsperren wie in Zeile 3                                            | bestanden (Inhaber, 19.12.2026)         |
| 18  | Ressourcenmonitor › Netzwerk (alle Prozesse) oder `pktmon` mitlaufen lassen und Windows Hello einrichten; danach mit getrenntem Netz erneut einrichten                   | `Kryptris.exe` baut keine Verbindung auf. Verbindungen von Windows-Diensten während des TPM-Nachweises und das Ergebnis ohne Netz notieren und in README „Datenschutz“ übernehmen, bevor der Schalter eingeschaltet wird                                                                                      | bestanden (Messung Inhaber, 19.12.2026) |
| 19  | Auf einem Windows-11-PC mit ARM64, falls vorhanden: Zeilen 1, 3 und 7                                                                                                    | wie dort                                                                                                                                                                                                                                                                                                      | bestanden (Inhaber, 19.12.2026)         |

Der Projektinhaber hat am 19. Dezember 2026 mit dem experimentellen Build die Zeilen 1 bis 17
und 19 bestanden. Für die Zeilen mit „Ergebnis notieren“ (10, 11, 12 und 16) liegt nur die
Rückmeldung vor, dass alles wie erwartet funktioniert, keine weitere Notiz.

Zeile 18 hat der Inhaber am selben Tag auf seinem PC mit dem experimentellen Build aus `cfc2a3b`
gemessen, statt mit Ressourcenmonitor oder `pktmon`: PowerShell als Administrator fragte alle
200 ms `Get-NetTCPConnection` ab (Verbindungen außerhalb von Loopback, neu gegenüber einer
Ausgangsliste, mit Prozess und Dienst); den DNS-Cache von Windows leerte er zu Beginn und gab ihn
am Ende aus. Dazwischen richtete er Windows Hello in Kryptris ein. Ergebnis: keine Verbindung von
Kryptris, keine von `svchost` oder einem anderen Windows-Dienst und keine Namensauflösung eines
Microsoft-Hosts für den TPM-Nachweis (`microsoftaik.azure.net` fehlte im Cache); die übrigen
Einträge gehörten zu anderen Programmen. Ein zweiter Lauf im Flugmodus: Das Einrichten gelang ohne
Netz. Grenze: Eine Abfrage alle 200 ms kann sehr kurze Verbindungen übersehen; diese hätten aber
einen Eintrag im DNS-Cache hinterlassen, und es gab keinen. Auf diesem PC lag das Zertifikat des
Nachweisschlüssels (AIK) des TPM schon vor, der Nachweis lief deshalb lokal. Hat Windows dieses
Zertifikat auf einem PC noch nicht, kann Windows selbst (nicht Kryptris) es einmalig bei Microsoft
abholen; bis dahin kann `GetAttestationAsync` einen vorübergehenden Fehler melden, und Kryptris
lehnt das Einrichten ab (nur `success` gilt), sodass man es später erneut versucht. Kryptris selbst
baut nie eine Verbindung auf. Das Ergebnis steht in README „Datenschutz“.

Zeile 0 hat der Inhaber am 19. Dezember 2026 mit dem Release-Installer aus dem Probebau von `main`
(Stand `2eef2d9`, Lauf von `windows-release.yml` ohne Veröffentlichung) bestanden, zusammen mit
Zeile 8 der [Sprachabnahme](#handabnahme-unter-windows).

Windows Hello ersetzt kein vergessenes Master-Passwort: Es öffnet Kryptris höchstens sieben Tage
nach dem letzten Entsperren mit dem Master-Passwort und nie Backups, die Wiederherstellung oder das
Einrichten von Faktoren. Ein neues Master-Passwort ohne das alte gibt es nur mit dem
Wiederherstellungsschlüssel.

## Sprachen der Oberfläche – Deutsch und Englisch

Stand: 19. Dezember 2026

**Nach der Handabnahme in Release-Builds eingeschaltet.** Kryptris hat eine englische Oberfläche
neben der deutschen ([ADR 0013](architecture/adr-0013-ui-languages.md)). Seit dem 19. Dezember 2026
ist der Schalter `LANGUAGE_CHOICE_AVAILABLE` auch in der Release-Variante an, im selben Release wie
der zweisprachige Installer (Zeile 8). Der Release-Build liest und schreibt `preferences.json`,
zeigt die Sprachauswahl auf den Anmeldeseiten und unter Einstellungen › Erweitert, und
`system.setLanguage` speichert und schaltet um. Bis dahin war der Schalter nur in den Varianten
`experimental` und `e2e-flags` an; die Release-Variante war immer deutsch, las und schrieb keine
`preferences.json`, zeigte keine Sprachauswahl, und `system.setLanguage` antwortete mit
`FEATURE_DISABLED`. Eingeschaltet wurde er nach der Handabnahme unten und der Freigabe der
Sicherheitsaussagen, als die drei Bedingungen aus ADR 0013 erfüllt waren:
`tests/fixtures/i18n-pending.json` ist leer, die englischen Tests von Renderer und Main bestehen,
und die übrigen Literale außerhalb der Kataloge sind einmal von Hand durchgesehen.

### Lokale Prüfungen

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` und
  `node scripts/check-build-variant.cjs --variant=release --features-off dist` bestanden.
- `pnpm test`: 201 Testdateien bestanden, 1 übersprungen; 2.278 Tests bestanden, 4 übersprungen.
  `tests/fixtures/i18n-pending.json` ist `{}`.
- Playwright in Electron 45.8.0 unter Linux (xvfb):
  - Release-Build: keine Sprachauswahl, ein Wechsel wird abgelehnt (1/1);
  - `dist-e2e-flags`: Einrichtung auf Englisch, danach die Ansichten (Liste, Eintrag, Editor,
    Generator, Mehrfachauswahl, Schnellzugriff, Ansichtsmenü, Zuletzt verwendet, Favoriten, leerer
    Papierkorb, Sicherheit mit Dubletten, Datenqualität und Bericht, Werkzeuge mit Import, Vorlagen,
    Aktivitätsprotokoll, Hilfe, Über Kryptris, Sichern & Exportieren, die Verwaltungsdialoge und
    alle vier Reiter der Einstellungen) ohne deutsch wirkenden Text; Wechsel zu Deutsch und zurück
    in den Einstellungen; nach einem Neustart englisch, Wechsel zu Deutsch auf dem Sperrbildschirm,
    nach einem weiteren Neustart deutsch (1/1).
- Sicherheitsaussagen: 317 Markierungen in jedem Katalog, 329 Texte und 14 Bausteine in der Liste
  (siehe unten).
- Installer (19. Dezember 2026): `installerLanguages` ist `["en_US", "de_DE"]`, ohne
  Sprachdialog; `tests/unit/release-metadata.test.ts` prüft über electron-builder die Sprachen und
  dass die erste erzeugte `LangString` englisch ist (Rückfall für andere Anzeigesprachen). Unter
  Linux übersetzt `makensis` 3.0.4.1 ein Probeskript mit beiden Sprachen und den Texten von
  electron-builder. In der deutschen Fassung bleiben `appClosing` und einige fest eingebaute
  Fehlermeldungen der Vorlage englisch, wie schon beim rein deutschen Installer. Den echten
  Installer baut nur `windows-release.yml`.
- Mit der Freischaltung (19. Dezember 2026): `pnpm format:check`, `pnpm lint`, `pnpm typecheck`,
  `pnpm build`, `node scripts/check-build-variant.cjs --variant=release --release-features dist`,
  `pnpm audit:prod`, `pnpm licenses:prod` und die Rust-Prüfungen bestanden; `pnpm test`:
  203 Testdateien bestanden, 1 übersprungen; 2.291 Tests bestanden, 4 übersprungen. Darunter Unit
  `language-release-main`: Der Release-Main liest eine gespeicherte Sprache und setzt `--lang`, ein
  Profil von 2.0.0 ohne `preferences.json` startet auch unter englischem Windows deutsch und
  speichert `de`, eine Neuinstallation folgt der Sprache von Windows, und `system.setLanguage`
  speichert und schaltet um. Die übrigen Literale außerhalb der Kataloge sind von Hand
  durchgesehen: Deutsch steht dort nur noch in Fehlern für Entwickler, die nie angezeigt werden, in
  Spaltennamen des Imports und in Testdaten. Playwright unter Linux: Im Release-Build wechselt die
  Sprachauswahl auf dem ersten Bildschirm die Sprache und behält sie nach einem Neustart (1/1); in
  `dist-e2e-flags` weiter alle Ansichten auf Englisch (1/1).

### Handabnahme unter Windows

Mit einem Build aus `windows-release.yml` desselben Stands, auf dem der Schalter an ist: der
ZIP-Testbuild (Variante `experimental`) für die Zeilen 1 bis 7 und 9 bis 13, für Zeile 8 der
Installer der Release-Variante (dort war der Schalter beim Probebau noch aus; die Sprache des
Installers hängt nicht von ihm ab). Je eine VM mit deutschem und mit englischem Windows 11, für
Zeile 12 ein PC mit eingerichtetem Windows Hello. Nur ein Testprofil mit erfundenen Daten
verwenden. Die Sprache steht in `preferences.json` im Datenordner
(`%APPDATA%\Kryptris-Experimentell` beziehungsweise `%APPDATA%\Kryptris`).

| Nr. | Schritt                                                                                                                                                                                                  | Erwartung                                                                                                                                                              | Ergebnis                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| 1   | Deutsches Windows, leerer Datenordner: Kryptris starten                                                                                                                                                  | Einrichtung auf Deutsch, Sprachauswahl oben rechts zeigt „Deutsch“; `preferences.json` mit `de`                                                                        | bestanden (Inhaber, 19.12.2026) |
| 2   | Englisches Windows, leerer Datenordner: Kryptris starten                                                                                                                                                 | Einrichtung auf Englisch, Auswahl zeigt „English“; `preferences.json` mit `en`                                                                                         | bestanden (Inhaber, 19.12.2026) |
| 3   | Deutsches Windows, unter Einstellungen › Zeit und Sprache Englisch als erste bevorzugte Sprache, leerer Datenordner: starten                                                                             | Ergebnis notieren. Erwartet: Englisch, weil die erste bevorzugte Sprache zählt                                                                                         | bestanden (Inhaber, 19.12.2026) |
| 4   | Auf dem Einrichtungsbildschirm die Sprache wechseln, ohne den Tresornamen zu ändern                                                                                                                      | alle Texte wechseln sofort, der vorgeschlagene Tresorname folgt („Privat“/„Private“), die Karte wird nicht höher                                                       | bestanden (Inhaber, 19.12.2026) |
| 5   | Einrichten, einen Eintrag anlegen, in den Einstellungen › Erweitert die Sprache wechseln                                                                                                                 | Oberfläche, Untertitel, Feldbezeichnungen, Befunde und Passwortstärke wechseln ohne Neustart; Infobereich ebenfalls                                                    | bestanden (Inhaber, 19.12.2026) |
| 6   | Kryptris beenden und neu starten, bei einem Zusatzfeld vom Typ „Datum“ die Datumsauswahl öffnen                                                                                                          | Sprache bleibt; die Datumsauswahl ist jetzt in der gewählten Sprache                                                                                                   | bestanden (Inhaber, 19.12.2026) |
| 7   | Eine Erinnerung auslösen, je einmal in beiden Sprachen                                                                                                                                                   | Benachrichtigung in der gewählten Sprache; sie nennt keinen Inhalt                                                                                                     | bestanden (Inhaber, 19.12.2026) |
| 8   | Installer auf beiden VMs starten                                                                                                                                                                         | Installer auf dem deutschen Windows deutsch, auf dem englischen englisch; kein Sprachdialog. Ergebnis für ein Windows mit `de-AT` oder `de-CH` notieren, falls möglich | bestanden (Inhaber, 19.12.2026) |
| 9   | Auf dem englischen Windows den Ordner `%APPDATA%\Kryptris` einer Installation von 2.0 (mit Tresor, ohne `preferences.json`) nach `%APPDATA%\Kryptris-Experimentell` kopieren, dann den Testbuild starten | Kryptris startet deutsch und schreibt `de` in `preferences.json`                                                                                                       | bestanden (Inhaber, 19.12.2026) |
| 10  | In beiden Sprachen ein Backup speichern (Werkzeuge › Sichern & Exportieren › Backup) und eine Importdatei öffnen                                                                                         | Titel und Dateitypen der Dateidialoge in der gewählten Sprache, Dateiendungen unverändert; die Knöpfe des Dialogs zeigt Windows in seiner Sprache                      | bestanden (Inhaber, 19.12.2026) |
| 11  | Auf Englisch ein Backup wiederherstellen, bis die Rückfrage vor dem Ersetzen erscheint, dann „Cancel“                                                                                                    | Rückfrage vollständig englisch, „Cancel“ ist vorausgewählt; nach dem Abbruch bleiben die Daten unverändert                                                             | bestanden (Inhaber, 19.12.2026) |
| 12  | Auf Englisch Windows Hello einrichten, sperren, mit „Unlock with Windows Hello“ entsperren, beim nächsten Mal die Abfrage abbrechen                                                                      | Texte von Kryptris englisch, auch nach dem Abbruch; die Abfrage selbst zeigt Windows in seiner Sprache                                                                 | bestanden (Inhaber, 19.12.2026) |
| 13  | Auf Englisch im Task-Manager unter „Details“ (Spalte „Befehlszeile“) den Prozess `Kryptris.exe` mit `--type=renderer` beenden; dreimal in einer Minute, jeweils nach dem Neuladen                        | nach dem dritten Mal Rückfrage vollständig englisch, „Reload“ vorausgewählt, daneben „Quit“; Kryptris ist gesperrt; „Esc“ beendet                                      | bestanden (Inhaber, 19.12.2026) |

Der Projektinhaber hat am 19. Dezember 2026 mit dem experimentellen Build die Zeilen 1 bis 7
und 9 bis 13 bestanden; für Zeile 3 liegt nur die Rückmeldung vor, dass alles wie erwartet
funktioniert. Zeile 8 hat er am selben Tag mit dem zweisprachigen Release-Installer aus dem
Probebau von `main` (Stand `2eef2d9`) bestanden; auch dafür liegt nur die Rückmeldung vor, dass es
wie erwartet funktioniert, ein Ergebnis für `de-AT` oder `de-CH` ist nicht notiert.

Die Benachrichtigung bei der Übergabe an den Browser (ADR 0012) lässt sich erst mit der
Browser-Erweiterung aus Autofill Teil 2 auslösen. Ihre Prüfung in beiden Sprachen gehört deshalb in
die Abnahme von Teil 2 ([Browser-Anbindung](#browser-anbindung--chrome-und-edge), Zeilen 6 und 13).

Vor dem Einschalten liest der Projektinhaber außerdem die Liste aller Texte mit der Markierung
`// Sicherheitsaussage`, Deutsch neben Englisch, und gibt sie frei:
[Sicherheitsaussagen: Deutsch neben Englisch](i18n-sicherheitsaussagen.md). Die Liste entsteht mit
`node scripts/security-statements.mjs` aus `src/shared/i18n/de.ts` und `en.ts`; der Test
`tests/unit/security-statements.test.ts` schlägt fehl, wenn sie nicht mehr zu den Katalogen passt.
Ändert sich danach ein markierter Text, braucht er dieselbe Durchsicht. Ergebnis: freigegeben
(Inhaber, 19.12.2026). Danach bekamen am selben Tag auf Wunsch des Inhabers die Zeilen 188, 205,
220 und 222 in der deutschen Spalte die Einzahl bei genau einem Eintrag; die englische Spalte blieb
gleich. Diese vier Zeilen sieht der Inhaber vor dem Einschalten noch einmal durch. Ergebnis:
freigegeben (Inhaber, 19.12.2026). Am 22. Dezember 2026 kam Zeile 283
(`errors.windowsHello.tpmPending.message`) hinzu: die Meldung, wenn Windows beim Einrichten von
Windows Hello die Bindung an den Sicherheitschip gerade nicht nachweisen kann (vorher stand dort
dieselbe Meldung wie ohne TPM). Ergebnis: freigegeben (Inhaber, 22.12.2026).

## Browser-Anbindung – Chrome und Edge

Stand: 25. Dezember 2026

**Noch nicht freigeschaltet.** Kryptris füllt nach einem Klick auf das Symbol der
Kryptris-Erweiterung oder mit Strg+Umschalt+L Anmeldedaten in Chrome und Edge ein, nur für genau
dieselbe `https`-Origin und nur, solange Kryptris entsperrt ist
([ADR 0012](architecture/adr-0012-browser-bridge.md)). Der Schalter `BROWSER_BRIDGE_AVAILABLE`
ist nur in den Varianten `experimental` und `e2e-flags` an. In der Release-Variante sind
Einstellung, Kopplungsdialog und „Verbundene Browser“ unsichtbar, alle Kanäle `browser.*`
antworten mit `FEATURE_DISABLED`, und Kryptris legt keine Pipe an, schreibt nichts in die Registry
und startet kein Relay. Die Store-IDs der Erweiterung und der Schalter kommen in einem eigenen
Commit, der erst auf `main` kommt, nachdem die Handabnahme unten bestanden ist und die
Sicherheitsaussagen freigegeben sind. Die Sicherheitsaussagen der Anbindung, Nr. 331 bis 360
(`browserBridge`) und 361 bis 379 (Browser-Erweiterung) in
[i18n-sicherheitsaussagen.md](i18n-sicherheitsaussagen.md), hat der Inhaber gelesen. Ergebnis:
freigegeben (Inhaber, 25.12.2026). Ändert sich danach einer dieser Texte, braucht er dieselbe
Durchsicht.

Stand der Umsetzung: Einstellung unter Einstellungen › Sicherheit (Einschalten mit dem
Master-Passwort, Ausschalten ohne), Dialog „Browser-Erweiterung verbinden?“ (ohne
Standardschaltfläche, „Verbinden“ erst nach 1,5 Sekunden und erst, wenn die Erweiterung den Code
zurückgeschickt hat, beides auch im Main-Prozess geprüft; Eingabe und Leertaste vorher wirkungslos;
höchstens eine offene Anfrage, Ende nach zwei Minuten und beim Sperren), Liste „Verbundene Browser“
mit „Trennen“ und „Wieder aktivieren“ und den letzten Übergaben seit dem Entsperren, Rückfrage vor
dem Umstellen der Registry-Einträge einer anderen Installation, Windows-Hinweis bei jeder Übergabe
ohne Website in der gerade gewählten Sprache, Eintrag „Anmeldedaten an Browser übergeben“ im
Aktivitätsprotokoll nur mit Eintrags-ID und Kopplungs-ID.

### Lokale Prüfungen

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`,
  `node scripts/check-build-variant.cjs --variant=release --release-features dist`,
  `pnpm audit:prod`, `pnpm licenses:prod` und die Rust-Prüfungen bestanden; `pnpm test`:
  218 Testdateien bestanden, 1 übersprungen; 2.469 Tests bestanden, 4 übersprungen. Darunter die
  Integration `browser-bridge` (Schalter aus, Einschalten mit falschem Passwort, Kopplung erst nach
  1,5 Sekunden, Hinweis auf Englisch, Übergaben und Protokoll ohne Host, Trennen und Wieder
  aktivieren, Ende der Anfrage beim Sperren, Wiederherstellung vergisst die Kopplungen, erneutes
  Lauschen nach dem Entsperren) und UI `browser-bridge` (Einstellung, Dialog mit Sperrzeit und
  abgefangenen Tasten, Liste, Rückfrage vor dem Umstellen).
- Playwright in Electron 45.8.0 unter Linux (xvfb), `tests/e2e/browser-bridge.spec.ts`:
  - Release-Build: keine Einstellung, kein Dialog, `FEATURE_DISABLED`, keine Pipe (1/1);
  - `dist-e2e-flags` mit nachgebildeter Pipe: Einschalten, Kopplung über den Dialog, Suche und
    Übergabe, „Letzte Übergaben“, Trennen, Sperren schließt die Pipe (1/1).
- Playwright der Erweiterung in Chromium unter Linux: 16 Tests bestanden, 4 übersprungen (die
  Windows-Fälle aus `tests/e2e/extension-windows.spec.ts`).
- Sicherheitsaussagen: bei diesem Lauf 331 Markierungen in jedem Katalog, 359 Texte. Seit dem
  22.12.2026 (neue Zeile 283) sind es 332 und 360; neu sind die Zeilen 331 bis 360
  (`browserBridge.*`), die Texte der Erweiterung stehen in den Zeilen 361 bis 379.
- Nicht lokal geprüft: alles, was echtes Windows, echte Browser oder die Stores braucht. Relay,
  Pipe, Registrierung, Update und Deinstallation prüfen `ci.yml` (Job `native-x64`) und
  `windows-release.yml` (Job `browser-bridge-update`); den echten Windows-Hinweis und SmartScreen
  prüft nur die Tabelle unten, die Erweiterung aus den Stores Schritt 4 unter „Für jede Version“ in
  [release.md](release.md#browser-erweiterung-veröffentlichen).

### Handabnahme in Chrome und Edge

Mit zwei Probebauten aus `windows-release.yml` (Variante `release`, `publish` aus, `release_tag`
leer), gestartet auf einem eigenen Branch, nicht auf `main`: P1 beim Commit, der die Store-IDs
einträgt und den Schalter in der Release-Variante einschaltet (Version unverändert), P2 beim
folgenden Versionssprung auf 2.2.0 (CHANGELOG noch mit `JJJJ-MM-TT`). Abgenommen wird P2; Zeile
16 installiert P2 über P1. Lauf und Commit beider Probebauten notieren. Damit `ci.yml` läuft,
gehört zum Branch ein Pull Request als Entwurf. Beide Commits kommen erst nach der Abnahme
unverändert (Fast-Forward) auf `main`. Auf dem Branch entsteht kein Tag: `v2.2.0` wird erst nach
dem Fast-Forward auf den Release-Commit gesetzt, denn Tags werden nie verschoben, und ein einmal
gepushter Tag bliebe auch nach einem abgebrochenen Lauf auf GitHub stehen. Das `JJJJ-MM-TT` ist nur
die zweite Sicherung: Ein Tag-Push oder `publish` bricht daran ab.

Die Erweiterung ist die Abnahmekopie (unten), entpackt im Entwicklermodus geladen; aus den Stores
kommt sie erst nach deren Prüfung (Schritt 4 unter „Für jede Version“ in
[release.md](release.md#browser-erweiterung-veröffentlichen)). Nur in einer VM oder einem eigenen
Windows-Benutzerkonto mit einem Testprofil und erfundenen Daten, denn die Release-Variante nutzt
`%APPDATA%\Kryptris`. Für die Anmeldeseiten Testkonten bei zwei echten Websites mit `https`: Website
A mit Eintrag „A“ (Adressen `https://a.example` und `https://www.a.example`), Website B mit
Anmeldung auf einer Subdomain (`https://login.b.example`) und Eintrag „B“ nur mit der Hauptadresse
`https://b.example`. Die Beispieladressen stehen für die echten Testseiten. Begonnen wird auf
Deutsch, Zeile 13 wechselt zu Englisch.

Vor dem Start von P1 die beiden IDs mit `BROWSER_EXTENSION_IDS` der Release-Variante vergleichen,
nicht mit dem Auge: in einem Klon beim Commit von P1 in PowerShell, jede ID aus dem Dashboard
kopiert (Chrome: Item ID; Edge: aus Partner Center); beide Zeilen müssen `True` ausgeben:

```powershell
$ids = (node --input-type=module -e "const m = await import('./scripts/write-features.mjs'); console.log(m.featuresFor('release').BROWSER_EXTENSION_IDS)").Trim().Split(',')
$ids.Count -eq 2 -and $ids -ccontains (Read-Host 'Item ID Chrome').Trim()
$ids -ccontains (Read-Host 'ID Edge-Add-ons').Trim()
```

#### Abnahmekopie der Erweiterung

Die Zeilen unten nutzen nicht die Erweiterung aus den Stores, sondern eine entpackte Kopie des
unveränderten `Kryptris-2.1.0-browser-extension.zip` aus Release 2.1.0, des Pakets, das als Entwurf
im Chrome Web Store liegt. Nur in dieser Kopie steht der öffentliche Schlüssel des Chrome-Elements
als `key` im Manifest. Chrome gibt einer entpackten Erweiterung mit `key` die ID, die zu diesem
Schlüssel gehört ([key](https://developer.chrome.com/docs/extensions/reference/manifest/key)); die
Kopie hat also die Item ID des Chrome-Elements, die P1 und P2 in `allowed_origins` eintragen. Ob
Edge die ID ebenso aus `key` bildet, dokumentiert Microsoft nicht (nicht bestätigt); Zeile 5 zeigt
es. In Edge prüft die Abnahme damit die ID des Chrome-Elements, nicht die von Edge-Add-ons.

Die Kopie aus 2.1.0 taugt nur, solange das ZIP von P2, aus dem 2.2.0 wird, dieselbe Erweiterung
enthält. Das prüft Schritt 6 unten am Artefakt: dieselben Dateien, alle außer `manifest.json`
byte-gleich, das Manifest gleich bis auf `version`. Ein Vergleich der Quellen reicht nicht: In das
ZIP gehen auch `vite.extension.config.ts`, `scripts/write-features.mjs` (`BROWSER_HOST_NAME`),
`package.json`, zod über `pnpm-lock.yaml`, `LICENSE` und `THIRD_PARTY_NOTICES.txt` ein. Früh
abschätzen lässt sich das in einem Klon; erwartet sind nur `version` in `package.json` und die IDs
und der Schalter in `scripts/write-features.mjs` (Stand 22.12.2026: sonst seit 2.1.0
unverändert):

```sh
git fetch --tags
git diff --stat v2.1.0 <P2> -- extension src/shared/browser-protocol.ts vite.extension.config.ts \
  scripts/write-features.mjs scripts/check-extension.mjs package.json pnpm-lock.yaml \
  LICENSE THIRD_PARTY_NOTICES.txt
```

- Nur in den VMs oder Windows-Benutzerkonten der Abnahme (auch in der frischen VM aus Zeile 16),
  jeweils unter `$HOME\Kryptris-Abnahme\`; nie in einem Klon des Repositorys und nie auf dem PC
  ohne Netzwerk mit dem Signaturschlüssel.
- Nie packen, hochladen oder einchecken. Nicht in ein Browserprofil laden, das die Erweiterung aus
  einem Store hat: Beide hätten dieselbe ID. Die Kopie aktualisiert sich nicht selbst.
- Der Schlüssel ist der Text aus „View public key“ (Reiter Package des Chrome-Elements), nicht der
  eigene Schlüssel für „Verified CRX Uploads“ aus Schritt 3 in
  [browser-stores.md](browser-stores.md#chrome-web-store-element-anlegen-und-id). Die Prüfung der ID
  in Schritt 3 unten fängt eine Verwechslung ab. Den Text mit den Zeilen `-----BEGIN` und `-----END`
  in `$HOME\Kryptris-Abnahme\view-public-key.txt` speichern.

In PowerShell, in jeder neuen Sitzung zuerst die folgenden Zeilen; die Schritte 4 und 5 brauchen
außerdem `$b64`, `$id`, `$text` und `$ins` aus Schritt 3, in einer neuen Sitzung also Schritt 3 ohne
die letzte Zeile wiederholen:

```powershell
$base = "$HOME\Kryptris-Abnahme"
$name = 'Kryptris-2.1.0-browser-extension.zip'
$zip = "$base\$name"
$sums = "$base\SHA256SUMS.txt"
$orig = "$base\original"
$copy = "$base\abnahmekopie-NICHT-HOCHLADEN"
$keyFile = "$base\view-public-key.txt"
```

1. `Kryptris-2.1.0-browser-extension.zip` und `SHA256SUMS.txt` aus Release 2.1.0 nach
   `$HOME\Kryptris-Abnahme\` laden und prüfen:

   ```powershell
   $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
   if ((Get-Content $sums) -cnotcontains "$hash  $name") { throw 'Prüfsumme passt nicht' }
   ```

2. Zweimal entpacken, in `original\` und in `abnahmekopie-NICHT-HOCHLADEN\`:

   ```powershell
   Expand-Archive -LiteralPath $zip -DestinationPath $orig
   Expand-Archive -LiteralPath $zip -DestinationPath $copy
   ```

3. Die ID aus dem Schlüssel berechnen, wie Chromium sie bildet (die ersten 16 Byte von SHA-256 über
   die base64-dekodierten Bytes des Schlüssels, jede Hex-Ziffer 0 bis f als a bis p), mit der Item
   ID aus dem Dashboard vergleichen (Groß- und Kleinschreibung zählt) und den Schlüssel als Text
   einfügen, UTF-8 ohne BOM:

   ```powershell
   $b64 = (Get-Content $keyFile -Raw) -replace '-----[A-Z ]+-----', '' -replace '\s', ''
   $h = [Security.Cryptography.SHA256]::Create().ComputeHash([Convert]::FromBase64String($b64))
   $id = -join ($h[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
   if ($id -cne (Read-Host 'Item ID').Trim()) { throw "Falscher Schlüssel, er ergibt $id" }
   $text = [IO.File]::ReadAllText("$orig\manifest.json")
   if ($text[0] -cne '{') { throw 'manifest.json beginnt nicht mit {' }
   $ins = "`n  `"key`": `"$b64`","
   [IO.File]::WriteAllText("$copy\manifest.json", $text.Insert(1, $ins), (New-Object Text.UTF8Encoding $false))
   ```

4. Die Kopie prüfen; es darf nichts ausgegeben werden (gleiche Dateien, alle außer `manifest.json`
   gleich, das Manifest gleich bis auf die eingefügte Zeile):

   ```powershell
   $rel = { param($d) Get-ChildItem -LiteralPath $d -Recurse -File | ForEach-Object { $_.FullName.Substring($d.Length) } | Sort-Object }
   Compare-Object -CaseSensitive (& $rel $orig) (& $rel $copy)
   & $rel $orig | Where-Object { $_ -cne '\manifest.json' } | Where-Object { (Get-FileHash -LiteralPath "$orig$_").Hash -cne (Get-FileHash -LiteralPath "$copy$_").Hash }
   if ([IO.File]::ReadAllText("$copy\manifest.json").Remove(1, $ins.Length) -cne $text) { 'manifest.json weicht ab' }
   ```

5. Chrome: `chrome://extensions`, „Entwicklermodus“ einschalten, „Entpackte Erweiterung laden“, den
   Ordner `abnahmekopie-NICHT-HOCHLADEN` wählen. Edge: `edge://extensions`, „Entwicklermodus“,
   „Entpackt laden“, derselbe Ordner. In beiden die angezeigte ID kopieren und vergleichen, nicht
   mit dem Auge; es muss `True` herauskommen:

   ```powershell
   (Get-Clipboard).Trim() -ceq $id
   ```

   Der Ordner bleibt bis zum Ende der Abnahme liegen; die Browser laden die Erweiterung aus ihm.

   Zeigt Edge eine andere ID als Chrome, die Kopie aus Edge wieder entfernen. Zeile 5 und die
   Edge-Teile der Zeilen 11 bis 13 sind dann „nicht geprüft“; Edge prüft erst Schritt 4 unter „Für
   jede Version“ in [release.md](release.md#browser-erweiterung-veröffentlichen) mit der Erweiterung
   von Edge-Add-ons. Ob der Schalter trotzdem kommt, entscheidet der Projektinhaber und notiert es
   unter der Tabelle.

6. Sobald P2 vorliegt, vor Zeile 0: das Artefakt `kryptris-windows-v2.2.0` des Laufs von P2 nach
   `$HOME\Kryptris-Abnahme\P2\` entpacken und dessen Erweiterung mit `original\` vergleichen; es
   darf nichts ausgegeben werden (braucht `$rel` aus Schritt 4):

   ```powershell
   $p2 = "$base\P2"
   $p2name = 'Kryptris-2.2.0-browser-extension.zip'
   $p2hash = (Get-FileHash -LiteralPath "$p2\$p2name" -Algorithm SHA256).Hash.ToLower()
   if ((Get-Content "$p2\SHA256SUMS.txt") -cnotcontains "$p2hash  $p2name") { throw 'Prüfsumme passt nicht' }
   Expand-Archive -LiteralPath "$p2\$p2name" -DestinationPath "$p2\erweiterung"
   Compare-Object -CaseSensitive (& $rel $orig) (& $rel "$p2\erweiterung")
   & $rel $orig | Where-Object { $_ -cne '\manifest.json' } | Where-Object { (Get-FileHash -LiteralPath "$orig$_").Hash -cne (Get-FileHash -LiteralPath "$p2\erweiterung$_").Hash }
   $ver = { param($d) [IO.File]::ReadAllText("$d\manifest.json") -creplace '"version": "[^"]*"', '"version": ""' }
   if ((& $ver $orig) -cne (& $ver "$p2\erweiterung")) { 'manifest.json weicht nicht nur in version ab' }
   ```

   Das Ergebnis in Zeile 0 notieren. Gibt es eine Ausgabe, entsteht die Abnahmekopie neu aus dem
   ZIP von P2: die Kopie aus Chrome und Edge entfernen, `original\` und die Kopie löschen, `$name`,
   `$zip` und `$sums` auf `$p2name`, `"$p2\$p2name"` und `"$p2\SHA256SUMS.txt"` setzen (auch in
   jeder neuen Sitzung danach) und die Schritte 1 (ohne das Laden) bis 5 wiederholen.

7. In Zeile 20, nach allen anderen Zeilen: Schritt 4 wiederholen, die Erweiterung aus Chrome und
   Edge entfernen und beide Ordner, `P2\erweiterung\` und die Schlüsseldatei löschen.

| Nr. | Schritt                                                                                                                                                                                                                                              | Erwartung                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Ergebnis |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 0   | Den x64-Installer des veröffentlichten 2.1.0 „nur für mich“ am vorgeschlagenen Ort installieren, einrichten, Testeinträge anlegen; dann den x64-Installer von P2 darüber installieren und entsperren                                                 | Lauf und Commit von P2 und das Ergebnis von Schritt 6 der Abnahmekopie notiert; 2.1.0 zeigt die Einstellung nicht; nach dem Update sind die Testeinträge da, Kryptris startet deutsch, unter Einstellungen › Sicherheit steht „Browser-Anbindung (Chrome und Edge)“, aus; unter beiden `NativeMessagingHosts` aus Zeile 1 kein Schlüssel `org.kryptris.browser`, kein Ordner `%APPDATA%\Kryptris\browser\`                                                        | offen    |
| 1   | Browser-Anbindung einschalten, erst mit falschem, dann mit richtigem Master-Passwort                                                                                                                                                                 | falsches Passwort abgelehnt, Schalter bleibt aus; danach „Bereit: …“; je ein Schlüssel unter `HKCU\Software\Google\Chrome\NativeMessagingHosts` und `HKCU\Software\Microsoft\Edge\NativeMessagingHosts`, Manifest unter `%APPDATA%\Kryptris\browser\` zeigt auf das Relay im Installationsordner                                                                                                                                                                  | offen    |
| 2   | Abnahmekopie in Chrome entpackt laden (Entwicklermodus, Schritt 5 oben), Kryptris in den Hintergrund legen, in der Erweiterung „Verbinden“ starten                                                                                                   | ID gleich der Item ID des Chrome-Elements; Erweiterung öffnet einen eigenen Tab; Kryptris nimmt nicht den Fokus, die Taskleiste blinkt; Dialog „Browser-Erweiterung verbinden?“ mit sechsstelligem Code, keine Schaltfläche vorausgewählt                                                                                                                                                                                                                         | offen    |
| 3   | Im Dialog sofort Eingabe und Leertaste drücken, „Verbinden“ anklicken und zwei Sekunden warten                                                                                                                                                       | nichts geschieht; der Dialog bleibt mit dem Code offen, „Verbinden“ bleibt inaktiv mit „„Verbinden“ ist möglich, sobald du den Code in der Erweiterung eingegeben und dort auf „Bestätigen“ geklickt hast.“                                                                                                                                                                                                                                                       | offen    |
| 4   | Den Code einmal falsch, dann richtig eintippen und „Bestätigen“, Namen „Chrome Test“ eingeben, „Verbinden“                                                                                                                                           | Erweiterung meldet den Tippfehler und lässt neu eingeben; nach dem richtigen Code wird „Verbinden“ aktiv; danach „Browser verbunden.“, „Chrome Test“ unter „Verbundene Browser“                                                                                                                                                                                                                                                                                   | offen    |
| 5   | Dasselbe in Edge mit derselben Abnahmekopie (`edge://extensions`, Entwicklermodus, „Entpackt laden“), Name „Edge Test“                                                                                                                               | dieselbe ID wie in Chrome; wie Zeilen 2 bis 4; Edge-Version notieren (mindestens 133)                                                                                                                                                                                                                                                                                                                                                                             | offen    |
| 6   | Auf der Anmeldeseite von `a.example` auf das Symbol der Erweiterung klicken, „A“ wählen                                                                                                                                                              | Benutzername und Passwort eingefüllt, Formular nicht abgesendet; Windows-Hinweis „Kryptris hat Anmeldedaten an Chrome Test übergeben.“ ohne Website; unter „Letzte Übergaben“ Uhrzeit, „Chrome Test“ und Host; im Aktivitätsprotokoll „Anmeldedaten an Browser übergeben“ ohne Website und Browsernamen                                                                                                                                                           | offen    |
| 7   | Auf `www.a.example` und auf `login.b.example` je Strg+Umschalt+L                                                                                                                                                                                     | auf `www.a.example` füllt Kryptris „A“ ohne Fenster; auf `login.b.example` öffnet sich das Fenster mit „Keine Einträge für login.b.example.“, nichts gefüllt                                                                                                                                                                                                                                                                                                      | offen    |
| 8   | Eine Seite über `http` und eine fremde Website öffnen, Symbol klicken                                                                                                                                                                                | `http`: „Diese Seite verwendet kein HTTPS.“; fremde Website: kein Eintrag; nichts gefüllt, kein Hinweis                                                                                                                                                                                                                                                                                                                                                           | offen    |
| 9   | Kryptris sperren, in Chrome das Symbol klicken                                                                                                                                                                                                       | „Kryptris ist gesperrt oder läuft nicht. …“, nichts gefüllt                                                                                                                                                                                                                                                                                                                                                                                                       | offen    |
| 10  | In Chrome innerhalb einer Minute viermal füllen                                                                                                                                                                                                      | die vierte Übergabe wird abgelehnt; „Chrome Test“ „Pausiert“ mit Hinweis, Erweiterung meldet die Pause; nach „Wieder aktivieren“ füllt Chrome wieder                                                                                                                                                                                                                                                                                                              | offen    |
| 11  | Für „Edge Test“ „Trennen“, dann in Edge das Symbol klicken                                                                                                                                                                                           | „Kryptris kennt diese Verbindung nicht mehr. …“ mit „Neu verbinden“; Chrome füllt weiter                                                                                                                                                                                                                                                                                                                                                                          | offen    |
| 12  | In Edge „Neu verbinden“, den Code eintippen und „Bestätigen“, dann Kryptris sperren; entsperren, wieder „Neu verbinden“, Code eintippen, „Bestätigen“ und zwei Minuten warten, ohne „Verbinden“ zu klicken                                           | beim Sperren schließt der Dialog, die Erweiterung meldet „Kryptris hat die Verbindung abgelehnt oder beendet.“; nach zwei Minuten schließt der Dialog, die Erweiterung meldet „Die Zeit für die Verbindung ist abgelaufen. Bitte erneut versuchen.“; „Edge Test“ bleibt getrennt                                                                                                                                                                                  | offen    |
| 13  | Unter Einstellungen › Erweitert auf English umstellen, in Chrome füllen, Edge neu koppeln; danach in Edge unter `edge://settings/languages` Englisch als Anzeigesprache setzen, Edge neu starten, auf der Anmeldeseite das Symbol klicken und füllen | Kryptris: Einstellung “Browser connection (Chrome and Edge)”, Dialog “Connect browser extension?” mit “Connect” und “Decline”, Liste “Connected browsers”, “Latest handovers”; Windows-Hinweis „Kryptris has handed login details over to Chrome Test.“ ohne Website. Die Erweiterung bleibt in der Sprache des Browsers (Deutsch); nach dem Neustart ist ihr Fenster in Edge englisch („Fill in“, „Login details filled in. Kryptris does not submit the form.“) | offen    |
| 14  | Kryptris beenden, im Registrierungs-Editor den Chrome-Schlüssel auf eine andere `.json` zeigen lassen, starten und entsperren                                                                                                                        | Hintergrundwarnung „Chrome und Edge sind mit einem Kryptris an einem anderen Ort verbunden. …“; Kryptris ändert nichts, bis „Prüfen“ und „Umstellen“ bestätigt sind; danach zeigt der Schlüssel wieder auf diese Installation                                                                                                                                                                                                                                     | offen    |
| 15  | Browser-Anbindung ausschalten                                                                                                                                                                                                                        | ohne Passwort; alle Browser getrennt, Schlüssel und Manifest entfernt                                                                                                                                                                                                                                                                                                                                                                                             | offen    |
| 16  | In frischer VM P1 installieren, einschalten, koppeln (mit einer Abnahmekopie in dieser VM), den x64-Installer von P2 darüber installieren, entsperren und füllen; dann deinstallieren; die Abnahmekopie dieser VM wie in Zeile 20 entfernen          | Update gelingt, auch mit offenem Relay; die Kopplung bleibt und füllt; die Deinstallation entfernt Schlüssel und Manifest, `%APPDATA%\Kryptris` bleibt                                                                                                                                                                                                                                                                                                            | offen    |
| 17  | Das x64-ZIP von P2 entpacken und starten                                                                                                                                                                                                             | Schalter gesperrt mit „Nur in der installierten Version: …“; keine Pipe, keine Schlüssel                                                                                                                                                                                                                                                                                                                                                                          | offen    |
| 18  | Beim ersten Füllen nach der Installation auf SmartScreen und Microsoft Defender achten                                                                                                                                                               | Ergebnis notieren: Meldung, Quarantäne oder Verzögerung beim Start des unsignierten `kryptris-browser-host.exe`                                                                                                                                                                                                                                                                                                                                                   | offen    |
| 19  | Falls ein arm64-Gerät vorhanden ist: Zeilen 0 bis 6 mit dem arm64-Installer von P2                                                                                                                                                                   | wie dort; sonst „nicht geprüft“ notieren                                                                                                                                                                                                                                                                                                                                                                                                                          | offen    |
| 20  | Schritt 7 der Abnahmekopie: Prüfung (Schritt 4 oben) wiederholen, die Kopie aus Chrome und Edge entfernen, beide Ordner, `P2\erweiterung\` und die Schlüsseldatei löschen                                                                            | Prüfung ohne Ausgabe; unter `chrome://extensions` und `edge://extensions` keine Kryptris-Erweiterung mehr                                                                                                                                                                                                                                                                                                                                                         | offen    |

Nicht Teil der Tabelle: die Erweiterung aus den Stores, bei Edge mit ihrer eigenen ID; das prüft
Schritt 4 unter „Für jede Version“ in [release.md](release.md#browser-erweiterung-veröffentlichen)
nach der Freigabe durch die Stores.

Vor dem Einschalten liest der Projektinhaber außerdem die neuen Sicherheitsaussagen, Deutsch neben
Englisch, und gibt sie frei: die Zeilen 331 bis 360 (`browserBridge.*`) und den Abschnitt
„Browser-Erweiterung“ (Zeilen 361 bis 379) in
[Sicherheitsaussagen: Deutsch neben Englisch](i18n-sicherheitsaussagen.md). Ergebnis: offen.

## Festgelegte Produktentscheidungen

Alle Entscheidungen aus Abschnitt 16 des Konzepts sind eingehalten: Kryptris ist eine deutsche,
gehärtete Windows-Electron-App im ruhigen Dunkelmodus, arbeitet ohne Konto, Cloud, Telemetrie oder
Funktionsnetzwerk, nutzt ein Profil mit mehreren Tresoren und das Master-Passwort als Primärzugang.
Recovery ist optional und einmalig, FIDO2-PRF wird kryptografisch und Presence/TOTP nur als lokale
Sperre klassifiziert. Es gibt keine Historie früherer Feldwerte. Native Backups sind verschlüsselt,
Klartext-Exporte stark bestätigt; Datenleckprüfungen erfolgen ausschließlich gegen eine optional
vom Benutzer lokal importierte Liste ohne Online-Abfrage. Die Verteilung besteht aus
unsignierten NSIS-Installern und ZIP-Archiven für x64 und ARM64.

Welle 13 ist ausdrücklich nicht implementiert. Es wurden weder Browser-Erweiterung, Autofill oder
Auto-Type noch Windows-Passkey-Provider, Cloud, Teams oder Teilen ergänzt. Seit Stufe 7-5 liegt
eine Browser-Erweiterung für Chrome und Edge im Quellcode (`extension/`,
[ADR 0012](architecture/adr-0012-browser-bridge.md)); sie wird nicht ausgeliefert, und die
Browser-Anbindung bleibt in der Release-Variante aus.

## Produktweite Abnahmekriterien

| Kriterium                                     | Status                                         | Nachweis                                                                                    |
| --------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Wellen 0–10 abgeschlossen                     | bestanden                                      | obige Zuordnung; Welle 10 mit 81 Testdateien/443 Tests und 6/6 E2E-Flows                    |
| Welle 11 implementiert                        | lokal bestanden; externe Windows-Gates offen   | Tray-/Reminder-/Settings-/Renderer-Tests, 7/7 Workspace-E2E                                 |
| Welle 12 implementiert                        | lokal bestanden; Renderer-/externe Gates offen | 87/87 Testdateien, 487/487 Tests; Audit/Lizenzen, 7/7 E2E, Paket/Fuse/Canary, siehe unten   |
| Welle 13                                      | nicht implementiert                            | bewusstes Entscheidungstor; kein Browser-, Auto-Type-, Passkey-Provider- oder Cloud-Code    |
| zusätzlich Welle 6 umgesetzt                  | bestanden                                      | Passkey-Research, Vorlagen, lokale Berichte                                                 |
| Installation/Nutzung ohne Netzwerk            | lokal bestanden; Windows-Gate offen            | packaged CRUD-/Restore 1/1, stiller NSIS-Uninstall mit erhaltenem Userdata-Sentinel         |
| keine Entschlüsselung ohne Master/Recovery    | bestanden                                      | KDF-/Wrap-/Recovery-/Manipulations- und Verlustszenarien                                    |
| keine sensiblen Daten in Logs/Temp/Artefakten | lokal bestanden; externe Reproduktion offen    | Audit-Redaction, Canary-Tests; Release 29.682 und installierter Payload 7.420 Dateien clean |
| Backup/Restore auf frischem Windows-Ziel      | Integration bestanden; Windows-Gate offen      | Fresh-root-Service-Suite grün; Electron-/Win10-/Win11-Gate vor Tag                          |
| Typen, Anhänge, TOTP, Import/Export/Check     | bestanden                                      | Unit-, Property-, Integrations-, UI- und E2E-Suiten                                         |
| manueller Review ohne kritische Befunde       | bestanden                                      | [Sicherheitsreview](security-review.md), keine offenen kritischen/hohen/mittleren Befunde   |
| Installer und ZIP über Actions reproduzierbar | Workflow abnahmebereit; Taglauf offen          | getrennte Read-only-Build-/Write-Publish-Jobs, Tag-/Hash-/Payload-Gates                     |

## Ausgeführter Nachweis des aktuellen Welle-12-Quellstands

- `corepack pnpm verify`: Prettier, ESLint, drei Typechecks, 87/87 Testdateien und 487/487 Tests
  grün.
- `corepack pnpm benchmark:performance -- --output docs\performance-benchmark-2026-08-13.json`:
  ein synthetischer Main-Prozess-Lauf mit 1.000, 5.000 und 10.000 Einträgen; Umfang und exakte Werte
  stehen im [Leistungsnachweis](performance-benchmark.md). Er ist kein Renderer-Frame-Nachweis.
- `corepack pnpm audit:prod`: ohne Produktionsbefund; `corepack pnpm licenses:prod`: 154 erlaubte
  Produktionspakete.
- `corepack pnpm test:e2e`: 7/7 Flows grün: ein echter Electron-Flow und sechs visuelle
  Chromium-Smokes.
- `corepack pnpm make`: x64- und ARM64-NSIS-Installer sowie ZIPs bei
  `buildUniversalInstaller: false`, einschließlich `SHA256SUMS.txt`.
- Beide unpacked EXEs bestanden die Fuse-Prüfung. `corepack pnpm security:scan-artifacts release`
  fand in 29.682 Dateien keine bekannte Canary.
- Der installierte x64-NSIS-Payload bestand Fuse- und Artefaktscan in 7.420 Dateien. Der isolierte
  packaged Electron-CRUD-/Restore-Flow bestand 1/1; die stille Deinstallation erhielt das
  Userdata-Sentinel.

## Verbindliche externe Release-Gates

Der vollständig abgenommene lokale Release-Kandidat umfasst Wellen 0–12. Die strenge
„produktionsbereit“-Definition aus dem Konzept verlangt vor einem öffentlichen Tag zusätzlich:

1. einen erfolgreichen Lauf von `.github/workflows/windows-release.yml` auf dem Release-Tag;
2. vollständige Offline-Nutzung und Fresh-Restore auf frischen Windows-10- und
   Windows-11-Benutzerprofilen;
3. Sitzungssperre, Standby und optionale Minimize-Sperre auf echtem Windows;
4. Registrierung/Unlock/Verlustpfade mit einem realen FIDO2-Key für PRF und Presence;
5. einen ARM64-Runtime-Smoke-Test auf echter ARM64-Hardware.

Diese Punkte benötigen externe Runner, Betriebssystemprofile oder Hardware. Sie sind keine offenen
Implementierungsbefunde, bleiben aber bis zum Nachweis tag-sperrend.
