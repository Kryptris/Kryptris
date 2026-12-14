# ADR 0004: Electron-Prozess- und IPC-Grenze

- Status: angenommen
- Datum: 14. Juli 2026
- Bezug: Welle 0, 5, 10 und 11

## Entscheidung

Der React-Renderer ist eine nicht vertrauenswürdige Darstellungsschicht. Er erhält weder Node.js noch `ipcRenderer`, Schlüssel, generische Systemfunktionen oder frei nutzbare Dateioperationen. Pfade gelangen nur nach einer nativen Auswahl zur Anzeige in den Renderer und werden im Main-Prozess niemals ungeprüft als Schreibziel übernommen. Der Preload exponiert ausschließlich die in `src/shared/ipc.ts` fest benannte API.

Da Electron-Sandbox-Preloads keine lokalen CommonJS-Abhängigkeiten laden dürfen, wird der Preload
separat zu genau einer Datei gebündelt. Der Build bricht ab, wenn das Ergebnis neben `electron` einen
weiteren Laufzeitimport enthält oder die Vaulta-API in einer isolierten Sandbox-Ausführung nicht
exponiert werden kann.

Jeder IPC-Handler:

- prüft Sender-Frame und exakte lokale Origin,
- validiert ein strikt begrenztes Schema,
- ruft genau eine fachliche Operation auf,
- serialisiert Fehler ohne Stack/Details,
  - liefert Geheimnisse nur bei bewusster Reveal-Aktion; Copy bleibt vollständig im Main-Prozess.

Native Komfortpfade erweitern diese Grenze nicht: Drag-and-drop-Pfade bleiben im Preload hinter
kurzlebigen Einmal-Tokens und werden im Main-Prozess descriptor-gebunden geprüft. Die
Windows-Integration aus Welle 11 ist eine Main-Prozess-Policy, keine Renderer- oder IPC-Brücke:
Tray-Menü und Benachrichtigungen enthalten nur den Sperrstatus beziehungsweise einen allgemeinen
lokalen Hinweis, nie Tresor-, Eintrags- oder Geheimdaten. Ein Klick sperrt vor dem Öffnen; laufende
Erinnerungen werden beim Sperren invalidiert.

BrowserWindow nutzt `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, deaktivierte Navigation/Popups und Content Protection. Berechtigungen sind standardmäßig verweigert. Remote-Requests, Remote-Ressourcen, `webview`, `eval`, `new Function` und unvalidierte externe Links sind verboten. Produktions-CSP: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'` plus restriktive Basis-/Frame-/Objektregeln.

Packaging setzt Electron-Fuses: kein `RunAsNode`, keine `NODE_OPTIONS`/CLI-Inspect-Argumente, ASAR-Integritätsprüfung und ausschließliches Laden aus ASAR.

## Geheimnisfluss

- Listen liefern nur Entry-Summaries.
- Details enthalten maskierte Secret-Felder ohne Wert.
- Reveal erfordert eine konkrete Feld-ID und optional erneute Master-Prüfung.
- Copy schreibt im Main-Prozess und bestätigt nur den Erfolg.
- Bearbeiten ist eine bewusste Aktion und darf das konkret bearbeitete Entry-Modell kurzzeitig an den Renderer liefern.
- Sperren sendet ein Ereignis, verwirft den Rendererzustand und räumt Schlüssel/Zwischenablage.

## Änderungssignale

Der Main-Prozess teilt dem Renderer Änderungen nur als Anstoß mit; Daten holt sich der Renderer
danach selbst über die validierten IPC-Kanäle. Zwei Ereignisse tragen dafür keinerlei Tresorinhalt:

- `vaulta:event:vault-changed` mit genau `{ vaultId, revision, kind }`. `revision` wächst je
  Ereignis über die gesamte Laufzeit der Anwendung und wird nicht aus Dokumentdaten abgeleitet.
  `kind` ist `content` (jede dauerhaft geschriebene und in den entschlüsselten Cache übernommene
  Änderung des Tresors sowie ein Wechsel des UTC-Tages), `usage` (nur der Zeitpunkt der letzten
  Verwendung nach Kopieren, Anzeigen, TOTP-Kopie oder Schlüsselexport) oder `views` (gespeicherte
  Ansichten). Titel, Benutzernamen, Eintrags-IDs, Zähler oder Zusammenfassungen sind nie enthalten.
  Nach jeder geschriebenen `content`-Änderung schickt der Main-Prozess zusätzlich einmal den
  Anwendungszustand mit den Tresorzählern (nicht beim Tageswechsel); der Renderer fragt ihn wegen
  eines Änderungssignals nicht selbst ab.
- `vaulta:event:auto-lock-deadline` mit genau `{ autoLockAt }`, der Frist der automatischen Sperre
  nach Benutzeraktivität. Die Meldung ist auf eine je Sekunde gedrosselt; nur nach einem
  Zurückstellen der Systemuhr wird sofort gemeldet. Pro Eingabeereignis wird nichts gesendet.

Garantiert ist nur, dass eine Anfrage, die der Renderer nach Empfang des Ereignisses stellt, die
Änderung sieht. Die Reihenfolge gegenüber der Antwort der auslösenden Operation und gegenüber dem
Anwendungszustand ist nicht festgelegt. Ohne angemeldete Sitzung (Einrichtung, laufendes Entsperren,
gesperrt) sendet der Main-Prozess keines der beiden Ereignisse. Ein Schreibvorgang, der erst nach
einer Sperre abschließt, bleibt dauerhaft; solange keine neue Sitzung angemeldet ist, wird er weder
im entschlüsselten Cache gehalten noch gemeldet. Ist inzwischen neu entsperrt, wird er dieser
Sitzung als Änderung gemeldet und kann in ihren Cache gelangen; der Cache entspricht dann der
geschriebenen Datei.

Im Renderer folgt eine einzige Stelle diesen Ereignissen und der aktuellen Ansicht: Liste, geöffneter
Eintrag, Ordner, Tags, gespeicherte Ansichten und Fälligkeitsübersicht werden für die jeweils aktuelle
Abfrage nachgeladen; Antworten auf eine inzwischen überholte Abfrage oder Revision werden verworfen.
Diese Tresordaten sind ausschließlich Zustand von Komponenten unterhalb des Arbeitsbereichs, kein
Modulzustand. Beim Sperrereignis werden laufende Anfragen verworfen, die Daten geleert und der
Arbeitsbereich entfernt; der Anwendungszustand wird sofort auf gesperrt ohne Tresore und Einstellungen
zurückgesetzt, und offene Hinweismeldungen werden geschlossen.

## Externe Links

Vaulta exponiert keine Shell- oder Link-Bridge. Websites bleiben als Text kopierbar; Links in Markdown werden nicht anklickbar dargestellt. Navigation, Popups und externe Requests bleiben vollständig blockiert.
