# Changelog

Alle wesentlichen Änderungen an Kryptris werden in dieser Datei dokumentiert.

Das Format folgt [Keep a Changelog](https://keepachangelog.com/de/1.1.0/). Eine öffentliche
Versionierung wird erst mit einem ausdrücklich freigegebenen Release vorgenommen.

## [Unreleased]

### Hinzugefügt

- Mehrfachauswahl mit atomaren Batch-, Cross-Vault- und Attachment-Aktionen.
- Verschlüsselte gespeicherte Ansichten, intelligente Ansichten, zentrale Tagverwaltung,
  Befehlspalette und lokale Tastaturhilfe.
- Lokale Dubletten-Zentrale mit begründeten Kandidaten, feldweisem Merge und authentifizierter
  Attachment-Revalidierung.
- Lebenszyklusmetadaten für Rotation, lokale 2FA-Klassifizierung und Ablaufhinweise samt
  Startübersicht.
- Abbrechbare, revisionsgebundene Datenqualitätsprüfung mit bestätigten Einmal-Vorschautoken.
- Optionale Papierkorbfristen, standardmäßig „nie“, mit sichtbarer Backup-Bestätigung.
- VaultDocument-Format V2 mit Vorwärtsmigration, V1-/V2-Fixtures, Snapshot, Rollback und
  Future-Version-Ablehnung.
- Crash-fester Mehrdatei-Koordinator für fachliche Transaktionen.
- Sicherheitszentrale mit acht lokalen Kacheln für Zugangsdaten, Datenqualität, Faktoren, Backups,
  Recovery, KDF, Integrität und die optionale Offline-Datenleckliste.
- Recovery-Bereitschaftstest mit gedrosselten Fehlversuchen, ohne Speicherung von Key-Material.
- Abbrechbare vollständige Integritätsprüfung mit redigiertem Main-only-Exporttoken.
- Optionaler, strikt strukturvalidierter Offline-Datenleckindex mit lokalem Passwortvergleich.
- Backup-Gesundheitscenter mit pfadfreiem Status, Generationenübersicht, Laufwerkswarnung und
  Zeitstempel für erfolgreiche semantische Restore-Probeläufe.
- Isolierter, abbrechbarer Restore-Probelauf mit kontrolliert bereinigtem Staging-Bereich.
- Portables `.kryptris-vault`-Paket mit eigenem Exportpasswort, Vorschau, Namenskonfliktprüfung,
  optionalen Anhängen und atomarem Zielimport.
- Inhaltsbasierte Dashlane-, NordPass- und RoboForm-Importer, wiederverwendbare CSV-Feldzuordnungen,
  Importzusammenfassung und sicherer Drag-and-drop-Import.
- Optionale Windows-Integration mit lokalem Sperrstatus im Tray, reversiblen Autostart-Einstellungen
  und Sperren vor dem Ausblenden beim Schließen.
- Optionale, allgemeine lokale Erinnerungen für Rotation, Ablaufdaten und Backup-Prüfungen sowie
  Fokusmodus, lokale Hilfe und überspringbares Onboarding.
- Virtualisierte Eintragsliste, 200-ms-Suchentprellung und Schutz vor veralteten Listenantworten für
  große Tresore.
- Reproduzierbarer Main-Prozess-Leistungsbenchmark mit ausschließlich synthetischen 1.000-, 5.000-
  und 10.000-Eintragsdaten samt maschinenlesbarem Rohdatensatz.
- Controller-Integrationstest für die echte V1→V2-Migration mehrerer Tresore mit Anhang, TOTP,
  Idempotenz, Future-Version-Ablehnung und unterbrochenem Commit.

### Geändert

- Import und Datenpflege verwenden dieselbe normalisierte, Main-only-Dublettenerkennung.
- Schreibende Batch-, Cross-Vault-, Purge-, Merge-, Datenqualitäts- und Retention-Flows committen
  den redigierten Auditdatensatz atomar mit dem fachlichen Zustand.
- Integritätsstatus und Offline-Datenleckmanifest werden mit ihrem Audit atomar committed; der
  Datenleckindex wird gemeinsam installiert oder entfernt.
- Enpass wird absichtlich nur über den generischen CSV-Mapper verarbeitet, weil kein belastbar
  dokumentiertes und anonymisiert testbares natives Exportlayout vorliegt.
- Der Release-Artefaktscanner prüft zusätzlich Laufzeit-Caches, Berichte, Restore-/Import-Staging,
  Transaktionsartefakte und verschachtelte ZIP-/ASAR-Inhalte.
- Der Detailabruf wird bei Auswahl- und Tresorwechseln revisionsgebunden verworfen; die E2E-Prüfung
  bewertet Papierkorbmutationen anhand des dauerhaften Listenstatus statt eines kurzlebigen Toasts.
- Die Passwortstärke-Prüfung verwendet `@zxcvbn-ts/core` 4.3.0 und bewertet realistische Passwörter
  um ein Vielfaches schneller; Eintragsliste und Sicherheitscheck großer Tresore liegen dadurch
  deutlich früher vor. Tastaturmuster wie `yxcvbnm,.-` werden jetzt erkannt, sodass einzelne
  Passwörter neu als schwächer gelten und zusätzliche Befunde erscheinen können. Wenige Passwörter
  mit einem englischen Wort vom Anfang der Diceware-Wortliste werden dagegen etwas stärker bewertet;
  bei einzelnen davon, etwa `Afar1992#`, entfällt dadurch der bisherige Befund „Schwaches Passwort“.
- Das Entsperren leitet den Schlüssel aus dem Master-Passwort nur noch einmal je Passwortabgabe ab
  (bisher zweimal); der Schritt mit dem Sicherheitsschlüssel kommt ohne weitere Ableitung aus.
  Während einer offenen Sicherheitsschlüssel-Abfrage hält der Main-Prozess dafür statt des
  Master-Passworts den Profil-Gate-Key und löscht ihn wie bisher bei Abschluss, Abbruch, Sperre
  oder Ablauf der Abfrage.
- Anhänge werden nicht mehr bei jedem Entsperren vollständig entschlüsselt und geprüft, sondern
  dann, wenn sie geöffnet, exportiert oder geprüft werden (Vorschau, Export, Integritäts- und
  Datenqualitätsprüfung, vor jeder Sicherung); beim Entsperren wird nur noch ihr Header gelesen.
  Ein beschädigter Anhang verhindert das Entsperren dadurch nicht mehr, sondern wird an diesen
  Stellen gemeldet. Scheitert daran eine automatische Sicherung, nennt der Hinweis jetzt die
  beschädigten Daten und verweist auf die Integritätsprüfung statt auf Zielordner und
  Speicherplatz.
- Ein Entsperren, das nichts ändert, schreibt `profile.json` nicht mehr neu; der Auditeintrag zum
  Entsperren wird weiterhin geschrieben. Das gilt auch für einen Sicherheitsschlüssel, der keinen
  neuen Signaturzähler meldet.
- Die Argon2id-Schlüsselableitung läuft in einem eigenen Worker-Thread und hält den Main-Prozess
  nicht mehr an (bisher rund eine Sekunde Stillstand je Ableitung). Abgeleiteter Schlüssel,
  Parameter und Dateiformate bleiben unverändert. Kann die Ableitung technisch nicht ausgeführt
  werden, etwa aus Speichermangel, meldet Kryptris „Die Schlüsselableitung konnte nicht ausgeführt
  werden.“ statt eines falschen Master-Passworts und zählt beim Entsperren keinen Fehlversuch.
- Das Entsperren ist dadurch spürbar kürzer, und das Fenster reagiert währenddessen weiter. In einem
  Linux-Container (keine Windows-Werte) sank die Dauer mit Master-Passwort von rund 1,5 s auf 0,75
  bis 0,9 s und mit zusätzlichem TOTP-Code von rund 2,3 s auf 1,5 bis 1,7 s, jeweils ohne die Zeit
  für die Eingabe. Die Messwerte stehen im Abschnitt „Entsperren“ von
  `docs/performance-benchmark.md`.

### Behoben

- Authentifizierte historische V2-Tresorinhalte ohne den damals noch nicht persistierten
  `lifecycle`-Block werden eng begrenzt kompatibel in den atomaren V1→V2-Migrations- beziehungsweise
  Paketimportpfad übernommen. Partielle oder sonst ungültige V2-Daten bleiben fail-closed abgelehnt.
- Die Eintragsliste zeigt nach dem Speichern, Löschen oder Aktualisieren in einer gescrollten Liste
  wieder Zeilen an; zuvor blieb der sichtbare Bereich leer, bis weitergescrollt wurde.
- Eine gescheiterte Argon2id-Kalibrierung wird beim nächsten Versuch wiederholt; bisher blieben
  Einrichtung, Passwortänderung, Wiederherstellung und Tresorpaket-Export danach bis zum Neustart
  blockiert. Konnte die Messung gar nicht ausgeführt werden, meldet Kryptris das wie beim Entsperren
  als „Die Schlüsselableitung konnte nicht ausgeführt werden.“ und zählt bei der Wiederherstellung
  keinen Fehlversuch mehr.

### Sicherheit

- Laufende lokale Auswertungen und revisionsgebundene Caches werden beim Sperren verworfen.
- Weder Migrationsjournal noch Rollback-Sidecars enthalten entschlüsselte Fachwerte.
- Automatische Korrekturen sind ohne gültige Vorschau, aktuelle Revision und einmalig verwendbares
  Main-only-Token nicht ausführbar.
- Integritätscache, laufende Scans, Recovery-Pending-State und Datenleckbefunde werden beim Sperren
  vollständig invalidiert. Redigierte Berichte können weder direkt noch über Junction-/Symlink-Aliase
  in den Kryptris-Datenordner schreiben.
- Backup-Probeläufe prüfen ihre temporäre Hierarchie gegen Link-/Pfadwechsel, führen nach dem
  Entschlüsseln nur schreibfreie Validierung aus und bereinigen bei Abbruch oder Fehler.
- Paketimport remappt IDs und committet Registry, Vault, Anhänge und Audit zusammen; Paket- und
  Staging-Buffer werden auf allen Exit-Pfaden überschrieben.
- Paketimporte behandeln den bestätigten Mehrdatei-Commit auch bei einem unmittelbar folgenden Lock
  oder einer nichtkritischen Nacharbeit als autoritativ und veröffentlichen dann keine neuen
  entschlüsselten Caches.
- Paket-Anhangs-Staging prüft seine controller-eigene Verzeichnis- und Dateiidentität vor Schreiben,
  Transaktionslesen und nichtrekursiver Bereinigung; Symlink-/Junction-/TOCTOU-Wechsel werden
  geschlossen abgewiesen.
- Drag-and-drop-Dateipfade verbleiben im Preload hinter kurzlebigen Einmal-Tokens. Importquellen
  werden im Main-Prozess descriptor-gebunden eingelesen und bei TOCTOU-Austausch verworfen.
- Tray und Benachrichtigungen zeigen ausschließlich Sperrstatus beziehungsweise allgemeine lokale
  Hinweise. Ihre Aktivierung sperrt vor dem Öffnen; Sperren invalidiert Timer und späte Ergebnisse.
- Große Listen prüfen Main-only-Autorisierung in Batches; revisionsgebundene Sicherheitsreports und
  laufende Auswertungen werden beim Sperren nicht wiederverwendbar verworfen.
- Der Artefaktscanner akzeptiert in Rollback-Sidecars nur einen exakt strukturvalidierten
  `KRYBRCH1`-Header des öffentlichen Offline-Datenleckindexes, niemals beliebigen Klartext oder
  Fachwerte.
- Wird Kryptris gesperrt, während eine Änderung des Master-Passworts das aktuelle Passwort prüft,
  wird der dafür entpackte Profil-Gate-Key jetzt gelöscht; bisher blieb er in diesem Fall im
  Speicher des Main-Prozesses stehen.
- Wird Kryptris gesperrt, während eine Änderung des Master-Passworts das neue Passwort ableitet,
  wird die Änderung jetzt abgebrochen und nichts geschrieben; bisher wurde das Passwort auch nach
  der Sperre noch geändert. Während dieser Ableitung hält der Main-Prozess außerdem keine Kopie des
  Profil-Gate-Keys mehr.
- Eine Antwort des Sicherheitsschlüssels, die sich beim Entsperren nicht prüfen lässt (etwa eine
  fehlerhaft aufgebaute Signatur), zählt jetzt wie eine abgelehnte Signatur als Fehlversuch und
  erscheint im Audit; bisher wurde sie nicht gezählt.
