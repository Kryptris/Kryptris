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
- Die Meldung „Lokaler Sicherheitscheck abgeschlossen“ nach jedem Entsperren und Tresorwechsel
  entfällt.
- Der Favoritenstern wechselt, sobald der Tresor die Änderung bestätigt hat, in der Liste und im
  geöffneten Eintrag; die neu geladene Liste ersetzt ihn danach. Weil das Setzen eines Favoriten den
  Eintrag als geändert markiert, rückt er unter „Zuletzt geändert“ nach oben, sobald die Liste neu
  geladen ist, statt erst beim nächsten Neuladen.
- Die gewählte Sortierung der Eintragsliste bleibt bis zum Sperren erhalten, auch über
  Tresorwechsel und Werkzeugansichten hinweg.
- Bewusst noch nicht geändert: Kopieren und Anzeigen eines Feldes ändern weiterhin das
  „geändert“-Datum des Tresors in der Tresorverwaltung, das dort erst mit der nächsten inhaltlichen
  Änderung nachgezogen wird; der Befund für ein altes Passwort kann bis zum nächsten UTC-Tageswechsel
  ausbleiben; „Zuletzt verwendet“ ist weiterhin nach der letzten Änderung sortiert; „Lokale Berichte“
  werden weiterhin nur über „Neu berechnen“ neu erstellt.

### Behoben

- Authentifizierte historische V2-Tresorinhalte ohne den damals noch nicht persistierten
  `lifecycle`-Block werden eng begrenzt kompatibel in den atomaren V1→V2-Migrations- beziehungsweise
  Paketimportpfad übernommen. Partielle oder sonst ungültige V2-Daten bleiben fail-closed abgelehnt.
- Die Eintragsliste zeigt nach dem Speichern, Löschen oder Aktualisieren in einer gescrollten Liste
  wieder Zeilen an; zuvor blieb der sichtbare Bereich leer, bis weitergescrollt wurde.
- Nach jeder Änderung, auch durch Hintergrundabläufe wie Papierkorbfristen, Importe oder
  Datenpflege, zeigen Eintragsliste, geöffneter Eintrag, die Eintragszahlen in Kopfleiste,
  Tresorauswahl und Tresorverwaltung, Tags, Ordner, gespeicherte Ansichten und die
  Fälligkeitsübersicht („Rotation fällig“, „Ohne 2FA“) den neuen Stand, ohne dass etwas neu geöffnet
  werden muss. Das gilt auch, wenn während der Änderung ein anderer Eintrag ausgewählt oder eine neue
  Suche eingegeben wurde, und für einen in „Favoriten“ entfernten Favoriten. Nach einem
  UTC-Tageswechsel wird die Fälligkeitsübersicht neu berechnet.
- Auswahl und Scrollposition springen nicht mehr. Nach dem Entsperren und nach einem Tresorwechsel
  ist der oberste angezeigte Eintrag ausgewählt und die Liste steht am Anfang. Verlässt der
  ausgewählte Eintrag die Liste, wird der in der angezeigten Reihenfolge nächste ausgewählt. Beim
  Speichern und Neuladen bleiben Liste, Scrollposition und Sortierung stehen, und das Öffnen oder
  Schließen der Navigation in schmalen Fenstern setzt Sortierung, Scrollposition und Filtermenü nicht
  mehr zurück.
- Ein gespeicherter, neu angelegter oder importierter Eintrag und ein aus Berichten, Datenpflege oder
  Sicherheitszentrale geöffneter Eintrag wird ausgewählt und in der Liste gezeigt. Verbirgt ihn die
  aktuelle Suche oder ein Filter, wird genau das zurückgesetzt, was ihn verbirgt. Ein Eintrag aus
  einem anderen Tresor öffnet diesen Tresor, statt einen anderen Eintrag des aktiven Tresors zu
  zeigen.
- Wird ein Tag umbenannt oder zusammengeführt, folgt ein aktiver Tagfilter dem neuen Namen; wird ein
  Tag oder Ordner gelöscht, entfällt der zugehörige Filter, statt eine leere Liste zu hinterlassen.
  Ein Tresorwechsel setzt Ordner- und Tagfilter sowie intelligente und gespeicherte Ansicht zurück.
- Ladeanzeigen bleiben nicht mehr stehen, etwa nach einem zweiten Klick auf dieselbe intelligente
  Ansicht oder nach dem Hinzufügen eines Anhangs mit anschließendem Eintragswechsel.
- Kann die Eintragsliste oder ein Eintrag nicht geladen werden, erscheint ein Hinweis mit „Erneut
  versuchen“, und bereits angezeigte Zeilen bleiben stehen. Bisher sah ein Ladefehler wie ein leerer
  Tresor aus.
- Der Countdown der automatischen Sperre in der Seitenleiste folgt der tatsächlichen Frist und läuft
  bei Aktivität nicht mehr auf 00:00.
- Das Speichern der Einstellungen und die Wahl des Sicherungsordners überschreiben keinen neueren
  Anwendungszustand mehr, etwa die Eintragszahl.
- Eine Eintragsliste, die durch eine gleichzeitige Änderung überholt wurde, wird neu aufgebaut, statt
  mit einem Fehler abzubrechen.
- Werkzeugansichten wie Einstellungen, Berichte oder Hilfe laden die Eintragsliste nicht mehr.
- Eine gescheiterte Argon2id-Kalibrierung wird beim nächsten Versuch wiederholt; bisher blieben
  Einrichtung, Passwortänderung, Wiederherstellung und Tresorpaket-Export danach bis zum Neustart
  blockiert. Konnte die Messung gar nicht ausgeführt werden, meldet Kryptris das wie beim Entsperren
  als „Die Schlüsselableitung konnte nicht ausgeführt werden.“ und zählt bei der Wiederherstellung
  keinen Fehlversuch mehr.

### Sicherheit

- Laufende lokale Auswertungen und revisionsgebundene Caches werden beim Sperren verworfen.
- Ein Schreibvorgang, der erst nach dem Sperren abschließt, legt den entschlüsselten Tresor nicht
  mehr erneut im Speicher des Main-Prozesses ab; die Änderung selbst bleibt gespeichert.
- Die neuen Änderungssignale an die Oberfläche enthalten keine Tresorinhalte und werden ohne
  angemeldete Sitzung nicht gesendet. Beim Sperren verwirft die Oberfläche geladene Tresordaten,
  laufende Anfragen und offene Hinweismeldungen sofort.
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
