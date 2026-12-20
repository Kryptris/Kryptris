# Manueller Sicherheitsreview

Stand: 13. August 2026
Scope: Architektur und Quellcode einschließlich Welle 12; finale Paketnachweise werden aus diesem Quellstand getrennt geführt

## Review-Checkliste

- [x] Main-/Preload-/Renderer-Trennung und Senderprüfung vollständig inspiziert
- [x] keine generische IPC-, Datei-, Shell- oder Netzwerkbrücke im Preload
- [x] `contextIsolation`, Sandbox, CSP, Navigation, Popups und Berechtigungen restriktiv
- [x] KDF-/HKDF-/AES-GCM-Verwendung und Domänentrennung geprüft
- [x] Nonce-Eindeutigkeit, AAD und Container-/Chunk-Manipulationstests geprüft
- [x] Schlüssel-/Pending-State wird bei allen Sperrpfaden verworfen
- [x] Recovery erzwingt ein neues Master-Passwort und entfernt Zusatzfaktoren
- [x] TOTP-/Presence-Modus wird nicht als zusätzlicher kryptografischer Schutz beworben
- [x] alle Importer begrenzen Größe/Felder und führen kein HTML oder Formeln aus
- [x] Markdown ohne Raw-HTML; Vorschauen ausschließlich per Allowlist
- [x] Datei- und Backup-Pfade gegen Traversal, Symlinks und ungeprüfte Rendererwerte abgesichert
- [x] Exporte verlangen Master-Passwort, Warnung, Ziel- und zweite Bestätigung
- [x] Logs, Audit und Fehlerpfade enthalten keine Feldwerte oder Schlüsselmaterialien
- [x] Dubletten- und Datenqualitätsscans sind revisionsgebunden, koalesziert und beim Sperren
      invalidiert
- [x] Merge, Korrektur und automatische Papierkorb-Leerung committen Fachzustand und redigiertes
      Audit atomar
- [x] Korrekturvorschauen verwenden kurzlebige, einmalige Main-only-Token und aktuelle Revisionen
- [x] VaultDocument V1 → V2 besitzt Snapshot, Rollback, Future-Version- und Klartext-Canary-Tests
- [x] automatische Papierkorbfristen sind standardmäßig deaktiviert und werden nie nachgeholt
- [x] Recovery-Bereitschaftstest verarbeitet Schlüssel nur im Main-Prozess, drosselt Fehlversuche
      und persistiert keine Schlüsselanteile
- [x] Integritäts- und Datenleckscans sind revisionsgebunden, abbrechbar und bei Lock vollständig
      ungültig; ihre Berichte, Fortschritte und Audits sind redigiert
- [x] Integritätsstatus, Datenleckmanifest/-index und Audit werden bei Erfolg atomar aktualisiert
- [x] Klartextberichte sowie Datenleck-Staging verwerfen direkte, symbolische und Junction-Aliaspfade
      in den Datenordner
- [x] Backup-Gesundheitswerte enthalten nur technische Status-/Zeitwerte und Fehlercodes, nie Pfade,
      Backupnamen oder ursprüngliche Fehlermeldungen
- [x] Restore-Probeläufe sind einzeln, abbrechbar, beim Sperren invalidiert und bereinigen einen
      descriptor-gebundenen, gegen Symlinks/Junctions geprüften Leseprüf-Staging-Baum
- [x] Portable Tresor-Pakete verwenden einen unabhängigen zufälligen Paket-Schlüssel, Argon2id und
      AES-GCM; Manifest, Dokument und Anhänge werden vor dem atomaren Import vollständig geprüft
- [x] Paket-Anhangs-Staging ist an eine Main-only-Verzeichnis-Capability mit kanonischen
      Verzeichnis-/Dateiidentitäten gebunden; Schreiben, Transaktionslesen und Bereinigen brechen
      bei Symlink-/Junction-/TOCTOU-Wechseln geschlossen ab
- [x] Herstellerimporte erkennen dokumentierte Inhalte statt Dateinamen; Enpass fällt kontrolliert auf
      den generischen Mapper zurück, statt ein unbestätigtes Layout zu erraten
- [x] Drag-and-drop-Pfade bleiben im Preload hinter kurzlebigen Einmal-Tokens; der descriptor-gebundene
      Main-Leser erkennt Symlinks, Größenüberschreitungen und TOCTOU-Austausch
- [x] Tray und lokale Erinnerungen verarbeiten nur Sperrstatus beziehungsweise allgemeine lokale
      Hinweise; Klicks sperren vor dem Öffnen, Reminder werden beim Sperren verworfen
- [x] große Listen verwenden Main-only-Autorisierungscheckpoints, revisionsgebundene koaleszierte
      Sicherheitsreports und verwerfen Pending-/Cache-State beim Sperren
- [x] der echte Controller-Entsperrtest deckt V1 → V2 für mehrere Tresore, Anhang, TOTP, Idempotenz,
      Future-Version und unterbrochenen Commit ab; Journal und Sidecars bestehen Klartext-Canaries
- [x] Artefaktscanner prüft Caches, Berichte, Restore-/Import-Staging, Transaktionsartefakte und
      ZIP-/ASAR-Inhalte; `KRYBRCH1` ist nur mit exaktem öffentlichen Indexheader zulässig
- [x] Produktions-Dependency-Audit aus dem aktuellen Welle-12-Quellstand (`pnpm audit --prod` ohne
      Befund)
- [x] Lizenz-Allowlist aus dem aktuellen Welle-12-Quellstand (154 erlaubte Produktionspakete)
- [x] Artefaktscan des aktuellen `dist`-Baums (143 Dateien, keine bekannte Canary)
- [x] Workspace-Electron-E2E (1 echter Electron-Flow plus sechs visuelle Smokes, 7/7 grün)
- [x] finaler Installer-/ZIP-Rebuild für x64 und ARM64 mit `buildUniversalInstaller: false` und
      `SHA256SUMS.txt`; beide unpacked EXEs bestanden die Fuse-Prüfung
- [x] Canary-Scan des finalen Release-Baums (29.682 Dateien) sowie Fuse- und Payload-Scan der
      installierten x64-NSIS-Kopie (7.420 Dateien) ohne Befund
- [x] isolierter packaged Electron-CRUD-/Restore-Flow (1/1) und stille NSIS-Deinstallation mit
      erhaltenem Userdata-Sentinel

## Nachtrag Stufe 7-2: Direktentsperrung mit Sicherheitsschlüssel

Stand: 19. Dezember 2026. Nach der Handabnahme in Release-Builds eingeschaltet
(`KEY_UNLOCK_AVAILABLE` an). Entwurf und Bedrohungsmodell stehen in
[ADR 0011](architecture/adr-0011-quick-unlock.md).

- [x] bei ausgeschaltetem Schalter inert (bis zur Freischaltung die Release-Variante): keine
      Schaltfläche, kein Schalter; jede Anfrage, die Absenderprüfung und Schema bestehen, erhält
      auf allen fünf Kanälen `FEATURE_DISABLED`, bevor Controller- oder Dienstlogik läuft
      (ungültige Eingaben scheitern wie auf jedem Kanal vorher mit `INVALID_INPUT`); Integration
      und UI `key-unlock` belegen das
- [x] die Release-Variante schaltet diese Funktion ein: `check-build-variant --release-features`
      verlangt `KEY_UNLOCK_AVAILABLE` an (seit Stufe 7-4 auch Windows Hello, seit der Freischaltung
      der Sprachen auch die Sprachauswahl) und die Browser-Anbindung aus; Unit
      `key-unlock-release-main` prüft den Release-Main, E2E `key-unlock` den Release-Build
- [x] fünf neue Kanäle in der Allowlist mit strikten zod-Schemas (unbekannte Felder abgelehnt,
      Größen begrenzt); der Renderer übergibt nur Assertion, PRF-Ergebnis und Kennungen
- [x] Einrichten verlangt eine entsperrte Sitzung und das Master-Passwort; Ausschalten verlangt
      keines, weil es den Schutz erhöht
- [x] Benutzerverifikation doppelt gebunden: `requireUserVerification: true` plus UV-Bit in den
      signierten Authenticator-Daten, und kryptografisch über das PRF-Ergebnis mit PIN (CTAP 2.1
      `CredRandomWithUV`); ein Schlüssel ohne PIN lässt sich nicht einrichten
- [x] der gesperrte Faktorstatus nennt nur `keyUnlock: true`; Schlüsselname, Anzahl, Credential-IDs
      und Salts erreichen den Renderer erst mit der Abfrage und nur als WebAuthn-Optionen
- [x] ein falscher Schlüssel oder ein manipulierter Slot zählt als normaler Fehlversuch mit
      denselben Wartezeiten; der Slot bleibt
- [x] kek, Gate-Key, Schlüsselgeheimnis und PRF-Ergebnisse werden im Main-Prozess überschrieben;
      der Renderer nullt seine PRF-Bytes nach dem Senden; Protokolle enthalten keine Werte

Bewusst angenommene Restrisiken, in den Einstellungen und in ADR 0011 benannt:

- Schlüssel und Schlüssel-PIN ersetzen Master-Passwort und Authenticator-Code, auf jedem PC, auf
  dem das Profil oder ein Backup davon liegt.
- Wer einmal so entsperrt, kann alle Daten des Profils lesen, auch Backups; ein späterer
  Passwortwechsel macht das nicht rückgängig.
- Ausschalten, Entfernen des Schlüssels und Wiederherstellung wirken nur auf das aktuelle Profil.
  Kopien des Datenordners aus der Zeit davor öffnen sich weiter mit Schlüssel und PIN, bis eine
  spätere Stufe den Profilschlüssel austauscht. Ein Backup allein genügt dafür nicht, denn seine
  lesbaren Kopfdaten enthalten keine Faktordaten.
- Schadsoftware im selben Benutzerkonto kann eine eigene Abfrage an den Schlüssel stellen; sie
  erhält das Geheimnis nur, wenn die Person den Schlüssel berührt und die PIN eingibt (ADR 0005).

Die Handabnahme unter Windows ([docs/acceptance.md](acceptance.md)) vom 19. Dezember 2026 hat
der Projektinhaber mit einem experimentellen Build in allen elf Zeilen bestanden: PRF über
`webauthn.dll`, die Meldung für Schlüssel ohne PIN, eine falsche PIN, Ausschalten, Entfernen,
Passwortwechsel, Wiederherstellung, Backup-Wiederherstellung und die ältere Kopie von
`profile.json`. Den virtuellen Authenticator in der echten Windows-Sandbox prüft der E2E-Test
`key-unlock` in der Windows-CI.

## Nachtrag Stufe 7-4: Schnellentsperrung mit Windows Hello

Stand: 19. Dezember 2026. Nach der Handabnahme in Release-Builds eingeschaltet
(`WINDOWS_HELLO_AVAILABLE` an). Entwurf und Bedrohungsmodell stehen in
[ADR 0011](architecture/adr-0011-quick-unlock.md) Teil 2, das native Modul in
[ADR 0010](architecture/adr-0010-native-rust-components.md).

- [x] bei ausgeschaltetem Schalter inert (bis zur Freischaltung die Release-Variante): kein
      Schalter, keine Schaltfläche; jede Anfrage, die Absenderprüfung und Schema bestehen, erhält
      auf den Windows-Hello-Kanälen `FEATURE_DISABLED`; der Faktorstatus nennt kein Windows Hello,
      und der Lader kehrt vor `process.dlopen` zurück. Unit `windows-hello-loader`, Integration und
      UI `windows-hello` belegen das
- [x] die Release-Variante schaltet Windows Hello ein: `check-build-variant --release-features`
      verlangt `WINDOWS_HELLO_AVAILABLE` und `KEY_UNLOCK_AVAILABLE` an (seit der Freischaltung der
      Sprachen auch die Sprachauswahl) und die Browser-Anbindung aus. Unit
      `windows-hello-release-main` prüft den Release-Main mit
      `process.dlopen` als Spion: Er lädt `kryptris_native.node` aus `resources/native/`, keiner
      der drei Einstiege antwortet mit `FEATURE_DISABLED`, und ohne Windows Hello oder ohne
      ladbares Modul zeigt er es nur als nicht verfügbar. E2E `windows-hello` prüft das im
      Release-Build ohne Windows Hello
- [x] Einrichten verlangt eine entsperrte Sitzung, das Master-Passwort, kein Remotedesktop und den
      Nachweis von Windows, dass der Schlüssel im Sicherheitschip liegt (nur
      `KeyCredentialAttestationStatus.Success`); sonst wird der neue Hello-Schlüssel gelöscht
- [x] Windows Hello ersetzt nur das Master-Passwort: Authenticator-Code und ein verpflichtender
      PRF-Sicherheitsschlüssel bleiben erforderlich (Integration `windows-hello`)
- [x] Umschlag AES-256-GCM mit kek aus HKDF-SHA256 über die Signatur; AAD bindet Profil, Slot,
      Epoche und die Passwortfelder des Profilkopfs; Gerätedatei nur in `%LOCALAPPDATA%`, nie in
      einem Backup, und der Artefakt-Scan weist sie in jedem Artefakt ab
- [x] jedes Ereignis, bei dem Windows Hello laut Tabelle in ADR 0011 entfällt, schaltet es aus;
      gelöscht wird nur der Hello-Schlüssel mit dem Namen aus Präfix und Profil-ID, nie ein Name
      aus einer Datei
- [x] Beenden und Sperren während einer Abfrage beenden sie über `helloCancelAll`; beim
      Entsperren zählt das wie ein Abbruch als Versuch. Eine Einrichtung, deren Sitzung
      währenddessen endete, wird nicht übernommen; ein zweiter Klick bei offener Abfrage wird
      abgewiesen
- [x] Protokolle ohne Profil-ID, Pfade, Abfrage, Signatur oder öffentlichen Schlüssel
      (Protokoll-Canary in der Integration `windows-hello`)
- [x] Paket: genau ein Node-API-Modul unter `resources/native/`, keines in `app.asar`
      (`check-asar`, Artefakt-Scan); `windows-release.yml` prüft Hash, Architektur, Importe
      und Versionsressource vor dem Packen und lädt das Modul in der gepackten App unter x64 und
      ARM64

Bewusst angenommene Restrisiken, in den Einstellungen und in ADR 0011 benannt:

- Windows Hello erlaubt immer auch die Windows-PIN. Wer sie kennt und am PC im selben
  Windows-Konto angemeldet ist, entsperrt Kryptris, sofern weder Authenticator-Code noch
  Sicherheitsschlüssel eingerichtet sind.
- Wer so einmal entsperrt, kann alle Daten des Profils lesen, auch Backups; ein späterer
  Passwortwechsel macht das nicht rückgängig.
- Pause nach 5 Versuchen und Ablauf nach 7 Tagen sind Regeln der Oberfläche. Wer die Gerätedatei
  schreiben kann, setzt den Zähler zurück; die Grenze gegen Raten ist die Sperre von TPM und
  Windows.
- Schadsoftware im selben Benutzerkonto kann eine echte Hello-Abfrage auslösen; sie kommt nur
  weiter, wenn die Person die Abfrage bestätigt (ADR 0005).
- Das Modul liegt unsigniert im Paket, wie `Kryptris.exe`. Wer es mit den Rechten des Benutzers
  austauschen kann, kann auch `Kryptris.exe` austauschen; SmartScreen oder Defender können es eher
  beanstanden (F4, [Erweiterungsplan](extensions.md) Abschnitt 13.2).

Die Handabnahme unter Windows ([docs/acceptance.md](acceptance.md)) vom 19. Dezember 2026 hat der
Projektinhaber mit einem experimentellen Build in den Zeilen 1 bis 19 bestanden: echte Abfragen mit
Gesicht, Fingerabdruck und PIN, die Abfrage vor dem Kryptris-Fenster, PIN-Änderung und
zurückgesetzte PIN, Remotedesktop, der TPM-Nachweis mit und ohne (v)TPM und ARM64. Bei der Messung
auf dem PC des Inhabers (`Get-NetTCPConnection` alle 200 ms, DNS-Cache von Windows vorher geleert
und danach ausgegeben) baute beim Einrichten weder Kryptris noch ein Windows-Dienst eine Verbindung
auf, auch nicht für den TPM-Nachweis, und ohne Netz gelang das Einrichten ebenso; sehr kurze
Verbindungen hätte die Abfrage übersehen können, aber einen Eintrag im DNS-Cache hinterlassen. Auf
diesem PC lag das AIK-Zertifikat des TPM schon vor. Fehlt es, kann Windows selbst es einmalig bei
Microsoft abholen; bis dahin lehnt Kryptris das Einrichten ab, wenn `GetAttestationAsync` einen
vorübergehenden Fehler meldet (nur `success` gilt). Zeile 0 mit dem Installer der Release-Variante
hat der Inhaber am selben Tag ebenfalls bestanden.

## Nachtrag: Sprachen der Oberfläche

Stand: 19. Dezember 2026. Nach der Handabnahme in Release-Builds eingeschaltet
(`LANGUAGE_CHOICE_AVAILABLE` an). Entwurf in [ADR 0013](architecture/adr-0013-ui-languages.md).

- [x] bei ausgeschaltetem Schalter (bis zur Freischaltung die Release-Variante) inert bis auf die
      Bestätigungswörter (siehe unten): Kryptris ist deutsch, liest und schreibt keine
      `preferences.json`, setzt kein `--lang` und zeigt keine Auswahl; `system.getLanguage`
      antwortet `de`, `system.setLanguage` `FEATURE_DISABLED` (Unit `ipc-language`,
      `main-startup-data-folder`, UI `language`)
- [x] die Release-Variante schaltet die Sprachauswahl ein: `check-build-variant --release-features`
      verlangt `LANGUAGE_CHOICE_AVAILABLE`, `KEY_UNLOCK_AVAILABLE` und `WINDOWS_HELLO_AVAILABLE` an
      und die Browser-Anbindung aus. Unit `language-release-main` startet den Release-Main wie die
      installierte App: Er liest `preferences.json` in `%APPDATA%\Kryptris` vor `ready` und setzt
      `--lang`, ein Profil von 2.0.0 ohne Datei startet auch auf englischem Windows deutsch und
      schreibt `de`, ein erster Start folgt der Anzeigesprache von Windows, und
      `system.setLanguage` speichert und schaltet um statt `FEATURE_DISABLED`. E2E `language` prüft
      die Auswahl im Release-Build
- [x] `preferences.json` liegt im Ordner der Sitzung neben `data\`, nicht darin: unverschlüsselt,
      Inhalt nur `{"version":1,"language":"de"}` beziehungsweise `"en"`, kein Feld von
      `VaultaSettings`, nicht in Backups. Sie verrät nur die gewählte Sprache. Geschrieben wird in
      eine temporäre Datei mit `0o600`, dann umbenannt; Kryptris legt dafür keinen Ordner an
      (Unit `language-preference`)
- [x] Der Inhalt der Datei wird vor jeder Verwendung gegen `LANGUAGES` geprüft. Eine beschädigte
      oder unbekannte Datei gilt als fehlend. `--lang` erhält nie den Text der Datei, sondern
      `meta.chromiumLang` des Katalogs (`de` oder `en-US`). Eine Datei, die sich nicht lesen lässt,
      wird nicht überschrieben; der Fehler steht ohne Pfad unter `startup.language` im
      Fehlerprotokoll (Unit `language-preference`, `main-startup-data-folder`)
- [x] Kanal `vaulta:system:set-language`: Schema `{ language: 'de' | 'en' }` strikt, keine weiteren
      Felder. Er geht gesperrt und ohne Profil, ohne Master-Passwort und ohne Eintrag im
      Aktivitätsprotokoll; ein kompromittierter Renderer kann damit nur die Sprache der Oberfläche
      ändern. Scheitert das Speichern, bleibt die Sprache unverändert (Unit `ipc-language`,
      `ipc-channel-coverage`)
- [x] Bestätigungswörter (D15): Klartextexport und Export eines privaten Schlüssels prüft Main mit
      `isPhraseOfAnyLanguage()` gegen das Wort jedes Katalogs, also „EXPORTIEREN“ oder „EXPORT“
      und „PRIVATEN SCHLÜSSEL EXPORTIEREN“ oder „EXPORT PRIVATE KEY“; jedes andere Wort wird
      abgelehnt. Das gilt unabhängig vom Schalter, also schon vor der Freischaltung in der
      Release-Variante; die Oberfläche gibt das Absenden nur mit dem Wort der angezeigten Sprache
      frei. Das Wort ist eine Prüfung der Absicht, kein Geheimnis. Die bestätigte Warnung des
      Klartextexports und das Master-Passwort bleiben nötig (Integration
      `vaulta-controller-robustness`)
- [x] Gespeicherte Daten werden beim Umschalten nicht umgeschrieben. Das Aktivitätsprotokoll
      speichert weiter die feste deutsche Zusammenfassung und zeigt sie nach Typ in der aktuellen
      Sprache (Integration `vaulta-controller-language`)
- [x] Ein Wechsel verwirft die Anzeigetexte in den Caches von Main, auch im entsperrten Zustand;
      danach liefert Main nur Texte der neuen Sprache (Integration `vaulta-controller-language`)
- [x] Sicherheitsaussagen tragen in beiden Katalogen `// Sicherheitsaussage`; ein Test verlangt
      dieselben Schlüssel in beiden Sprachen (Unit `i18n-catalogue`). Die Liste zur Durchsicht,
      Deutsch neben Englisch, steht in [i18n-sicherheitsaussagen.md](i18n-sicherheitsaussagen.md)
      und wird mit den Katalogen geprüft (Unit `security-statements`)

Bewusst angenommene Restrisiken:

- Wer in den Datenordner schreiben kann, kann die Sprache der Oberfläche ändern. Er kann damit
  keine Prüfung umgehen.
- Ein falsch übersetzter englischer Sicherheitstext kann Nutzerinnen und Nutzer in die Irre führen.
  Deshalb liest der Projektinhaber vor dem Einschalten jede Sicherheitsaussage in beiden Sprachen.
- Die Datumsauswahl und andere eingebaute Steuerelemente von Chromium folgen `--lang` erst nach
  einem Neustart.

Mit der Handabnahme unter Windows vom 19. Dezember 2026 bestanden
([docs/acceptance.md](acceptance.md)): die Erkennung der Anzeigesprache auf deutschem und englischem
Windows, `--lang` nach einem Neustart, Dateidialoge, Rückfrage vor dem Wiederherstellen,
Infobereich und Benachrichtigungen in beiden Sprachen, Windows Hello in der englischen Oberfläche,
die Rückfrage nach wiederholten Abstürzen der Anzeige und die Sprache des Installers. Die Liste der
Sicherheitsaussagen, auch die vier danach geänderten Zeilen, hat der Inhaber am selben Tag
freigegeben. Das Fehlerfenster „Kryptris konnte nicht gestartet werden“ lässt sich von Hand nicht
gezielt auslösen; seinen Titel prüfen nur die Katalogtests (Unit `user-copy`, `i18n-catalogue`),
die Meldung darin kommt aus denselben Fehlertexten wie in der Oberfläche.

## Nachtrag: Browser-Anbindung

Stand: 19. Dezember 2026. **Noch nicht freigeschaltet** (`BROWSER_BRIDGE_AVAILABLE` in der
Release-Variante aus). Entwurf und Bedrohungsmodell stehen in
[ADR 0012](architecture/adr-0012-browser-bridge.md), Relay und Pipe-Server in
[ADR 0010](architecture/adr-0010-native-rust-components.md).

- [x] bei ausgeschaltetem Schalter inert: keine Einstellung, kein Dialog, keine Liste; die sechs
      Kanäle `vaulta:browser:*` antworten nach Absenderprüfung und Schema mit `FEATURE_DISABLED`;
      Kryptris lädt dafür kein Modul, legt keine Pipe an und schreibt nichts in die Registry
      (Integration und UI `browser-bridge`, E2E `browser-bridge` im Release-Build,
      `check-build-variant --release-features`)
- [x] Einschalten nur entsperrt und mit dem Master-Passwort, Ausschalten ohne; Ausschalten
      entfernt Registry-Schlüssel und Host-Manifest, schließt die Pipe und löscht alle Kopplungen
      in einem Schritt (Unit `browser-bridge-setup`, Integration `browser-bridge`)
- [x] Kanäle: strikte Schemas ohne weitere Felder; Browsername höchstens 60 Zeichen, Kennungen
      als UUID; der Renderer erhält nie ein Kopplungsgeheimnis, nur Name, Zeitpunkte und Pause
      (Unit `ipc-browser-schemas`, `ipc-channel-coverage`)
- [x] Kopplungsdialog: Main zeigt höchstens eine Anfrage und nimmt „Verbinden“ erst 1,5 Sekunden
      nach dem Anzeigen und erst nach dem geprüften `pair-confirm` der Erweiterung an, auch wenn
      ein kompromittierter Renderer früher antwortet; ein früherer Klick lässt den Dialog mit dem
      Code offen; die Anfrage
      endet nach zwei Minuten, beim Sperren und beim Beenden. Der Renderer hat keine
      Standardschaltfläche und fängt Eingabe und Leertaste in der Sperrzeit ab; Kryptris nimmt
      nicht den Fokus, die Taskleiste blinkt (Unit `browser-pairing-prompt`, UI und Integration
      `browser-bridge`)
- [x] Übergaben: nur für exakt dieselbe `https`-Origin, für jede Website eines Eintrags einzeln,
      nur entsperrt und nur kurz nach einem `find`; Grenzen und Pause wie in ADR 0012 (Unit
      `browser-bridge-service`, `browser-protocol`)
- [x] Windows-Hinweis bei jeder Übergabe nur mit dem Browsernamen, in der Sprache der Oberfläche
      zum Zeitpunkt der Übergabe; das Aktivitätsprotokoll erhält „Anmeldedaten an Browser
      übergeben“ nur mit Eintrags-ID und Kopplungs-ID; die Liste der letzten Übergaben mit Host
      steht nur im Arbeitsspeicher und endet beim Sperren (Integration `browser-bridge`)
- [x] Registry-Einträge einer anderen Installation ersetzt Kryptris nur nach ausdrücklicher
      Bestätigung; ohne eingeschaltete Anbindung wird die Bestätigung abgelehnt (Unit
      `browser-registration`, `browser-bridge-setup`, UI `browser-bridge`)
- [x] Nur in der installierten Version für den eigenen Benutzer am vorgeschlagenen Ort; die
      ZIP-Version zeigt den Grund und registriert nichts (Unit `browser-registration`)
- [x] Erweiterung ohne Netzwerkzugriff und mit festen Rechten (Unit `check-extension`,
      `extension-page`, E2E `extension`)

Bewusst angenommene Restrisiken, in ADR 0012 benannt:

- Schadsoftware mit den Rechten des Benutzers kann eine bestehende Kopplung aus dem Browserprofil
  nutzen und so innerhalb der Grenzen Anmeldedaten abrufen, während Kryptris entsperrt ist.
- Wer das Store-Konto übernimmt, kann ein Update ausliefern, das für erratene Websites Titel und
  Benutzernamen erfragt (ohne Hinweis) und Passwörter innerhalb der Grenzen abruft (mit Hinweis).
- Der Windows-Hinweis erscheint nur, wenn Windows Benachrichtigungen zulässt; verlässlich sind die
  Liste „Verbundene Browser“ und das Aktivitätsprotokoll.
- Das Relay wird bis zur Signatur über die SignPath Foundation unsigniert ausgeliefert (F4).

Offen bis zur Handabnahme in Chrome und Edge ([docs/acceptance.md](acceptance.md)): echte
Anmeldeseiten, Klick und Tastenkürzel, der Windows-Hinweis in beiden Sprachen, Pause, Trennen,
Update und Deinstallation, die ZIP-Version, die Reaktion von SmartScreen und Defender auf das
unsignierte Relay und ARM64, dazu die Freigabe der neuen Sicherheitsaussagen.

## Befundklassen

- kritisch: Entschlüsselung, Codeausführung oder Secret-Leak ohne gültigen Zugang
- hoch: Faktor-/Integritätsumgehung oder dauerhafter Klartextrest
- mittel: begrenzte Metadatenoffenlegung, DoS oder unsichere Voreinstellung
- niedrig: Härtungs-/Dokumentationsabweichung ohne unmittelbaren Secretzugriff

## Behobene Befunde

| Schwere | Befund                                                                                                                                                      | Behebung/Nachweis                                                                                                                                                                                                             |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| hoch    | Der Renderer konnte beliebige externe Ziele über eine Shell-Brücke öffnen.                                                                                  | Brücke vollständig aus IPC, Preload und Renderer entfernt; Webseiten bleiben nur kopierbar, Markdown-Links sind nicht interaktiv.                                                                                             |
| hoch    | Setup-Geheimnisse konnten zwischen Recovery-Anzeige und Bestätigung in einem unklaren Pending-Zustand verbleiben.                                           | Eine Auth-Epoch umfasst nun den gesamten Setup-Vorgang; Timeout, Sperren, Suspend und Dispose verwerfen Pending-State und Schlüssel.                                                                                          |
| hoch    | Faktor-Metadaten, PRF-Wrap und geschützter Faktor-State wurden in mehreren Schreibvorgängen geändert.                                                       | Ein serialisierter Compare-and-swap-Commit schreibt alle Faktoränderungen atomar in genau einer Profilgeneration; Crash- und Paralleltests decken Registrierung und Entfernung ab.                                            |
| hoch    | Backup-/Migrationsfolgen konnten bei Absturz oder wechselndem Live-Zustand inkonsistent werden.                                                             | Live-Datei-/Hash-Prüfung, authentifizierte Gesamtvalidierung und ein persistentes Transaktionsjournal mit bytegenauem Rollback wurden ergänzt.                                                                                |
| mittel  | Ein kompromittierter Renderer konnte einen frei gewählten Backup-Ordner übergeben.                                                                          | Nur unmittelbar zuvor nativ ausgewählte, lokale Windows-Pfade werden sitzungsgebunden akzeptiert; UNC, Device- und relative Pfade werden abgelehnt.                                                                           |
| mittel  | Sicherheitsrelevante Einstellungen konnten ohne erneute Master-Bestätigung abgeschwächt werden.                                                             | Jede definierte Abschwächung verlangt die Verifikation des aktuellen Master-Passworts; parallele Updates sind serialisiert.                                                                                                   |
| mittel  | Renderer-Aktivität konnte den Auto-Lock künstlich verlängern.                                                                                               | Vertrauenswürdige Aktivität stammt ausschließlich aus Main-Prozess-Eingabeereignissen; indirekte Renderer-Resetpfade wurden entfernt.                                                                                         |
| mittel  | Restore-Ziele konnten über Symlinks oder Junctions umgeleitet werden.                                                                                       | Restore akzeptiert nur reale Verzeichnisse und verwirft Symlinks/Junctions vor dem Schreiben.                                                                                                                                 |
| niedrig | Temporäre Clipboard-Vergleichsbuffer wurden nicht explizit überschrieben.                                                                                   | Buffer werden in einem `finally`-Pfad genullt.                                                                                                                                                                                |
| hoch    | Cross-Vault- und Attachment-Purge-Aktionen hätten mit einzelnen Dateioperationen Teilzustände hinterlassen können.                                          | Ein gemeinsames technisches Journal, verschlüsselte Rollback-Sidecars, CAS-Prüfungen und Startup-Recovery committen Vaults und Anhänge gemeinsam.                                                                             |
| mittel  | Ein paralleles Sperren konnte den gerade geleerten Saved-View-Cache über einen asynchronen Rollback wiederherstellen.                                       | Rollback stellt einen Snapshot nur bei weiterhin gültiger Auth-Epoch wieder her; Lock/Dispose behalten andernfalls den autoritativen leeren Zustand.                                                                          |
| hoch    | Dubletten-Merge, Datenqualitätskorrektur oder Retention hätten Fachzustand ohne zugehöriges Audit committen können.                                         | Der Auditdatensatz wird vorbereitet, verschlüsselt und als Ziel derselben Mehrdatei-Transaktion geschrieben; Fehler und Sperren rollen sämtliche Ziele zurück.                                                                |
| mittel  | Teure Scans oder Korrekturvorschauen hätten nach Sperren beziehungsweise auf veralteter Revision weiterwirken können.                                       | Main-only-Jobkoordinator, Auth-Epoch, Revisionstoken und Einmal-Vorschautoken verwerfen laufende oder veraltete Arbeit; Lock leert Jobs, Caches und Pending-State.                                                            |
| hoch    | Ein fehlgeschlagener Recovery-Test hätte bei einem nachfolgenden Persistenzfehler nicht zuverlässig zur Drosselung gezählt.                                 | Der kryptografische Fehlversuch wird vor dem optionalen Status-/Audit-Commit als Fehlversuch registriert; Key-Buffer werden in jedem Pfad gelöscht.                                                                           |
| hoch    | Ein beschädigtes Profil oder Audit hätte einen bereits redigierten Integritätsbefund durch den anschließenden Statuscommit unterdrücken können.             | Der Scanner liefert den redigierten Report und ein Main-only-Exporttoken auch bei nicht persistierbarem Status; nur Lock, Abbruch, Auth- und Revisionsfehler werden weitergereicht.                                           |
| hoch    | Eine Vault-Mutation konnte nach der letzten Integritätsrevision und vor dem Status-/Audit-Commit einen veralteten Status veröffentlichen.                   | Alle betroffenen Vault-Writer sowie Profil und Audit werden für die kurze Endprüfung und den atomaren Commit gemeinsam gehalten; der Cache wird auf die resultierende Generation umgebunden.                                  |
| hoch    | Ein Klartextbericht hätte über eine Junction oder einen Symlink in den Datenordner geschrieben und dort eine Datei ersetzen können.                         | Der finale Writer kanonisiert den vorhandenen Pfadpräfix vor `mkdir`, Ersetzen oder Öffnen und verweigert geschützte Wurzeln; Sentinel-Tests decken direkten und Aliaspfad ab.                                                |
| mittel  | Offline-Datenleckscan, -import und -entfernung konnten um dieselbe Indexgeneration konkurrieren.                                                            | Ein serialisierter Main-only-Executor bricht den Scan vor Mutation ab, wartet auf dessen Ende und serialisiert danach neue Scans; Index, Manifest und Audit committen oder rollen gemeinsam zurück.                           |
| hoch    | Ein Restore-Probelauf hätte nach einem Pfadwechsel im temporären Staging-Baum über eine Junction/Symlink lesen oder schreiben können.                       | Die temporäre Wurzel und jede Verzeichnishierarchie werden identitäts- und kanonisch geprüft; Ausgabedateien sind exklusiv und ohne Follow geöffnet, der nachgelagerte Prüfflow ist strikt schreibfrei.                       |
| mittel  | Ein Import konnte zwischen Pfadprüfung und `readFile` gegen eine ausgetauschte Quelldatei laufen.                                                           | Der Main-Prozess liest nur über einen geprüften Read-only-Descriptor, vergleicht Pfad- und Handle-Identität vor/nach dem Lesen und prüft währenddessen die Auth-Epoch.                                                        |
| mittel  | Ein Renderer hätte einen Drag-and-drop-Dateipfad in eine Importoperation einschleusen können.                                                               | Nur der Preload löst den nativen Drop-Pfad auf und mintet einen kurzlebigen Einmal-Token; an Main gelangt ausschließlich der hinterlegte Pfad, Tokens verfallen und werden bei Lock gelöscht.                                 |
| mittel  | Ein Paketimport konnte nach erfolgreichem Commit wegen Sperren oder einer nachgelagerten Cache-, UI- oder Aufräumstörung als fehlgeschlagen erscheinen.     | Der bestätigte Commit wird vor jeder Nacharbeit autoritativ; Caches werden nur bei frischer Auth-Epoch veröffentlicht, sonst verworfen. Warnungen, Buffer-Dispose und Staging-Bereinigung bleiben redigiert und best-effort.  |
| mittel  | Paket-Anhangs-Staging konnte durch einen späten Junction-/Symlink-Wechsel außerhalb des Arbeitsbereichs schreiben oder passende externe Dateien bereinigen. | Controller-Capability, `realpath`-/dev/ino-Prüfungen, `O_NOFOLLOW`, Handle-/Pfadvergleich und nichtrekursiver Cleanup prüfen vor jedem Schritt erneut; Sentinel-Tests decken direkte und späte Aliaswechsel ab.               |
| mittel  | Tray-Status oder lokale Erinnerung hätten Tresor-, Eintrags- oder Geheimmetadaten außerhalb des Fensters anzeigen können.                                   | Die Main-only-Dienste behalten nur Sperrstatus beziehungsweise technische Fälligkeitszählungen. Menü und Benachrichtigung sind generisch; Aktivierung sperrt vor dem Öffnen und Sperren invalidiert Timer/Resultate.          |
| mittel  | Eine verspätete große Listen- oder Sicherheitsauswertung hätte nach Sperren eine Cachegeneration oder Anzeige reaktivieren können.                          | `EntryViewService.listAsync()` prüft Main-only-Autorisierung in Batches, koalesziert nur dieselbe Revision und leert Pending-/Cache-Maps bei Lock; der Renderer verwirft zusätzlich Antworten einer alten Anfragengeneration. |
| hoch    | Ein neuer Laufzeit-, Staging- oder Rollbackpfad hätte geheimen Klartext in ein Releaseartefakt übernehmen können.                                           | Der Scanner verweigert Klartextfelder und unbekannte Runtime-Artefakte, rekursiv auch in ZIP/ASAR. Nur ein exakt geprüfter `KRYBRCH1`-Header eines öffentlichen SHA-1-Index ist als Rollbackbyte zulässig.                    |

## Abschlussbefund

Im geprüften Welle-12-Codepfad besteht **kein offener kritischer, hoher oder mittlerer
Sicherheitsbefund aus dem Quellreview**. `corepack pnpm verify` bestand mit Prettier, ESLint, allen
drei TypeScript-Konfigurationen sowie 87 Testdateien/487 Tests. `pnpm audit --prod` ergab keinen
Befund, die Lizenz-Allowlist akzeptierte 154 Produktionspakete und der aktuelle `dist`-Scan fand in
143 Dateien keine bekannte Canary. Der zusätzliche Controller-Migrationstest und die Scanner-Tests
sind Teil dieses Verify-Laufs.

Der [aufgezeichnete Leistungsnachweis](performance-benchmark.md) misst ausschließlich Main-Prozess-
Pfade. Er bestätigt keine Renderer-Frame-Dauer, keinen Zeitpunkt des ersten sichtbaren UI-Feedbacks,
keine IPC-/Structured-Clone-Kosten und keine Bedienung bei 200-%-Skalierung. Diese UI-Ziele bleiben
daher ausdrücklich nicht als bestanden markiert, obwohl die lokalen Electron-, Paket-, Fuse- und
Payload-Gates bestanden haben.

Node bietet keine descriptor-relative `openat`-/`unlinkat`-API. Die Paket-Staging-Implementierung
schreibt deshalb erst nach der Prüfung des geöffneten Handles und verwendet für die Bereinigung
nichtrekursive, unmittelbar erneuerte Topologie- und Identitätsprüfungen. Ein gleicher Benutzer,
der genau zwischen letzter Prüfung und einer Betriebssystemoperation Dateisystemobjekte austauscht,
kann die Verfügbarkeit stören; ohne gültigen Zugang entsteht daraus weder Klartext noch ein
entschlüsselter Rest. Diese Plattformgrenze ersetzt keine Prüfung auf einem gehärteten Windows-Testsystem.

Der aktuelle Welle-12-Paketlauf erzeugte x64- und ARM64-NSIS-Installer sowie ZIPs mit
`buildUniversalInstaller: false` und `SHA256SUMS.txt`. Beide unpacked EXEs bestanden die Fuse-Prüfung;
der Release-Scan umfasste 29.682 Dateien ohne bekannte Canary. Eine isolierte installierte x64-
NSIS-Kopie bestand Fuse- und Payload-Scan in 7.420 Dateien sowie den packaged Electron-
CRUD-/Restore-Flow (1/1). Die stille Deinstallation erhielt das Userdata-Sentinel. Installer und EXEs
bleiben entsprechend der festgelegten Produktentscheidung bewusst unsigniert.

Vor einem öffentlichen Tag müssen zusätzlich die GitHub-Release-Strecke und die manuellen
Windows-/Hardware-Fälle aus der [Security-Testmatrix](security-test-matrix.md) auf frischen
Windows-10-/Windows-11-Benutzerprofilen bestehen. Dazu gehören insbesondere vollständige
Offline-Nutzung, frischer Backup-Restore, Sitzungssperre/Standby sowie ein realer
FIDO2-PRF-/Presence-Test. Die fehlende Codesignatur ist eine festgelegte Produktentscheidung und muss
mit der dokumentierten SmartScreen-Warnung beibehalten werden.
