# ADR 0012: Browser-Anbindung (Chrome und Edge)

- Status: angenommen; in Arbeit (Stufe 7-5). **Noch nicht freigegeben:** In der Release-Variante
  ist `BROWSER_BRIDGE_AVAILABLE` aus, bis der Projektinhaber die Anbindung in Chrome und Edge
  geprüft hat und die Store-IDs der Erweiterung feststehen
- Datum: 18. Dezember 2026
- Bezug: Stufe 7-5, Entscheidungen F3 und F4 des Projektinhabers; ADR 0001, 0004, 0010

## Problem

Kryptris füllt Anmeldedaten bisher nicht im Browser aus. Wer sich anmeldet, kopiert Benutzername
und Passwort einzeln über die Zwischenablage. Eine Browser-Erweiterung kann das übernehmen, öffnet
aber einen neuen Weg, auf dem Anmeldedaten Kryptris verlassen. Dieser Weg muss lokal bleiben, darf
nur auf eine Aktion des Benutzers hin und nur für genau die angezeigte Website Daten liefern und
muss gegen andere Windows-Benutzer, Netzwerkzugriffe und gefälschte Gegenstellen bestehen.

## Entscheidung

Kryptris bekommt eine Browser-Anbindung für Chrome und Edge aus vier Teilen:

1. **Erweiterung** (`extension/`, Manifest V3, ohne Fremdcode außer zod): Sie fordert nach einem
   Klick auf ihr Symbol oder dem Tastenkürzel Strg+Umschalt+L die Anmeldedaten für den aktiven Tab
   an und füllt sie ein. Berechtigungen nur `nativeMessaging`, `activeTab` und `scripting`; keine
   `host_permissions`, keine `content_scripts`, keine `web_accessible_resources`, keine
   `storage`-Berechtigung, `externally_connectable` mit leeren Listen, Content-Security-Policy
   `default-src 'self'; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'`
   (`default-src` deckt `form-action` und `base-uri` nicht ab). Je `find` und je `get` öffnet sie
   eine eigene Verbindung zum Relay und trennt sie nach der Antwort. Sie braucht X25519 in
   WebCrypto, also mindestens Chrome 133 (`minimum_chrome_version`); dass Edge derselben Version
   folgt, prüft die Abnahme.

   Das Tastenkürzel füllt ohne Fenster, wenn für die Origin genau ein Eintrag passt; sonst, und
   bei jedem Hinweis oder Fehler, öffnet es das Fenster der Erweiterung. Die Texte stehen in
   `extension/_locales/de` und `extension/_locales/en` (`chrome.i18n`, `default_locale` `en`);
   maßgeblich ist die Sprache des Browsers, nicht die in Kryptris gewählte: Deutsch für jede
   deutsche Browsersprache, sonst Englisch (dieselbe Zuordnung wie in
   [ADR 0013](adr-0013-ui-languages.md)). Die Erweiterung nennt Stellen in Kryptris beim Namen;
   `en.ts` muss sie genau so übernehmen: „Browser-Erweiterung verbinden?“ = “Connect browser
   extension?”, „Verbinden“ = “Connect”, „Verbundene Browser“ = “Connected browsers”, „Wieder
   aktivieren“ = “Reactivate”, „Browser-Anbindung“ = “browser connection”. Das Manifest enthält
   keinen `key`: Die IDs vergeben die Stores, sie kommen erst mit dem Commit, der den Schalter
   einschaltet, in `allowed_origins`. Für die Handabnahme ergänzt der Projektinhaber den
   öffentlichen Schlüssel des Chrome-Elements als `key` nur in einer entpackten Kopie außerhalb des
   Repositorys; sie hat in Chrome die ID des Chrome-Elements (in Edge nicht bestätigt, die Abnahme
   prüft es) und schafft kein zusätzliches Vertrauen (siehe „`allowed_origins` und Erweiterungs-ID
   sind keine Authentisierung“). Eine Testvariante
   (`pnpm build:extension-test`) nutzt den Hostnamen des e2e-flags-Builds und Testrechte für
   `kryptris.test`; sie trägt eine Markierung im Manifest, im Service Worker und im Skript ihres
   Fensters, die jede Prüfung eines ausgelieferten Artefakts ablehnt, auch an einer einzeln
   kopierten Datei ([Artefakt-Scan](../artifact-scanning.md)).

2. **Relay** `kryptris-browser-host.exe` (Rust, nur Standardbibliothek, Konsolenprogramm,
   [ADR 0010](adr-0010-native-rust-components.md)): Chrome und Edge starten es über Native
   Messaging. Es reicht Rahmen zwischen stdin/stdout und der Named Pipe von Kryptris durch, liest
   nur die Längenangaben, protokolliert nichts und startet Kryptris nie.
3. **Pipe-Server** im nativen Modul `kryptris-native`: eine Named Pipe mit eigener Zugriffsliste,
   die nur lokale Verbindungen desselben Windows-Benutzers annimmt (Abschnitt „Named Pipe“). Nicht
   `node:net`: libuv legt Pipes ohne eigene Zugriffsliste und ohne
   `PIPE_REJECT_REMOTE_CLIENTS` an.
4. **`BrowserBridgeService`** im Main-Prozess: Kopplung, Sitzungen, Suche nach passenden
   Einträgen, Grenzen, Hinweise und Aktivitätsprotokoll. Das Protokoll liegt in
   `src/shared/browser-protocol.ts` und wird von Main und Erweiterung gemeinsam genutzt; es braucht
   nur WebCrypto (X25519, HKDF-SHA-256, HMAC-SHA-256, AES-256-GCM, SHA-256) und zod.

Die Anbindung ist opt-in (Einstellung „Browser-Anbindung (Chrome und Edge)“, Standard aus).
Einschalten schwächt die Sicherheit und verlangt deshalb das Master-Passwort; Ausschalten nicht.
Der Pipe-Server lauscht nur, solange die Einstellung an **und** Kryptris entsperrt ist. Sperren
schließt die Pipe und beendet alle Sitzungen.

Die Erweiterung erscheint nach Entscheidung F3 im Chrome Web Store und bei Edge-Add-ons, jeweils
„nicht gelistet“ und mit gehärteten Konten (Abschnitt „Kompromittiertes Store-Konto“). Relay und
natives Modul dürfen nach Entscheidung F4 **unsigniert** ausgeliefert werden, sobald der
Projektinhaber die Anbindung auf echter Hardware geprüft hat; signiert werden sie mit der späteren
Signatur über die SignPath Foundation.

### Solange der Schalter aus ist

`BROWSER_BRIDGE_AVAILABLE` ist in der Release-Variante `false`. Dann gilt:

- Kryptris lädt dafür kein natives Modul, legt keine Pipe an und startet keinen Pipe-Server.
- Kryptris schreibt weder Registry-Schlüssel noch das Host-Manifest und startet kein Relay.
- Die Einstellung und die Liste „Verbundene Browser“ sind unsichtbar; jeder IPC-Kanal der
  Anbindung antwortet mit `FEATURE_DISABLED`, wie bei Stufe 7-2 und 7-4.

Der Schalter kommt zusammen mit den Store-IDs für `allowed_origins` in einem eigenen Commit. Auf
`main` kommt er erst, nachdem der Projektinhaber die Abnahme in
[docs/acceptance.md](../acceptance.md) mit Probebauten dieses Commits bestanden hat.

## Bedrohungsmodell

| Angreifer                                                   | Ergebnis                                                                                                                                                                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| anderer Windows-Benutzer am selben PC                       | kann die Pipe nicht öffnen (Zugriffsliste); kann sie besetzen, solange Kryptris sie nicht hält: Kryptris meldet das, das Relay verrät nur die Identität                                                                                           |
| Zugriff über das Netzwerk (SMB, `\\<PC>\pipe\…`)            | abgelehnt (`PIPE_REJECT_REMOTE_CLIENTS`), auch mit gültigen Anmeldedaten desselben Benutzers                                                                                                                                                      |
| gefälschter Pipe-Server ohne Kopplung (Besetzer)            | erfährt Kopplungs-ID und öffentliche Werte, keine Anfrage im Klartext; kann unverschlüsselte Fehlermeldungen senden, aber keine verschlüsselte Antwort fälschen; kann keine Kopplung abschließen, solange er dem Benutzer keinen Code zeigen kann |
| Website im Tab                                              | erreicht die Erweiterung nicht; bekommt nur, was der Benutzer per Klick für genau ihre Origin einfüllt                                                                                                                                            |
| eingebetteter Frame, andere Origin, Subdomain, http         | wird nie gefüllt                                                                                                                                                                                                                                  |
| andere Browser-Erweiterung                                  | darf das Relay nicht starten (`allowed_origins`); das ist Browser-Politik, keine Authentisierung                                                                                                                                                  |
| übernommenes Store-Konto, bösartiges Update der Erweiterung | kann für jede Origin, die es errät, still Titel und Benutzernamen erfragen (bis 30 `find` pro Minute, ohne Hinweis) und Passwörter anfordern; nur Passwort-Übergaben sind auf 30 pro Stunde begrenzt und werden angezeigt; verhindert wird nichts |
| Schadsoftware im selben Benutzerkonto                       | außerhalb des Modells (ADR 0001): kann das Kopplungsgeheimnis aus dem Browserprofil lesen und eine bestehende Kopplung ohne Dialog nutzen, den entsperrten Tresor aus dem Kryptris-Prozess lesen und einen gefälschten Kryptris-Dialog zeigen     |
| Administrator, Kernel, manipuliertes Windows                | außerhalb des Modells (ADR 0001), unverändert                                                                                                                                                                                                     |

Ehrlich eingeordnet: Die Anbindung schützt gegen andere Windows-Benutzer, gegen Zugriffe aus dem
Netzwerk, gegen einen Server ohne Kopplung und gegen Websites. Sie schützt **nicht** gegen
Schadsoftware, die mit den Rechten des Benutzers läuft, und der Klick auf „Verbinden“ ist für
solche Software keine Hürde:

- Die Erweiterung speichert `S` als nicht exportierbaren `CryptoKey` in ihrer IndexedDB. „Nicht
  exportierbar“ gilt nur für Skripte; Chromium legt die Schlüsselbytes unverschlüsselt in der
  LevelDB-Datenbank des Browserprofils ab. Schadsoftware kann `S` und die Kopplungs-ID von dort
  lesen, sich mit der Pipe verbinden (die Zugriffsliste lässt denselben Benutzer zu) und eine
  bestehende Kopplung ohne Dialog und ohne Klick nutzen. Dann gelten nur die Grenzen, die Pause,
  „Verbundene Browser“ und der Windows-Hinweis.
- Sie kann den Tresor auch ohne Anbindung lesen, solange Kryptris entsperrt ist: Kryptris ist kein
  geschützter Prozess, sein Speicher lässt sich auslesen und Code lässt sich einschleusen, ebenso
  in den Browser.
- Läuft Kryptris nicht oder ist es gesperrt, kann sie selbst die Pipe anlegen und einen echt
  wirkenden Kopplungsdialog samt richtigem Code zeigen; koppelt der Benutzer dann, sieht sie die
  Origins seiner späteren Anfragen und kann falsche Anmeldedaten einfüllen lassen.

Das ist dieselbe Grenze wie beim Master-Passwort, das solche Software ohnehin mitlesen kann.

## Named Pipe

- **Name:** `\\.\pipe\<PIPE_PREFIX><Hex(SHA-256(%APPDATA% in Kleinbuchstaben))[0..32]>`.
  `PIPE_PREFIX` hängt von der Build-Variante ab (`kryptris-browser-`, im Testbuild
  `kryptris-browser-exp-`), damit ein Testbuild nie die Pipe der installierten Version trifft. Der
  Name ist kein Geheimnis; andere Benutzer können ihn ausrechnen.
- **Erste Instanz:** `CreateNamedPipeW` mit `PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE`
  und `PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS`, höchstens
  vier Instanzen. Existiert der Name schon (`ERROR_ACCESS_DENIED` oder `ERROR_PIPE_BUSY`), ist er
  besetzt: Kryptris meldet das als Hintergrundwarnung und lauscht nicht. Es gibt keinen
  Ausweichnamen.
- **Zugriffsliste:** `D:P(A;;GA;;;<SID des Benutzers>)(A;;GA;;;SY)` über
  `ConvertStringSecurityDescriptorToSecurityDescriptorW`; die SID liest das Modul selbst aus dem
  eigenen Token (`GetTokenInformation(TokenUser)`). Geschützt (`P`), also ohne geerbte Einträge.
  Andere Benutzer und die Gruppe der Administratoren stehen nicht darin; sie können die Pipe
  weder öffnen noch weitere Instanzen anlegen.
- **Keine Netzwerk-Clients:** Die Zugriffsliste allein ließe eine Anmeldung desselben Kontos über
  SMB von einem anderen Rechner zu. `PIPE_REJECT_REMOTE_CLIENTS` lehnt jeden Client ab, der nicht
  lokal verbunden ist.
- **Besetzen vor Kryptris (Pipe Squatting):** Solange Kryptris die Pipe nicht hält (beendet,
  gesperrt, Einstellung aus), kann ein anderer Benutzer den Namen selbst anlegen. Das Relay öffnet
  die Pipe deshalb mit `SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION`
  (`OpenOptionsExt::security_qos_flags`): Ein fremder Server kann den Client damit nur
  identifizieren (Name und SID erfragen), aber nicht in dessen Namen handeln. Inhaltlich schützt
  das Protokoll: Ohne Kopplungsgeheimnis kann ein Besetzer keine Anfrage lesen und keine
  verschlüsselte Antwort fälschen. Unverschlüsselte Fehlermeldungen (`error`) kann er senden;
  deshalb gelten sie der Erweiterung nur als Hinweis (Abschnitt „Sitzung“). Er kann die Anbindung
  außerdem blockieren (Dienstverweigerung); Kryptris meldet das beim nächsten Versuch zu lauschen.
- **Threads:** Ein Thread nimmt Verbindungen an, je Verbindung ein E/A-Thread im Modul, der seine
  Instanz allein besitzt und überlappte E/A nutzt; so kann er Lesen, Schreiben und Stoppen
  gleichzeitig abwarten. Rahmen erreichen JavaScript über eine napi-`ThreadsafeFunction`, die
  Node nicht am Leben hält; die Antwort übergibt JavaScript mit `pipeSend`, der Thread schreibt
  sie. Das Modul prüft die Länge jedes Rahmens (1 Byte bis 64 KiB), bevor es Speicher anlegt.
- **Wechsel auch im Server:** Kommt ein Rahmen, bevor JavaScript den vorigen beantwortet hat,
  trennt das Modul die Verbindung (`out-of-turn`). Je Verbindung wartet so höchstens ein Rahmen
  auf JavaScript; eine Warteschlange ohne Grenze gibt es nicht.
- **Stoppen:** `pipeStop` bricht laufende E/A ab, wartet, bis Windows Puffer und `OVERLAPPED`
  freigegeben hat, schließt alle Handles und wartet auf jeden Thread, bevor es zurückkehrt, auch
  wenn gerade ein Client auf eine Antwort wartet. Endet der Prozess ohne `pipeStop`, schließt
  Windows die Pipe. `pipeClose` trennt eine Verbindung, sobald der Client seine Antwort hatte:
  Die Antwort ist geschrieben und der Client hat sein Ende geschlossen, spätestens nach zwei
  Sekunden. Jede Instanz wird vor dem Schließen getrennt (`DisconnectNamedPipe`). Sonst hielte ein
  Client, der sein Handle offen lässt (das Relay wartet zwischen zwei Rahmen auf den Browser), die
  Instanz und den Namen weiter: Sie zählte zur Grenze von vier Instanzen, und der nächste Start
  hielte den eigenen Namen für besetzt.
- **Schnittstelle:** `pipeStart(name, onEvent)`, `pipeSend(connId, bytes)`, `pipeClose(connId)`,
  `pipeStop()`; Ereignisse `open`, `frame`, `close` (mit Grund) und `error`. Fehler sind nur
  Codes (`squatted`, `already-running`, `not-connected`, `out-of-turn`, `windows-error:0x…` und
  andere). In Main kapselt `src/main/native/browser-pipe.ts` das hinter der Schnittstelle
  `PipeTransport` und lädt das Modul erst, wenn die Anbindung lauschen soll; Tests nutzen eine
  nachgebildete Pipe über `node:net` mit denselben Regeln (`src/e2e-support`): einen Unix-Socket,
  unter Windows eine Named Pipe von libuv ohne die Schutzmaßnahmen des nativen Servers.

## Relay

- Startet Chrome oder Edge über den Registry-Eintrag
  `HKCU\Software\Google\Chrome\NativeMessagingHosts\<Hostname>` beziehungsweise
  `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\<Hostname>` (Hostname aus der Build-Variante,
  zum Beispiel `org.kryptris.browser`). Konsolenprogramm, damit es in beiden Startarten der Browser
  (direkt oder über `cmd.exe`, Richtlinie `NativeHostsExecutablesLaunchDirectly`) unsichtbar
  bleibt.
- **Geklärt in Schritt 7 (Chromium-Quelltext, `launch_context_win.cc`):** Chromium sucht erst in
  HKCU, dann in HKLM. Google Chrome liest nur `Software\Google\Chrome\NativeMessagingHosts`;
  Chromium und Chrome for Testing lesen zuerst `Software\Chromium\NativeMessagingHosts`, dann
  denselben Chrome-Schlüssel. Den Schlüssel unter `Google\Chrome` finden also auch sie; Edge liest
  laut Microsoft zuerst seinen eigenen, dann `Chromium` und `Google\Chrome`. Die Richtlinie
  `NativeHostsExecutablesLaunchDirectly` (DWORD 0 oder 1) gilt auch aus
  `HKCU\Software\Policies\<Produkt>` auf einem PC ohne Domäne oder Geräteverwaltung, weil
  Chromium dort nur als `sensitive` markierte Richtlinien verwirft; ohne Richtlinie startet
  Chromium heute über `cmd.exe` (Feature `LaunchWindowsNativeHostsDirectly` standardmäßig aus).
- Liest je Rahmen die 4-Byte-Länge (Little Endian), lehnt 0 und mehr als 64 KiB ab, bevor es
  Speicher anlegt, und reicht den Rahmen unverändert weiter. Es versteht kein JSON, entschlüsselt
  nichts, schreibt nichts in Dateien oder Protokolle und gibt nichts auf stderr aus.
- **Im Wechsel:** Das Relay reicht einen Rahmen vom Browser an Kryptris und danach genau einen
  Rahmen zurück, dann wieder den nächsten vom Browser. Grund: Ein Pipe-Handle ohne
  `FILE_FLAG_OVERLAPPED` arbeitet seine Lese- und Schreibaufrufe nacheinander ab; ein Lesen, das
  auf Kryptris wartet, hielte ein Schreiben in einem zweiten Thread auf. Überlappende E/A bietet die
  Standardbibliothek nicht, und eigene Win32-Aufrufe brächten `unsafe` in das Relay. Das Protokoll
  ist darauf ausgelegt: Kryptris beantwortet jede Nachricht der Erweiterung mit genau einer
  Nachricht und sendet sonst nichts; eine Verbindung beendet es, indem es sie schließt (Abschnitt
  „Protokoll“).
- **Pipe-Name:** Native Messaging übergibt dem Relay keine eigenen Argumente (nur die Origin der
  Erweiterung und unter Windows das Elternfenster). Das Relay berechnet den Namen deshalb selbst,
  genau wie Kryptris: aus der Umgebungsvariablen `APPDATA` (beide Seiten lesen dieselbe Variable,
  nicht den Shell-Ordner), nur ASCII-Buchstaben klein geschrieben, als UTF-8 mit SHA-256. Weil es
  nur die Standardbibliothek nutzt, bringt es dafür eine kleine eigene SHA-256-Umsetzung mit, die
  gegen die Beispiele aus FIPS 180-4 und gegen `node:crypto` getestet ist. `PIPE_PREFIX` wird beim
  Bauen aus der Build-Variante eingesetzt (`scripts/build-native.mjs`, Umgebungsvariable
  `KRYPTRIS_PIPE_PREFIX`; ohne sie gilt das Präfix der Release-Variante). Ein Relay des Testbuilds
  findet daher nie die Pipe der installierten Version.
- Öffnet die Pipe mit `SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION`
  (`OpenOptionsExt::security_qos_flags`, Werte `0x00100000` und `0x00010000`). Sind alle
  Instanzen belegt (`ERROR_PIPE_BUSY`), versucht es es zwei Sekunden lang alle 100 ms erneut.
- Ist die Pipe nicht da (Kryptris beendet, gesperrt oder Anbindung aus), beendet es sich sofort.
  Die Erweiterung zeigt dann „Kryptris ist gesperrt oder läuft nicht. Bitte Kryptris öffnen und
  entsperren.“
- Endet stdin (der Browser trennt) oder schließt Kryptris die Pipe, beendet es sich ebenfalls.
- Exit-Codes (für Tests; Chrome und Edge werten sie nicht aus): 0 Browser hat getrennt,
  1 Kryptris hat die Pipe geschlossen, 2 keine Pipe, 3 Pipe zwei Sekunden lang belegt,
  4 ungültiger Rahmen, 5 anderer E/A-Fehler (auch eine Pipe, die dieser Benutzer nicht öffnen
  darf), 6 `APPDATA` fehlt oder ist kein gültiger Text, 7 kein Windows-Build.

## Protokoll `kryptris-browser/1`

Alle Werte sind exakt so festgelegt. Main und Erweiterung nutzen dafür dieselbe Umsetzung in
`src/shared/browser-protocol.ts`.

### Rahmen und Nachrichten

- Ein Rahmen ist eine 4-Byte-Länge (vorzeichenlos, Little Endian) und danach so viele Bytes
  UTF-8-JSON. Länge 1 bis 65 536 Bytes; eine größere Länge wird abgelehnt, bevor Speicher für den
  Inhalt angelegt wird. Ungültiges UTF-8 oder JSON beendet die Verbindung. Chrome und Edge nutzen
  dieselbe Rahmung für Native Messaging; die Erweiterung selbst sieht nur JSON-Objekte.
- Jede Nachricht ist ein JSON-Objekt `{ "v": 1, "t": <Typ>, … }` und wird mit einem strikten
  zod-Schema geprüft: unbekannte Typen und unbekannte Felder werden abgelehnt.
- Kryptris beantwortet jede Nachricht der Erweiterung mit genau einer Nachricht und sendet von
  sich aus nichts. Eine Antwort darf warten (etwa `app-confirm` auf den Klick auf „Verbinden“).
  Will Kryptris eine Verbindung beenden, ohne zu antworten, schließt es sie. So kann das Relay
  im Wechsel arbeiten (Abschnitt „Relay“).
- Binärwerte sind base64url ohne Auffüllung und werden kanonisch geprüft. Öffentliche Schlüssel
  sind rohe X25519-Werte (32 Bytes), Zufallswerte `nE` und `nA` 32 Bytes, die Kopplungs-ID 16
  Zufallsbytes.

### Kopplung (nur entsperrt, zweiseitig)

Beide Seiten erzeugen für jede Kopplung ein neues X25519-Schlüsselpaar und neue Zufallswerte.

1. Erweiterung → Kryptris: `pair-commit { h }` mit `h = SHA-256(extPub || nE)`. Die Erweiterung
   legt sich damit fest, bevor sie die Werte von Kryptris kennt.
2. Kryptris → Erweiterung: `pair-app { pairingId, appPub, nA }`. Kryptris zeigt den Dialog
   „Browser-Erweiterung verbinden?“: Es lässt die Taskleiste blinken statt den Fokus zu nehmen,
   der Dialog hat keine Standardschaltfläche, „Verbinden“ wird erst nach 1,5 Sekunden aktiv, und
   Eingabe oder Leertaste in dieser Zeit bewirken nichts. Die 1,5 Sekunden prüft auch Main: Es
   nimmt „Verbinden“ erst so lange nach dem Senden der Anfrage an den Renderer an, auch wenn ein
   Renderer früher antwortet; „Ablehnen“, Schließen und Escape lehnen sofort ab. Außerdem wird
   „Verbinden“ erst aktiv und von Main angenommen, wenn das `pair-confirm` aus Schritt 5 geprüft
   ist; bis dahin bleibt der Dialog mit dem Code offen und sagt, dass zuerst der Code in die
   Erweiterung gehört. Der Dialog hat
   ein Feld für den Browsernamen (höchstens 60 Zeichen, leer gilt „Browser“). Höchstens eine
   offene Kopplung zugleich, Ablauf nach zwei Minuten, Sperren bricht sie ab. Höchstens 5
   Kopplungsversuche in 10 Minuten: Jedes angenommene `pair-commit` zählt, auch wenn die
   Gegenstelle danach ohne `pair-reveal` abbricht; darüber antwortet Kryptris mit
   `error { RATE_LIMITED }`.
3. Erweiterung → Kryptris: `pair-reveal { extPub, nE }`. Kryptris prüft `h`; passt es nicht,
   bricht die Kopplung ab. Sonst antwortet es mit `pair-shown` (ohne Inhalt, unverschlüsselt und
   nicht authentisiert) und zeigt den Code.
4. Beide Seiten berechnen:

   ```text
   S      = X25519(eigener privater Schlüssel, öffentlicher Schlüssel der Gegenseite)
            (ein Ergebnis aus lauter Nullbytes wird abgelehnt)
   K_pair = HKDF-SHA-256(IKM = S, salt = nE || nA, info = 'kryptris-browser/1 pair', L = 32)
   code   = SHA-256('kryptris-pair-v1' || extPub || appPub || nE || nA):
            die ersten 8 Bytes als vorzeichenlose Zahl (Big Endian) modulo 1 000 000,
            mit führenden Nullen auf 6 Ziffern
   T      = 'kryptris-browser/1 transcript' || h || pairingId || appPub || nA || extPub || nE
   macE   = HMAC-SHA-256(K_pair, 'ext-confirm' || T)
   macA   = HMAC-SHA-256(K_pair, 'app-confirm' || T)
   ```

   Zeichenketten gehen als UTF-8 ein, alle übrigen Teile haben feste Längen. Kryptris zeigt den
   Code. **Der Benutzer tippt ihn in die Erweiterung** und klickt danach in Kryptris auf
   „Verbinden“.
   Die Erweiterung vergleicht den getippten Code mit ihrem eigenen. Bei Abweichung meldet sie einen
   Tippfehler und lässt den Code erneut eingeben; jeder andere Fehler beendet die Kopplung. Das
   erneute Eingeben gibt einem Angreifer in der Mitte keine weitere Chance, weil sich der Code, mit
   dem die Erweiterung vergleicht, innerhalb der Kopplung nicht ändert.

5. Erweiterung → Kryptris: `pair-confirm { mac: macE }`. Kryptris prüft den Wert; erst dann
   gibt der Dialog „Verbinden“ frei. Kryptris speichert die Kopplung erst, wenn der Wert stimmt
   **und** der Benutzer danach „Verbinden“ geklickt hat. Ein früherer Klick zählt nicht und
   schließt den Dialog nicht, damit der Code sichtbar bleibt.
6. Kryptris → Erweiterung: `app-confirm { mac: macA }`. Die Erweiterung prüft den Wert und
   speichert die Kopplung erst danach.

Die Erweiterung führt die Kopplung in einem eigenen Tab (`popup.html#pair`), nicht im Fenster an
ihrem Symbol: Chrome und Edge schließen dieses Fenster, sobald das Browserfenster den Fokus
verliert, und der Benutzer muss zu Kryptris wechseln, um den Code zu lesen und „Verbinden“ zu
klicken. Mit dem Fenster endete auch die Verbindung zum Relay und damit die Kopplung. Der Tab
übersteht den Wechsel; schließt der Benutzer ihn, endet die Kopplung.

Lehnt der Benutzer ab, läuft die Zeit ab oder ist schon eine Kopplung offen, antwortet Kryptris
mit `error { code }` (zum Beispiel `REJECTED`, `TIMEOUT`, `BUSY`) und vergisst alle Werte.

Was die Schritte leisten: Der Code ist **kein Geheimnis**; jeder, der die Nachrichten sieht, kann
ihn ausrechnen. Er sorgt dafür, dass beide Seiten dieselben Schlüssel sehen, und verlangt, dass der
Benutzer den echten Kryptris-Dialog vor Augen hat: Ein gefälschter Server ohne diesen Dialog
bekommt keine abgeschlossene Kopplung, weil der Benutzer keinen Code zum Eintippen hat. Durch die
Festlegung in Schritt 1 kann ein Angreifer in der Mitte seine Werte gegenüber der Erweiterung nicht
so lange variieren, bis beide Codes gleich sind. Kryptris selbst legt sich dagegen nicht fest: Wer
Kryptris gegenüber die Erweiterung spielt, kann den Code von Kryptris schon aus `pair-app`
ausrechnen, abbrechen und neu beginnen. Ihm bleibt deshalb je Kopplungsversuch in Kryptris eine
Chance von 1 zu 1 000 000, und die Zahl dieser Versuche ist begrenzt (Schritt 2); jeder Versuch
lässt außerdem die Taskleiste blinken. Ein solcher Angreifer muss die Pipe öffnen können, läuft
also als derselbe Benutzer und damit außerhalb des Modells. Der Klick in Kryptris sorgt umgekehrt dafür, dass keine Gegenstelle sich ungefragt koppeln kann. Die beiden
HMAC-Werte bestätigen den Schlüssel in beide Richtungen.

Gespeichert wird je Seite nur das gemeinsame Geheimnis `S` und die Kopplungs-ID: in Kryptris in den
geschützten Profilmetadaten (Namensraum `browser-pairings`, verschlüsselt mit dem Profilschlüssel,
zusammen mit dem Browsernamen aus dem Dialog), in der Erweiterung als nicht exportierbarer
`CryptoKey` in ihrer IndexedDB. Die privaten X25519-Schlüssel werden nach der Kopplung verworfen.
Im selben Namensraum liegt auch die Einstellung selbst; Ausschalten schreibt Einstellung und leere
Kopplungsliste deshalb in einem Schritt. Schlägt das Lauschen nach dem Einschalten fehl (etwa weil
der Name besetzt ist), setzt Kryptris die Einstellung wieder auf aus.

### Sitzung

Je Verbindung (je `find` und je `get`) handeln beide Seiten neue Sitzungsschlüssel aus:

1. Erweiterung → Kryptris: `hello { pairingId, nE }` mit neuem `nE`.
2. Kryptris → Erweiterung: `hello-ok { nA }` mit neuem `nA`, oder `error { code }`
   (`UNKNOWN_PAIRING`, `PAUSED`). Ein gesperrtes Kryptris lauscht nicht; sperrt es während einer
   Verbindung, schließt es sie ohne Antwort. Die Erweiterung zeigt in beiden Fällen „Kryptris ist
   gesperrt oder läuft nicht …“.
3. Beide Seiten berechnen:

   ```text
   OKM     = HKDF-SHA-256(IKM = S, salt = nE || nA, info = 'kryptris-browser/1 session', L = 64)
   k_e2a   = OKM[0..31]     Erweiterung → Kryptris
   k_a2e   = OKM[32..63]    Kryptris → Erweiterung
   nonce   = Richtung (1 Byte: 0x01 Erweiterung → Kryptris, 0x02 Kryptris → Erweiterung)
             || 3 Nullbytes || Zähler (8 Bytes, Big Endian)       = 12 Bytes
   AAD     = pairingId (16 Bytes) || Typ (UTF-8)
   ```

Unverschlüsselte Fehlermeldungen (`error`) sind nicht authentisiert; jede Gegenstelle kann sie
senden. Die Erweiterung zeigt sie deshalb nur als Hinweis an, löscht wegen ihnen nie eine
gespeicherte Kopplung (auch nicht bei `UNKNOWN_PAIRING`) und nimmt nach `hello-ok` nur noch
Umschläge an.

Jede weitere Nachricht ist ein Umschlag `{ "v": 1, "t": <Typ>, "n": <Zähler>, "ct": <base64url> }`
mit AES-256-GCM über das UTF-8-JSON des Inhalts (`ct` = Chiffrat || 16 Bytes Tag; Inhalt höchstens
40 KiB, damit der Umschlag in einen Rahmen passt). Der Zähler beginnt je Richtung und Sitzung bei 0
und steigt um genau 1. Ein kleinerer Zähler (Wiederholung oder falsche Reihenfolge), ein größerer
(Lücke) und ein falscher Tag beenden die Sitzung; danach nimmt sie nichts mehr an. Beide Seiten
öffnen die Umschläge einer Verbindung strikt nacheinander, und eine beendete Sitzung gibt auch einen
Umschlag nicht mehr heraus, der gerade entschlüsselt wird; Kryptris prüft vor jeder Antwort erneut,
ob es entsperrt ist und die Kopplung gilt. Jedes `hello` ergibt höchstens eine Sitzung. Weil beide
Seiten je Sitzung einen neuen Zufallswert beitragen, entsteht je Sitzung ein neuer Schlüssel, und
kein Nonce wiederholt sich unter demselben Schlüssel. Ein Server ohne `S` kann `hello-ok` zwar
senden, aber keinen gültigen Umschlag erzeugen und keinen lesen.

Statisches `S` und frische Zufallswerte ergeben gegenseitige Authentisierung, aber keine Forward
Secrecy: Wer später `S` aus Kryptris oder der Erweiterung erbeutet, könnte mitgeschnittene
Sitzungen entschlüsseln. Mitschneiden lässt sich eine lokale Pipe nur mit den Rechten des
Benutzers oder eines Administrators, also außerhalb des Modells.

### Anfragen

- `find { origin }` → `find-result { matches: [{ entryId, title, username }] }`, höchstens 20
  Treffer, nie Passwörter. Treffer sind Anmeldedaten-Einträge außerhalb des Papierkorbs, von
  deren Websites eine nach der Origin-Regel genau passt; jede Website eines Eintrags wird einzeln
  geprüft.
- `get { entryId, origin }` → `get-result { username, password }`. Erlaubt nur bis 60 Sekunden
  nach einem `find` derselben Kopplung für dieselbe Origin; Kryptris prüft die Origin dabei am
  Eintrag erneut.
- Abgelehnte Anfragen beantwortet Kryptris verschlüsselt mit `refused { code }` (zum Beispiel
  `NOT_HTTPS`, `NO_RECENT_FIND`, `NOT_FOUND`, `PAUSED`).
- Es gibt keine Nachricht zum Auflisten, Suchen, Schreiben oder Exportieren.

## Origin-Regel

Gefüllt wird nur bei **exakt gleicher Origin** aus Schema, Host und Port, und nur für `https`:

- Eintragsadressen werden mit `new URL()` normalisiert: Groß- und Kleinschreibung, IDN als Punycode
  (`bücher.example` wird `xn--bcher-kva.example`), Standardport 443 entfällt. Eine Adresse ohne
  Schema gilt als `https://…`, eine Angabe wie `localhost:8443` als Host mit Port.
- Ein abschließender Punkt am Host (`example.com.`) wird auf beiden Seiten gleich entfernt. Leere
  Namensteile (`example..com`, `example.com..`) werden abgelehnt.
- Abgelehnt werden: Adressen mit Benutzerinformation (`https://bank.example@evil.example`), andere
  Schemata (`http:`, `data:`, `file:`, `blob:`, `about:blank`, `about:srcdoc`, `javascript:`),
  die opake Origin `null` (zum Beispiel ein per CSP `sandbox` isoliertes Dokument), Leerzeichen
  innerhalb der Adresse und Adressen über 2 048 Zeichen.
- Keine Subdomain-Regel und keine Regel über die registrierbare Domain: `login.example.com` passt
  nicht zu `example.com`. So wird eine Lücke auf einer Subdomain nicht zum Zugriff auf die
  Anmeldedaten der Hauptseite, und Kryptris braucht keine Public Suffix List.
- Seiten über `http` bekommen nur den Hinweis „Diese Seite verwendet kein HTTPS.“ und werden nie
  gefüllt.

Die Erweiterung prüft die ganze Adresse des Tabs, bevor sie deren Origin nimmt: `new URL()` macht
aus `blob:https://bank.example/…` die Origin `https://bank.example` und lässt Benutzerinformation
weg, beides lehnt sie deshalb vorher ab. Sie füllt nur den obersten Frame (`frameIds: [0]`,
isolierte Welt), prüft unmittelbar vor dem Füllen `location.origin` erneut gegen die Origin der
Anfrage und die Adresse des Tabs, lehnt die opake Origin `null`, ein abgeschottetes Dokument (dort
ist `self.origin` `null`, während `location.origin` noch die Adresse zeigt) und ein Dokument ab,
das selbst nicht `https` ist (ein `blob:`-Dokument trägt die Origin der Seite, die es erzeugt hat),
füllt nur das sichtbare Passwortfeld und das Text- oder E-Mail-Feld davor, löst `input` und
`change` aus und sendet das Formular nie ab. Das Fenster der Erweiterung zeigt den Host in
Punycode, damit IDN-Doppelgänger auffallen. Kryptris selbst kann nicht prüfen, welche Seite der
Benutzer gerade sieht; die Origin-Prüfung in Kryptris schützt vor Fehlern der Erweiterung und vor
allem, was nicht `https` ist, nicht vor einer bösartigen Erweiterung (dafür Abschnitt „Grenzen,
Pause und Hinweise“).

## Grenzen, Pause und Hinweise

- Je Kopplung höchstens 30 `find` pro Minute sowie 3 `get` pro Minute und 30 pro Stunde. Die
  erste Anfrage über einer Grenze wird abgelehnt und **pausiert die Kopplung**, bis der Benutzer sie
  unter „Verbundene Browser“ mit „Wieder aktivieren“ freigibt. Mit zählt auch eine Anfrage, die wegen
  fremder Origin oder abgelaufenem `find`-Fenster abgelehnt wird.
- Die Zeitpunkte der Übergaben der letzten Stunde speichert Kryptris mit der Kopplung, jeweils bevor
  es die Antwort sendet. Die Grenzen für `get` gelten so auch über einen Neustart von Kryptris
  hinweg. Alle übrigen Zähler (`find`, abgelehnte `get`, Kopplungsversuche) stehen nur im
  Arbeitsspeicher und beginnen nach einem Neustart von vorn. Sperren setzt keinen Zähler zurück,
  „Wieder aktivieren“ alle.
- Jede Übergabe (jedes beantwortete `get`) meldet Kryptris als Windows-Hinweis „Kryptris hat
  Anmeldedaten an <Browsername> übergeben.“, ohne Host, damit keine Adresse im
  Benachrichtigungsverlauf von Windows landet. Windows zeigt den Hinweis nur, wenn es
  Benachrichtigungen zulässt (nicht bei „Nicht stören“ oder abgeschalteten Benachrichtigungen für
  Kryptris); verlässlich sind die Liste „Verbundene Browser“ und das Aktivitätsprotokoll.
- „Verbundene Browser“ zeigt die letzten Übergaben mit Host, nur im Arbeitsspeicher; Sperren und
  Beenden verwerfen die Liste.
- `find` erzeugt weder Hinweis noch Listeneintrag noch Protokolleintrag. Die Antwort enthält Titel
  und Benutzernamen der passenden Einträge, aber nie ein Passwort; begrenzt sind diese Anfragen
  nur durch die 30 `find` pro Minute.
- Das Aktivitätsprotokoll erhält „Anmeldedaten an Browser übergeben“ mit Eintrags-ID und
  Kopplungs-ID, ohne Adresse und ohne Browsernamen (Invariante 7 aus ADR 0001). Kryptris schreibt
  den Eintrag, bevor es die Antwort sendet, damit es keine Übergabe ohne Eintrag gibt. Endet die
  Verbindung dazwischen (Sperren, Trennen), steht der Eintrag im Protokoll, obwohl die Erweiterung
  nichts erhalten hat; Hinweis und Liste fehlen dann. Das Fehlerprotokoll enthält nur Fehlercodes.

## Kompromittiertes Store-Konto

Chrome und Edge installieren die Erweiterung unter Windows dauerhaft nur aus ihren Stores und
aktualisieren sie von dort selbstständig. Wer das Store-Konto übernimmt, kann ein Update
veröffentlichen, das die gespeicherte Kopplung nutzt und für beliebige Origins Anmeldedaten
anfordert und versendet; die Content-Security-Policy einer bösartigen Version schützt dann nicht
mehr. Ein solches Update kann ohne jeden Hinweis für jede Origin, die es errät, Titel und
Benutzernamen erfragen: bis zu 30 `find` pro Minute, also etwa 43 000 Origins am Tag, ohne dass die
Kopplung pausiert. So erfährt es, bei welchen Websites der Benutzer Konten hat und unter welchem
Namen. Das nimmt diese Stufe bewusst in Kauf. Dagegen:

- beide Konten mit Hardware-Zweitfaktor (Sicherheitsschlüssel) und einer eigenen Projekt-Mailbox;
- im Chrome Web Store „Verified CRX Uploads“: Jedes Update muss mit einem privaten Schlüssel
  signiert sein, den nur der Projektinhaber offline verwahrt. Edge-Add-ons dokumentiert dafür
  nichts Vergleichbares (Stand Dezember 2026, [browser-stores.md](../browser-stores.md)); dort
  schützt allein das gehärtete Konto vor einem bösartigen Update;
- als Schadensgrenze für Passwörter die Grenzen oben: höchstens 30 übergebene Passwörter pro
  Stunde, auch über einen Neustart hinweg, nur solange Kryptris entsperrt ist; Kryptris meldet
  jede Übergabe als Windows-Hinweis (sofern Windows Benachrichtigungen zulässt) und in „Verbundene
  Browser“. Die Grenzen verhindern den Abfluss nicht, sie begrenzen und zeigen ihn; für Titel und
  Benutzernamen aus `find` gilt nur die Grenze, angezeigt wird nichts. „Trennen“ beendet die
  Kopplung sofort.

Eine Bestätigung jeder einzelnen Übergabe in Kryptris ist bewusst nicht Teil dieser Stufe
(Einfachheit); sie bleibt eine mögliche Verschärfung.

## `allowed_origins` und Erweiterungs-ID sind keine Authentisierung

Das Host-Manifest nennt in `allowed_origins` die Erweiterungs-IDs, die das Relay starten dürfen:
in der Release-Variante nur die beiden Store-IDs (Chrome Web Store und Edge-Add-ons haben
verschiedene IDs), im Testbuild nur die Entwickler-ID unter eigenem Hostnamen. Ein Release-Build
aus einem Tag schlägt fehl, wenn die Entwickler-ID im Release-Manifest steht.

Diese Liste ist Browser-Politik, keine Authentisierung. Die ID einer Erweiterung folgt aus ihrem
öffentlichen Schlüssel, und jeder kann eine entpackte Erweiterung mit demselben öffentlichen
Schlüssel laden (Entwicklermodus), die dann dieselbe ID hat. Prozesse des Benutzers können die
Pipe außerdem ohne Browser öffnen. Authentisiert wird nur über die Kopplung.

## Nur in der installierten Version

Die Anbindung ist nur verfügbar, wenn `process.execPath` in `%LOCALAPPDATA%\Programs\<Produkt>\`
liegt und das NSIS-Deinstallationsprogramm daneben liegt, also bei der Installation für den
eigenen Benutzer am vorgeschlagenen Ort. Verglichen werden kanonische Pfade (lange Namen statt
der Kurznamen im 8.3-Format, Ziel eines Verbindungspunkts). Das Installationsprogramm bietet auch
eine Installation für alle Benutzer und einen selbst gewählten Ordner an. Die ZIP-Version und
diese beiden Fälle zeigen stattdessen: „Nur in der installierten Version: Die Browser-Anbindung
braucht Kryptris, mit dem Installationsprogramm für dein Benutzerkonto am vorgeschlagenen Ort
installiert, nicht die ZIP-Version.“

Gründe: Eine ZIP-Kopie lässt sich verschieben, mehrfach entpacken und löschen, ohne dass jemand
die Registry-Einträge aufräumt; sie würden dann auf ein fehlendes oder fremdes Relay zeigen. Nur
die Deinstallation der Installation für den eigenen Benutzer läuft im selben Benutzerkonto wie die
Registrierung und kann die Einträge zuverlässig entfernen.

Ausnahme ist der experimentelle Testbuild, den es nur als ZIP gibt: Er darf sich aus seinem
Ordner registrieren, damit der Projektinhaber die Anbindung vor der Freigabe prüfen kann. Er nutzt
dafür einen eigenen Hostnamen, eine eigene Pipe, einen eigenen Datenordner und nur die
Entwickler-ID; er ist nicht für echte Daten gedacht. Bis es eine Entwickler-ID gibt, ist die Liste
leer und der Testbuild registriert nichts.

## Registrierung, Update und Deinstallation

- **Registrierung:** Vor jedem Schreiben vergleicht Main den SHA-256-Wert des Relays mit dem Wert,
  der beim Bauen in `app.asar` eingetragen wurde. Dann schreibt es
  `%APPDATA%\<Datenordner>\browser\<Hostname>.json` (Pfad zum Relay der laufenden Installation)
  und die beiden HKCU-Schlüssel über `%SystemRoot%\System32\reg.exe` (`execFile`, keine Shell,
  keine neue Abhängigkeit).
- **Bei jedem Entsperren** (also auch beim ersten nach dem Start) schreibt Kryptris Manifest und
  Schlüssel erneut, solange die Einstellung an ist; das ist idempotent und repariert ein Update
  oder eine Reparatur. Vor dem Entsperren kennt Kryptris die Einstellung nicht, denn sie liegt in
  den geschützten Profilmetadaten; es gibt dafür keinen unverschlüsselten Zustand. Zeigt ein
  Schlüssel auf ein anderes Relay, warnt Kryptris im Hintergrund und registriert erst nach
  Bestätigung neu. Ist die Einstellung aus, zeigen die Schlüssel aber auf diese Installation,
  entfernt Kryptris sie beim Entsperren.
- **Ausschalten** entfernt Schlüssel und Manifest, schließt die Pipe und löscht alle Kopplungen.
- **Update:** `customUnInstall` in `build/installer.nsh` entfernt die Schlüssel nur unter
  `${IfNot} ${isUpdated}`; ein Update lässt sie stehen, das nächste Entsperren schreibt sie neu.
- **Laufende Relays:** `customInit` und `customUnInit` beenden `kryptris-browser-host.exe` des
  eigenen Benutzers mit `taskkill /F /IM … /FI "USERNAME eq …"`, damit eine gesperrte Datei weder
  Update noch Deinstallation blockiert; Relays anderer angemeldeter Benutzer bleiben. Die Relays
  sind zustandslos und kurzlebig; trifft das auch das Relay einer anderen Installation, kostet das
  höchstens einen wiederholten Klick in der Erweiterung.
- **Deinstallation** entfernt die Schlüssel. Kopplungen in der Erweiterung bleiben bis zum
  Entfernen der Erweiterung liegen, sind ohne Kryptris aber nutzlos. Die Deinstallation einer
  Installation für alle Benutzer registriert nichts und entfernt nichts: Sie läuft mit
  Administratorrechten, womöglich unter einem anderen Konto, dessen eigene Schlüssel bleiben.

## Kein Netzwerk

Kryptris baut auch für die Anbindung keine Netzwerkverbindung auf. Die Pipe nimmt nur lokale
Verbindungen an. Den eigenen Seiten und dem Service Worker der Erweiterung verbietet ihre
Content-Security-Policy jede Anfrage. Die Funktion, die sie zum Füllen in die Seite einschleust
(`chrome.scripting.executeScript`), läuft dagegen im Netzwerkkontext der Seite; für sie gilt die
Richtlinie nicht. Dass auch sie keine Anfrage sendet, sichern nur Bau und Tests:

- `scripts/check-extension.mjs` prüft, dass der gesamte Code der Erweiterung weder `fetch`,
  `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `importScripts`, `import()`,
  `window.open`, `new Image`, Worker, `document.cookie`, `caches`, Navigation über `location`,
  `submit()` oder `click()` noch `http(s)`-Adressen (auch maskiert oder ohne Schema; außer drei
  JSON-Schema-Kennungen aus zod, die nur als Text im Code stehen), `chrome.storage` oder
  Nachrichten von außen oder zwischen ihren eigenen Teilen (`onMessageExternal`,
  `onConnectExternal`, `runtime.onMessage`, `runtime.onConnect`, `sendMessage`) enthält. Von
  `chrome` sind nur die Aufrufe erlaubt, die die Erweiterung braucht; `tabs.create` nur für den
  eigenen Kopplungs-Tab.
- Diese Liste verbietet nur Bekanntes. Für die beiden Funktionen, die in die Seite gehen, prüft
  `tests/unit/extension-page.test.ts` deshalb umgekehrt: Ihr Quelltext darf nur Namen aus einer
  festen Liste enthalten.

Der Browser selbst fragt beim Store nach Updates der Erweiterung, wie bei jeder Store-Erweiterung;
diese Anfrage stellt der Browser, nicht Kryptris, und sie enthält keine Tresordaten.

## Wann eine Kopplung endet

| Ereignis                                            | Wirkung auf die Kopplungen                                    |
| --------------------------------------------------- | ------------------------------------------------------------- |
| „Trennen“ unter „Verbundene Browser“                | diese Kopplung entfällt sofort, offene Sitzungen enden        |
| Einstellung ausschalten                             | alle Kopplungen entfallen                                     |
| Grenze überschritten                                | Kopplung pausiert, bis „Wieder aktivieren“                    |
| Wiederherstellung mit Wiederherstellungsschlüssel   | alle Kopplungen entfallen                                     |
| Backup-Wiederherstellung                            | alle Kopplungen entfallen, auch die aus dem Backup            |
| Sperren, automatische Sperre, Standby, Programmende | bleiben; Pipe geschlossen, Sitzungen und `find`-Fenster enden |
| Master-Passwort ändern                              | bleiben (die Kopplung ist kein Entsperrweg)                   |

Die Kopplungen liegen in den geschützten Profilmetadaten und damit auch in Backups. Wer ein Backup
öffnen kann, hat ohnehin den ganzen Tresor; die Regel für die Backup-Wiederherstellung verhindert,
dass eine getrennte Kopplung mit einem älteren Backup zurückkehrt.

## Folgen

- Sicherheit: eine bewusste, abschaltbare Abschwächung. Anmeldedaten verlassen Kryptris auf einem
  neuen Weg, aber nur auf eine Anfrage der gekoppelten Erweiterung, nur für die exakte
  `https`-Origin und nur entsperrt; Passwort-Übergaben sind begrenzt und sichtbar, Titel und
  Benutzernamen aus `find` nur begrenzt. Gegen Schadsoftware mit den Rechten des Benutzers hilft
  das nicht (unverändert außerhalb des Modells).
- Neue Binärdatei `kryptris-browser-host.exe` je Architektur, unsigniert bis zur Signatur über die
  SignPath Foundation (F4); die Release-Pipeline prüft ihre SHA-256-Werte, Main prüft sie vor dem
  Registrieren.
- Das native Modul erhält den Pipe-Server und dafür weitere Funktionen des `windows`-Crates;
  `unsafe` bleibt auf das Modul `win32` beschränkt (`src/win32.rs` mit `src/win32/pipe.rs`,
  [ADR 0010](adr-0010-native-rust-components.md)).
- Keine neue npm-Abhängigkeit, keine Public Suffix List. Die Erweiterung enthält außer zod keinen
  Fremdcode.
- Die Erweiterung ist ein eigenes Release-Artefakt (ZIP für die Stores), ihre Veröffentlichung ein
  eigener Schritt des Projektinhabers.

## Nachweise (vorgesehen)

- Unit `browser-protocol`: Rahmen und Grenzen, strikte Schemas, Kopplung zwischen der gemeinsamen
  Umsetzung und einer zweiten mit `node:crypto` in beiden Rollen, falscher Code, vertauschte
  Schlüssel und ein gefälschter Server ohne Kopplung, Wiederholung, Lücke und falsche Reihenfolge,
  ein doppeltes `hello-ok`, gleichzeitiges Öffnen und Beenden während des Entschlüsselns, jeder
  Fall der Origin-Regel.
- `cargo test` des Relays (Rahmen, Grenzen, Wechsel, SHA-256, Pipe-Name) unter Linux und Windows;
  `scripts/build-native.mjs --browser-host` prüft Konsolen-Subsystem, Maschinentyp und eine
  Allowlist der importierten System-DLLs (keine Netzwerk-DLL). Windows-CI: Das echte Relay öffnet
  die Pipe nur mit Identifikationsstufe (`ImpersonateNamedPipeClient` liefert
  `SecurityIdentification`, ein Client ohne diese Angabe zum Vergleich `SecurityImpersonation`),
  reicht im Wechsel durch und endet mit den Exit-Codes oben; der
  Pfad `\\localhost\pipe\…` wird abgelehnt (zum Vergleich öffnet derselbe Pfad eine Pipe ohne
  `PIPE_REJECT_REMOTE_CLIENTS`), ein zweiter Server mit demselben Namen scheitert, Clients, die ihr
  Handle nach dem Trennen offen lassen, halten weder Instanzen noch den Namen, und der Pipe-Server
  übersteht Stoppen bei blockiertem Lesen und Prozessende mit offener Pipe, jeweils mit Zeitgrenze
  in einem eigenen Prozess.
- Integration `browser-bridge` mit einer nachgebildeten Pipe über `node:net`
  (`src/e2e-support`, Unix-Socket, unter Windows eine Named Pipe): gesperrt, unbekannte und pausierte Kopplung, falsche Origin, Subdomain,
  `http`, abgelaufenes `find`-Fenster und überschrittene Grenzen liefern nie Anmeldedaten;
  `FEATURE_DISABLED` bei ausgeschaltetem Schalter.
- Playwright unter Linux mit Chromium, der entpackten Testvariante und einem Host-Ersatz in Node,
  der an den echten `BrowserBridgeService` weiterreicht (`tests/e2e/extension.spec.ts`, CI-Job
  `e2e-extension`, Deutsch und Englisch). Das Fenster öffnet der Test über seine Adresse; den
  echten Klick auf das Symbol und damit `activeTab` kann Playwright nicht auslösen, das prüft die
  Handabnahme. Die Kopplung läuft im eigenen Tab zu Ende, nachdem das Fenster geschlossen und ein
  anderer Tab vorn ist; dass ein echtes Fenster beim Wechsel zu Kryptris schließt und der Tab
  bleibt, prüft ebenfalls die Handabnahme.
- Playwright unter Windows (`tests/e2e/extension-windows.spec.ts`, Job `native-x64`): Der Test
  schreibt den Host unter `Google\Chrome`, `Chromium` und `Google\Chrome for Testing` in HKCU;
  Chrome for Testing findet das echte Relay der Testvariante über `Chromium` (den Schlüssel von
  Google Chrome liest es nur, wenn dieser fehlt), das Relay reicht an den nativen Pipe-Server
  durch.
  Kopplung, Suche und Füllen laufen je einmal mit `NativeHostsExecutablesLaunchDirectly` 0 und 1
  unter `HKCU\Software\Policies`. Dass das Relay wirklich in der geprüften Startart lief, sieht
  der Test von außen am Elternprozess (`cmd.exe` unter `chrome.exe` oder `chrome.exe`); das
  ausgelieferte Relay enthält dafür nichts. Nur x64: Playwright bringt Chromium für Windows nur als
  x64 mit; das arm64-Relay prüft `pipe-smoke` am Pipe-Server.
- UI `browser-bridge` (Einstellung, Dialog mit Sperrzeit und abgefangenen Tasten, Liste,
  Rückfrage vor dem Umstellen) und Integration `browser-bridge` über den Controller (Kanäle,
  Hinweis in der Sprache der Oberfläche, Protokoll ohne Adresse). Playwright in Electron
  (`tests/e2e/browser-bridge.spec.ts`): im Release-Build nichts sichtbar und keine Pipe, in
  `dist-e2e-flags` Kopplung über den Dialog mit einer nachgebildeten Pipe, Suche, Übergabe,
  Trennen und Sperren.
- Handabnahme in Chrome und Edge auf echten Anmeldeseiten ([docs/acceptance.md](../acceptance.md)).
