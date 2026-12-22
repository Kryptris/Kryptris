# Kryptris

Kryptris ist ein kostenloser, deutschsprachiger Passwort-Manager für Windows 10 und 11. Er arbeitet
vollständig lokal: ohne Konto, ohne Cloud, ohne Abo und ohne Internetverbindung. Alle Tresordaten
liegen verschlüsselt auf deinem eigenen Rechner.

Kryptris ist freie Software unter der GNU General Public License Version 3 oder später
([Lizenz](#lizenz)).

## Was Kryptris kann

- mehrere getrennt verschlüsselte Tresore in einem lokalen Profil
- Zugangsdaten, sichere Notizen, Kreditkarten, Identitäten, WLAN-Zugänge, Lizenzen,
  SSH-Schlüssel, Dateien und freie Einträge mit eigenen Feldern, Ordnern, Tags und Favoriten
- verschlüsselte Anhänge, Papierkorb mit „Rückgängig“, Volltextsuche und Schnellzugriff mit Strg+K
- Passwort- und Passphrasengenerator, TOTP-Codes (Zwei-Faktor) ohne Internet
- Seite „Sicherheit“: schwache, mehrfach verwendete und alte Passwörter, Dubletten, Datenqualität,
  Integritätsprüfung; eine Datenleckliste nur, wenn du sie selbst als Datei importierst
- Master-Passwort, Wiederherstellungsschlüssel und optional ein FIDO2-Sicherheitsschlüssel oder eine
  TOTP-Sperre
- ab Version 2.1.0: Entsperren allein mit Sicherheitsschlüssel und dessen PIN
  (Direktentsperrung, siehe [Grenzen](#grenzen))
- verschlüsselte Backups mit Probelauf, automatische Backups auf Wunsch
- Import aus Bitwarden, 1Password, LastPass, KeePass/KeePassXC, Proton Pass (ZIP oder CSV),
  Dashlane, NordPass, RoboForm, Chrome, Edge, Firefox sowie aus beliebigem CSV/JSON; verschlüsselter
  Export als Tresor-Paket, Klartext-Export nur nach ausdrücklicher Bestätigung
- optional: Symbol im Infobereich, Autostart, lokale Erinnerungen
- ab Version 2.1.0: Entsperren mit Windows Hello statt Master-Passwort
  (Schnellentsperrung, siehe [Grenzen](#grenzen))
- ab Version 2.1.0: die ganze App auf Deutsch oder Englisch, wählbar schon auf dem ersten
  Bildschirm (siehe [Sprachen](#sprachen))
- in Vorbereitung, noch nicht freigeschaltet: Browser-Anbindung für Chrome und Edge, die nach
  einem Klick die Anmeldedaten für genau die geöffnete Website einfüllt (siehe [Grenzen](#grenzen))

## Herunterladen

Die aktuelle Version steht auf der Seite
[Releases](https://github.com/Kryptris/Kryptris/releases/latest). Wähle die passende Datei:

| Datei                                  | Für                                                                          |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| `Kryptris-2.1.0-x64-Setup.exe`         | die meisten PCs (Intel/AMD), mit Installation                                |
| `Kryptris-2.1.0-arm64-Setup.exe`       | Windows-Geräte mit ARM-Prozessor (zum Beispiel Snapdragon), mit Installation |
| `Kryptris-2.1.0-x64.zip`               | Intel/AMD, ohne Installation: entpacken und `Kryptris.exe` starten           |
| `Kryptris-2.1.0-arm64.zip`             | ARM, ohne Installation                                                       |
| `Kryptris-2.1.0-browser-extension.zip` | Browser-Erweiterung, noch nicht freigeschaltet: nicht installieren           |
| `SHA256SUMS.txt`                       | Prüfsummen der übrigen Dateien                                               |

Welchen Prozessor du hast, zeigt Einstellungen › System › Info › Systemtyp („x64-basierter
Prozessor“ oder „ARM-basierter Prozessor“).

Kryptris ist derzeit nicht digital signiert. Eine kostenlose Signatur über die
[SignPath Foundation](https://signpath.org) ist beantragt, siehe
[Code signing policy](#code-signing-policy).

Kryptris sucht nicht selbst nach Updates und baut keine Verbindung ins Internet auf. Neue Versionen
erscheinen nur auf der Releases-Seite. Wer benachrichtigt werden möchte, wählt auf GitHub oben
„Watch“ › „Custom“ › „Releases“.

### Download prüfen

`SHA256SUMS.txt` enthält für jede Datei eine SHA-256-Prüfsumme. So prüfst du in PowerShell im
Download-Ordner, ob deine Datei unverändert angekommen ist (Dateiname anpassen):

```powershell
$datei = 'Kryptris-2.1.0-x64-Setup.exe'
$soll = ((Get-Content .\SHA256SUMS.txt) | Where-Object { $_ -like "*  $datei" }).Split(' ')[0]
$ist = (Get-FileHash -Algorithm SHA256 -LiteralPath ".\$datei").Hash
if ($ist -eq $soll) { 'Prüfsumme stimmt.' } else { 'ACHTUNG: Prüfsumme stimmt nicht!' }
```

Ohne PowerShell geht es auch mit `certutil -hashfile Kryptris-2.1.0-x64-Setup.exe SHA256`;
vergleiche die ausgegebene Zeichenfolge mit der Zeile in `SHA256SUMS.txt` (Groß- und
Kleinschreibung spielen keine Rolle). Stimmt sie nicht überein, starte die Datei nicht und lade sie
erneut herunter.

Die Prüfsumme zeigt, dass die Datei vollständig und unverändert so angekommen ist, wie sie auf der
Releases-Seite liegt. Sie stammt von derselben Seite und ersetzt deshalb keine Signatur.

### Warnung „Der Computer wurde durch Windows geschützt“

Kryptris ist derzeit **nicht digital signiert**. Eine kostenlose Signatur über das
Open-Source-Programm der SignPath Foundation ist beantragt (siehe
[Code signing policy](#code-signing-policy)). Bis dahin zeigt Windows SmartScreen beim ersten
Start des Installers (und beim ersten Start von `Kryptris.exe` aus dem ZIP) die Meldung „Der
Computer wurde durch Windows geschützt“ mit „Herausgeber: Unbekannter Herausgeber“.

Das heißt nur, dass Windows die Datei noch nicht kennt und ihren Herausgeber nicht bestätigen kann;
es ist kein Befund über Schadsoftware. Wenn du die Prüfsumme wie oben geprüft hast, wähle „Weitere
Informationen“ und dann „Trotzdem ausführen“.

Ist unter Windows 11 die **intelligente App-Steuerung** (Smart App Control) eingeschaltet, blockiert
Windows unsignierte Programme ohne diese Ausweichmöglichkeit. Kryptris lässt sich dann erst mit
einer signierten Version starten. Wir empfehlen nicht, einen Schutzmechanismus von Windows für
Kryptris abzuschalten.

## Code signing policy

Kryptris hat bei der [SignPath Foundation](https://signpath.org) eine kostenlose Code-Signierung
für Open-Source-Projekte beantragt. Bis zur Zusage sind alle Releases **unsigniert**; prüfe sie mit
`SHA256SUMS.txt` wie unter [Download prüfen](#download-prüfen) beschrieben.

Signiert werden sollen nur Dateien, die der Workflow
[`windows-release.yml`](.github/workflows/windows-release.yml) auf von GitHub gehosteten Runnern
aus diesem Repository baut, jeweils für x64 und arm64:

- `Kryptris.exe`
- das native Modul `resources\native\kryptris_native.node`
- der Deinstallierer `Uninstall Kryptris.exe`
- die Installer `Kryptris-<Version>-<Architektur>-Setup.exe`
- das Relay `kryptris-browser-host.exe` der Browser-Anbindung, sobald es ausgeliefert wird

Programmbibliotheken von Electron und Chromium (zum Beispiel `ffmpeg.dll`) stammen nicht aus diesem
Projekt und werden nicht signiert. Ebenfalls nicht über SignPath signiert werden die
Browser-Erweiterung (`Kryptris-<Version>-browser-extension.zip`; sie soll über Chrome Web Store und
Edge-Add-ons erscheinen, die sie selbst signieren) und experimentelle Testbuilds. Jede Signatur wird
von Hand freigegeben. Die Versionen 1.0.0 und 1.1.0 erschienen ohne Open-Source-Lizenz, vor dem
Wechsel zur GPL, und werden nicht signiert.

Rollen im Team:

- Authors (Committers): [@TDSTOS](https://github.com/TDSTOS)
- Reviewers: [@TDSTOS](https://github.com/TDSTOS)
- Approvers: [@TDSTOS](https://github.com/TDSTOS)

Datenschutz: This program will not transfer any information to other networked systems unless
specifically requested by the user or the person installing or operating it. Kryptris baut keine
Verbindung ins Internet auf; Einzelheiten stehen unter [Datenschutz](#datenschutz).

## Systemvoraussetzungen

- Windows 10 oder Windows 11, 64 Bit (x64); Windows 11 auf ARM64 mit den `arm64`-Dateien
- rund 350 MB freier Speicherplatz für das Programm, dazu Platz für Tresore, Anhänge und Backups
- mindestens 4 GB Arbeitsspeicher empfohlen: Das Entsperren nutzt Argon2id mit mindestens 256 MiB
- eine Bildschirmfläche von mindestens 1080 × 680 Pixel (nach Skalierung)
- keine Internetverbindung, kein Konto, keine Administratorrechte (bei Installation „nur für mich“)

Unter Windows 10 erhält Windows selbst nur noch eingeschränkt Sicherheitsupdates. Ein
Passwort-Manager ist nur so sicher wie das System, auf dem er läuft.

## Installieren und erster Start

1. Starte `Kryptris-2.1.0-x64-Setup.exe` (oder die `arm64`-Datei) und wähle, ob Kryptris nur für
   dich oder für alle Benutzer installiert wird. Für „nur für mich“ brauchst du keine
   Administratorrechte.
2. Beim ersten Start richtest du dein Profil ein: Name des ersten Tresors und ein Master-Passwort
   mit mindestens 12 Zeichen. Wähle ein langes, einzigartiges Passwort, das du nirgends sonst
   verwendest.
3. Kryptris zeigt dann einen **Wiederherstellungsschlüssel** und lässt dich einige seiner Gruppen
   bestätigen. Drucke ihn aus oder schreibe ihn vollständig ab und bewahre ihn getrennt vom Rechner
   auf. Ohne Master-Passwort und ohne diesen Schlüssel kommt niemand mehr an deine Daten, auch wir
   nicht. Ausnahmen: Ist die Direktentsperrung eingeschaltet, öffnen Sicherheitsschlüssel und PIN
   das Profil auch ohne beide; ist Windows Hello eingerichtet, auf diesem PC eine
   Windows-Hello-Geste (siehe [Grenzen](#grenzen)). Es gibt keine Hintertür.
4. Richte Backups ein (siehe [Backups](#backups)).

Die ZIP-Version entpackst du in einen eigenen Ordner, etwa `Dokumente\Kryptris`, und startest dort
`Kryptris.exe`. Sie ist keine „portable“ Version: Auch sie speichert deine Daten in
`%APPDATA%\Kryptris`, nicht neben der EXE.

### Update von einer älteren Version

Schließe Kryptris vollständig (auch im Infobereich neben der Uhr) und erstelle vorher ein Backup
(Werkzeuge › Sichern & Exportieren › Backup › „Backup jetzt erstellen“). Installiere dann die neue
Version einfach über die alte; wähle dabei dieselbe Installationsart („nur für mich“ oder „für alle
Benutzer“) wie bisher. Bei der ZIP-Version ersetzt du den entpackten Ordner. Deine Daten bleiben
erhalten.

**Ab Version 2.0 liegt der Datenordner in `%APPDATA%\Kryptris`** statt in `%APPDATA%\Vaulta`
(„Vaulta“ war der frühere Arbeitstitel). Kryptris 2.0 benennt den alten Ordner beim ersten Start
einmalig um; dabei wird nichts kopiert und nichts gelöscht.

- Hält ein anderes Programm (etwa ein Virenscanner oder OneDrive) gerade eine Datei darin fest,
  arbeitet Kryptris in dieser Sitzung mit dem alten Ordner weiter und versucht die Umbenennung beim
  nächsten Start erneut.
- Läuft noch eine ältere Version, benennt Kryptris nichts um, und das Fenster der älteren Version
  erscheint. Beende sie vollständig und starte Kryptris erneut.
- Gibt es `%APPDATA%\Kryptris` schon, aber ohne Tresor (etwa als leeren Ordner), bleibt Kryptris
  beim alten Ordner `%APPDATA%\Vaulta` und benennt nichts um. Erst wenn du den Ordner ohne Tresor
  entfernst oder umbenennst, zieht Kryptris beim nächsten Start um.
- Gibt es beide Ordner mit Tresordaten, verwendet Kryptris `%APPDATA%\Kryptris` und weist einmal
  mit „Älterer Datenordner gefunden“ auf den alten Ordner hin. Kryptris verändert ihn nicht; ob du
  ihn sicherst oder löschst, entscheidest du selbst.
- Hattest du als Ordner für automatische Backups einen Ordner innerhalb von `%APPDATA%\Vaulta`
  gewählt, zeigt diese Einstellung nach dem Entsperren auf denselben Ordner in
  `%APPDATA%\Kryptris`.

„Über Kryptris“ nennt `%APPDATA%\Kryptris`, den Normalfall. In den Fällen oben, in denen Kryptris
beim alten Ordner bleibt, liegen deine Daten noch in `%APPDATA%\Vaulta`. Gibt es beide Ordner,
prüfe vor dem Sichern oder Löschen, welcher deinen aktuellen Tresor (`data\profile.json`) und
welcher deine Backups enthält.

Starte nach dem Update keine Version 1.x mehr: Sie kennt den neuen Ordner nicht, legt einen leeren
Ordner `Vaulta` an und bietet eine Ersteinrichtung an. Deine Daten sind dann nicht weg, sondern
liegen weiter in `%APPDATA%\Kryptris`; beende die alte Version und richte dort nichts ein. Musst du
wirklich zu 1.x zurück: Kryptris beenden, einen neu entstandenen Ordner `%APPDATA%\Vaulta` umbenennen
(etwa in `Vaulta-leer`) und dann `%APPDATA%\Kryptris` in `Vaulta` umbenennen. Zeigt der Ordner für
automatische Backups danach in `%APPDATA%\Kryptris`, wähle in den Einstellungen von 1.x einen
anderen; sonst legt das nächste Backup `%APPDATA%\Kryptris` neu an, und ein späteres Update auf 2.0
zieht nicht mehr um.

## Wo deine Daten liegen

Alles liegt in deinem Windows-Benutzerprofil unter `%APPDATA%\Kryptris` (meist
`C:\Users\<Name>\AppData\Roaming\Kryptris`). Du kannst den Pfad in die Adresszeile des Explorers
eingeben.

```text
%APPDATA%\Kryptris\
  data\                      deine Tresordaten (verschlüsselt)
    profile.json             technische Parameter und verschlüsselte Profildaten
    vaults\                  ein verschlüsselter Container je Tresor (*.vaulta)
    attachments\             verschlüsselte Anhänge (sobald es welche gibt)
    audit.vaulta             verschlüsseltes Aktivitätsprotokoll
    security\                selbst importierte Datenleckliste (nur nach einem Import)
  logs\kryptris-fehler.jsonl lokales Fehlerprotokoll ohne Inhalte (wird nie gesendet)
  data-folder-note.json      Merker zum Ordnerumzug, ohne Inhalte (nur nach Umzug oder Umzugsversuch)
  preferences.json           gewählte Sprache, unverschlüsselt (ab Version 2.1.0)
  ...                        Arbeitsdateien der Programmoberfläche (Chromium)
```

Tresornamen, Titel, Benutzernamen, Passwörter, Notizen, Tags, Dateinamen und das
Aktivitätsprotokoll sind verschlüsselt. Unverschlüsselt sind nur technische Angaben wie
Dateiformat, Schlüsselableitungsparameter und Zeitpunkte der Dateien.

## Backups

Ein Backup ist eine verschlüsselte Kopie aller Tresore, Anhänge und des Profils. Es lässt sich nur
mit deinem Master-Passwort oder dem Wiederherstellungsschlüssel öffnen.

- Ein Backup von Hand erstellst du unter Werkzeuge › Sichern & Exportieren › Backup mit „Backup
  jetzt erstellen“; Kryptris fragt dabei, wo die Datei gespeichert werden soll. Dort prüfst du ein
  Backup auch mit „Probelauf starten“.
- Automatische Backups schaltest du unter Einstellungen › Backups ein. Sie laufen nur, wenn dort mit
  „Ordner wählen“ ein Ordner festgelegt ist.
- Speichere Backups auf einem anderen Datenträger, etwa einem USB-Stick oder einer externen
  Festplatte. Ein Backup auf derselben Festplatte schützt nicht vor einem Festplattendefekt,
  Diebstahl oder einem versehentlich gelöschten Datenordner.
- Ein Backup hilft nicht, wenn du Master-Passwort und Wiederherstellungsschlüssel verloren hast.

## Deinstallieren

Einstellungen › Apps › Installierte Apps › Kryptris › Deinstallieren. Die ZIP-Version löschst du
einfach als Ordner.

Die Deinstallation **löscht deine Daten nicht**: `%APPDATA%\Kryptris` bleibt erhalten, damit eine
spätere Installation sie wieder öffnet. Willst du Kryptris samt allen Daten entfernen, lösche
diesen Ordner danach von Hand, und gegebenenfalls einen alten Ordner `%APPDATA%\Vaulta`. Prüfe
vorher, ob darin Daten liegen, die du behalten willst.

Achtung: Der Deinstallierer kennt den Schalter `--delete-app-data`. Wer `Uninstall Kryptris.exe`
damit aufruft, etwa aus einem Skript oder einer Anleitung, löscht `%APPDATA%\Kryptris` mit allen
Tresoren ohne Rückfrage. Kryptris selbst ruft ihn nie auf.

## Datenschutz

- Kryptris baut keine Verbindung ins Internet auf: keine Telemetrie, keine Absturzberichte, keine
  Werbung, keine Update-Prüfung, keine nachgeladenen Schriften oder Bilder, keine Online-Abfrage
  von Datenlecks.
- Die Oberfläche wird von einem kleinen Server ausgeliefert, der nur an `127.0.0.1` gebunden und
  damit nur von deinem eigenen Rechner aus erreichbar ist. Er ist nötig, damit die eingebaute
  Chromium-Oberfläche Sicherheitsschlüssel (FIDO2) zulässt
  ([ADR 0005](docs/architecture/adr-0005-local-webauthn-origin.md)).
- Das Fehlerprotokoll enthält Zeitpunkt, Version und eine technische Fehlerkennung, aber keine
  Titel, Feldwerte, Dateinamen, Pfade oder Meldungstexte. Es wird nie gesendet. Du kannst es unter
  Einstellungen › Erweitert › Fehlerprotokoll öffnen und einer Fehlermeldung selbst beilegen.
- Links in Einträgen werden nicht geöffnet, sondern nur zum Kopieren angezeigt.
- Windows Hello: Kryptris selbst baut auch dafür keine Verbindung auf. Beim Einrichten lässt
  Kryptris Windows nachweisen, dass der Schlüssel im Sicherheitschip (TPM) liegt. Bei einer Messung
  auf einem PC, auf dem das Zertifikat des TPM dafür schon vorlag, baute weder Kryptris noch Windows
  eine Verbindung auf, und das Einrichten klappte auch ohne Netz. Fehlt das Zertifikat noch, kann
  Windows selbst (nicht Kryptris) es einmalig bei Microsoft abholen; bis dahin kann Kryptris das
  Einrichten ablehnen, und du versuchst es später erneut. Die zugehörige Gerätedatei liegt nur in
  `%LOCALAPPDATA%` und nie in einem Backup.
- Browser-Anbindung (in Vorbereitung, noch nicht freigeschaltet): Die Kryptris-Erweiterung stellt
  selbst keine Netzwerkanfragen. Nur der Browser fragt wie bei jeder Erweiterung im Chrome Web
  Store beziehungsweise bei Edge-Add-ons nach Updates; diese Anfrage enthält keine Tresordaten.
  Erweiterung und Kryptris sprechen über eine Named Pipe, die nur lokale Verbindungen desselben
  Windows-Benutzers annimmt und nur geöffnet ist, solange die Anbindung eingeschaltet und Kryptris
  entsperrt ist. Die Liste der letzten Übergaben mit Website steht nur im Arbeitsspeicher; das
  Aktivitätsprotokoll und der Windows-Hinweis nennen keine Website. Was die Erweiterung verarbeitet
  und speichert, steht in ihrer [Datenschutzerklärung](docs/browser-extension-privacy.md).

## Sprachen

Ab Version 2.1.0 gibt es Kryptris auf Deutsch und Englisch: Oberfläche, Fehlermeldungen,
Dateidialoge, Benachrichtigungen, Infobereich und Installer
([ADR 0013](docs/architecture/adr-0013-ui-languages.md)). Version 2.0.0 ist nur deutsch.

So funktioniert die Auswahl:

- Beim ersten Start wählt Kryptris die Anzeigesprache von Windows vor: Deutsch, wenn die erste
  bevorzugte Sprache von Windows Deutsch ist (auch Deutsch für Österreich oder die Schweiz), sonst
  Englisch. Liegen dabei schon Tresordaten im Datenordner, etwa nach einem Update von 2.0.0, bleibt
  Kryptris deutsch. Ein späterer Wechsel der Windows-Sprache ändert die Sprache von Kryptris nicht.
- Umschalten kannst du oben auf jeder Anmeldeseite (etwa Einrichtung und Entsperren) und unter
  Einstellungen › Erweitert › Sprache. Der Wechsel wirkt sofort, ohne Neustart und ohne
  Master-Passwort, auch wenn Kryptris gesperrt ist.
- Die gewählte Sprache steht in `preferences.json` im Datenordner, neben `data\` und nicht darin.
  Die Datei ist unverschlüsselt, enthält nur die Sprache und gehört nicht zu Backups.

Bekannte Grenzen:

- Die Datumsauswahl und andere eingebaute Steuerelemente der Programmoberfläche (Chromium) wechseln
  erst beim nächsten Start von Kryptris. Die Knöpfe der Windows-Dateidialoge und die Abfragen von
  Windows Hello und Sicherheitsschlüsseln zeigt Windows in seiner eigenen Sprache.
- Der Installer ab Version 2.1.0 folgt der Anzeigesprache von Windows: deutsch, wenn Windows
  deutsch anzeigt (laut NSIS auch bei Deutsch für Österreich oder die Schweiz), sonst englisch;
  einen Sprachdialog gibt es nicht. Die Dateieigenschaften der `Setup.exe` (die Beschreibung in den
  Eigenschaften der Datei) bleiben deutsch.
- Gespeicherte Daten werden nie übersetzt: Namen, die Kryptris beim Anlegen vorgeschlagen hat
  (etwa der erste Tresor „Privat“ oder „Private“), bleiben in der Sprache, in der sie angelegt
  wurden. Das Aktivitätsprotokoll zeigt seine Einträge in der aktuellen Sprache an.
- Meldungen, die vor dem Umschalten erschienen sind, bleiben in ihrer Sprache.
- Passphrasen aus dem Generator bestehen auch in der englischen Oberfläche aus deutschen Wörtern;
  die Passwortstärke bewertet mit denselben Wörterbüchern wie bisher.
- Dokumentation, README und Changelog gibt es nur auf Deutsch.
- Kryptris 2.0.0 kennt die Sprachauswahl nicht: Wer zu 2.0.0 zurückkehrt, sieht Kryptris deutsch.
  `preferences.json` bleibt dabei liegen und gilt nach dem nächsten Update wieder.

## Grenzen

Kryptris schützt deine Daten auf einem ausgeschalteten oder gesperrten Rechner und erkennt
veränderte Dateien. Es kann ein bereits kompromittiertes Windows, Schadsoftware mit deinen Rechten
oder Administratorrechten, Keylogger oder eine manipulierte Zwischenablage nicht zuverlässig
abwehren. Sperre Kryptris, wenn du deinen Platz verlässt. In den veröffentlichten Versionen ist die
Browser-Anbindung aus; Kryptris füllt Passwörter dort nicht automatisch aus.

Die Browser-Anbindung für Chrome und Edge ist in Vorbereitung und noch nicht freigeschaltet
([ADR 0012](docs/architecture/adr-0012-browser-bridge.md)). Freigeschaltet wird sie erst, wenn die
Store-IDs der Erweiterung feststehen und der Projektinhaber sie auf echter Hardware abgenommen hat
([Abnahme](docs/acceptance.md#browser-anbindung--chrome-und-edge)). Geplant ist: Du schaltest sie
unter Einstellungen › Sicherheit › „Browser-Anbindung (Chrome und Edge)“ mit dem Master-Passwort
ein, ausschalten geht ohne und trennt alle Browser. Sie gibt es nur in der installierten Version,
nicht in der ZIP-Version. Einen Browser verbindest du einmal mit einem sechsstelligen Code, den
Kryptris im Dialog „Browser-Erweiterung verbinden?“ zeigt; „Verbinden“ lässt sich erst nach einem
kurzen Moment drücken. Danach füllt die Erweiterung nach einem Klick auf ihr Symbol oder mit
Strg+Umschalt+L Anmeldedaten nur für genau dieselbe `https`-Adresse ein und nur, solange Kryptris
entsperrt ist. Jede Übergabe meldet Kryptris als Windows-Hinweis und unter „Verbundene Browser“;
mehr als 3 Übergaben pro Minute oder 30 pro Stunde pausieren die Verbindung, bis du sie wieder
aktivierst. Gegen Schadsoftware, die mit deinen Rechten läuft, schützt die Anbindung nicht: Sie
kann eine bestehende Verbindung aus dem Browserprofil nutzen.

Die Direktentsperrung mit Sicherheitsschlüssel ist ab Version 2.1.0 enthalten
([ADR 0011](docs/architecture/adr-0011-quick-unlock.md)). Du schaltest sie je Schlüssel unter
Einstellungen › Sicherheit › Zugang & Faktoren ein, mit dem Master-Passwort; sie braucht einen
FIDO2-Schlüssel mit PRF-Erweiterung und eigener PIN. Ausschalten geht ohne Passwort. Ist sie
eingerichtet, öffnen Schlüssel und Schlüssel-PIN das Profil ohne Master-Passwort und ohne
Authenticator-Code, auf jedem PC, auf dem das Profil oder ein Backup davon liegt. Wer so einmal
entsperrt, kann alle Daten des Profils lesen, auch Backups; ein späterer Passwortwechsel macht das
nicht rückgängig. Das Master-Passwort allein öffnet ein Profil mit PRF-Schlüssel nicht. Geht der
Schlüssel verloren, entsperre deshalb mit einem zweiten registrierten Schlüssel und entferne den
verlorenen unter Zugang & Faktoren; registriere dafür am besten mindestens zwei Schlüssel. Ohne
zweiten Schlüssel bleibt nur der Wiederherstellungsschlüssel, der alle Faktoren und die
Direktentsperrung entfernt. Ausschalten, Entfernen des Schlüssels und Wiederherstellung wirken nur
auf das aktuelle Profil: Kopien des Datenordners aus der Zeit davor öffnen sich weiter mit diesem
Schlüssel und seiner PIN, also auch mit einem verlorenen. Lösche solche Kopien, wenn du sie
entbehren kannst. Ein Backup allein öffnet sich nur mit Master-Passwort oder
Wiederherstellungsschlüssel. Kryptris 2.0.0 öffnet ein Profil mit eingeschalteter Direktentsperrung
nur mit dem Wiederherstellungsschlüssel; wer zu 2.0.0 zurück will, schaltet sie vorher aus
([Datenmigrationen](docs/data-migrations.md)).

Die Schnellentsperrung mit Windows Hello ist ab Version 2.1.0 enthalten. Du schaltest sie
unter Einstellungen › Sicherheit › Zugang & Faktoren ein, mit dem Master-Passwort; ausschalten geht
ohne. Ist sie eingerichtet, ersetzt eine Windows-Hello-Geste auf diesem PC und in diesem
Windows-Konto das Master-Passwort, höchstens sieben Tage nach dem letzten Entsperren mit dem
Master-Passwort. Windows Hello erlaubt immer auch die Windows-PIN: Wer sie kennt und an deinem PC in
deinem Windows-Konto angemeldet ist, kann Kryptris entsperren, sofern weder Authenticator-Code noch
Sicherheitsschlüssel eingerichtet sind; eingerichtet bleiben beide auch mit Windows Hello
erforderlich. Wer so einmal entsperrt, kann alle Daten des Profils lesen, auch Backups. Backups,
andere PCs und die Wiederherstellung brauchen weiter dein Master-Passwort oder deinen
Wiederherstellungsschlüssel. Kryptris richtet Windows Hello nur ein, wenn Windows den Schlüssel
nachweisbar im Sicherheitschip (TPM) ablegt; ohne TPM lehnt Kryptris das Einrichten ab. Fehlt
Windows noch das Zertifikat des TPM dafür (siehe [Datenschutz](#datenschutz)), lehnt Kryptris das
Einrichten vorerst ab und meldet, dass Windows den Nachweis gerade nicht erbringen konnte („Windows
konnte gerade nicht nachweisen, … Versuche es später erneut.“); ein späterer Versuch kann dann
gelingen. Über Remotedesktop steht Windows Hello nicht zur Verfügung. Die Gerätedatei gehört nie zu
einem Backup: Nach dem Wiederherstellen eines Backups, auch auf einem anderen PC, richtest du
Windows Hello neu ein. Kryptris 2.0.0 öffnet ein Profil mit eingerichtetem Windows Hello nur mit dem
Wiederherstellungsschlüssel; wer zu 2.0.0 zurück will, schaltet Windows Hello vorher aus
([Datenmigrationen](docs/data-migrations.md)). Pakete ab Version 2.1.0 enthalten dafür das native
Modul `resources\native\kryptris_native.node`, unsigniert wie `Kryptris.exe`, das Kryptris unter
Windows für die Schnellentsperrung lädt.

## Hilfe, Fehler und Sicherheitslücken

- Fragen und Fehler: [Issues](https://github.com/Kryptris/Kryptris/issues). Hänge niemals
  Tresordateien, Backups, Passwörter oder Bildschirmfotos mit echten Daten an. Das Fehlerprotokoll
  darfst du beilegen; es enthält keine Inhalte.
- Sicherheitslücken bitte **nicht** als Issue, sondern vertraulich melden, wie in
  [SECURITY.md](SECURITY.md) beschrieben.
- Was sich geändert hat, steht im [Changelog](CHANGELOG.md).

## Lizenz

Copyright © 2026 Kryptris contributors

Kryptris ist freie Software. Du darfst es nutzen, weitergeben und verändern, und zwar unter den
Bedingungen der GNU General Public License, wie von der Free Software Foundation veröffentlicht,
entweder Version 3 der Lizenz oder (nach deiner Wahl) jeder späteren Version (SPDX-Kennung
`GPL-3.0-or-later`, der Standardhinweis der Free Software Foundation). Wer Kryptris in veränderter
oder unveränderter Form weitergibt, muss den Quellcode unter derselben Lizenz zugänglich machen.
Kryptris wird **ohne jede Gewährleistung** bereitgestellt. Rechtlich verbindlich ist allein der
englische Lizenztext in [LICENSE](LICENSE); diese Zusammenfassung ist keine Übersetzung.

```text
This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU
General Public License for more details.

You should have received a copy of the GNU General Public License along with this program. If
not, see <https://www.gnu.org/licenses/>.
```

Kryptris enthält Bibliotheken anderer Open-Source-Projekte (unter anderem Electron/Chromium,
React, zod, hash-wasm und zxcvbn-ts mit ihren Wortlisten). Deren Lizenzen und Urheberangaben stehen
in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt). Dieselbe Datei liegt zusammen mit
`LICENSE.txt` im Programmordner neben `Kryptris.exe` und ist in der App unter Werkzeuge › Über
Kryptris lesbar, auch schon vor dem Entsperren über „Über Kryptris“ unten auf dem Startbildschirm.
Electrons eigene Lizenzen liegen im Programmordner als `LICENSE.electron.txt` und
`LICENSES.chromium.html`. Den Quellcode jeder Version findest du auf der Releases-Seite beim
jeweiligen Tag.

---

## Für Entwicklerinnen und Entwickler

### Aufbau

Electron 45 mit gehärtetem Renderer (Sandbox, `contextIsolation`, keine Node-Integration, CSP),
React 19 und TypeScript. Kryptografie (Argon2id in einem Worker-Thread, HKDF, AES-256-GCM),
Dateizugriffe und Zwischenablage liegen ausschließlich im Main-Prozess; der Renderer spricht nur
über eine feste, mit zod validierte IPC-Allowlist (`window.vaulta`) mit ihm. Interne Bezeichner,
Dateiendungen und Kanalnamen heißen aus historischen Gründen weiterhin `vaulta`.

| Pfad           | Inhalt                                               |
| -------------- | ---------------------------------------------------- |
| `src/main`     | Main-Prozess: Dienste, Speicher, Kryptografie, IPC   |
| `src/preload`  | Brücke `window.vaulta`                               |
| `src/renderer` | React-Oberfläche                                     |
| `src/shared`   | gemeinsame Modelle, IPC-Kanäle, Schemas              |
| `tests`        | Unit-, Property-, Integrations-, UI- und E2E-Tests   |
| `scripts`      | Build-, Lizenz-, Fuse- und Artefaktprüfungen         |
| `docs`         | Konzept, Architekturentscheidungen (ADRs), Nachweise |

### Entwickeln

Voraussetzungen: Windows 10/11, Node.js 24 und Corepack (die pnpm-Version steht in `package.json`).
Für die Vitest-Suite, `licenses:prod` und `make` zusätzlich rustup mit der Toolchain aus
`native/rust-toolchain.toml` (`rustup toolchain install` im Ordner `native`) und, zum Bauen des
nativen Moduls, die MSVC-Build-Tools ([Release-Ablauf](docs/release.md#native-komponenten-rust)).

```powershell
$env:COREPACK_HOME = Join-Path (Get-Location) '.corepack'
corepack pnpm install --frozen-lockfile --store-dir .pnpm-store
corepack pnpm dev
```

Die Paketauflösung ist in `pnpm-lock.yaml` festgeschrieben. pnpm führt nur ausdrücklich
freigegebene Installationsskripte aus.

### Prüfen und bauen

```powershell
corepack pnpm verify                 # Prettier, ESLint, Typecheck, alle Vitest-Suiten
corepack pnpm test:e2e               # baut und testet den Workspace mit Playwright
corepack pnpm test:e2e-flags         # Specs mit eingeschalteten Stufe-7-Schaltern in der Testvariante
corepack pnpm audit:prod             # Sicherheitsmeldungen zu allen ausgelieferten Paketen und Electron
corepack pnpm licenses:prod          # Lizenz-Allowlist und aktuelle THIRD_PARTY_NOTICES.txt
node scripts/build-native.mjs --arch=x64   # und --arch=arm64: native Module für make
corepack pnpm make                   # NSIS-Installer und ZIPs für x64 und ARM64 unter release\
corepack pnpm security:check-fuses
corepack pnpm security:check-asar
corepack pnpm security:check-notices
corepack pnpm security:scan-artifacts
corepack pnpm benchmark:performance -- --output docs\performance-benchmark-YYYY-MM-DD.json
```

`THIRD_PARTY_NOTICES.txt` wird aus den ausgelieferten Paketen erzeugt. Ändert sich eine Abhängigkeit,
erzeuge die Datei neu mit `node scripts/generate-third-party-notices.mjs --include-native` und
committe sie;
`pnpm licenses:prod` schlägt sonst fehl. Dasselbe gilt für `native/rust-std-licenses.json` nach
einem Wechsel der Rust-Version in `native/rust-toolchain.toml`: neu erzeugen mit
`node scripts/rust-std-notices.mjs` ([ADR 0010](docs/architecture/adr-0010-native-rust-components.md)).
Ändert sich ein Text mit dem Kommentar `// Sicherheitsaussage` in `src/shared/i18n`, erzeuge die
Liste für die Durchsicht neu mit `node scripts/security-statements.mjs`
([Sicherheitsaussagen](docs/i18n-sicherheitsaussagen.md)); sonst schlägt `pnpm verify` fehl.

`pnpm test:e2e` testet immer den unmittelbar zuvor gebauten Workspace. Der Windows-Release-Workflow
startet den Paket-Test direkt über Playwright mit `VAULTA_E2E_MODE=packaged` und
`VAULTA_E2E_EXECUTABLE`. Mit `KRYPTRIS_E2E_DATA_DIR` liegen Daten, Fehlerprotokoll und
Chromium-Dateien eines Tests in einem eigenen Ordner; der Umzug aus `Vaulta` läuft dann nicht
([ADR 0009](docs/architecture/adr-0009-data-folder.md)). Der Leistungsbenchmark nutzt nur
erfundene Daten und misst nur Main-Prozess-Pfade
([Leistungsnachweis](docs/performance-benchmark.md)).

Wie eine Version veröffentlicht wird, steht in [docs/release.md](docs/release.md).

### Beitragen

Issues und Pull Requests sind willkommen. Beiträge werden unter derselben Lizenz
(`GPL-3.0-or-later`) aufgenommen. Bitte keine neuen Netzwerkzugriffe, keine Telemetrie und keine
Abhängigkeiten mit einer Lizenz, die nicht mit der GPL-3.0 vereinbar ist.

### Weitere Dokumente

- [Konzept (Ausgangsstand, damals „Vaulta“)](docs/concept.md)
- [Bedrohungsmodell](docs/architecture/adr-0001-threat-model.md),
  [Schlüsselhierarchie](docs/architecture/adr-0002-key-hierarchy.md),
  [Containerformat](docs/architecture/adr-0003-container-format.md),
  [Electron-Grenze](docs/architecture/adr-0004-electron-boundary.md),
  [Lokale WebAuthn-Origin](docs/architecture/adr-0005-local-webauthn-origin.md),
  [Mehrdatei-Transaktionen](docs/architecture/adr-0006-multi-file-transactions.md),
  [Portables Tresor-Paket](docs/architecture/adr-0007-portable-vault-package.md),
  [Lokales Fehlerprotokoll](docs/architecture/adr-0008-local-error-log.md),
  [Datenordner](docs/architecture/adr-0009-data-folder.md),
  [Native Rust-Komponenten](docs/architecture/adr-0010-native-rust-components.md)
- [Datenmigrationen und Format-Baseline](docs/data-migrations.md)
- [Security-Testmatrix](docs/security-test-matrix.md),
  [Manueller Sicherheitsreview](docs/security-review.md),
  [Artefakt- und Canary-Scan](docs/artifact-scanning.md)
- [Produktabnahme](docs/acceptance.md), [Leistungsnachweis](docs/performance-benchmark.md)
- [Erweiterungsplan](docs/extensions.md), [Passkey-Untersuchung](docs/passkey-research.md)
- [Release-Ablauf](docs/release.md)
