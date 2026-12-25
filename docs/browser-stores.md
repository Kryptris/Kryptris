# Browser-Erweiterung in den Stores

Anleitung für den Projektinhaber: Konten, Einträge und Texte für die Kryptris-Erweiterung im Chrome
Web Store und bei Edge-Add-ons ([ADR 0012](architecture/adr-0012-browser-bridge.md)). Der Ablauf
für jede Version steht in [release.md](release.md#browser-erweiterung-veröffentlichen).

## Stand und Grenzen

Stand: 21. Dezember 2026, nach den Seiten der Stores von diesem Tag. Die Stores ändern Felder und
Regeln oft; was hier „nicht bestätigt“ heißt, steht auf keiner Seite von Google oder Microsoft und
muss im Dashboard nachgesehen werden. Die Entscheidungen des Projektinhabers vom 22. Dezember 2026
stehen in den Schritten und im Abschnitt „Entscheidungen und offene Fragen“.

Diese Anleitung schaltet nichts ein. In der Release-Variante bleiben `BROWSER_BRIDGE_AVAILABLE`
aus und `BROWSER_EXTENSION_IDS` leer (`scripts/write-features.mjs`), bis beide Store-IDs bekannt
sind und die Handabnahme in [acceptance.md](acceptance.md#browser-anbindung--chrome-und-edge)
bestanden ist. Bis dahin kann keine veröffentlichte Kryptris-Version mit der Erweiterung aus den
Stores sprechen; auch die Prüfer der Stores können sie nicht vollständig testen (Abschnitt
„Entscheidungen und offene Fragen“, S1).

## Vorbereitung

- Eine eigene Projekt-Mailbox für beide Konten, keine private Adresse. Beim Chrome Web Store lässt
  sich die Adresse des Kontos später nicht mehr ändern. Dieselbe Adresse ist auch das
  Microsoft-Konto, dem das Edge-Konto in Partner Center gehört (Entscheidung S4).
- Zwei FIDO2-Sicherheitsschlüssel: einer für den Alltag, einer als Reserve an einem anderen Ort.
- Ein Windows-PC ohne Netzwerk mit Chrome und `openssl` (Git für Windows bringt es mit) für den
  Signaturschlüssel von „Verified CRX Uploads“, dazu zwei verschlüsselte Datenträger für dessen
  Sicherungen.
- Das Paket: `Kryptris-<v>-browser-extension.zip` aus Release 2.1.0 oder später, geprüft mit
  `SHA256SUMS.txt` (Entscheidung des Projektinhabers), und nicht das ZIP eines Probebaus. Das Paket
  muss die Symbole in `icons/` enthalten. Die Version im Manifest ist die aus `package.json`. Jeder
  spätere Upload braucht eine höhere Version als der vorige, in beiden Stores ([Chrome][cws-update],
  [Edge][edge-update]); dieselbe Version lässt sich nicht ein zweites Mal hochladen.
- Die Datenschutzerklärung [browser-extension-privacy.md](browser-extension-privacy.md) muss auf
  `main` bei GitHub stehen, bevor die Einträge eingereicht werden: Beide Stores verlangen ihre
  Adresse, und Edge prüft, ob Adressen erreichbar sind ([Neuerungen][edge-notes]).
- Die Seite für die Prüfer [browser-extension-review.md](browser-extension-review.md) muss ebenso
  auf `main` stehen, mit Kryptris 2.2.0, dem ersten Release mit eingeschalteter Anbindung (S1,
  Fortsetzung): Die Hinweise für die Prüfer verlinken sie (Abschnitt „Texte“).

## Chrome Web Store: Konto

1. Im [Developer Dashboard](https://chrome.google.com/webstore/devconsole) mit dem Google-Konto
   der Projekt-Mailbox anmelden, den Bedingungen zustimmen und die einmalige Gebühr von 5 US-Dollar
   zahlen ([Registrierung][cws-register], [Gebühr][cws-roles]).
2. Account: „Publisher name“ (öffentlich sichtbar unter „Offered by“) „Kryptris“ eintragen, wie
   in [extensions.md](extensions.md) unter „Entscheidung F3“ festgelegt, und die Kontakt-Adresse
   über den zugeschickten Link bestätigen ([Konto][cws-account]).
3. Bestätigung in zwei Schritten für das Google-Konto einschalten; ohne sie lässt der Store weder
   eine Veröffentlichung noch ein Update zu ([2SV][cws-2sv]). Die beiden Sicherheitsschlüssel
   eintragen und schwächere Wege (SMS, Anruf) entfernen, soweit Google das erlaubt. Der Store
   selbst schreibt keine bestimmte Art vor.
4. Erklärung nach EU-Recht abgeben; sie ist Pflicht: **„Non-Trader“** (Entscheidung S2). Bei
   „Trader“ stünden Name, per SMS bestätigte Telefonnummer und Anschrift öffentlich auf der Seite
   der Erweiterung ([Trader][cws-trader]).
5. Unter Account die Benachrichtigungen per E-Mail für „published“ und „staged“ einschalten;
   Ablehnungen kommen ohnehin ([Veröffentlichen][cws-publish]).

Neue Publisher dürfen zunächst höchstens zwei Erweiterungen veröffentlichen
([Veröffentlichen][cws-publish]). Weitere Personen lädt man als Mitglieder mit einer Rolle ein,
nicht über ein zweites Konto ([Mitglieder][cws-members]).

## Chrome Web Store: Element anlegen und ID

1. „Add new item“ und das ZIP hochladen. Damit hat das Element seine ID, schon als Entwurf und vor
   jeder Prüfung ([key][cws-key], [Veröffentlichen][cws-publish]). Die ID steht im Dashboard als
   „Item ID“: 32 Buchstaben von a bis p. Seit August 2026 prüft der Store das Paket schon beim
   Hochladen mit automatischen Installationstests ([Prüfung 2026][cws-review-2026]).
2. „View public key“ (Reiter Package) zeigt den Schlüssel, aus dem Chrome die ID des Elements
   ableitet. Er kommt nie ins Paket und nie ins Repository, nur in die Abnahmekopie
   ([acceptance.md](acceptance.md#abnahmekopie-der-erweiterung)). Nicht verwechseln mit dem eigenen
   Schlüssel aus Schritt 3. Ob der Store ein Paket mit `key` ablehnt, ist nicht bestätigt und spielt
   keine Rolle: Das Paket trägt nie `key` (ADR 0012).
3. „Verified CRX Uploads“ einschalten (Reiter Package, Abschnitt „Verified CRX Uploads“, „Opt
   In“). Den Schlüssel dafür auf dem PC ohne Netzwerk erzeugen ([Update][cws-update]):

   ```sh
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out kryptris-cws.pem
   openssl rsa -in kryptris-cws.pem -pubout
   ```

   Die Ausgabe des zweiten Befehls (`-----BEGIN PUBLIC KEY-----` …) ins Dashboard einfügen. Das geht
   schon für einen nie veröffentlichten Entwurf (Projektinhaber, 22.12.2026). Danach nimmt der Store
   nur noch CRX-Pakete an, die mit diesem Schlüssel signiert sind. Wie man das wieder ausschaltet
   und wie es mit „Rollback“ zusammenspielt, ist nicht bestätigt.

4. `kryptris-cws.pem` nie ins Repository, in GitHub-Secrets, auf einen Runner oder in ein
   Google-Konto. Zwei Sicherungen auf den verschlüsselten Datenträgern. Geht der Schlüssel
   verloren, hilft nur der Support des Stores, und der Ersatz kann bis zu einer Woche dauern
   ([Update][cws-update]).
5. Für jedes Update auf dem PC ohne Netzwerk: das geprüfte ZIP in einen Ordner entpacken und
   nichts daran ändern, dann im Ordner von Chrome (meist der folgende; die Pfade unter `C:\pack`
   sind Beispiele für den entpackten Ordner und den Schlüssel)

   ```bat
   cd "C:\Program Files\Google\Chrome\Application"
   chrome.exe --pack-extension=C:\pack\kryptris-<v> --pack-extension-key=C:\pack\kryptris-cws.pem
   ```

   Chrome schreibt `C:\pack\kryptris-<v>.crx`; diese Datei mit „Upload New Package“ hochladen
   ([Update][cws-update]). Die CRX-Datei hat eine eigene ID aus diesem Schlüssel. Sie wird nirgends
   verwendet; der Store signiert das Paket mit seinem eigenen Schlüssel neu, die ID des Elements
   bleibt ([Verified CRX Uploads][cws-verified]).

   Nur aus dem geprüften Release-ZIP packen, nie aus der Abnahmekopie; vor dem Packen gibt
   `Select-String '"key"' <Ordner>\manifest.json` nichts aus.

## Chrome Web Store: Eintrag

- Store listing ([Eintrag][cws-listing]): Beschreibung je Sprache (Abschnitt „Texte“), Kategorie
  „Privacy & Security“, Sprache, Symbol 128 × 128, Screenshots je Sprache, „Support URL“
  `https://github.com/Kryptris/Kryptris/issues`, „Homepage URL“
  `https://github.com/Kryptris/Kryptris`. Für jeden Ordner in `_locales` (de, en) gibt es einen
  eigenen Eintrag; Name und Kurzbeschreibung kommen aus dem Manifest und lassen sich im Dashboard
  nicht ändern.
- Privacy ([Datenschutz-Reiter][cws-privacy]): Abschnitt „Texte“.
- Distribution ([Verteilung][cws-distribution]): Visibility **Unlisted**, alle Regionen.
  „Unlisted“ heißt: kein Eintrag in der Suche, aber jeder mit dem Link kann installieren. Es gelten
  dieselben Regeln und dieselbe Prüfung wie bei „Public“.
- Test instructions: Hinweise für die Prüfer (Abschnitt „Texte“).
- Vor dem Einreichen „publish automatically“ abwählen; nach der Freigabe bleiben 30 Tage zum
  Veröffentlichen ([Veröffentlichen][cws-publish]). Bis zum Einreichen bleibt das Element ein
  Entwurf; eingereicht wird nach Entscheidung S1.
- Die Prüfung dauert meist einige Tage, manchmal einige Wochen; nach drei Wochen den Support
  fragen ([Prüfung][cws-review]).

## Edge-Add-ons

Konto ([Registrierung][edge-register]):

1. In Partner Center (Programm „Microsoft Edge“) mit dem Microsoft-Konto der Projekt-Mailbox
   anmelden (Entscheidung S4); Geschäfts- oder Schulkonten gehen nicht. Die Registrierung ist
   kostenlos. Ob ein Microsoft-Konto auf der Adresse der Projekt-Mailbox als Primary Owner
   angenommen wird, ist nicht bestätigt (Microsoft nennt nur Adressen bei outlook.com, live.com und
   hotmail.com).
2. Kontotyp **„Individual“** (Einzelperson, Entscheidung S3). Er lässt sich später nicht ändern,
   das Land ebenso nicht. „Company“ bräuchte Unterlagen und eine Prüfung von einigen Tagen bis
   Wochen.
3. „Publisher display name“ (höchstens 50 Zeichen, öffentlich sichtbar): „Kryptris“, wie in
   [extensions.md](extensions.md) unter „Entscheidung F3“ festgelegt.
4. Dem „Microsoft Store App Developer Agreement“ zustimmen.
5. Für das Microsoft-Konto die Sicherheitsschlüssel als Passkey eintragen ([Passkeys][ms-pk]). Ob
   die Pflicht zur Mehrfaktor-Anmeldung von Partner Center für ein reines Edge-Konto gilt, ist nicht
   bestätigt.
6. Keine Zugangsdaten unter „Publish API“ anlegen: Die Uploads laufen von Hand.

Erweiterung anlegen ([Veröffentlichen][edge-publish]):

1. „Create new extension“ und dasselbe ZIP unverändert hochladen. Edge-Add-ons dokumentiert nichts
   wie „Verified CRX Uploads“; der Store baut das CRX selbst. Hier schützt also nur das gehärtete
   Konto vor einem bösartigen Update.
2. Availability: Visibility **Hidden**, Markets alle. „Hidden“ heißt: nicht in Suche und Übersicht,
   installierbar nur über den Link. Für „Hidden“ nennt Microsoft keine Ausnahme von der Prüfung.
3. Properties: Kategorie **„Productivity“** (Pflicht, Entscheidung S8), „Support contact“
   `https://github.com/Kryptris/Kryptris/issues`, „Website“ `https://github.com/Kryptris/Kryptris`.
4. Privacy: Abschnitt „Texte“; Edge fragt dieselben Punkte wie Chrome.
5. Store listings, je Sprache (de, en): Beschreibung (mindestens 250, höchstens 10 000 Zeichen),
   Logo 300 × 300, Screenshots, kleine Kachel 440 × 280. Name und Kurzbeschreibung kommen aus
   dem Manifest.
6. „Notes for certification“: Hinweise für die Prüfer (Abschnitt „Texte“). Ohne vollständige
   Testschritte kann die Prüfung scheitern ([Richtlinien][edge-policies], 1.3).
7. Die Prüfung dauert bis zu sieben Arbeitstage. Ein neuer Upload während der Prüfung startet sie
   neu ([Update][edge-update]).

**Die Edge-ID.** Sie ist die 32 Buchstaben lange ID am Ende der Adresse der Erweiterung im Store,
nicht die „Product ID“ (eine GUID unter „Extension identity“) und nicht die zwölfstellige „Store
ID“ ([Eigentümerwechsel][edge-transfer]). Nach dem Hochladen des Entwurfs unter „Extension identity“
nachsehen, ob sie dort schon steht. Wann Partner Center sie zeigt, ist nicht bestätigt
([Native Messaging][edge-nm], Frage S5). Steht sie nicht da, ist sie nach der Prüfung
als „Hidden“ der letzte Teil der Store-Adresse.

## Texte

Diese Texte machen keine Sicherheitsaussage, die nicht schon in der markierten
`extensionDescription` der Erweiterung, im README unter [Datenschutz](../README.md#datenschutz) oder
in ADR 0012 steht. Wer dort eine Aussage ändert, ändert sie auch hier, in der
[Datenschutzerklärung](browser-extension-privacy.md), auf der
[Seite für die Prüfer](browser-extension-review.md) und in den Stores. Name und Kurzbeschreibung
kommen aus `_locales` (`extensionName`, `extensionDescription`, höchstens 132 Zeichen; jetzt 129 auf
Deutsch und 130 auf Englisch).

In den Kästen sind lange Absätze nur für diese Datei umbrochen. Beim Einfügen bildet jeder
Absatz eine Zeile; die Zeichenzahlen gelten so.

### Beschreibung (beide Stores, je Sprache)

Edge verlangt mindestens 250 Zeichen. Der Chrome Web Store zählt Wiederholungen eines Stichworts
als Spam, wenn es mehr als fünfmal vorkommt ([Richtlinien][cws-policies]); „Kryptris“ steht
deshalb höchstens fünfmal darin, die Adresse mitgezählt.

Deutsch (1052 Zeichen):

```text
Diese Erweiterung trägt Anmeldedaten aus Kryptris in die Website ein, die du gerade ansiehst.
Kryptris ist ein lokaler, vollständig offline nutzbarer Passwort-Manager für Windows.

So funktioniert es: Auf einer Anmeldeseite mit https klickst du auf das Symbol der Erweiterung
oder drückst Strg+Umschalt+L. Die Erweiterung fragt das Programm auf diesem PC nach Einträgen für
genau diese Adresse und zeigt deren Titel und Benutzernamen. Nach deiner Auswahl trägt sie
Benutzernamen und Passwort ein; passt beim Tastenkürzel genau ein Eintrag, trägt sie ihn direkt
ein. Das Formular schickt sie nicht ab.

Voraussetzung: die Windows-App Kryptris (https://github.com/Kryptris/Kryptris) mit eingeschalteter
Browser-Anbindung unter Einstellungen › Sicherheit. Beim ersten Mal verbindest du die Erweiterung
einmal mit einem Code, den die App anzeigt. Ohne die App füllt die Erweiterung nichts aus.

Die Erweiterung stellt selbst keine Netzwerkanfragen. Sie spricht nur über Native Messaging mit
der App auf demselben PC, und nur, solange die App entsperrt ist.
```

Englisch (966 Zeichen):

```text
This extension fills login details from Kryptris into the website you are viewing. Kryptris is a
local password manager for Windows that works fully offline.

How it works: on a login page with https, click the extension's icon or press Ctrl+Shift+L. The
extension asks the app on this PC for entries for exactly this address and shows their titles and
usernames. After you choose one, it fills in the username and password; if exactly one entry
matches when you press the shortcut, it fills that one in directly. It does not submit the form.

Requirement: the Windows app Kryptris (https://github.com/Kryptris/Kryptris) with the browser
connection switched on under Settings › Security. The first time, you connect the extension once
with a code that the app shows. Without the app, the extension fills in nothing.

The extension makes no network requests itself. It only talks to the app on the same PC through
native messaging, and only while the app is unlocked.
```

### Datenschutz-Felder (beide Stores, auf Englisch)

Die Felder gibt es je Erweiterung nur einmal; die Prüfer lesen Englisch. Die deutschen Fassungen
dienen nur dem Verständnis.

Single purpose:

```text
Fills logins stored in the Kryptris desktop app on this PC into the website open in the current
tab, when the user clicks the toolbar icon or presses the shortcut.
```

(Trägt Anmeldedaten aus der Kryptris-App auf diesem PC in die Website im aktuellen Tab ein, wenn
der Benutzer auf das Symbol klickt oder das Tastenkürzel drückt.)

Begründung `nativeMessaging`:

```text
Talks only to the Kryptris desktop app installed on this PC (native messaging host
org.kryptris.browser): it asks for the logins of the current site and receives the one the user
chose, or the only matching one when the shortcut is used. This is the extension's only channel;
it makes no network requests.
```

(Spricht nur mit der auf diesem PC installierten Kryptris-App: fragt nach den Anmeldedaten der
aktuellen Website und erhält den gewählten Eintrag, beim Tastenkürzel den einzigen passenden. Der
einzige Kanal der Erweiterung; keine Netzwerkanfragen.)

Begründung `activeTab`:

```text
Gives access to the current tab only after the user clicks the toolbar icon or presses the
shortcut, to read the tab's https origin and fill its login form. The extension requests no host
permissions.
```

(Zugriff auf den aktuellen Tab erst nach Klick oder Tastenkürzel, um seine https-Origin zu lesen
und sein Anmeldeformular zu füllen. Keine Host-Berechtigungen.)

Begründung `scripting`:

```text
Runs two functions in that tab, only under the activeTab grant and only in its top frame. First a
small check: it reads the page's origin, whether the frame is sandboxed or nested, and whether
the page has exactly one visible password field. Then, for the entry the user chose (or the only
matching one when the shortcut is used), the fill function: it checks the page's origin again and
puts the username and password into the login fields. It does not submit the form.
```

(Führt zwei Funktionen in diesem Tab aus, nur mit der Erlaubnis von activeTab und nur im obersten
Frame. Zuerst eine kleine Prüfung: liest die Origin der Seite, ob der Frame isoliert oder
eingebettet ist und ob die Seite genau ein sichtbares Passwortfeld hat. Dann, für den gewählten
Eintrag (beim Tastenkürzel den einzigen passenden), die Füllfunktion: prüft die Origin erneut und
trägt Benutzername und Passwort ein. Kein Absenden.)

Remote code: „No, I am not using remote code“.

Data usage: Ob eine Übergabe nur an ein Programm auf demselben PC als Erhebung zählt, ist nicht
bestätigt. Google verlangt die Angaben auch für Daten, die nur lokal verarbeitet werden
([FAQ Nutzerdaten][cws-user-data], Frage 3), zählt Anmeldedaten ausdrücklich dazu (Frage 4) und
verlangt dann auch eine Datenschutzerklärung (Frage 14). Deshalb die vorsichtige Antwort
(Entscheidung S6); alle drei Arten verarbeitet die Erweiterung nur lokal auf dem PC:

- ankreuzen: „Personally identifiable information“ (Benutzernamen der passenden Einträge, die das
  Fenster zeigt; Google zählt Benutzernamen dazu, [FAQ Nutzerdaten][cws-user-data], Frage 4),
  „Authentication information“ (Benutzername und Passwort des Eintrags, der eingetragen wird) und
  „Web history“ (nur die Origin des aktiven Tabs im Moment des Klicks);
- alle drei Bestätigungen ankreuzen (kein Verkauf und keine Weitergabe außerhalb des Zwecks, keine
  Nutzung für fremde Zwecke, keine Bonitätsprüfung); der genaue Wortlaut im Dashboard ist nicht
  bestätigt;
- Privacy policy URL:
  `https://github.com/Kryptris/Kryptris/blob/main/docs/browser-extension-privacy.md`
  ([Datenschutzerklärung](browser-extension-privacy.md); sie enthält die Erklärung zu „Limited
  Use“, die Google auf einer Seite der Erweiterung verlangt, [Limited Use][cws-limited-use]);
- nicht ankreuzen: die Kategorie „Other user data“, die im Januar 2027 dazukommt. Sie gilt nach
  Google für Daten, die die Erweiterung vom Gerät überträgt („transmits … off-device“,
  [Dezember 2026][cws-dec-2026]), und passt also nicht, solange die Erweiterung nichts vom PC
  überträgt.

Im Januar 2027 stellt der Chrome Web Store den Reiter Privacy um. Nach einer Übergangszeit von
vier Wochen verlangt er bei jedem Einreichen und Update eine Angabe (mindestens eine Kategorie oder
„I do not collect any user data“) und eine gültige Adresse der Datenschutzerklärung. Den genauen
Termin nennt eine E-Mail im Januar ([Dezember 2026][cws-dec-2026]).

### Hinweise für die Prüfer (Chrome „Test instructions“, Edge „Notes for certification“)

Die vollständigen Testschritte stehen auf Englisch in
[browser-extension-review.md](browser-extension-review.md): Testbuild, Schritte vom Installieren
bis zum Ausfüllen, die Meldungen der Erweiterung und die Aussage zum Netzwerk. Das Feld „Test
instructions“ des Chrome Web Store nimmt höchstens 500 Zeichen (Angabe des Projektinhabers
vom 22.12.2026); in beide Felder kommt deshalb nur der folgende Hinweis mit dem Link auf diese
Seite, bei Edge unter „Notes for certification“ derselbe Text.

Englisch (285 Zeichen, eine Zeile):

```text
Needs the Kryptris desktop app (a local password manager) on the same Windows PC. No network
requests; the only channel is native messaging to the host org.kryptris.browser. Test build and
full test steps: https://github.com/Kryptris/Kryptris/blob/main/docs/browser-extension-review.md
```

Die Seite nennt noch keinen Testbuild, sondern sagt, dass er noch nicht veröffentlicht ist. Vor dem
Einreichen ersetzt der Projektinhaber dort im Abschnitt „Test build of Kryptris“ den zitierten
Hinweis „Not available yet“ durch Version und Download-Adresse von Kryptris 2.2.0, sobald es
veröffentlicht ist (S1, Fortsetzung, unter
[Entscheidungen und offene Fragen](#entscheidungen-und-offene-fragen)), und den Satz davor über
die veröffentlichten Versionen durch „Kryptris 2.2.0 and later can connect to the extension.“; das
Datum unter „As of“ schreibt er neu. Dabei prüft er die Beispielseite in Schritt 3
(`https://github.com/login`, abgemeldet): Sie muss genau ein sichtbares Passwortfeld haben, sonst
nennt er eine andere öffentliche https-Anmeldeseite. Die Seite muss mit diesem Stand auf `main` bei
GitHub stehen, bevor eingereicht wird: Die Prüfer lesen sie über den Link.

## Bilder

Die Bilder liegen nicht im Repository. Der Projektinhaber erhält die sieben Dateien getrennt von
dieser Anleitung, als Anhang bei der Übergabe, und bewahrt sie bis zum Einreichen auf.

Symbol und Logo lassen sich jederzeit neu erzeugen: `chrome-icon-128.png` ist
`extension/icons/icon-128.png`. Alle Symbole in `extension/icons/` rendert
`node scripts/generate-extension-icons.mjs` aus `build/icon.svg` (16, 32 und 48 Pixel randlos,
128 Pixel als 96 Pixel Grafik mit 16 Pixeln durchsichtigem Rand); mit `--edge-logo=<Datei>`
schreibt es zusätzlich das Logo mit 300 Pixeln nach `<Datei>`, außerhalb des Repositorys. Es
braucht einen Checkout nach `pnpm install` und `pnpm exec playwright install chromium`.

Die Screenshots zeigen das echte Fenster der Erweiterung (Testvariante) mit erfundenen Daten unter
`example.com`, ohne Beschriftung. Sie und die kleine Kachel entstehen nicht mit einem Befehl aus
dem Repository. Fehlen sie, vor dem Einreichen neue anfordern: Chrome verlangt mindestens einen
Screenshot.

| Datei                     | Größe      | Store und Feld                                            | Je Sprache                                 |
| ------------------------- | ---------- | --------------------------------------------------------- | ------------------------------------------ |
| `chrome-icon-128.png`     | 128 × 128  | Chrome: Store icon (Pflicht; gleich `icons/icon-128.png`) | nein                                       |
| `edge-logo-300.png`       | 300 × 300  | Edge: Extension logo (Pflicht, empfohlen 300 × 300)       | Edge: ja, gleich (Duplicate)               |
| `screenshot-de-1.png`     | 1280 × 800 | Chrome und Edge: Screenshots, Deutsch                     | ja                                         |
| `screenshot-de-2.png`     | 1280 × 800 | Chrome und Edge: Screenshots, Deutsch                     | ja                                         |
| `screenshot-en-1.png`     | 1280 × 800 | Chrome und Edge: Screenshots, Englisch                    | ja                                         |
| `screenshot-en-2.png`     | 1280 × 800 | Chrome und Edge: Screenshots, Englisch                    | ja                                         |
| `promo-small-440x280.png` | 440 × 280  | Chrome und Edge: Small promotional tile (optional)        | Chrome: nein; Edge: ja, gleich (Duplicate) |

Chrome verlangt mindestens einen und höchstens fünf Screenshots in 1280 × 800 oder 640 × 400
([Bilder][cws-images]), Edge höchstens sechs in 1280 × 800 oder 640 × 480
([Veröffentlichen][edge-publish]). Bei Edge gehören Logo, kleine Kachel und Screenshots je zu
einer Sprache; „Duplicate“ unter dem Feld kopiert ein Bild in die anderen Sprachen. Bei Chrome
lässt sich die kleine Kachel nicht je Sprache wählen; ohne sie steht eine Erweiterung in
Übersichten weiter hinten, was bei „Unlisted“ keine Rolle spielt. Edge nennt die Kachel auf einer
Seite Pflicht, auf einer anderen optional; sie wird deshalb hochgeladen. Weggelassen:
Marquee-Kachel 1400 × 560, große Edge-Kachel 1400 × 560 und Videos (überall optional).

## Was zurückgemeldet wird

Für die nächsten Commits nur die beiden IDs der Erweiterung, je 32 Buchstaben von a bis p, mit
Angabe des Stores:

```text
Chrome: <32 Buchstaben>
Edge:   <32 Buchstaben>
```

Nichts sonst: keine Product ID, keine Store ID, keinen öffentlichen oder privaten Schlüssel, keine
E-Mail-Adresse, keine Screenshots aus den Dashboards. Den öffentlichen Schlüssel aus „View public
key“ braucht nur die Abnahmekopie; er wird nicht zurückgemeldet. Danach, in eigenen Commits und
nicht Teil dieser Anleitung: ein Commit mit den IDs in `BROWSER_EXTENSION_IDS` der Release-Variante
und dem Schalter und ein Versionssprung auf einem eigenen Branch, Probebauten P1 und P2, Handabnahme
mit der Abnahmekopie, Freigabe durch den Projektinhaber, erst dann Fast-Forward auf `main` und
Release 2.2.0.

## Reihenfolge in Kürze

1. Konten anlegen und härten (beide Stores).
2. Chrome: Entwurf mit dem ZIP aus Release 2.1.0 anlegen; die ID steht sofort fest. „Verified
   CRX Uploads“ einschalten; das geht schon für den Entwurf (eingeschaltet am 22.12.2026).
3. Edge: Entwurf mit demselben ZIP anlegen; ID unter „Extension identity“ suchen. Nur wenn sie
   dort vor der Prüfung nicht steht, Edge schon jetzt einreichen; die Edge-ID steht spätestens
   nach der Prüfung fest.
4. Abnahmekopie herstellen und ihre ID in Chrome und Edge prüfen
   ([acceptance.md](acceptance.md#abnahmekopie-der-erweiterung)); das geht schon jetzt.
5. Sobald beide IDs feststehen (keine der beiden kommt vorher in Kryptris): Commit mit IDs und
   Schalter und Versionssprung auf einem eigenen Branch, Probebauten P1 und P2, Handabnahme.
6. Fast-Forward auf `main`, Release 2.2.0, den Weg der Prüfer einmal in einer frischen VM nachgehen
   (veröffentlichtes 2.2.0 und eine neue Abnahmekopie aus dem ZIP, das eingereicht wird, also dem
   aus 2.1.0: Schritte 1 bis 5 in [acceptance.md](acceptance.md#abnahmekopie-der-erweiterung)),
   Seite für die Prüfer auf 2.2.0 umstellen.
7. Einreichen: Chrome als „Unlisted“, Edge als „Hidden“, falls nicht schon nach Punkt 3 geschehen,
   jeweils der Entwurf mit dem ZIP aus 2.1.0; die Prüfer laden das veröffentlichte
   Kryptris 2.2.0. Das ZIP aus 2.2.0 ist das erste Update.

## Entscheidungen und offene Fragen

Die Store-Fragen heißen S1 bis S9, damit sie nicht mit den Entscheidungen F1 bis F4 in anderen
Dokumenten verwechselt werden (etwa [extensions.md](extensions.md) und ADR 0012).

Entschieden (Projektinhaber, 22.12.2026):

- Paket: das ZIP aus Release 2.1.0 (dem ersten Release mit Erweiterungs-ZIP und Symbolen, die beide
  Stores verlangen), nicht das eines Probebaus.
- S1 Prüfbarkeit: Keine veröffentlichte Kryptris-Version spricht mit der Erweiterung aus den
  Stores (Schalter aus, IDs leer; der Testbuild „experimental“ nutzt einen anderen Hostnamen).
  Chrome lässt keine Erweiterung mit nicht funktionierenden Funktionen zu
  ([Chrome-Richtlinien][cws-policies], Minimum Functionality); Edge verlangt ausdrücklich
  vollständige Prüfbarkeit mit allen Testschritten ([Richtlinien][edge-policies], 1.3). Deshalb
  zuerst nur Entwürfe: Chrome bleibt ein Entwurf (die ID steht ohne Einreichen fest). Edge wird
  nur dann vorher eingereicht, wenn Partner Center die ID vor der Prüfung nicht zeigt. Zur
  Prüfung eingereicht wird, sobald es ein Kryptris mit eingeschalteter Anbindung zum
  Herunterladen gibt.
- S2 Chrome: „Non-Trader“.
- S3 Edge: Kontotyp „Individual“ (Einzelperson). Der Publisher-Name „Kryptris“ stand schon fest
  (Entscheidung F3 in [extensions.md](extensions.md)).
- S4 Edge: Das Microsoft-Konto des Primary Owner ist die Projekt-Mailbox.
- S6 Data usage: die vorsichtige Antwort, „Personally identifiable information“ (Benutzernamen),
  „Authentication information“ und „Web history“ ankreuzen; alle drei verarbeitet die Erweiterung
  nur lokal auf dem PC. „Other user data“ nicht.
- S8 Kategorie bei Edge: „Productivity“.
- Hinweise für die Prüfer: eine eigene englische Seite,
  [browser-extension-review.md](browser-extension-review.md); in den Feldern der Stores steht nur
  der Verweis darauf.
- „Verified CRX Uploads“ geht schon für einen nie veröffentlichten Entwurf und ist eingeschaltet.
- S1, Fortsetzung: Die Handabnahme lädt die Erweiterung entpackt aus dem unveränderten ZIP aus
  2.1.0; nur diese lokale Kopie bekommt den öffentlichen Schlüssel des Chrome-Elements als `key` und
  hat so in Chrome dessen ID, in Edge wohl ebenso (nicht bestätigt, die Abnahme zeigt es).
  Abgenommen wird ein Probebau der Release-Variante mit beiden Store-IDs und eingeschaltetem
  Schalter. Danach erscheint Release 2.2.0; die Prüfer laden dieses veröffentlichte Release. Erst
  dann wird eingereicht (bei Edge mit der Ausnahme aus S1 oben). Das Store-Paket trägt nie `key`.

Entschieden (Projektinhaber, 25.12.2026):

- Die Probebauten P1 und P2 entstehen auf einem eigenen Branch, nicht auf `main`.
- Edge-ID: Kein Schalter, keine Probebauten und kein Release 2.2.0, bevor auch die Edge-ID
  feststeht; 2.2.0 kommt nicht mit der Chrome-ID allein.
- Erste Einreichung: in beiden Stores der Entwurf mit dem unveränderten ZIP aus 2.1.0.
  Das ZIP aus 2.2.0 ist das erste Update; die Abnahme prüft, dass die Erweiterung darin bis auf
  `version` dieselbe ist.
- Release 2.2.0 erscheint als normales Release („Latest“), nicht als Vorabversion. Seine
  Release-Notes sagen, dass sich die Erweiterung erst nach der Prüfung durch die Stores
  installieren lässt.
- Die Abnahmekopie wird schon vor P1 hergestellt und ihre ID in Chrome und Edge geprüft (Punkt 4
  unter „Reihenfolge in Kürze“).

Offen:

- S5 Edge: Zeigt Partner Center die ID schon nach dem Hochladen des Entwurfs? Klärt sich beim
  Anlegen des Eintrags. Partner Center leitet den Edge-Arbeitsbereich derzeit auf die Startseite
  zurück (22.12.2026, Support-Anfrage).
- S7 Ist eine Seite auf GitHub mit Deutsch und Englisch als Datenschutzerklärung recht, auch für
  Edge (Microsoft: sie soll sich vor allem auf Edge beziehen)? Ob die Stores eine solche Adresse
  annehmen, ist nicht bestätigt; das zeigt sich beim Anlegen der Einträge.

S9, wo der Signaturschlüssel offline liegt, weiß nur der Projektinhaber; das steht bewusst weder
hier noch sonst im Repository.

## Nicht bestätigt (Stand 22. Dezember 2026)

- „Verified CRX Uploads“: Ausschalten; Zusammenspiel mit „Rollback“.
- Ob der Chrome Web Store ein Paket mit `key` im Manifest ablehnt oder ihn übergeht.
- Wann Partner Center die Edge-ID zeigt; ob ein `key` sie festlegen könnte (nicht verwenden).
- Ob ein Microsoft-Konto auf der Projekt-Mailbox Primary Owner bei Edge sein kann.
- Ob die Übergabe an ein Programm auf demselben PC als „Personally identifiable information“,
  „Authentication information“ und „Web history“ anzugeben ist.
- Ob eine Seite auf GitHub als Adresse der Datenschutzerklärung angenommen wird.
- Ob die Mehrfaktor-Pflicht von Partner Center für ein reines Edge-Konto gilt.
- Ob die Prüfer eine Windows-App installieren und koppeln.
- Ob Edge einer entpackten Erweiterung mit `key` die ID daraus gibt (Microsoft dokumentiert es
  nicht; die Abnahmekopie zeigt es).
- Ob „View public key“ nach dem Einschalten von „Verified CRX Uploads“ weiter den Schlüssel des
  Elements zeigt (die Abnahmekopie vergleicht mit der Item ID).

[cws-register]: https://developer.chrome.com/docs/webstore/register
[cws-account]: https://developer.chrome.com/docs/webstore/set-up-account
[cws-roles]: https://developer.chrome.com/blog/cws-role-expansion-developer-dashboard
[cws-2sv]: https://developer.chrome.com/docs/webstore/program-policies/two-step-verification
[cws-trader]: https://developer.chrome.com/docs/webstore/program-policies/trader-disclosure
[cws-members]: https://developer.chrome.com/docs/webstore/share-ownership
[cws-publish]: https://developer.chrome.com/docs/webstore/publish
[cws-update]: https://developer.chrome.com/docs/webstore/update
[cws-verified]: https://developer.chrome.com/blog/verified-uploads-cws
[cws-key]: https://developer.chrome.com/docs/extensions/reference/manifest/key
[cws-review]: https://developer.chrome.com/docs/webstore/review-process
[cws-review-2026]: https://developer.chrome.com/blog/cws-review-updates-2026
[cws-listing]: https://developer.chrome.com/docs/webstore/cws-dashboard-listing
[cws-images]: https://developer.chrome.com/docs/webstore/images
[cws-privacy]: https://developer.chrome.com/docs/webstore/cws-dashboard-privacy
[cws-distribution]: https://developer.chrome.com/docs/webstore/cws-dashboard-distribution
[cws-user-data]: https://developer.chrome.com/docs/webstore/program-policies/user-data-faq
[cws-limited-use]: https://developer.chrome.com/docs/webstore/program-policies/limited-use
[cws-policies]: https://developer.chrome.com/docs/webstore/program-policies/policies
[cws-dec-2026]: https://developer.chrome.com/blog/cws-updates-dec-2026
[edge-register]: https://learn.microsoft.com/microsoft-edge/extensions/publish/create-dev-account
[edge-publish]: https://learn.microsoft.com/microsoft-edge/extensions/publish/publish-extension
[edge-update]: https://learn.microsoft.com/microsoft-edge/extensions/update/update-extension
[edge-nm]: https://learn.microsoft.com/microsoft-edge/extensions/developer-guide/native-messaging
[edge-notes]: https://learn.microsoft.com/microsoft-edge/extensions/release-notes/
[edge-transfer]: https://learn.microsoft.com/microsoft-edge/extensions/update/transfer-ownership
[edge-policies]: https://learn.microsoft.com/legal/microsoft-edge/extensions/developer-policies
[ms-pk]: https://support.microsoft.com/accounts-billing/security/what-are-passkeys-why-they-matter
