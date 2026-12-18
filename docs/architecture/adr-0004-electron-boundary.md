# ADR 0004: Electron-Prozess- und IPC-Grenze

- Status: angenommen
- Datum: 14. Juli 2026
- Bezug: Welle 0, 5, 10 und 11

## Entscheidung

Der React-Renderer ist eine nicht vertrauenswürdige Darstellungsschicht. Er erhält weder Node.js noch `ipcRenderer`, Schlüssel, generische Systemfunktionen oder frei nutzbare Dateioperationen. Pfade gelangen nur nach einer nativen Auswahl zur Anzeige in den Renderer und werden im Main-Prozess niemals ungeprüft als Schreibziel übernommen. Der Preload exponiert ausschließlich die in `src/shared/ipc.ts` fest benannte API.

Da Electron-Sandbox-Preloads keine lokalen CommonJS-Abhängigkeiten laden dürfen, wird der Preload
separat zu genau einer Datei gebündelt. Der Build bricht ab, wenn das Ergebnis neben `electron` einen
weiteren Laufzeitimport enthält, die seit Electron 45 in Sandbox-Preloads fehlenden Globalen
`Buffer`, `setImmediate` oder `clearImmediate` verwendet oder die `window.vaulta`-API in einer isolierten
Sandbox-Ausführung nicht exponiert werden kann.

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
  Änderung des Tresors sowie ein Wechsel des UTC-Tages), `entries` (wie `content`, aber Ordner und
  Tags samt Zählern sind nachweislich unverändert; der Main-Prozess vergleicht dafür den alten und
  den neuen Cache-Stand), `usage` (nur der Zeitpunkt der letzten Verwendung nach Kopieren, Anzeigen,
  TOTP-Kopie oder Schlüsselexport; kann der Zeitpunkt nicht gespeichert werden, wird nichts
  gemeldet) oder `views` (gespeicherte Ansichten). Titel, Benutzernamen, Eintrags-IDs, Zähler oder Zusammenfassungen sind nie enthalten.
  Nach jeder geschriebenen `content`- oder `entries`-Änderung schickt der Main-Prozess zusätzlich einmal den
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

## Fehler über die Grenze

IPC-Handler antworten mit `IpcResult`. Bei einem Fehler weist der Preload das Promise mit einem
einfachen, serialisierbaren Objekt `{ name: 'KryptrisError', code, message, action }` ab
(`IpcErrorObject` in `src/shared/errors.ts`), nie mit einem `Error`: `contextBridge` übernimmt von
einem `Error` nur die Meldung und verwirft `code` und `action`. `message` und `action` sind deutsche
Texte des Main-Prozesses. Dateisystemfehler werden in `toVaultaError` anhand des errno-Codes (auch in
der `cause`-Kette) auf feste Texte abgebildet (voller Datenträger, gesperrte Datei,
schreibgeschützter Ort, zu langer Pfad); absolute Pfade, Stack, Dateiinhalte und interne Meldungen
gelangen nie in den Renderer. Einzelne Meldungen nennen einen Dateinamen relativ zum Datenordner.
Ein Eintragstitel erscheint in einer Fehlermeldung höchstens für den geöffneten Tresor, etwa beim
fehlenden Anhang einer Sicherung; für andere Tresore wird nur der Tresorname genannt.

Der Renderer liest Fehler ausschließlich über `describeError` (`src/renderer/utils.ts`). Ein
`IpcErrorObject` wird wörtlich gezeigt, DOM- und WebAuthn-Fehler werden anhand ihres Namens auf
deutsche Texte abgebildet, alles andere erhält einen allgemeinen deutschen Text; Bibliothekstexte
werden nie wörtlich gezeigt. Meldungen und Hinweise zeigen den Rat als eigene Zeile „Was du tun
kannst: …“. Fehler- und Warnmeldungen haben `role="alert"` und bleiben bis zum Schließen stehen;
Meldungen nehmen außer ihrer Schließen-Schaltfläche keine Mausereignisse an.

## Hintergrundwarnungen

`vaulta:event:background-warning` trägt genau `{ message, action }`, deutsche Texte ohne
Tresorinhalt; die Warnungen zum Nutzungszeitpunkt und zum Aktivitätsprotokoll hängen die deutsche
Meldung des Main-Prozesses an. Der Main-Prozess meldet über einen einzigen `BackgroundWarnings`-Melder jede Art
(automatische Sicherung, Papierkorbfristen, Erinnerungen, Infobereich, Tresorpaket, Zustandsmeldung,
Nutzungszeitpunkt, Aktivitätsprotokoll, Sperren, interner Fehler) höchstens einmal je Sitzung; die
Sperre gegen Wiederholung fällt beim Entsperren und beim nächsten Erfolg dieser Art. Fehler mit
`LOCKED` oder `CANCELLED` und Arbeit einer beendeten Sitzung werden nicht gemeldet. Warnungen werden
bis zum `did-finish-load` des Hauptrahmens zurückgehalten (ein Unterrahmen wie die PDF-Vorschau zählt
nicht) und nach einem Neuladen einmal erneut gesendet; eine Sperre verwirft die Warnungen der
beendeten Sitzung. Der Preload hört den Kanal ab dem Laden ab und gibt Warnungen, die vor dem ersten
Abonnenten eintreffen (höchstens acht), an diesen weiter; eine Sperre verwirft auch sie.

## Sperren, Absturz und Hänger der Anzeige

Der Main-Prozess besitzt die Sperre. `lock()` weist nie ab: Anmeldung, Profilschlüssel und
Tresor-Caches werden in einem `finally` gelöscht, jeder weitere Aufräumschritt läuft in einem eigenen
`try`, die Sperrmeldung an den Renderer wird immer gesendet, und ein gescheiterter Schritt wird als
Hintergrundwarnung gemeldet. Der Infobereich zeigt „gesperrt“ erst nach abgeschlossener Sperre.

`RendererRecovery` (`src/main/renderer-recovery.ts`) sorgt dafür, dass eine abgestürzte, hängende
oder eingefrorene Anzeige weder eine Sitzung offen lässt noch Daten einer gesperrten Sitzung zeigt:

- `render-process-gone`: erst `lock()` abwarten, dann die eigene Seite neu laden; die neu geladene
  Seite zeigt wegen des gesperrten Zustands den Sperrbildschirm. Mehr als zwei Abstürze innerhalb
  von 60 s führen zu einem deutschen Dialog mit „Neu laden“ und „Beenden“. Ein reguläres Ende
  (`clean-exit`) sperrt nur; es wird weder neu geladen noch als Absturz gezählt.
- `unresponsive` (WebContents oder Fenster): sofort sperren. Kommt innerhalb von 5 s kein
  `responsive`, wird der Renderer mit `forcefullyCrashRenderer()` beendet und über den Absturzpfad
  neu geladen.
- Nach jeder Sperre, gleich welchen Auslösers, prüft der Main-Prozess mit
  `webContents.executeJavaScript('0')` gegen einen 3-s-Timer, ob die Seite antwortet. Antwortet sie
  nicht, wird sie wie oben beendet und neu geladen. Dafür gibt es keinen zusätzlichen IPC-Kanal. Die
  Prüfung entfällt, solange die Seite lädt oder ein Absturz- oder Hängerpfad ohnehin neu lädt.
- Ereignisse an einen abgestürzten Renderer werden nicht gesendet.

Ein nicht abgefangener Fehler im Main-Prozess (`uncaughtException`) sperrt und meldet danach die
Hintergrundwarnung „Ein interner Fehler ist aufgetreten; Kryptris wurde gesperrt.“ als eigene Art,
sodass eine frühere Warnung zu einer Ablehnung sie nicht unterdrückt; der Prozess läuft weiter.
Vor dem Anlegen des Controllers beendet er den Start mit der deutschen Startfehlermeldung, weil
dieser Listener Electrons eigene Fehlermeldung ersetzt. Eine nicht behandelte Ablehnung sperrt
nicht; sie wird protokolliert und einmal je Sitzung gemeldet.
Protokollzeilen enthalten nur Fehlername, Code und Stack, nie die Fehlermeldung, weil diese
Dateiinhalte zitieren kann; die Bereinigung und das lokale Fehlerprotokoll beschreibt ADR-0008.

Im Renderer fangen Error Boundaries Anzeigefehler um die ganze Anwendung, jede Werkzeugansicht, die
Detailansicht und den Editor ab. Die Ersatzansicht zeigt „Diese Ansicht konnte nicht angezeigt
werden.“ mit „Ansicht neu laden“ und „Sperren“ und keine Daten der Ansicht; die oberste Ersatzansicht
enthält auch die Fenstersteuerung, weil das Fenster rahmenlos ist.

## Externe Links

Kryptris exponiert keine Link-Bridge und, bis auf die unten genannte Ausnahme, keine Shell-Bridge. Websites bleiben als Text kopierbar; Links in Markdown werden nicht anklickbar dargestellt. Navigation, Popups und externe Requests bleiben vollständig blockiert.

Einzige Ausnahme ist „Protokoll öffnen“: Der Kanal `vaulta:system:open-error-log` nimmt keine
Eingabe an und ruft im Main `shell.showItemInFolder` für die feste Datei des Fehlerprotokolls auf
(ADR-0008), höchstens einmal je 1,5 Sekunden. Es gibt weiterhin kein `openExternal`, kein
`openPath` und keine Link-Bridge; der Pfad verlässt den Main-Prozess nicht.

## Nachtrag Stufe 7-4: natives Modul nur im Main-Prozess

Windows Hello braucht das native Modul `kryptris-native`
([ADR 0010](adr-0010-native-rust-components.md), [ADR 0011](adr-0011-quick-unlock.md)). Es
erweitert die Grenze nicht:

- Nur der Main-Prozess lädt es, und erst beim ersten Gebrauch: wenn `WINDOWS_HELLO_AVAILABLE` gilt
  und `process.platform === 'win32'`, aus `process.resourcesPath/native/kryptris_native.node`.
  Renderer und Preload laden nie nativen Code; ist der Schalter aus, wird die Datei nie angefasst.
- Scheitert das Laden, fehlt nur Windows Hello; Kryptris startet und entsperrt weiter mit
  Master-Passwort und Sicherheitsschlüssel.
- Der Renderer erfährt nur Ergebnisse wie beim Entsperren mit Passwort und deutsche Fehlertexte.
  Öffentlicher Schlüssel, Signatur, Abfrage und Fensterhandle bleiben im Main-Prozess.
- Die Fuses bleiben unverändert. Das Modul liegt außerhalb von `app.asar` (`extraResources`,
  seit Stufe 7-4 in jedem Paket, auch bei ausgeschaltetem Schalter); seine Unversehrtheit sichern
  die SHA-256-Prüfung der Release-Pipeline und später die Signatur.

## Nachtrag Stufe 7-5: Browser-Anbindung außerhalb der IPC-Grenze

Die Browser-Anbindung ([ADR 0012](adr-0012-browser-bridge.md)) bringt einen zweiten Eingang in den
Main-Prozess: eine Named Pipe, über die das Relay der Kryptris-Erweiterung Rahmen schickt. Er
erweitert die Renderer-Grenze nicht:

- Der Pipe-Server liegt im nativen Modul `kryptris-native`; für ihn gilt dieselbe Laderegel wie
  für Windows Hello: nur Main, nur unter Windows, erst beim ersten Gebrauch und nur mit
  eingeschaltetem `BROWSER_BRIDGE_AVAILABLE`. Er lauscht nur, solange die Einstellung an und
  Kryptris entsperrt ist.
- Jeder Rahmen ist höchstens 64 KiB groß und wird in Main mit einem strikten zod-Schema aus
  `src/shared/browser-protocol.ts` geprüft, wie eine IPC-Nachricht. Nach `hello`/`hello-ok` ist
  jede Anfrage und Antwort mit AES-256-GCM verschlüsselt und an die Kopplung gebunden; `hello`,
  `hello-ok` und Fehlermeldungen (`error`) bleiben unverschlüsselt.
- Benutzername und Passwort gehen bei einer Übergabe direkt von Main über die Pipe zur Erweiterung.
  Der Renderer sieht sie dabei nicht; er erhält nur den Kopplungscode, die Liste „Verbundene
  Browser“ mit den letzten Hosts (nur im Arbeitsspeicher) und die Einstellung. Alle neuen
  IPC-Kanäle antworten bei ausgeschaltetem Schalter mit `FEATURE_DISABLED`.
- Der Windows-Hinweis zu jeder Übergabe nennt nur den Browsernamen, keinen Host und keine
  Eintragsdaten, wie die übrigen Benachrichtigungen aus Welle 11.
- Main schreibt Registry-Schlüssel nur über `%SystemRoot%\System32\reg.exe` mit `execFile`, ohne
  Shell. Fuses, Content-Security-Policy und Navigationsregeln bleiben unverändert; Kryptris öffnet
  keine Netzwerkverbindung.
