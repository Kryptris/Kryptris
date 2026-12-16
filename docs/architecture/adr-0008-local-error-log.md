# ADR-0008: Lokales, inhaltsfreies Fehlerprotokoll

- Status: akzeptiert
- Datum: 16. Dezember 2026
- Bezug: Stufe 5, OD5

## Kontext

Kryptris hatte für unerwartete Fehler nur Konsolenausgaben und Hinweise in der Oberfläche. Nach
einem Absturz, einer gescheiterten Schlüsselableitung oder einem beschädigten Tresor blieb für eine
Fehlersuche nichts zurück. Ein Protokoll darf aber weder Tresorinhalte noch Pfade, Dateinamen oder
Fehlermeldungstexte festhalten: Meldungen von Node, Electron oder Bibliotheken können Pfade mit dem
Windows-Benutzernamen, Dateinamen von Anhängen oder Teile von Eingaben enthalten. Kryptris sendet
nichts über das Netz; das gilt auch für Diagnosedaten.

## Entscheidung

Der Main-Prozess schreibt `kryptris-fehler.jsonl` in den Ordner `logs` des Datenordners
(`%APPDATA%\Kryptris\logs`; vor Version 2.0 lag der Datenordner unter dem alten Namen, siehe
[ADR-0009](adr-0009-data-folder.md)). Die Datei wird angelegt, bevor etwas anderes beim Start
scheitern kann, und ist nur für den Besitzer lesbar (Modus `0600`).

Jede Zeile ist ein JSON-Objekt mit genau diesen Feldern:

- `v` (Zeilenformat), `t` (Zeitpunkt), `app` (Version), `os` (Plattform und Architektur);
- `area`: ein fester Bereich wie `main.uncaught`, `startup.failed`, `renderer.gone`,
  `renderer.unresponsive`, `child.gone`, `derivation.failed`, `derivation.timeout`,
  `derivation.worker-start`, `storage.damaged`, `ipc.unexpected` oder `background.<Art>`;
- optional `reason` (nur ein Token wie ein Electron-Grund, eine Schadensart oder ein IPC-Kanal),
  `exitCode` und `dropped` (Zahl verworfener Zeilen);
- optional `error`: die bereinigte Ursachenkette mit höchstens vier Gliedern. Je Glied stehen nur
  ein bekannter Fehlername (Allowlist), ein bekannter Code (Kryptris-Codes, die errno-Namen der
  Plattform wie `ENOENT` aus `os.constants.errno`, Node-Codes nach dem Muster
  `ERR_WORKER_INIT_FAILED`), ein Syscall-Name aus einer festen Liste (`open`, `rename`, `mkdir` …)
  und Stack-Frames innerhalb des App-Verzeichnisses, relativ zu ihm und mit `/`, höchstens zwölf.
  Der Funktionsname eines Frames ist ein Bezeichner aus dem Code und wird nur in dieser Form
  (Buchstaben, Ziffern, `_$.<>`) übernommen.

Fehlermeldungen, Aktionen, Pfade außerhalb des App-Verzeichnisses und alle anderen Eigenschaften
eines Fehlers erreichen die Datei nie. Ein Name, Code oder Syscall, der aus Daten stammen könnte,
wird als `Error` beziehungsweise gar nicht übernommen; nur ein `ERR_`-Code wird nach seiner Form
und nicht nach einer Liste erkannt. Ein Stack wird erst nach der möglicherweise mehrzeiligen
Meldung gelesen.

Die Datei ist auf 256 KiB begrenzt. Überschreitet eine neue Zeile die Grenze, wird die Datei zu
`kryptris-fehler.1.jsonl`; ältere Stände entfallen. Höchstens 30 Zeilen je Minute und 64 wartende
Zeilen werden geschrieben, der Rest gezählt. Schreibfehler werden verschluckt: Das Protokoll darf
nie ein zweiter Fehler sein. Wo der Prozess sofort endet, wird die Zeile synchron geschrieben.

Die Konsolenzeile für unbehandelte Fehler verwendet dieselbe Bereinigung.

Einstellungen › Erweitert › Fehlerprotokoll › „Protokoll öffnen“ (auch über Strg+K) ruft den Kanal
`vaulta:system:open-error-log` ohne Eingabe auf. Main schreibt wartende Zeilen, legt eine leere
Datei an, falls es keine gibt, und zeigt sie im Dateimanager. Die Oberfläche erfährt nur, ob das
Protokoll leer ist, nie einen Pfad oder Inhalt.

## Konsequenzen

- Eine Fehlersuche ist möglich, ohne dass Nutzer Tresorinhalte preisgeben; die Datei kann
  weitergegeben werden, wenn der Nutzer das selbst entscheidet.
- Fehlermeldungstexte fehlen bewusst; die Diagnose stützt sich auf Bereich, Code und App-Frames.
- Kryptris überträgt das Protokoll nie. Es gibt keinen Upload, keine Telemetrie und keinen
  Absturzbericht.
- Beim Sperren bleibt die Datei bestehen, weil sie keine Tresordaten enthält. Deinstallation und
  Updates löschen den Datenordner wie bisher nicht.

## Nachweise

Unit `error-log`, `open-error-log-handler`, `key-derivation-fallback` (Protokollzeilen der
Ableitung), Integration `error-log-content-free` und die Zeilen OD5 in der
[Security-Testmatrix](../security-test-matrix.md).
