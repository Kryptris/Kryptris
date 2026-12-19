# Kryptris Security-Testmatrix

Stand: 19. Dezember 2026

Diese Matrix ist Bestandteil der Abnahme. Automatisierte Fälle laufen in CI;
Hardware-/Windows-Integrationsfälle werden vor einem öffentlichen Tag auf frischen Windows-10- und
Windows-11-Benutzerprofilen wiederholt.

| Bereich         | Fall                                                      | Erwartung                                                                                | Nachweis                                                    |
| --------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| KDF             | Argon2id-Vektor und Parametergrenzen                      | identisches Ergebnis; Produktprofil nie unter 256 MiB                                    | Unit-Test `key-derivation`                                  |
| KDF             | Ableitung im Worker-Thread, Worker-Ausfall                | bytegleich; Main-Thread reagiert; Ausfall als interner Fehler                            | Unit `key-derivation-worker`                                |
| KDF             | Worker-Ausfall beim Entsperren                            | kein Fehlversuch, keine Sperrfrist, nichts geschrieben                                   | Integration `unlock-derivation-count`                       |
| KDF             | Rückfall ohne startbaren Worker (OD8)                     | nur bei Startfehler; gleiche Parameter, bytegleicher Schlüssel; Hinweis vorher           | Unit `key-derivation-fallback`, `key-derivation-equality`   |
| KDF             | Zeitüberschreitung oder Absturz im laufenden Worker (OD8) | kein Rückfall in den Hauptprozess; interner Fehler, kein Fehlversuch                     | Unit `key-derivation-fallback`                              |
| Fehlerprotokoll | Meldung, Pfad, Feld- und Titeltexte in Fehlern (OD5)      | nur Bereich, Token, bekannter Name/Code, App-Frames; kein Inhalt                         | Unit `error-log`; Integration `error-log-content-free`      |
| Fehlerprotokoll | Größe, Rotation, Rate, nicht anlegbarer Ordner (OD5)      | 256 KiB plus ein Vorgänger; 30 Zeilen/min; wirft nie                                     | Unit `error-log`; Integration `error-log-content-free`      |
| Fehlerprotokoll | Öffnen aus der Oberfläche, Übertragung (OD5)              | Kanal ohne Eingabe, Renderer erfährt nur „leer“; nie gesendet                            | Unit `open-error-log-handler`, `ipc-channel-coverage`       |
| Backup          | unbrauchbarer Anhang beim manuellen Backup (OD6/7)        | nichts geschrieben; Frage mit Titeln nur im Fenster des offenen Tresors                  | Integration `backup-unusable-attachments`; UI `BackupViews` |
| Backup          | Zustimmungstoken der Rückfrage (OD6/7)                    | einmalig, 2 min gültig, bei Sperre verworfen; neuer Schaden fragt neu                    | Integration `backup-unusable-attachments`                   |
| Backup          | Restore eines Backups ohne ausgelassene Anhänge (OD6/7)   | Restore gelingt, nur Anzahl gemeldet; beschädigte Bytes weiter Rücknahme                 | Integration `backup-unusable-attachments`                   |
| Backup          | automatisches Backup mit unbrauchbarem Anhang (OD6/7)     | sichtbare Warnung ohne Titel/Dateinamen; Status nur mit Fehlercode                       | Integration `backup-unusable-attachments`                   |
| Schnellzugriff  | Strg+K: Treffer, Kopieren, Sperre                         | nur Titel/Untertitel über `entries.list`; Kopie nur über `entries.copy`; Sperre schließt | UI `QuickSwitcher`                                          |
| Rückgängig      | Papierkorb aus Detail und Mehrfachauswahl                 | stellt genau die verschobenen Einträge wieder her; Fehler bleibt sichtbar                | UI `App` (Rückgängig)                                       |
| Umschlag        | falsches Master-Passwort                                  | kein Profil-Key; generischer Fehler; Rate-Limit                                          | Integration `profile-service`                               |
| Recovery        | korrekter/falscher Key, Prüfsumme                         | nur korrekter Key öffnet; neues Master erforderlich                                      | Integration `profile-recovery`                              |
| Recovery        | Nutzung bei aktivem TOTP/FIDO                             | Faktoren und Public-Daten entfernt; kein stilles Beibehalten                             | Integration `factor-loss`                                   |
| Container       | Roundtrip aller Datentypen                                | bitgetreue fachliche Daten                                                               | Integration `vault-container`                               |
| Container       | Header/Ciphertext/Tag manipuliert                         | `CORRUPT_DATA`, keine Teilantwort                                                        | Unit `encrypted-container`                                  |
| Container       | Absturz vor/nach Rename                                   | letzter bestätigter Stand oder prüfbarer `.previous`-Stand                               | Integration `atomic-write`                                  |
| Container       | Lesen während eines Austauschs im Hintergrund             | Profil bleibt vorhanden; kein `.previous` über neuen Stand; Wert bleibt gespeichert      | Integration `profile-replace-readers`                       |
| Migration       | Absturz nach erstem von mehreren Writes                   | bytegenauer Gesamtrollback; kein gemischter Versionsstand                                | Integration `persistent-migration`                          |
| Anhänge         | Chunk vertauscht/entfernt/angehängt                       | Entschlüsselung/Export scheitert; kein Zielklartext                                      | Integration `attachment-service`                            |
| Anhänge         | 100-MB-Limit/konfiguriertes Limit                         | Import vor Schreiben abgelehnt                                                           | Unit/Integration `attachment-limit`                         |
| Pfade           | Traversal, UNC, absoluter Rendererpfad                    | Schema-/Path-Safety-Ablehnung                                                            | Property-Test `path-safety`                                 |
| Backup-Pfad     | frei gesetzter oder veralteter Rendererpfad               | nur unmittelbar nativ autorisierter lokaler Ordner akzeptiert                            | Unit/Integration Settings                                   |
| Restore-Pfad    | Symlink/Junction und ambiger Crash-Marker                 | fail-closed; Rollback bleibt bis authentifizierter Gesamtprüfung                         | Integration `backup-service`                                |
| Sperren         | fünf Minuten Inaktivität                                  | Schlüssel, Index, Detailzustand und Pending-Faktoren verworfen                           | Unit `auto-lock`; E2E                                       |
| IPC-Ereignis    | Änderungssignal und Frist der Sperre ohne Inhalt          | nur `vaultId`/`revision`/`kind` bzw. `autoLockAt`; gesperrt nie                          | Integration Controller (Änderungssignal)                    |
| Sperren         | Schreibvorgang endet erst nach der Sperre                 | dauerhaft; solange gesperrt weder im Cache noch gemeldet                                 | Integration `vault-service-publish`                         |
| Sperren         | Sperrmeldung im Renderer                                  | Tresordaten, laufende Anfragen und Meldungen verworfen                                   | UI `App` (Zustand, Meldungen, Daten)                        |
| Windows         | Sitzungssperre/Standby/Minimize-Option                    | sofortige Sperre gemäß Einstellung                                                       | manueller Windows-Smoke-Test                                |
| Clipboard       | unveränderter Kryptris-Inhalt                             | nach 5–120 s geleert                                                                     | Unit `clipboard-service`                                    |
| Clipboard       | danach anderer Inhalt kopiert                             | fremder Inhalt bleibt erhalten                                                           | Unit `clipboard-service`                                    |
| Renderer        | Node-/Dateizugriff                                        | `process`, `require`, direkte Pfade nicht verfügbar                                      | E2E `renderer-isolation`                                    |
| IPC             | unbekannter Kanal/falscher Sender/übergroße Daten         | abgelehnt, kein Stack/Secret                                                             | Unit `ipc-guard`                                            |
| Einstellungen   | Schutzfunktion abschwächen                                | gültiges Master-Passwort nötig; parallele Updates serialisiert                           | Integration Controller                                      |
| CSP/Navigation  | Remote-Request, Popup, Navigation                         | blockiert; keine Link-Bridge, Shell nur für „Protokoll öffnen“ (ADR-0004)                | E2E `navigation-policy`                                     |
| TOTP Entry      | RFC-Testvektoren SHA-1/256/512                            | erwartete Codes                                                                          | Unit `totp-service`                                         |
| TOTP Gate       | Verlust/Fehler                                            | kein Unlock; Recovery setzt Faktor zurück                                                | Integration `factor-loss`                                   |
| TOTP Gate       | Codeschritt: falscher Code, Ablauf, Sperre                | Fehlversuch; nach 5 Codes, 2 min, Sperre, neuem Entsperren verworfen, Gate-Key genullt   | Integration `unlock-derivation-count`                       |
| TOTP Gate       | Codeschritt: Windows-Sperre/Standby, Code danach          | auch während der Prüfung verworfen (Sperroptionen egal); Code danach kein Fehlversuch    | Integration `unlock-derivation-count`                       |
| WebAuthn        | Signatur/Challenge/Origin/RP-ID/Counter manipuliert       | abgelehnt und ggf. Profil erneut gesperrt                                                | Unit mit virtuellen Antworten                               |
| WebAuthn        | PRF vorhanden                                             | Master alleine kann Profil-Key nicht öffnen                                              | Integration `factor-wrap`                                   |
| WebAuthn        | PRF fehlt                                                 | nur Presence-Modus mit sichtbarer Warnung                                                | UI-/Service-Test                                            |
| Schlüssel-Login | Schalter aus (`KEY_UNLOCK_AVAILABLE` aus)                 | keine Schaltfläche, kein Schalter; alle fünf Kanäle `FEATURE_DISABLED`                   | Integration und UI `key-unlock`                             |
| Schlüssel-Login | Release-Build                                             | `--release-features`: Schlüssel-Login, Hello und Sprache an; Browser aus                 | CI `check-build-variant`; Unit `key-unlock-release-main`    |
| Schlüssel-Login | Schlüssel mit PIN, gesperrt                               | entsperrt ohne Master-Passwort, TOTP und Argon2id                                        | Integration, E2E `key-unlock` (Release, `dist-e2e-flags`)   |
| Schlüssel-Login | PRF-Ergebnis ohne PIN oder Antwort ohne UV-Bit            | kein Entsperren; Fehlversuch; Slot bleibt                                                | Integration `key-unlock`; E2E `key-unlock`                  |
| Schlüssel-Login | Einrichtung ohne PIN oder ohne Master-Passwort            | abgelehnt; Faktordaten bleiben Version 1                                                 | Integration `key-unlock`; UI `key-unlock`                   |
| Schlüssel-Login | Wrap, AAD, kek-Bindung manipuliert                        | Auspacken scheitert                                                                      | Unit `key-unlock-wrap`                                      |
| Schlüssel-Login | Ausschalten, Schlüssel entfernt, Recovery, Backup-Restore | Slot entfernt; Passwortwechsel behält ihn                                                | Integration `key-unlock`                                    |
| Schlüssel-Login | ältere Kopie von `profile.json`                           | öffnet weiter mit Schlüssel und PIN (bekannte Grenze)                                    | Integration `key-unlock`                                    |
| Schlüssel-Login | gesperrter Faktorstatus                                   | nur `keyUnlock`; keine Schlüsselnamen oder Credential-IDs                                | Integration `key-unlock`                                    |
| Schlüssel-Login | Kanäle mit unbekannten oder übergroßen Feldern            | Schema-Ablehnung                                                                         | Unit `ipc-key-unlock-schemas`, `ipc-channel-coverage`       |
| Schlüssel-Login | echter Schlüssel über `webauthn.dll`                      | Handmatrix Stufe 7-2 bestanden                                                           | manuelle Abnahme (bestanden, 19.12.2026)                    |
| Windows Hello   | Schalter aus (`WINDOWS_HELLO_AVAILABLE` aus)              | kein Schalter, keine Schaltfläche, kein Faktorstatus-Feld; Kanäle `FEATURE_DISABLED`     | Integration und UI `windows-hello`                          |
| Windows Hello   | Release-Build                                             | `--release-features`: Hello an; Modul aus `resources/native/` geladen                    | CI `check-build-variant`; Unit `windows-hello-release-main` |
| Windows Hello   | Release-Build ohne Windows Hello oder Modul               | als nicht verfügbar gezeigt; Kanäle `NOT_FOUND`, kein gezählter Versuch                  | Unit `windows-hello-release-main`; E2E `windows-hello`      |
| Windows Hello   | Hello-Geste, gesperrt                                     | entsperrt ohne Master-Passwort und Argon2id; TOTP und PRF-Schlüssel bleiben nötig        | Integration und E2E `windows-hello`                         |
| Windows Hello   | 5 Versuche ohne Erfolg (auch Abbruch); 7 Tage ohne Master | Pause bis zum Master-Passwort; gefälschtes `validUntil` scheitert am HMAC                | Integration und E2E `windows-hello`                         |
| Windows Hello   | Remotedesktop                                             | Ablehnung ohne gezählten Versuch, auch beim Einrichten                                   | Integration `windows-hello`                                 |
| Windows Hello   | Nachweis des Sicherheitschips nicht `Success`             | Einrichtung abgelehnt, neuer Hello-Schlüssel gelöscht                                    | Integration `windows-hello`                                 |
| Windows Hello   | Passwortwechsel, Recovery, Restore, Import, Faktoren      | Einrichtung entfällt; Sperren und Standby behalten sie                                   | Integration `windows-hello`                                 |
| Windows Hello   | Wrap kaputt, Schlüssel fehlt/ersetzt, alte Gerätedatei    | Ablehnung; gelöscht nur bei Ursache am Gerät, nie wegen `profile.json`                   | Integration `windows-hello`                                 |
| Windows Hello   | Sperren oder Beenden bei offener Abfrage; Doppelklick     | Abfrage beendet; Einrichtung nicht übernommen; zweiter Aufruf abgewiesen                 | Integration und UI `windows-hello`                          |
| Windows Hello   | Kanäle mit unbekannten oder übergroßen Feldern            | Schema-Ablehnung                                                                         | Unit `ipc-windows-hello-schemas`, `ipc-channel-coverage`    |
| Windows Hello   | Gerätedatei oder `.node` an falscher Stelle               | Scan schlägt fehl; nur `resources/native/kryptris_native.node` erlaubt                   | Unit `artifact-scanner`, `check-asar`                       |
| Windows Hello   | gepacktes Modul unter x64 und ARM64                       | lädt in der App (x64 installiert, ARM64 aus ZIP); fehlender Name abgelehnt               | `windows-release.yml`, `packaged-native.spec.ts`            |
| Windows Hello   | echte Abfragen, TPM, Remotedesktop, Netz beim Einrichten  | Handmatrix Stufe 7-4, Zeilen 0 bis 19 bestanden                                          | manuelle Abnahme (bestanden 19.12.2026)                     |
| Sprache         | Schalter aus                                              | immer deutsch; ohne `preferences.json`, `--lang` und Auswahl; Wechsel `FEATURE_DISABLED` | Unit `ipc-language`, `main-startup-data-folder`; UI         |
| Sprache         | Release-Build (Schalter an)                               | Datei gelesen und geschrieben, `--lang`; 2.0.0-Profil deutsch; Wechsel gespeichert       | Unit `language-release-main`; E2E `language` (Release)      |
| Sprache         | `set-language` mit anderer Sprache oder Zusatzfeld        | Schema-Ablehnung; nichts gespeichert                                                     | Unit `ipc-language`, `ipc-channel-coverage`                 |
| Sprache         | Wechsel gesperrt oder ohne Profil                         | gespeichert und umgeschaltet; kein Master-Passwort, kein Aktivitätseintrag               | Unit `ipc-language`                                         |
| Sprache         | Speichern der Sprache scheitert                           | Sprache unverändert; Fehler am Abschnitt                                                 | Unit `language-preference`, `ipc-language`; UI `language`   |
| Sprache         | `preferences.json` beschädigt, unbekannt, nicht lesbar    | keine Wahl; nicht lesbare Datei bleibt stehen, kein `--lang`                             | Unit `language-preference`, `main-startup-data-folder`      |
| Sprache         | Fehler aus Main nach einem Wechsel                        | Meldung/Abhilfe in der Sprache beim Werfen; über IPC nur Code, Meldung, Abhilfe          | Unit `to-vaulta-error`, `safe-handler`, `*-errors`          |
| Sprache         | Dateidialoge, Rückfrage vor Restore, Hinweise             | beim Anzeigen in der aktuellen Sprache; Dateiendungen, Knöpfe und Abbruch gleich         | Integration `vaulta-controller-desktop-language`            |
| Sprache         | Infobereich und Erinnerung nach einem Wechsel             | neu beschriftet, Zustand unverändert; Erinnerung ohne Inhalt                             | Unit `windows-integration-service`, Erinnerungsdienst       |
| Sprache         | Wechsel im entsperrten Zustand                            | Anzeige-Caches verworfen; gespeichertes Aktivitätsprotokoll bleibt deutsch               | Integration `vaulta-controller-language`                    |
| Sprache         | Bestätigungswort Klartext- und Schlüsselexport            | Wort jedes Katalogs angenommen, jedes andere abgelehnt                                   | Integration `vaulta-controller-robustness`                  |
| Sprache         | Sicherheitsaussagen in beiden Katalogen                   | dieselben markierten Schlüssel; Liste zur Durchsicht aktuell                             | Unit `i18n-catalogue`, `security-statements`                |
| Sprache         | englische Oberfläche aller Ansichten                      | kein deutsch wirkender Text außer selbst eingegebenen Daten                              | UI `english-smoke`; E2E `language` (`dist-e2e-flags`)       |
| Sprache         | Erkennung, `--lang`, Dialoge, Infobereich, Installer      | Handabnahme Sprachen bestanden                                                           | manuelle Abnahme (bestanden 19.12.2026)                     |
| Browser         | Schalter aus (`BROWSER_BRIDGE_AVAILABLE` aus)             | keine Einstellung, kein Dialog, keine Liste, keine Pipe; Kanäle `FEATURE_DISABLED`       | Integration und UI `browser-bridge`; E2E (Release)          |
| Browser         | Einschalten mit falschem oder ohne Master-Passwort        | abgelehnt, nichts registriert; Ausschalten ohne Passwort trennt alle Browser             | Integration `browser-bridge`; Unit `browser-bridge-setup`   |
| Browser         | „Verbinden“ vor 1,5 s, Eingabe/Leertaste, zweite Anfrage  | in Main abgelehnt; Tasten wirkungslos; höchstens eine offene Anfrage                     | Unit `browser-pairing-prompt`; UI `browser-bridge`          |
| Browser         | Anfrage nach 2 min, beim Sperren oder Beenden             | Dialog geschlossen, Kopplung abgebrochen                                                 | Unit `browser-pairing-prompt`; Integration                  |
| Browser         | Übergabe an den Browser                                   | Hinweis nur mit Browsername, aktuelle Sprache; Protokoll nur Eintrags-/Kopplungs-ID      | Integration `browser-bridge`                                |
| Browser         | andere Origin, Subdomain, `http`, gesperrt, ohne `find`   | keine Anmeldedaten; jede Website eines Eintrags einzeln geprüft                          | Unit `browser-bridge-service`, `browser-protocol`           |
| Browser         | Grenze überschritten; „Trennen“                           | pausiert bis „Wieder aktivieren“; getrennte Kopplung `NOT_FOUND`                         | Unit `browser-bridge-service`; Integration                  |
| Browser         | Registry zeigt auf eine andere Installation               | Warnung; Umstellen nur nach Bestätigung bei eingeschalteter Anbindung                    | Unit `browser-registration`, `browser-bridge-setup`         |
| Browser         | ZIP-Version oder Installation außerhalb des Vorschlags    | Grund angezeigt, nichts registriert                                                      | Unit `browser-registration`                                 |
| Browser         | Kanäle mit unbekannten oder übergroßen Feldern            | Schema-Ablehnung                                                                         | Unit `ipc-browser-schemas`, `ipc-channel-coverage`          |
| Browser         | Netzwerkzugriff oder neue Rechte der Erweiterung          | Bau und Prüfung schlagen fehl                                                            | Unit `check-extension`, `extension-page`; E2E               |
| Browser         | Chrome, Edge, Stores, Hinweis, Update, SmartScreen        | Handmatrix Browser-Anbindung, Zeilen 0 bis 19                                            | manuelle Abnahme (offen)                                    |
| Faktor-State    | Crash/Parallelität beim Hinzufügen oder Entfernen         | Wrap, Public- und Protected-State atomar in einer Generation                             | Integration `profile-factor-transaction`                    |
| Import          | alle benannten Formate                                    | Vorschau, Mapping, Fehler und Dubletten nachvollziehbar                                  | Fixture-/Property-Tests                                     |
| Import          | Formeln/HTML/überlange Felder                             | neutralisiert/abgelehnt; keine Ausführung                                                | Property-/UI-Test                                           |
| Export          | Klartext ohne Passwort/2 Bestätigungen                    | abgelehnt                                                                                | Integration/UI-Test                                         |
| Backup          | manipulierte Datei/Manifest                               | vor Restore abgelehnt                                                                    | Integration `backup-service`                                |
| Backup          | frisches Zielprofil                                       | vollständig nur mit Master oder Recovery                                                 | E2E `fresh-restore`                                         |
| Audit           | Aktionen mit Canary-Secrets                               | nur feste Zusammenfassungen/IDs gespeichert                                              | Integration `audit-redaction`                               |
| Artefakte       | Canary-Suche in `dist`/Installer/ZIP/Installationsbaum    | keine Treffer                                                                            | `security:scan-artifacts`; NSIS-Gate                        |
| Packaging       | x64/ARM64-Fuses und NSIS-Deinstallation                   | gehärtete Bits; App entfernt, Nutzerdaten bleiben erhalten                               | Fuse-Check; Sentinel-Smoke-Test                             |
| Offline         | keine externe Datenverbindung                             | Setup, CRUD, TOTP, Backup, Import/Export funktionieren                                   | Packaged-E2E in Windows Actions                             |
| KDF             | Worker antwortet nicht oder lädt nicht                    | nach 60 s beendet, `INTERNAL`; Warteschlange läuft weiter                                | Unit `key-derivation-worker`                                |
| KDF             | Ableitung scheitert bei einer Passwortprüfung             | `INTERNAL` mit Rat statt „falsch“; kein Fehlversuch/Rate-Limit                           | Integration Controller-Robustheit                           |
| Sperren         | Aufräumschritt beim Sperren scheitert                     | Schlüssel und Anmeldung zuerst gelöscht; Sperrmeldung immer                              | Integration Controller-Robustheit                           |
| Sperren         | Antwort trifft nach der Sperre ein                        | keine Meldung mit Eintrags- oder Anhangsnamen                                            | UI `App` (Sperre)                                           |
| Renderer        | Absturz der Anzeige                                       | erst Sperre, dann Neuladen auf den Sperrbildschirm                                       | Unit `renderer-recovery`; E2E                               |
| Renderer        | Hänger; keine Antwort 3 s nach einer Sperre               | sofortige Sperre; Neustart der Anzeige nach 5 s bzw. 3 s                                 | Unit `renderer-recovery`                                    |
| Renderer        | Anzeigefehler in einer Ansicht                            | Ersatzansicht ohne Daten der Ansicht; „Sperren“ möglich                                  | UI `App` (Anzeigefehler)                                    |
| Main            | nicht abgefangene Ausnahme                                | Sperre und Warnung; Log ohne Fehlermeldungstext                                          | Unit `process-failures`                                     |
| Main            | nicht behandelte Ablehnung                                | Warnung einmal je Sitzung, keine Sperre; Log ohne Meldungstext                           | Unit `process-failures`                                     |
| IPC             | Fehler über `contextBridge`                               | nur `name`/`code`/`message`/`action`; kein Stack, kein Pfad                              | Unit `preload-invoke`                                       |
| Fehlertexte     | errno ENOSPC/EBUSY/EPERM/EACCES/EROFS/ENAMETOOLONG        | feste deutsche Meldung mit Rat; kein Pfad, keine Systemmeldung                           | Unit `to-vaulta-error`                                      |
| Tresor          | eine Tresordatei beschädigt oder fehlend                  | andere Tresore nutzbar; Datei unverändert; kein neuer Tresor                             | Integration Controller-Dateischäden                         |
| Speicher        | Zurücksetzen einer Mehrdatei-Änderung scheitert           | Sitzung gesperrt; jedes Schreiben abgewiesen bis zur Recovery                            | Integration `storage-write-faults`                          |

## Automatisierter Abschlussstand

- Der Quelllauf besteht Prettier, ESLint, alle drei TypeScript-Konfigurationen sowie 36 Testdateien
  mit 171 Tests.
- Der Browser-E2E lädt das echte Produktionsbundle und bestätigt den prototypnahen
  Drei-Spalten-Workspace. Der vollständige Electron-E2E deckt Setup, Minimize-Sperre, CRUD,
  Papierkorb, Import, Klartextexport, Backup, Navigation/Requests und Fresh-Root-Restore ab.
- Der vollständige Electron-E2E wird lokal in der Codex-Desktop-Sandbox absichtlich übersprungen.
  Der Windows-Workflow führt ihn gegen den Source-Build und gegen eine isolierte Inspector-Kopie der
  tatsächlich installierten Anwendung aus; die Release-EXE selbst bleibt gehärtet.
- Produktionsaudit und Lizenz-Allowlist sind grün. Der lokale Release-Scan prüfte 29.557 Dateien,
  der Scan des still installierten NSIS-Payloads weitere 7.367 Dateien ohne Canary-Treffer.
- Die Fuses beider Architekturen, der echte NSIS-Install/Uninstall und der Erhalt lokaler Nutzerdaten
  sind lokal grün.

Vor einem öffentlichen Tag bleiben die realen Windows-/Hardware-Zeilen verbindlich: frische
Win10-/Win11-Profile ohne Netzwerk, Fresh Restore, Sitzungssperre/Standby/Minimize, physischer
FIDO2-Key mit PRF und Presence sowie ARM64-Hardware. Der aktuelle lokale Lauf ersetzt diese
Plattformnachweise nicht.

## Verlustszenarien

| Master    | TOTP      | FIDO PRF  | Recovery  | Ergebnis                                        |
| --------- | --------- | --------- | --------- | ----------------------------------------------- |
| vorhanden | vorhanden | vorhanden | beliebig  | alle konfigurierten Faktoren erforderlich       |
| vorhanden | verloren  | vorhanden | vorhanden | Recovery, neues Master, Faktoren neu einrichten |
| vorhanden | vorhanden | verloren  | vorhanden | zweiter PRF-Key oder Recovery                   |
| verloren  | beliebig  | beliebig  | vorhanden | Recovery, neues Master, Faktoren neu einrichten |
| verloren  | beliebig  | beliebig  | verloren  | Daten endgültig verloren; keine Umgehung        |

Presence-only-FIDO und TOTP sind lokale Sperren. Bei einer vollständig manipulierbaren Gerätekopie gelten sie ausdrücklich nicht als Ersatz für Master/Recovery oder einen PRF-Wrap.
