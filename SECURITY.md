# Sicherheitsrichtlinie

Kryptris verwaltet Passwörter. Wir nehmen Hinweise auf Sicherheitslücken deshalb ernst und danken
allen, die sie vertraulich melden.

## Unterstützte Versionen

Sicherheitskorrekturen erscheinen nur für die jeweils neueste veröffentlichte Version.

| Version                  | Sicherheitskorrekturen |
| ------------------------ | ---------------------- |
| 2.1.x                    | ja                     |
| 2.0.x                    | nein                   |
| 1.x (Datenordner Vaulta) | nein                   |

Kryptris aktualisiert sich nicht selbst. Neue Versionen und Sicherheitshinweise erscheinen auf der
Seite [Releases](https://github.com/Kryptris/Kryptris/releases) und unter
[Security Advisories](https://github.com/Kryptris/Kryptris/security/advisories).

## Eine Sicherheitslücke melden

Bitte melde Sicherheitslücken **nicht** als öffentliches Issue, in Diskussionen oder Pull Requests.

Nutze stattdessen die vertrauliche Meldung von GitHub:

1. Öffne <https://github.com/Kryptris/Kryptris/security/advisories/new>
   (oder im Repository: „Security“ › „Report a vulnerability“).
2. Beschreibe die Lücke. Deutsch oder Englisch sind gleichermaßen willkommen.

Hilfreich sind:

- betroffene Version (Werkzeuge › Über Kryptris oder „Über Kryptris“ auf dem Startbildschirm) und
  Windows-Version, x64 oder ARM64, Installer oder ZIP;
- die Schritte, mit denen sich die Lücke nachvollziehen lässt, und was ein Angreifer dafür braucht
  (zum Beispiel Zugriff auf die Dateien, ein entsperrter Tresor, lokale Benutzerrechte);
- die vermutete Auswirkung.

Schicke **keine echten Passwörter, Tresordateien, Backups oder Wiederherstellungsschlüssel**. Lege
für einen Nachweis ein neues Profil mit erfundenen Daten an. Das lokale Fehlerprotokoll
(`%APPDATA%\Kryptris\logs\kryptris-fehler.jsonl`) enthält keine Inhalte und darf beigelegt werden.

## Was danach passiert

Kryptris ist ein ehrenamtlich gepflegtes Projekt ohne festen Bereitschaftsdienst. Wir bestätigen
den Eingang einer Meldung in der Regel innerhalb von 14 Tagen, prüfen sie, halten dich im Advisory
auf dem Laufenden und stimmen den Zeitpunkt einer Veröffentlichung mit dir ab. Ist eine Lücke
bestätigt, erscheinen eine korrigierte Version und ein GitHub Security Advisory, auf Wunsch mit
Nennung deines Namens und mit einer CVE-Kennung.

## Was als Sicherheitslücke gilt

Zum Beispiel:

- Zugriff auf Tresorinhalte ohne Master-Passwort, Wiederherstellungsschlüssel oder erforderlichen
  Zusatzfaktor;
- Klartext von Tresorinhalten auf der Festplatte, in Protokollen, Backups oder temporären Dateien;
- unbemerkt veränderte oder untergeschobene Tresor-, Backup- oder Paketdateien, die Kryptris
  akzeptiert;
- Ausbruch aus dem Renderer (Sandbox, IPC-Allowlist, CSP) oder Ausführung fremden Codes über
  Importdateien, Anhänge oder Notizen;
- jede Netzwerkverbindung, die Kryptris von sich aus aufbaut;
- Schwächen in Build, Workflow oder Release, durch die veröffentlichte Dateien nicht aus diesem
  Quellcode stammen könnten.

Nicht als Lücke gilt, was das [Bedrohungsmodell](docs/architecture/adr-0001-threat-model.md)
ausdrücklich ausschließt, etwa Schadsoftware mit Benutzer- oder Administratorrechten, Keylogger,
ein bereits kompromittiertes Windows oder Zugriff auf einen entsperrten Rechner. Dass Kryptris
noch nicht digital signiert ist und Windows SmartScreen deshalb warnt, ist bekannt (siehe
[README](README.md#warnung-der-computer-wurde-durch-windows-geschützt)).

Die Schnellentsperrung mit Windows Hello ist ab Version 2.1.0 enthalten. Pakete ab dieser
Version enthalten das native Modul `resources\native\kryptris_native.node`, unsigniert wie
`Kryptris.exe`; nur der Main-Prozess lädt es, und nur unter Windows. Bekannt und in
[ADR 0011](docs/architecture/adr-0011-quick-unlock.md) beschrieben ist: Windows Hello
erlaubt immer auch die Windows-PIN, und die Pause nach fünf Fehlversuchen ist eine Regel der
Oberfläche: Wer die Gerätedatei schreiben kann, setzt den Zähler zurück. Die Grenze gegen Raten sind
die Sperren von TPM und Windows. Fehlt Windows noch das Zertifikat des TPM für den Nachweis beim
Einrichten, kann Windows selbst es bei Microsoft abholen (siehe [README](README.md#datenschutz)).

Die Direktentsperrung mit Sicherheitsschlüssel ist ab Version 2.1.0 enthalten. Bekannt und
ebenfalls in ADR 0011 beschrieben sind ihre Grenzen: Ältere Kopien des Datenordners öffnen sich
weiter mit Schlüssel und PIN, und wer einmal so entsperrt, kann alle Daten des Profils lesen, auch
Backups.

Die Browser-Anbindung für Chrome und Edge ([ADR 0012](docs/architecture/adr-0012-browser-bridge.md))
ist in Vorbereitung und in veröffentlichten Versionen ausgeschaltet; die Erweiterung steht noch in
keinem Store. Meldungen zum Quellcode sind trotzdem willkommen. Als Lücke gilt dort zum Beispiel:
jede Netzwerkanfrage der Erweiterung, Zugriff auf die Pipe durch einen anderen Windows-Benutzer
oder über das Netzwerk, Anmeldedaten für eine andere Origin als genau die angezeigte `https`-Seite,
eine Übergabe ohne Kopplung, im gesperrten Zustand oder ohne Hinweis und Eintrag im
Aktivitätsprotokoll, und eine Kopplung ohne den Klick auf „Verbinden“ in Kryptris. Bekannt und in
ADR 0012 beschrieben ist: Schadsoftware mit deinen Rechten kann eine bestehende Kopplung aus dem
Browserprofil nutzen, und wer das Store-Konto übernimmt, kann innerhalb der Grenzen Anmeldedaten
abrufen.
