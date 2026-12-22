# Changelog

Alle wesentlichen Änderungen an Kryptris werden in dieser Datei dokumentiert.

Das Format folgt [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), die Versionsnummern
folgen [Semantic Versioning](https://semver.org/lang/de/). Veröffentlicht wird ausschließlich auf
der Seite [Releases](https://github.com/Kryptris/Kryptris/releases).

## [Unreleased]

## [2.1.0] – 2026-12-22

Kryptris gibt es jetzt auch auf Englisch und lässt sich mit Windows Hello oder allein mit einem
Sicherheitsschlüssel entsperren. Die Browser-Anbindung für Chrome und Edge ist in dieser Version
noch nicht freigeschaltet.

### Hinzugefügt

- Direktentsperrung mit Sicherheitsschlüssel
  ([ADR 0011](docs/architecture/adr-0011-quick-unlock.md)): Ein registrierter FIDO2-Schlüssel mit
  PRF-Erweiterung und eigener PIN kann Kryptris ohne Master-Passwort und ohne Authenticator-Code
  entsperren. Eingeschaltet wird sie je Schlüssel unter Einstellungen › Sicherheit › Zugang &
  Faktoren mit dem Master-Passwort, ausgeschaltet ohne. Wer so einmal entsperrt, kann alle Daten des
  Profils lesen, auch Backups; ein späterer Passwortwechsel macht das nicht rückgängig. Ausschalten,
  Entfernen des Schlüssels und Wiederherstellung wirken nur auf das aktuelle Profil: Ältere Kopien
  des Datenordners öffnen sich weiter mit Schlüssel und PIN. Das Master-Passwort allein öffnet ein
  Profil mit PRF-Schlüssel nicht; bei verlorenem Schlüssel hilft ein zweiter registrierter Schlüssel
  oder der Wiederherstellungsschlüssel. Kryptris 2.0.0 öffnet ein Profil mit eingeschalteter
  Direktentsperrung nur mit dem Wiederherstellungsschlüssel.
- Schnellentsperrung mit Windows Hello ([ADR 0011](docs/architecture/adr-0011-quick-unlock.md)):
  Auf diesem PC und in diesem Windows-Konto ersetzt eine Windows-Hello-Geste (Gesicht,
  Fingerabdruck oder Windows-PIN) beim Entsperren das Master-Passwort; ein Authenticator-Code und
  ein registrierter Sicherheitsschlüssel werden weiter abgefragt. Eingeschaltet wird sie unter
  Einstellungen › Sicherheit › Zugang & Faktoren mit dem Master-Passwort, ausgeschaltet ohne. Sie
  braucht einen Sicherheitschip (TPM); kann Windows die Bindung daran beim Einrichten gerade nicht
  nachweisen, sagt Kryptris das mit einer eigenen Meldung und richtet nichts ein; ein späterer
  Versuch kann gelingen. Sie gilt 7 Tage ab der letzten Entsperrung mit dem Master-Passwort,
  pausiert nach 5 Versuchen ohne Erfolg und entfällt mit jeder Änderung an Master-Passwort oder
  Faktoren, bei Wiederherstellung, Backup-Wiederherstellung und dem Import eines Tresor-Pakets. Die
  Gerätedatei liegt nur in `%LOCALAPPDATA%` und nie in einem Backup: Auf einem anderen PC oder nach
  einem wiederhergestellten Backup richtest du Windows Hello neu ein. Kryptris selbst baut dafür
  keine Verbindung auf. Kryptris 2.0.0 öffnet ein Profil mit eingerichtetem Windows Hello nur mit
  dem Wiederherstellungsschlüssel.
- Englische Oberfläche ([ADR 0013](docs/architecture/adr-0013-ui-languages.md)): Kryptris gibt es
  jetzt auf Deutsch und Englisch, mit Fehlermeldungen, Dateidialogen, Benachrichtigungen, dem Menü
  im Infobereich und den Stufen der Passwortstärke. Beim ersten Start wählt Kryptris die
  Anzeigesprache von Windows vor; nach einem Update von 2.0.0 bleibt Kryptris deutsch. Umschalten
  kannst du oben auf jeder Anmeldeseite und unter Einstellungen › Erweitert › Sprache, sofort und
  auch gesperrt; die Datumsauswahl folgt erst nach einem Neustart. Die Sprache steht unverschlüsselt
  in `preferences.json` neben dem Ordner `data`, die Datei enthält nur die Sprache und gehört nicht
  zu Backups. Dokumentation, README und Changelog bleiben deutsch.

### Geändert

- Entsperren mit Authenticator-Code (TOTP) ist etwa doppelt so schnell: Nach dem Master-Passwort
  fragt Kryptris nur noch den Code ab und prüft das Passwort nicht ein zweites Mal. Die Codeabfrage
  gilt zwei Minuten, mit Sicherheitsschlüssel für Code und Schlüssel zusammen; nach fünf falschen
  Codes ist das Master-Passwort erneut nötig. Sperrt Windows oder geht der PC in den Standby,
  verwirft Kryptris die Codeabfrage, auch wenn Kryptris dabei laut Einstellungen nicht sperren soll.
  Ein Code nach einer abgelaufenen oder verworfenen Abfrage zählt nicht als Fehlversuch.
- Der Installer spricht Deutsch oder Englisch, je nach Anzeigesprache von Windows, und fragt nicht
  nach der Sprache: deutsch bei deutscher Anzeigesprache (laut NSIS auch Deutsch für Österreich
  oder die Schweiz), sonst englisch. Die Dateieigenschaften der `Setup.exe` bleiben deutsch.
- Releases enthalten zusätzlich `Kryptris-<v>-browser-extension.zip`, die Browser-Erweiterung für
  die Stores. Die Browser-Anbindung ist noch nicht freigeschaltet; die Datei ist nicht zum
  Installieren gedacht.
- Der Passwortgenerator erzeugt mit dem Regler Passwörter bis 256 Zeichen; der Regler ging bisher
  nur bis 128.
- Die Mindestanzahl je Zeichengruppe im Passwortgenerator geht bis 20; eine größere Eingabe setzt
  Kryptris auf 20, eine negative auf 0.

### Behoben

- Mit leerem Trennzeichen meldete der Passphrasengenerator nur „Die Anfrage enthält ungültige oder
  zu große Daten.“; jetzt stehen die Wörter direkt hintereinander.
- Nach dem Abwählen einer Zeichengruppe im Passwortgenerator, etwa der Sonderzeichen, erzeugte
  Kryptris kein Passwort mehr und meldete, die Gruppe sei deaktiviert, habe aber eine Mindestanzahl.
  Jetzt setzt das Abwählen ihre Mindestanzahl auf 0.
- Beim Import einer CSV-Datei mit deutschen Spaltennamen wie „Passwort“ oder „Kennwort“ ordnete
  Kryptris diese Spalten nicht zu: Die Einträge wurden ohne Passwort importiert, und der einzige
  Hinweis war „Passwort fehlt.“ in jeder Zeile. Kryptris erkennt jetzt deutsche Spaltennamen für
  Titel, Benutzername, Passwort, Webseite, Notiz, Ordner, Tags, TOTP und Favorit, mit Umlauten
  ebenso wie in der Schreibweise mit „ae“, „oe“, „ue“ und „ss“, dazu französische, spanische,
  italienische und niederländische Spaltennamen für Benutzername, Passwort und Webseite. Ist keine
  Spalte dem Passwort zugeordnet, warnt die Importvorschau jetzt einmal deutlich oberhalb von
  „Felder zuordnen“, auch wenn eine gespeicherte Zuordnung eine Passwort-Spalte nennt, die die
  Datei nicht hat.
- Bei einer Datei, die du auf die Importseite ziehst, ordnete Kryptris keine Spalten selbst zu,
  oder es übernahm die Zuordnung der zuvor geprüften Datei. Ohne eigene Zuordnung wurden so zum
  Beispiel keine Passwörter importiert. Kryptris erkennt die Spalten jetzt wie bei einer Datei, die
  du über „Datei auswählen und lokal prüfen“ öffnest.
- Während Kryptris im Hintergrund speicherte, etwa nach einem fehlgeschlagenen automatischen
  Backup, konnte unter Windows kurz die Meldung „Es wurde noch kein Kryptris-Profil eingerichtet.“
  oder die Einrichtung erscheinen, obwohl das Profil entsperrt war. In seltenen Fällen ging dabei
  eine gerade gespeicherte Änderung am Profil, am Tresor oder am Aktivitätsprotokoll wieder
  verloren. Kryptris liest diese Dateien jetzt erst, wenn das Speichern sie vollständig ersetzt hat.
- Ein Eintrag ohne Passwort zeigte in der Detailansicht trotzdem Punkte und ein Auge, und nach dem
  Anzeigen blieben die Punkte stehen. Ein leeres Passwort und andere leere geheime Felder, etwa PIN
  oder geheime Zusatzfelder, zeigen jetzt einen Strich ohne Anzeigen- und Kopierknopf; Screenreader
  lesen „Nicht gespeichert“ vor.
- Nach zu vielen Fehlversuchen beim Entsperren oder bei „Wiederherstellungsschlüssel testen“ hieß
  es in der letzten Sekunde der Wartezeit „Warte noch 1 Sekunden.“; jetzt heißt es „Warte noch
  1 Sekunde.“.
- Bei genau einem Element zeigte Kryptris an vielen Stellen die Mehrzahl, etwa „1 Einträge
  importiert“, „1 Elemente“, „Es werden genau 1 Einträge endgültig gelöscht.“ oder „Alle 1 Tage“.
  Zahlen mit Einträgen, Elementen, Paaren, Anhängen, Tresoren, Passwörtern, Befunden, Gründen,
  Feldern, Zeilen, Sekunden und Tagen stehen jetzt in der passenden Einzahl, etwa „1 Eintrag
  importiert“, „Es wird genau 1 Eintrag endgültig gelöscht.“ oder „Jeden Tag“; in der englischen
  Oberfläche ebenso.
- Nach „Zuordnung anwenden“ zeigten die Auswahlfelder unter „Felder zuordnen“ weiter die vorherige
  Auswahl, etwa „Nicht importieren“, obwohl Kryptris eine Spalte aus einer gespeicherten Zuordnung
  in anderer Schreibweise schon zugeordnet hatte. Die Felder zeigen jetzt die Spalten, die der
  Import tatsächlich verwendet.
- Beim Import eines CSV-Exports aus Bitwarden übernahm Kryptris die Einmalpasswörter aus der
  Spalte „login_totp“ nicht; die Einträge kamen ohne TOTP an. Kryptris übernimmt sie jetzt wie bei
  anderen Importen, als otpauth-Link oder als reines Geheimnis; ein ungültiger Wert wird mit Hinweis
  in der Importvorschau ausgelassen.

### Sicherheit

- Aktualisierte Build-Werkzeuge (tar 8, node-gyp 13, @electron/asar 4): Die Sicherheitshinweise zu
  tar und glob betreffen nur das Bauen der Installationspakete, nicht die App. Code und Inhalt der
  App bleiben unverändert; das App-Archiv `app.asar` speichert gleiche Dateien jetzt nur einmal und
  ist dadurch etwas kleiner.

### Intern

- Schalter für Funktionen in Arbeit und experimentelle Testbuilds: Ein Testbuild heißt „Kryptris
  Experimentell“ (auch im Fenstertitel), nutzt den eigenen Datenordner
  `%APPDATA%\Kryptris-Experimentell`, zeigt das Banner „EXPERIMENTELL – nicht für echte Daten“,
  entsteht nur als ZIP und wird nie veröffentlicht. Die Release-Version ändert sich dadurch nicht.
- Die Direktentsperrung mit Sicherheitsschlüssel (siehe „Hinzugefügt“) ist nach der Abnahme mit
  echten Schlüsseln unter Windows auch in Release-Builds eingeschaltet.
- Fundament für native Rust-Komponenten (ADR 0010, kein Umschreiben der App): ein Cargo-Workspace
  mit gepinnter Rust-Version, den die CI unter Windows für x64 und arm64 baut, mit `cargo-deny`
  prüft, auf statisch gelinkte C-Laufzeit untersucht und in Node lädt. Die Lizenzprüfung deckt die
  Rust-Crates und die Rust-Standardbibliothek mit ab.
- Natives Modul mit den Windows-Hello-Aufrufen für die Schnellentsperrung (ADR 0011):
  Verfügbarkeit, Remotedesktop-Erkennung, Schlüssel anlegen, öffnen, signieren und löschen sowie
  offene Abfragen abbrechen, damit Beenden und Sperren nicht auf sie warten. Das Modul liefert nur
  Rohdaten und Fehlercodes, die Kryptografie bleibt in TypeScript. Die CI ruft in x64 und arm64
  jede Funktion auf, die ohne Nutzer auskommt, mit festen Zeitlimits.
- Die Schnellentsperrung mit Windows Hello (siehe „Hinzugefügt“) ist nach der Abnahme mit echter
  Hardware unter Windows auch in Release-Builds eingeschaltet. Die automatischen Tests nutzen weiter
  ein nachgebildetes Windows Hello; ohne Windows Hello zeigt der Release-Build die Funktion als
  nicht verfügbar.
- Das native Modul liegt jetzt in jedem Paket unter `resources\native\kryptris_native.node` (x64 und
  arm64, noch unsigniert wie `Kryptris.exe`); Kryptris lädt es unter Windows für die
  Schnellentsperrung. `THIRD_PARTY_NOTICES.txt` nennt dafür die Rust-Crates und die
  Rust-Standardbibliothek. Der Release-Workflow baut das arm64-Modul auf einem ARM64-Runner, prüft
  Prüfsummen, Importe und Versionsangaben beider Module vor dem Verpacken und lädt das Modul im
  verpackten Kryptris auf x64 und arm64. Der Artefakt-Scan lehnt Windows-Hello-Gerätedateien und
  jedes andere Node-API-Modul ab.
- Dokumentation zur Schnellentsperrung mit Windows Hello: Handabnahme für echte Hardware
  (Einrichten, Neustart, Abbruch und Pause, PIN-Wechsel und zurückgesetzte PIN, zweiter PC, Ablauf
  nach 7 Tagen, Remotedesktop, Geräte ohne TPM, Netzverkehr beim Einrichten), Nachtrag zur
  Sicherheitsprüfung, Fälle der Security-Testmatrix, Grenzen und Datenschutz im README, Hinweise in
  `SECURITY.md` und die Signatur des nativen Moduls in der Release-Anleitung. Freigeschaltet wurde
  die Funktion erst nach dieser Abnahme.
- Protokoll für die geplante Browser-Anbindung an Chrome und Edge (ADR 0012), noch ohne Wirkung:
  Rahmen mit Längengrenze, strikt geprüfte Nachrichten, die zweiseitige Kopplung mit einem Code, den
  man in die Erweiterung tippt, verschlüsselte Sitzungen mit Zählern gegen Wiederholung und die
  Regel, dass nur für exakt dieselbe `https`-Adresse ausgefüllt wird. Kryptris nutzt es noch nicht;
  die Tests prüfen es gegen eine zweite, unabhängige Umsetzung.
- Relay-Programm `kryptris-browser-host.exe` für die Browser-Anbindung (Rust, nur
  Standardbibliothek), noch nicht im Paket: Es reicht Rahmen im Wechsel zwischen Browser und der
  Pipe von Kryptris durch, öffnet die Pipe nur mit Identifikationsstufe und protokolliert nichts.
  Die CI baut es für x64 und arm64, prüft Subsystem und Importe und testet unter Windows mit einem
  Test-Pipe-Server, dass ein fremder Server den Benutzer nicht vertreten kann.
- Pipe-Server der Browser-Anbindung im nativen Modul, noch ohne Wirkung: Named Pipe nur für den
  eigenen Windows-Benutzer und SYSTEM, ohne Netzwerk-Clients, und ein schon belegter Name gilt als
  besetzt statt geteilt. Eine getrennte Verbindung belegt weder eine Instanz noch den Namen, auch
  wenn der Client sein Ende offen lässt. In Main liegt er hinter einer Schnittstelle, die Tests
  durch eine nachgebildete Pipe über `node:net` ersetzen (Unix-Socket, unter Windows eine Named
  Pipe); die Windows-CI prüft ihn mit dem echten Relay. Main lädt das native Modul jetzt über eine
  gemeinsame Datei höchstens einmal.
- Dienst der Browser-Anbindung in Main, noch an nichts angeschlossen: Kopplung mit Bestätigung in
  Kryptris, Suche nur nach exakter https-Origin, Übergabe nur kurz nach einer Suche, Grenzen mit
  Pause (die Stundengrenze für Passwörter gilt auch über einen Neustart), Windows-Hinweis und
  Eintrag „Anmeldedaten an Browser übergeben“ im Aktivitätsprotokoll. Tests mit der nachgebildeten
  Pipe decken gesperrtes Kryptris, unbekannte und pausierte Kopplungen, fremde Origins, Subdomains,
  `http`, abgelaufene Suchfenster und Grenzen ab.
- Alle Texte der App kommen jetzt aus einem deutschen und einem englischen Katalog (ADR 0013). Beim
  Klartextexport und beim Export eines privaten Schlüssels nimmt der Hauptprozess das
  Bestätigungswort jeder Sprache an, also auch „EXPORT“ und „EXPORT PRIVATE KEY“; die Oberfläche
  verlangt das Wort der angezeigten Sprache. Die englische Oberfläche (siehe „Hinzugefügt“) ist nach
  der Abnahme unter Windows und der Durchsicht aller Sicherheitsaussagen in beiden Sprachen
  ([Liste](docs/i18n-sicherheitsaussagen.md)) auch in Release-Builds eingeschaltet, zusammen mit dem
  zweisprachigen Installer. Die CI prüft den Release-Build jetzt mit
  `check-build-variant.cjs --release-features`: Direktentsperrung, Windows Hello und Sprachauswahl
  an, Browser-Anbindung aus. Die E2E-Tests legen `preferences.json` mit `de` an und laufen so auch
  auf einem englischen Windows deutsch.
- Browser-Erweiterung für Chrome und Edge in `extension/` (ADR 0012), noch nicht veröffentlicht; die
  Browser-Anbindung bleibt aus, Kryptris antwortet der Erweiterung also noch nicht: Kopplung mit dem
  Code aus Kryptris in einem eigenen Tab, Liste der Einträge für die exakte `https`-Origin des Tabs,
  Füllen nur auf Klick oder mit Strg+Umschalt+L, nur im obersten Frame und ohne Absenden, Texte auf
  Deutsch und Englisch. Der Bau prüft Manifest, Rechte und Code (kein Netzwerk, kein Speicher außer
  der Kopplung in IndexedDB); der Artefakt-Scan lehnt die Testvariante ab. Ein CI-Job unter Linux
  testet die Erweiterung in Chromium mit dem echten Dienst der Anbindung. Ihre Sicherheitsaussagen
  stehen zur Durchsicht in der [Liste](docs/i18n-sicherheitsaussagen.md#browser-erweiterung).
- Die Windows-CI testet die Erweiterung jetzt auch mit dem echten Relay und dem Pipe-Server des
  nativen Moduls (x64): Chrome for Testing findet das Relay über die Registry, Kopplung, Suche und
  Füllen laufen einmal mit Start über `cmd.exe` und einmal mit direktem Start (Richtlinie
  `NativeHostsExecutablesLaunchDirectly`), und der Test prüft am Elternprozess, dass das Relay
  wirklich so gestartet wurde. Der Job entfernt seine Registry-Einträge und Richtlinien wieder.
- Browser-Anbindung in der App, in der Release-Variante weiter aus und unsichtbar: Einstellung
  „Browser-Anbindung (Chrome und Edge)“ unter Einstellungen › Sicherheit (Einschalten mit dem
  Master-Passwort), Dialog „Browser-Erweiterung verbinden?“ ohne Standardschaltfläche, mit Code und
  Namensfeld, „Verbinden“ erst nach 1,5 Sekunden und erst, wenn der Code in der Erweiterung
  eingegeben ist, Ende nach zwei Minuten oder beim Sperren, Liste „Verbundene Browser“ mit
  „Trennen“, „Wieder aktivieren“ und den letzten Übergaben seit dem Entsperren. Jede Übergabe meldet
  ein Windows-Hinweis ohne Website, das Aktivitätsprotokoll erhält „Anmeldedaten an Browser
  übergeben“ ohne Website und Browsernamen. Ein Anmeldeeintrag passt mit jeder seiner Websites.
  Kryptris trägt das Relay beim Entsperren für Chrome und Edge in HKCU ein, nur in der installierten
  Version für den eigenen Benutzer am vorgeschlagenen Ort, und ersetzt Einträge einer anderen
  Installation nur nach Rückfrage; Update und Deinstallation beenden laufende Relays des eigenen
  Benutzers, die Deinstallation entfernt die Einträge. Der Testbuild „Kryptris Experimentell“
  enthält das Relay, und jedes Release hat die Erweiterung als eigenes ZIP für die Stores. Ein
  Workflow-Job prüft Registrierung, Update und Deinstallation mit dem echten Installer. Die neuen
  [Sicherheitsaussagen](docs/i18n-sicherheitsaussagen.md) und die
  [Handabnahme](docs/acceptance.md#browser-anbindung--chrome-und-edge) stehen noch aus.
- Die Dateieigenschaften von `Kryptris.exe` nennen als Produktversion jetzt genau die Version (etwa
  „2.1.0“ statt „2.1.0.0“), wie Installer und natives Modul. Der Release-Workflow verlangt das für
  jede geprüfte Datei; eine Signatur über die SignPath Foundation setzt es voraus.
- Dokumentation: Das README hat einen Abschnitt „Code signing policy“. Eine kostenlose Signatur
  über die SignPath Foundation ist beantragt; der Abschnitt nennt die Dateien, die signiert werden
  sollen, die Rollen im Team und den Datenschutz. Die Release Notes verlinken ihn, und die
  Release-Anleitung beschreibt den Ablauf mit zwei Signaturaufträgen pro Release.

## [2.0.0] – 2026-12-17

Erste öffentliche Version für alle: Kryptris ist jetzt freie Software, schneller, robuster und
übersichtlicher.

### Vor dem Update lesen

- **Neuer Datenordner.** Deine Daten liegen ab jetzt in `%APPDATA%\Kryptris` statt in
  `%APPDATA%\Vaulta`. Kryptris benennt den alten Ordner beim ersten Start einmalig um; es wird
  nichts kopiert und nichts gelöscht. Gelingt das nicht, weil ein anderes Programm gerade eine Datei
  darin festhält, arbeitet Kryptris mit dem alten Ordner weiter und versucht es beim nächsten Start
  erneut. Läuft noch die ältere Version, holt Kryptris deren Fenster nach vorn und beendet sich.
  Liegen in beiden Ordnern Tresordaten, nutzt Kryptris den neuen und weist einmal mit „Älterer
  Datenordner gefunden“ auf den alten hin, ohne ihn anzufassen. Ein Ordner für automatische Backups
  innerhalb von `%APPDATA%\Vaulta` zieht mit um.
- **Keine Rückkehr zu 1.x.** Eine nach dem Update gestartete Version 1.x findet den alten Ordner
  nicht mehr, legt einen leeren Ordner `Vaulta` an und bietet eine Ersteinrichtung an. Deine Daten
  liegen dann unverändert in `%APPDATA%\Kryptris`; richte in der alten Version nichts ein. Den Weg
  zurück beschreibt das README.
- **Weiterhin unsigniert.** Windows SmartScreen warnt beim ersten Start mit „Unbekannter
  Herausgeber“. Wie du den Download mit `SHA256SUMS.txt` prüfst, steht im README.
- Erstelle vor dem Update ein Backup und schließe Kryptris vollständig, auch im Infobereich.

### Hinzugefügt

- Kryptris steht unter der GNU General Public License Version 3 oder später. Lizenz und Hinweise zu
  den enthaltenen Komponenten liegen dem Programm bei und sind unter Werkzeuge › Über Kryptris
  ohne Internet lesbar, vor dem Entsperren über „Über Kryptris“ auf dem Startbildschirm.
- Schnellzugriff mit Strg+K für Einträge, Befehle, Ordner, Tags und gespeicherte Ansichten; dort
  kopieren Strg+C und Strg+B Passwort beziehungsweise Benutzernamen des markierten Eintrags.
- „Rückgängig“ nach dem Verschieben in den Papierkorb, auch für mehrere Einträge.
- Rückfrage, bevor ein Eintragseditor mit ungespeicherten Eingaben geschlossen wird.
- Fehlen einem manuellen Backup Anhänge oder sind sie beschädigt, fragt Kryptris, ob das Backup
  ohne sie erstellt werden soll, statt abzubrechen; ein solches Backup lässt sich wiederherstellen.
- Lokales, inhaltsfreies Fehlerprotokoll unter Einstellungen › Erweitert › Fehlerprotokoll, das
  nie gesendet wird.
- Sperrbildschirm und Ersteinrichtung bieten „Backup wiederherstellen“ an; bei beschädigten Daten
  startet Kryptris in eine Wiederherstellungsansicht, statt sich zu beenden.
- Import aus Proton Pass direkt aus der unverschlüsselten ZIP-Datei oder dem CSV-Export, mit
  Notizen, Kreditkarten, Identitäten und E-Mail-Adressen; Proton-Aliasse werden übersprungen.

### Geändert

- Neue Oberfläche: ruhiges dunkles Design, kompakte Liste mit mehr sichtbaren Einträgen, eine
  Titelleiste mit Suche, „Neuer Eintrag“ und Sperren, eine Seitenleiste mit Alle Einträge,
  Favoriten, Sicherheit, Papierkorb und Ordnern sowie die Seiten Werkzeuge und Sicherheit.
- Einstellungen in vier Reitern, die jede Änderung sofort übernehmen; eine Änderung, die den Schutz
  abschwächt, verlangt das Master-Passwort.
- Entsperren deutlich schneller, und das Fenster reagiert währenddessen weiter: Der Schlüssel wird
  nur noch einmal und in einem eigenen Thread abgeleitet, Anhänge werden erst beim Öffnen geprüft.
- Eintragsliste, Suche, Sicherheitsprüfung und Importvorschau großer Tresore sind spürbar schneller
  und halten das Fenster nicht mehr an.
- Liste, geöffneter Eintrag, Zähler, Ordner, Tags und Ansichten zeigen nach jeder Änderung, auch
  durch Hintergrundabläufe, sofort den neuen Stand.
- Favoriten ändern das „Geändert“-Datum nicht mehr; „Zuletzt verwendet“ ist nach der letzten
  Verwendung sortiert.
- Die Passwortstärke wird genauer bewertet (zxcvbn-ts 4.3). Einzelne Passwörter können dadurch
  schwächer oder stärker als bisher eingestuft werden.
- Datenordner `%APPDATA%\Kryptris` statt `%APPDATA%\Vaulta` (siehe oben).
- Aktualisiert auf Electron 45. Das Programm ist kleiner: Bibliotheken der Oberfläche sind nicht
  mehr doppelt enthalten, und es liegen nur noch die deutschen und englischen Sprachdateien von
  Chromium bei.
- Der Installer spricht nur noch Deutsch. Die Dateieigenschaften nennen „Copyright © 2026 Kryptris
  contributors“.

### Behoben

- Fehlermeldungen sagen, was passiert ist und was du tun kannst, ohne Dateipfade. Voller
  Datenträger, von Virenscanner oder OneDrive gesperrte Dateien, schreibgeschützte Ordner und zu
  lange Pfade werden als solche benannt; kurz gesperrte Dateien versucht Kryptris erneut zu
  schreiben.
- Ein beschädigter oder fehlender Tresor sperrt die anderen Tresore nicht mehr aus; ein
  beschädigtes Aktivitätsprotokoll verhindert das Entsperren nicht mehr.
- Ein Anzeigefehler leert nicht mehr das ganze Fenster; stürzt die Anzeige ab, sperrt Kryptris und
  lädt sie neu.
- Das Entsperren kann nicht mehr hängen bleiben, und ein Problem bei der Schlüsselableitung wird
  nicht mehr als falsches Master-Passwort gemeldet.
- Das Symbol im Infobereich erscheint wieder; lokale Erinnerungen werden tatsächlich angezeigt.
- Der Passwortgenerator schlägt bei jedem Öffnen einen neuen Wert vor.
- Echte Umlaute und einheitliche Begriffe in allen Texten.
- Ein Import bricht nicht mehr mit „Der V2-Tresorinhalt ist ungültig“ ab, wenn einzelne Zeilen zu
  lange Werte enthalten. Zu lange Titel werden gekürzt, zu lange Tags und ungültige TOTP-Werte mit
  Hinweis ausgelassen. Ist ein Passwort, Benutzername, eine Webseite oder Notiz zu lang, wird nur
  diese Zeile nicht importiert und in der Vorschau genannt.
- Der Import eines JSON-Exports von Proton Pass übernimmt Notizen, Kreditkarten und Identitäten
  als eigene Eintragstypen statt als leere Zugangsdaten, dazu E-Mail-Adressen, alle Webseiten,
  Zusatzfelder und die Ordner innerhalb eines Tresors; Proton-Aliasse werden übersprungen.
- Viele weitere Korrekturen an Auswahl, Scrollposition, Ladeanzeigen und Hinweisen.

### Sicherheit

- Wird Kryptris während einer Änderung des Master-Passworts gesperrt, wird die Änderung abgebrochen
  und der dafür entpackte Schlüssel gelöscht; bisher konnte er im Speicher bleiben und die Änderung
  nach der Sperre noch geschrieben werden.
- Sperren löscht Schlüssel und Anmeldung immer zuerst, auch wenn ein Aufräumschritt scheitert.
- Nach einem Absturz oder Hänger der Anzeige wird gesperrt, bevor sie neu geladen wird.
- Eine nicht prüfbare Antwort des Sicherheitsschlüssels zählt als Fehlversuch.
- Electron 45 mit aktuellen Chromium-Sicherheitskorrekturen; alle bisherigen Härtungen (Sandbox,
  Fuses, ASAR-Integrität, CSP) bleiben bestehen.
- Aktualisierte Bibliotheken (React 19.3, PapaParse 5.7, hash-wasm 4.13): Präparierte CSV-Dateien
  können den Import nicht mehr übermäßig verlangsamen; die Schlüsselableitung bleibt unverändert.

### Einzelheiten

Die vollständige Liste der Änderungen seit 1.1.0, nach Art geordnet.

#### Hinzugefügt

- Lokales Fehlerprotokoll `kryptris-fehler.jsonl` im Ordner `logs` des Datenordners: Zeitpunkt,
  Version, Bereich und bereinigte Fehlerkette ohne Meldungstexte, Pfade, Titel oder Feldwerte,
  höchstens 256 KiB plus ein Vorgänger und nur für den eigenen Benutzer lesbar. Kryptris sendet es
  nie. Geöffnet wird es über Einstellungen › Erweitert › Fehlerprotokoll › „Protokoll öffnen“ oder
  Strg+K.
- Ein manuelles Backup mit fehlenden oder beschädigten Anhängen schreibt zunächst nichts und fragt,
  ob ohne diese Anhänge gesichert werden soll; Eintrag und Datei werden nur im Fenster genannt.
  „Abbrechen“ hat den Fokus. Die Zustimmung gilt einmal, zwei Minuten lang und nur bis zur nächsten
  Sperre. Ein so erstelltes Backup lässt sich wiederherstellen; nach dem Entsperren nennt Kryptris
  einmal die Zahl der fehlenden Anhänge. Der verschlüsselte Export im Kryptris-Format stellt
  dieselbe Frage.
- „Rückgängig“ im Hinweis nach dem Verschieben in den Papierkorb, aus dem geöffneten Eintrag und für
  mehrere ausgewählte Einträge.
- Schnellzugriff mit Strg+K für Einträge (Titel und Untertitel), Befehle, Ordner, Tags und
  gespeicherte Ansichten; Strg+C und Strg+B kopieren Passwort beziehungsweise Benutzernamen.
- Seite Werkzeuge mit allen Werkzeugen als Karten und Seite Sicherheit mit den Reitern Übersicht,
  Dubletten, Datenqualität und Bericht.
- Rückfrage „Änderungen verwerfen?“, bevor ein Eintragseditor mit Eingaben geschlossen wird.
- Import aus Proton Pass direkt aus der unverschlüsselten ZIP-Datei (nur `data.json` wird in den
  Speicher entpackt und gegen Größe und CRC-32 geprüft) und aus dem CSV-Export als eigenes Format
  „Proton Pass · CSV-Export“, das vor Chrome-CSV erkannt wird. Ein mit PGP verschlüsselter Export
  und eine ZIP-Datei über 50 MB nennen, wie Proton Pass passend exportiert.

#### Geändert

- Neue Optik: ein dunkles Farbschema aus festen Design-Tokens, eine Schriftgrößenskala mit sechs
  Stufen, zwei Schriftgewichte, vier Radien und zwei Schatten, ohne Verläufe und Leuchteffekte.
  Listenzeilen sind 60 px hoch mit Monogramm, Titel, Untertitel und Statussymbol; Tags stehen nicht
  mehr in den Zeilen. Hinweise zeigen Art, Symbol und Farbbalken, bleiben bei Fehlern stehen und
  rücken bei offenem Dialog nach oben links.
- Neue Navigation: Titelleiste mit Suche, „Neuer Eintrag“ und dem Schloss „Kryptris sperren“;
  Seitenleiste mit Alle Einträge, Favoriten, Sicherheit, Papierkorb, einklappbaren Ordnern sowie
  Werkzeuge, Einstellungen und Sperrzeile. Zuletzt verwendet, intelligente und gespeicherte Ansichten liegen im Ansicht-Menü
  am Listentitel, die Eintragstypen im Typ-Menü. Die Seitenleiste bleibt ab 1080 px Fensterbreite
  angedockt. Der Hinweisbalken „Lebenszyklus im Blick“ entfällt; die Zahl der Befunde steht an
  „Sicherheit“.
- Einstellungen gliedern sich in die Reiter Sicherheit, Zwischenablage & Sichtschutz, Backups und
  Erweitert und übernehmen jede Änderung sofort ohne „Speichern“; eine abschwächende Änderung
  verlangt das Master-Passwort.
- Ein Klick öffnet einen Eintrag, ohne ihn auszuwählen; Kontrollkästchen, Leertaste, Strg+Klick und
  Strg+A wählen aus. Die Sammelaktionen liegen in einer Leiste am unteren Listenrand. Der
  Papierkorb-Knopf im geöffneten Eintrag ist in „Weitere Aktionen“ gewandert.
- Eintragseditor und Generator zeigen zuerst die üblichen Felder beziehungsweise Optionen, der Rest
  ist eingeklappt; „Speichern“ und „Übernehmen“ bleiben in einer festen Fußzeile sichtbar.
- Escape schließt immer nur die oberste Ebene, etwa den Generator, nicht auch den Editor dahinter.
- Start-, Fehler- und „Kein Tresor“-Bildschirm haben eine eigene Fensterleiste zum Verschieben,
  Minimieren und Schließen.
- Kann der Argon2id-Worker nicht gestartet werden, leitet Kryptris denselben Schlüssel mit denselben
  Parametern im Hauptprozess ab, nach dem Hinweis „Die Schlüsselableitung läuft ausnahmsweise im
  Hauptprozess. Das Fenster kann kurz nicht reagieren.“. Zeitüberschreitung und Absturz während der
  Ableitung bleiben Fehler.
- Der Detailabruf wird bei Auswahl- und Tresorwechseln revisionsgebunden verworfen; die E2E-Prüfung
  bewertet Papierkorbmutationen anhand des dauerhaften Listenstatus statt eines kurzlebigen Toasts.
- Die Passwortstärke-Prüfung verwendet `@zxcvbn-ts/core` 4.3.0 und bewertet realistische Passwörter
  um ein Vielfaches schneller; Eintragsliste und Sicherheitsprüfung großer Tresore liegen dadurch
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
  Datenqualitätsprüfung, vor jedem Backup); beim Entsperren wird nur noch ihr Header gelesen.
  Ein beschädigter Anhang verhindert das Entsperren dadurch nicht mehr, sondern wird an diesen
  Stellen gemeldet. Scheitert daran ein automatisches Backup, nennt der Hinweis jetzt die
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
  geöffneten Eintrag; die neu geladene Liste ersetzt ihn danach.
- Einen Eintrag als Favorit zu markieren oder die Markierung zu entfernen, auch für mehrere Einträge
  auf einmal, ändert den Eintrag nicht mehr: Sein „Geändert“-Datum bleibt, und er behält seinen Platz
  unter „Zuletzt geändert“. Dublettenzusammenführung und Datenqualitätskorrekturen scheitern nicht
  mehr an einem zwischendurch gesetzten Favoriten und behalten ihn bei. Rotation, Altersbefunde,
  Backups und Exporte bleiben unverändert.
- „Zuletzt verwendet“ ist nach der letzten Verwendung sortiert (Kopieren, Anzeigen, TOTP-Kopie),
  die jüngste zuerst. Das Sortiermenü bietet dort zusätzlich „Zuletzt verwendet“ an; eine Wahl dort
  gilt nur für diese Ansicht und lässt die Sortierung der anderen Ansichten unverändert. Wird ein
  Eintrag verwendet, rückt er in dieser Ansicht sofort nach oben und bleibt ausgewählt.
- In „Ohne Zwei-Faktor-Schutz“ und „Rotation fällig“ lässt sich die Liste abarbeiten: Verlässt ein bearbeiteter
  Eintrag nach dem Speichern die Ansicht, bleibt die Ansicht samt Suche und Filtern offen, der
  Eintrag verschwindet aus der Liste und der nächste angezeigte Eintrag wird ausgewählt. Neu
  angelegte Einträge und alle anderen Ansichten verhalten sich wie bisher.
- Die gewählte Sortierung der Eintragsliste bleibt bis zum Sperren erhalten, auch über
  Tresorwechsel und Werkzeugansichten hinweg.
- Bewusst noch nicht geändert: Kopieren und Anzeigen eines Feldes ändern weiterhin das
  „geändert“-Datum des Tresors in der Tresorverwaltung, das dort erst mit der nächsten inhaltlichen
  Änderung nachgezogen wird; der Befund für ein altes Passwort kann bis zum nächsten UTC-Tageswechsel
  ausbleiben; „Lokale Berichte“ werden weiterhin nur über „Neu berechnen“ neu erstellt.
- Die Importvorschau entsteht in kurzen Zeitabschnitten und hält die Anwendung nicht mehr an: In
  einem Linux-Container (keine Windows-Werte) dauerte die Vorschau von 1.000 Zeilen in einen Tresor
  mit 1.000 Einträgen bisher bis zu 0,56 s Stillstand, von 5.000 Zeilen rund 12 s; jetzt bleibt der
  längste Stillstand unter 0,1 s. Große Vorschauen zeigen zunächst 200 Zeilen und laden auf Wunsch
  weitere; „Alle auswählen“ reagiert auch bei 5.000 Zeilen sofort. Das Ausführen eines Imports legt
  die Einträge ebenfalls in Abschnitten an und hört bei einer Sperre auf.
- Die Seite Sicherheit zeigt zunächst 100 Befunde und auf Wunsch weitere, damit Öffnen und
  „Integrität prüfen“ auch bei vielen Befunden ohne Stocken reagieren. Dialoge verzichten auf die
  Unschärfe des Hintergrunds, die Tippen in Editor und Strg+K-Liste ohne Grafikbeschleunigung
  spürbar verzögerte.
- UTF-16-Importdateien mit Byte-Order-Mark (etwa Excels „Unicode-Text“) werden gelesen;
  Binärdateien werden mit „Die Datei ist keine Textdatei.“ abgelehnt statt als leere oder
  unleserliche Vorschau zu erscheinen.
- Fehlermeldungen des Hauptprozesses nennen Kryptris und verwenden echte Umlaute.

#### Behoben

- Der Passwortgenerator bietet bei jedem Öffnen einen neuen Wert an; bisher schlug er für den
  nächsten Eintrag den gerade verwendeten Wert erneut vor.
- Das Symbol im Infobereich erscheint wieder: Es war als SVG eingebettet, das Electron nicht lädt,
  und jeder Start meldete die Warnung „Windows-Integration“. Außerhalb von Windows landet ein
  Fehler von Infobereich oder Autostart nur im Fehlerprotokoll.
- Texte verwenden echte Umlaute und ß, „Kryptris“ statt „Vaulta“ in Dialogtiteln, Dateifiltern,
  Dateinamen, TOTP-Aussteller und Sicherheitsschlüssel-Namen sowie einheitlich „Backup“, „Tresor“,
  „Zwei-Faktor“, „Sicherheit“, „Bericht“ und „Tastenkürzel“.
- Ein automatisches Backup, das an einem fehlenden oder beschädigten Anhang scheitert, sagt das jetzt
  und verweist auf ein manuelles Backup; die Meldung nennt keinen Eintrag und keine Datei.
- Nach einer beim Start zurückgenommenen Wiederherstellung sagt der Sperrbildschirm das bis zum
  nächsten Entsperren.
- Ein abgelehntes Master-Passwort verschiebt die Karte nicht mehr, und Hinweise verdecken bei
  kleinen Fenstern nicht mehr die Schaltflächen eines Dialogs.
- Der Eintragseditor zeigt beim Öffnen sofort den richtigen Eintrag, und zwei gleich lautende
  Hinweise mit verschiedenen „Rückgängig“-Aktionen bleiben beide stehen.
- Authentifizierte historische V2-Tresorinhalte ohne den damals noch nicht persistierten
  `lifecycle`-Block werden eng begrenzt kompatibel in den atomaren V1→V2-Migrations- beziehungsweise
  Paketimportpfad übernommen. Partielle oder sonst ungültige V2-Daten bleiben fail-closed abgelehnt.
- Die Eintragsliste zeigt nach dem Speichern, Löschen oder Aktualisieren in einer gescrollten Liste
  wieder Zeilen an; zuvor blieb der sichtbare Bereich leer, bis weitergescrollt wurde.
- Nach jeder Änderung, auch durch Hintergrundabläufe wie Papierkorbfristen, Importe,
  Dubletten oder Datenqualität, zeigen Eintragsliste, geöffneter Eintrag, die Eintragszahlen in Kopfleiste,
  Tresorauswahl und Tresorverwaltung, Tags, Ordner, gespeicherte Ansichten und die
  Fälligkeitsübersicht („Rotation fällig“, „Ohne Zwei-Faktor-Schutz“) den neuen Stand, ohne dass etwas neu geöffnet
  werden muss. Das gilt auch, wenn während der Änderung ein anderer Eintrag ausgewählt oder eine neue
  Suche eingegeben wurde, und für einen in „Favoriten“ entfernten Favoriten. Nach einem
  UTC-Tageswechsel wird die Fälligkeitsübersicht neu berechnet.
- Auswahl und Scrollposition springen nicht mehr. Nach dem Entsperren und nach einem Tresorwechsel
  ist der oberste angezeigte Eintrag ausgewählt und die Liste steht am Anfang. Verlässt der
  ausgewählte Eintrag die Liste, wird der in der angezeigten Reihenfolge nächste ausgewählt. Beim
  Speichern und Neuladen bleiben Liste, Scrollposition und Sortierung stehen, und das Öffnen oder
  Schließen der Navigation in schmalen Fenstern setzt Sortierung, Scrollposition und Filtermenü nicht
  mehr zurück.
- Ein gespeicherter, neu angelegter oder importierter Eintrag und ein aus Berichten, Dubletten, Datenqualität
  oder der Seite Sicherheit geöffneter Eintrag wird ausgewählt und in der Liste gezeigt. Verbirgt ihn die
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
- Das Speichern der Einstellungen und die Wahl des Backup-Ordners überschreiben keinen neueren
  Anwendungszustand mehr, etwa die Eintragszahl.
- Eine Eintragsliste, die durch eine gleichzeitige Änderung überholt wurde, wird neu aufgebaut, statt
  mit einem Fehler abzubrechen.
- Werkzeugansichten wie Einstellungen, Berichte oder Hilfe laden die Eintragsliste nicht mehr.
- Fehlermeldungen zeigen jetzt auch, was du tun kannst („Was du tun kannst: …“), sofern Kryptris
  einen Rat hat. Fehler und Warnungen bleiben stehen, bis du sie schließt; Erfolgsmeldungen
  verschwinden nach gut vier Sekunden und verdecken keine Schaltflächen mehr, etwa „Änderungen
  speichern“ im Editor. Fehler von Sicherheitsschlüssel und Windows Hello erscheinen auf Deutsch.
  Ein falsches Master-Passwort beim endgültigen Löschen wird im Dialog angezeigt, ein gescheitertes
  Sperren wird gemeldet, und eine gelungene Änderung wird nicht mehr als gescheitert gemeldet, nur
  weil die Anzeige danach nicht aktualisiert werden konnte.
- Kann die Schlüsselableitung nicht ausgeführt werden, meldet Kryptris das auch beim endgültigen
  Löschen, Export, Faktor- und Einstellungsänderungen als internen Fehler statt als falsches
  Master-Passwort; es zählt kein Fehlversuch.
- Ein voller Datenträger, eine von einem anderen Programm (Virenscanner, OneDrive) gesperrte Datei,
  ein schreibgeschützter Ordner und ein zu langer Pfad werden als solche benannt, mit Abhilfe und
  ohne Dateipfad. Kurz gesperrte Dateien versucht Kryptris unter Windows bis zu 2 s lang erneut zu
  schreiben, bevor ein Fehler erscheint.
- Bei vollem Datenträger lassen sich Passwörter weiterhin anzeigen und kopieren, und das Entsperren
  gelingt; nur der Zeitpunkt der Verwendung beziehungsweise der Eintrag im Aktivitätsprotokoll wird
  dann nicht gespeichert, worauf einmal hingewiesen wird. Eine Änderung, deren neue Datei bereits
  geschrieben ist, gilt als gespeichert, auch wenn danach das Aufräumen des alten Stands scheitert.
- Scheitert nach einem Fehler auch das Zurücksetzen einer Änderung über mehrere Dateien, sperrt
  Kryptris und nimmt keine weiteren Änderungen an, die beim nächsten Start verloren gingen; das
  Entsperren schließt das Zurücksetzen ab, sobald die Dateien wieder frei sind.
- Das Entsperren hängt nicht mehr: Antwortet die Schlüsselableitung nicht innerhalb von 60 s, wird
  sie abgebrochen und gemeldet, und der nächste Versuch startet neu. Während des Entsperrens zeigt
  die Schaltfläche „Wird entsperrt …“ und nach 5 s einen Hinweis, dass es länger dauert. Fehlt eine
  Programmdatei, rät Kryptris zur Neuinstallation statt zum Schließen anderer Programme.
- Kein leeres Fenster mehr: Eingaben in Passwortgenerator, Importvorschau, Vorlagen, Tag- und
  Ansichtsnamen sowie Einstellungen für Sperre und Zwischenablage leerten bisher das ganze Fenster.
  Ein Anzeigefehler betrifft jetzt nur die jeweilige Ansicht; sie zeigt „Diese Ansicht konnte nicht
  angezeigt werden.“ mit „Ansicht neu laden“ und „Sperren“.
- Stürzt die Anzeige ab oder reagiert sie nicht mehr, sperrt Kryptris zuerst und lädt sie dann neu,
  sodass der Sperrbildschirm erscheint. Antwortet die Anzeige nach einer Sperre nicht innerhalb von
  3 s, wird sie neu gestartet, damit ein eingefrorenes Fenster keine Tresordaten mehr zeigt. Nach
  wiederholten Abstürzen fragt Kryptris, ob neu geladen oder beendet werden soll.
- Ein beschädigter oder fehlender Tresor sperrt die anderen Tresore nicht mehr aus: Er erscheint als
  „Tresor nicht lesbar“ mit dem Rat, ihn aus einem Backup wiederherzustellen, und seine Datei
  bleibt unverändert. Fehlen alle Tresordateien, legt Kryptris keinen leeren Tresor „Privat“ mehr an.
  Ein beschädigtes Aktivitätsprotokoll verhindert das Entsperren nicht mehr. Der Sperrbildschirm
  bietet „Backup wiederherstellen“ an, und bei beschädigtem Profil oder einer nicht
  abschließbaren Dateiänderung startet Kryptris in eine Wiederherstellungsansicht, statt sich zu
  beenden. Eine Ersteinrichtung über vorhandenen Tresordaten ohne Profil wird abgelehnt, und eine
  abgebrochene Einrichtung hinterlässt kein halbes Profil.
- Scheitert ein Backup an einem fehlenden oder beschädigten Anhang oder Tresor, nennt die Meldung
  den betroffenen Tresor, im geöffneten Tresor auch den Eintrag, und was zu tun ist.
- Lokale Erinnerungen werden jetzt tatsächlich als Benachrichtigung angezeigt.
- Hintergrundfehler (automatisches Backup, Papierkorbfristen, Erinnerungen, Infobereich,
  Aktualisieren der Tresorzähler) erscheinen einmal je Sitzung als Warnung mit Rat, auch wenn sie vor
  dem Laden des Fensters auftreten, nach dem Öffnen einer PDF-Vorschau und nach einem Neuladen der
  Anzeige; Warnungen einer bereits gesperrten Sitzung kommen danach nicht zurück. Ein Sperren während
  eines automatischen Backups meldet keinen falschen Fehler mehr, und ein echter Fehler in der
  nächsten Sitzung wird wieder gemeldet. Sperrt Kryptris nach einem internen Fehler, wird das immer
  erklärt.
- Eine Datenqualitäts-Korrektur einer gespeicherten Ansicht erscheint sofort in der Seitenleiste.
- Wird eine CSV-Datei unter einem JSON-Format gewählt, rät die Fehlermeldung, das passende Format zu
  wählen. Eine Sperre direkt nach dem letzten Schritt der Einrichtung löscht das fertige Profil nicht
  mehr.
- Ein fehlgeschlagener Fälligkeitscheck, nicht ladbare Ordner, Tags, gespeicherte Ansichten,
  Vorlagen, Aktivitätsprotokoll, Backup-Status und Feldzuordnungen sowie ein TOTP-Code, der nicht
  erzeugt werden kann, erscheinen als Fehler mit „Erneut versuchen“ statt als leere Liste, „0“ oder
  fehlender TOTP-Code.
- Zurück aus einer Werkzeugansicht ist der ausgewählte Eintrag wieder in der Liste zu sehen. Zwei
  schnelle Verschiebungen gespeicherter Ansichten gehen nicht mehr verloren, und ein bestätigter
  Favoritenstern sitzt nicht mehr kurz auf der falschen Zeile.
- Ändert sich nur ein Eintrag (etwa Favorit, Speichern oder Papierkorb), lädt die Oberfläche Ordner,
  Tags und gespeicherte Ansichten nicht mehr neu.
- Die Sperre aus dem Infobereich und beim Ausblenden erscheint erst als „gesperrt“, wenn sie
  abgeschlossen ist; ohne Symbol im Infobereich wird das Fenster beim Schließen nicht mehr
  ausgeblendet. Eine zurückgestellte Systemuhr verlängert die Sperrfrist nach Fehlversuchen nicht
  mehr und hält automatische Backups nicht mehr an.
- Eine gescheiterte Argon2id-Kalibrierung wird beim nächsten Versuch wiederholt; bisher blieben
  Einrichtung, Passwortänderung, Wiederherstellung und Tresorpaket-Export danach bis zum Neustart
  blockiert. Konnte die Messung gar nicht ausgeführt werden, meldet Kryptris das wie beim Entsperren
  als „Die Schlüsselableitung konnte nicht ausgeführt werden.“ und zählt bei der Wiederherstellung
  keinen Fehlversuch mehr.
- Der Proton-Pass-JSON-Import las den Eintragstyp nur aus einem Feld, das echte Exporte nicht
  schreiben: Notizen, Kreditkarten, Identitäten und Aliasse wurden zu leeren Zugangsdaten. Jetzt
  werden Notizen, Kreditkarten und Identitäten als solche übernommen, Aliasse als nicht importierte
  Zeile genannt und Einträge unbekannten Typs mit ihrem Inhalt in verborgenen Feldern als
  Zugangsdaten übernommen. Die E-Mail-Adresse wird Benutzername oder Feld „E-Mail“, alle
  Autofill-Adressen werden Webseiten, Zusatzfelder behalten ihre Werte, und Ordner innerhalb eines
  Tresors landen im Ordner „Tresor/Ordner“.

#### Sicherheit

- Ein Schreibvorgang, der erst nach dem Sperren abschließt, legt den entschlüsselten Tresor nicht
  mehr erneut im Speicher des Main-Prozesses ab; die Änderung selbst bleibt gespeichert.
- Die neuen Änderungssignale an die Oberfläche enthalten keine Tresorinhalte und werden ohne
  angemeldete Sitzung nicht gesendet. Beim Sperren verwirft die Oberfläche geladene Tresordaten,
  laufende Anfragen und offene Hinweismeldungen sofort.
- Wird Kryptris gesperrt, während eine Änderung des Master-Passworts das aktuelle Passwort prüft,
  wird der dafür entpackte Profil-Gate-Key jetzt gelöscht; bisher blieb er in diesem Fall im
  Speicher des Main-Prozesses stehen.
- Wird Kryptris gesperrt, während eine Änderung des Master-Passworts das neue Passwort ableitet,
  wird die Änderung jetzt abgebrochen und nichts geschrieben; bisher wurde das Passwort auch nach
  der Sperre noch geändert. Während dieser Ableitung hält der Main-Prozess außerdem keine Kopie des
  Profil-Gate-Keys mehr.
- Sperren löscht Schlüssel und Anmeldung in jedem Fall zuerst und meldet die Sperre immer an die
  Oberfläche, auch wenn ein Aufräumschritt scheitert; bisher konnte ein Fehler beim Leeren der
  Zwischenablage die Schlüssel im Speicher lassen.
- Nach einem Absturz oder Hänger der Anzeige und nach einem nicht abgefangenen Fehler im
  Hauptprozess wird gesperrt, bevor die Anzeige neu geladen wird. Die Fehleransicht einer abgestürzten
  Ansicht zeigt keine Inhalte dieser Ansicht.
- Fehlerobjekte, die die Oberfläche erhält, tragen nur Code, deutsche Meldung und Rat, nie
  Dateipfade, Stack oder Dateiinhalte. Protokollzeilen nicht abgefangener Fehler enthalten nur Name,
  Code und Stack, nicht die Meldung.
- Antworten, die erst nach einer Sperre eintreffen, erzeugen keine Meldungen mit Eintrags- oder
  Anhangsnamen mehr auf dem Sperrbildschirm.
- Eine Antwort des Sicherheitsschlüssels, die sich beim Entsperren nicht prüfen lässt (etwa eine
  fehlerhaft aufgebaute Signatur), zählt jetzt wie eine abgelehnte Signatur als Fehlversuch und
  erscheint im Audit; bisher wurde sie nicht gezählt.

## [1.1.0] – 2026-08-13

### Hinzugefügt

- Mehrfachauswahl mit atomaren Batch-, Cross-Vault- und Attachment-Aktionen.
- Verschlüsselte gespeicherte Ansichten, intelligente Ansichten, zentrale Tagverwaltung,
  Strg+K-Befehlsliste und lokale Tastaturhilfe.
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

## [1.0.0] – 2026-07-16

- Erste Veröffentlichung (damals mit dem Datenordner `%APPDATA%\Vaulta`): lokales Profil mit
  mehreren verschlüsselten Tresoren, neun Eintragstypen, Anhänge, TOTP, Generator, lokale
  Sicherheitsprüfung, Wiederherstellungsschlüssel, verschlüsselte Backups, Import und Export,
  optionaler FIDO2-Sicherheitsschlüssel und TOTP-Sperre.

[Unreleased]: https://github.com/Kryptris/Kryptris/compare/v2.1.0...HEAD
[2.1.0]: https://github.com/Kryptris/Kryptris/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/Kryptris/Kryptris/compare/v1.1.0...v2.0.0
[1.1.0]: https://github.com/Kryptris/Kryptris/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Kryptris/Kryptris/releases/tag/v1.0.0
