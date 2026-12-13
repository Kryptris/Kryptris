# Leistungsnachweis Welle 12

Stand: 13. August 2026

## Umfang und Reproduktion

Der Benchmark erzeugt ausschließlich deterministische, synthetische Einträge und misst im
**Main-Prozess** drei konkrete Pfade:

- `EntryViewService.listAsync()` für eine kalte Liste sowie eine neue Suche mit bereits warmem
  Sicherheitsreport; Suchergebnisse selbst werden nicht gecacht;
- `SecurityCheckService.scanAsync()` vollständig und mit kooperativem Abbruch;
- `DuplicateService.scan()` vollständig und mit kooperativem Abbruch.

Er wird mit folgendem Befehl ausgeführt:

```powershell
corepack pnpm benchmark:performance -- --output docs\performance-benchmark-YYYY-MM-DD.json
```

Der maschinenlesbare [Rohdatensatz vom 13. August 2026](performance-benchmark-2026-08-13.json)
entstand in **einem einzelnen Lauf** auf Windows 10.0.26200, x64, Node.js v24.14.0, AMD Ryzen 5 7600X
mit 12 logischen CPUs und 33.244.930.048 Byte Hauptspeicher (vor dem Lauf frei:
10.118.193.152 Byte). Er ist kein Median, keine Hardwareempfehlung und kein UI-Benchmark.

Seit Dezember 2026 misst derselbe Befehl anschließend eine zweite Reihe mit realistisch langen
Passwörtern. Sie ist im Abschnitt [Realistischer Datensatz](#realistischer-datensatz) beschrieben; der
Rohdatensatz vom August enthält sie noch nicht.

## Aufgezeichnete Main-Prozess-Zeiten

| Synthetische Einträge |  Kalte Liste | Suche mit warmem Sicherheitsreport | Sicherheitscheck vollständig | Dublettenscan vollständig |
| --------------------: | -----------: | ---------------------------------: | ---------------------------: | ------------------------: |
|                 1.000 |   410,068 ms |                           3,332 ms |                   348,758 ms |                 23,040 ms |
|                 5.000 | 4.388,800 ms |                          15,948 ms |                 4.473,648 ms |                 79,901 ms |
|                10.000 | 9.968,047 ms |                          30,710 ms |                 9.875,643 ms |                153,253 ms |

Die vollständigen Rohdaten enthalten zusätzlich Befund-, Fortschritts- und Yield-Zahlen sowie die
kooperativen Abbruchpunkte. Beim 10.000-Eintragslauf war das erste Yield des Sicherheitschecks nach
4,930 ms und das des Dublettenscans nach 5,363 ms messbar; beide Abbrüche wurden als abgebrochen
protokolliert. Diese Werte beschreiben ausschließlich den getesteten Main-Prozess-Lauf.

## Realistischer Datensatz

Stand: 13. Dezember 2026

### Warum der synthetische Datensatz zu wenig zeigt

Die Eintragsliste wartet auf die Stärkebewertung jedes einzelnen Passworts. Der synthetische Datensatz
oben verwendet bewusst kurze Markierungen wie `x!1a` mit drei bis fünf Zeichen. Deren Bewertung kostet
weniger als eine Millisekunde, sodass die Tabelle oben vor allem das Scheduling der Scans misst. Echte
Passwörter sind länger, und der Aufwand der Bewertung wächst mit Länge und Zeichenvielfalt stark. Mit
dem festgeschriebenen `@zxcvbn-ts/core` 4.1.2 kostete ein Passwort im unten genannten Container im
Mittel:

| Passwortklasse                           | Mittlere Bewertungszeit |
| ---------------------------------------- | ----------------------: |
| Markierung des synthetischen Datensatzes |                  0,4 ms |
| `keyboard-walk`                          |                    2 ms |
| `leet-word`                              |                    6 ms |
| `random-16`                              |                   16 ms |
| `passphrase`                             |                   19 ms |
| `reused`                                 |                   26 ms |
| `word-year-symbol`                       |                   29 ms |
| `generator-20`                           |                   60 ms |
| `random-32`                              |                  146 ms |
| `token`                                  |                  246 ms |
| `wifi-hex-63`                            |                  624 ms |

Die Klassen sind im nächsten Abschnitt beschrieben. Gemittelt wurde über die 300 Einträge des
realistischen und die 1.000 Einträge des synthetischen Datensatzes, jeweils mit denselben
Zusatzangaben (Titel, Benutzername, Webseite, Tags), die auch der Sicherheitscheck übergibt. Im
realistischen Mix sind das rund 68 ms je Eintrag.

Der bisherige Benchmark hat damit den größten Kostenblock der Eintragsliste nicht erfasst. Er bleibt
unverändert bestehen, damit ältere Werte vergleichbar bleiben.

### Aufbau

`createRealisticBenchmarkEntries()` leitet alle Einträge aus dem festen Startwert eines
Pseudozufallsgenerators ab, ohne `Math.random()` und ohne Bezug zum aktuellen Datum. Alle Inhalte sind
erfunden: Adressen und Hosts liegen unter `benchmark.invalid`, und die Notiz jedes Eintrags nennt seine
Passwortklasse. Jeder Block aus 100 Einträgen enthält exakt diesen Mix:

| Anteil | Klasse             | Form                                                               |
| -----: | ------------------ | ------------------------------------------------------------------ |
|   45 % | `generator-20`     | 20 Zeichen mit Sonderzeichen wie die Voreinstellung des Generators |
|   10 % | `random-16`        | 16 Buchstaben und Ziffern                                          |
|    5 % | `random-32`        | 32 Zeichen mit Sonderzeichen                                       |
|   15 % | `word-year-symbol` | deutsches Wort, Jahreszahl, Sonderzeichen                          |
|    5 % | `leet-word`        | deutsches Wort mit Zeichenersetzung und zwei Ziffern               |
|    5 % | `passphrase`       | fünf Wörter mit Bindestrichen, eines mit Zahl                      |
|    5 % | `token`            | 32 Hex- oder 40 Base64-Zeichen                                     |
|    3 % | `keyboard-walk`    | Tastaturlauf auf dem deutschen QWERTZ-Layout                       |
|    5 % | `reused`           | wenige Passwörter, die in mehreren Einträgen vorkommen             |
|    2 % | `wifi-hex-63`      | WLAN-Eintrag mit 63 Hex-Zeichen                                    |

Rund 70 % der Zugangsdaten teilen sich drei Benutzernamen, und etwa jeder achte Eintrag trägt einen
Titel, den es bereits gibt. Ein kleinerer Datensatz ist immer der Anfang des größeren.

### Gemessene Abläufe

Gemessen wird der Weg, den auch der Controller nimmt: `EntryViewService.listAsync()` mit
Autorisierungs-Callback und `SecurityCheckService.scanAsync()`, beide mit der produktiven Batchgröße.

- **Kalte Liste:** die erste Liste einer Sitzung. Sie ist erst fertig, wenn jedes Passwort bewertet
  ist.
- **Kalte Liste neben dem Sicherheitscheck:** Direkt nach dem Entsperren fordert der Renderer den
  Sicherheitscheck und die erste Liste gleichzeitig an. Beide bewerten jedes Passwort selbst und
  teilen sich die Event-Loop. Angegeben ist die Zeit, bis die Liste vorliegt.
- **Warme Liste:** dieselbe Liste erneut, solange der Sicherheitsreport noch im Speicher liegt.
- **Liste nach einer Änderung:** die Liste, nachdem ein einziger Eintrag als Favorit markiert wurde.
  Das ändert kein Geheimnis, setzt aber `updatedAt`. Der Sicherheitsreport wird dadurch vollständig
  verworfen, und jedes Passwort wird neu bewertet.
- **Längste Blockade der Event-Loop:** der längste Abstand zwischen zwei Durchläufen der Event-Loop,
  während die Messung läuft. So lange kann der Main-Prozess keine andere Anfrage beginnen, etwa einen
  IPC-Aufruf des Renderers.

Ohne weitere Angabe laufen 100, 300 und 1.000 Einträge. 5.000 Einträge kommen nur mit
`--realistic-5000` dazu, weil allein dieser Teil mit 4.1.2 nach den Werten unten hochgerechnet über
20 Minuten dauert:

```powershell
corepack pnpm benchmark:performance -- --realistic-5000 --output docs\performance-benchmark-YYYY-MM-DD.json
```

### Ausgangswerte mit `@zxcvbn-ts/core` 4.1.2

Die folgenden Werte stammen aus **einem einzelnen Lauf** am 13. Dezember 2026 in einem Linux-Container
(x64, 4 logische CPUs, Intel Xeon mit 2,30 GHz, Node.js v22.23.5). **Die absoluten Zahlen sind keine
Windows-Werte** und nicht mit der Tabelle oben vergleichbar. Sie dienen als Vergleichsstand für
Änderungen, die im selben Container gemessen werden.

| Einträge | Kalte Liste | Kalte Liste neben dem Sicherheitscheck | Warme Liste | Liste nach einer Änderung |
| -------: | ----------: | -------------------------------------: | ----------: | ------------------------: |
|      100 |       6,3 s |                                 11,9 s |      1,9 ms |                     6,0 s |
|      300 |      19,3 s |                                 35,6 s |      6,1 ms |                    20,1 s |
|    1.000 |      66,5 s |                                135,7 s |     23,9 ms |                    67,2 s |

Längste Blockade der Event-Loop im selben Lauf:

| Einträge | Kalte Liste | Kalte Liste neben dem Sicherheitscheck | Warme Liste | Liste nach einer Änderung |
| -------: | ----------: | -------------------------------------: | ----------: | ------------------------: |
|      100 |    1.107 ms |                               1.714 ms |      1,6 ms |                    953 ms |
|      300 |    1.159 ms |                               2.157 ms |      5,0 ms |                  1.246 ms |
|    1.000 |    1.336 ms |                               2.710 ms |     20,7 ms |                  1.348 ms |

Neben dem Sicherheitscheck dauert die erste Liste etwa doppelt so lange wie allein. Die Event-Loop
steht dabei pro Durchlauf länger, weil Liste und Sicherheitscheck im selben Durchlauf je einen Batch
aus zehn Einträgen bewerten. Die Liste nach einer einzigen Metadatenänderung kostet so viel wie die
kalte Liste. Der Lauf mit 5.000 Einträgen wurde für diese Ausgangswerte nicht ausgeführt. Der
Rohdatensatz dieses Laufs liegt nicht im Repository.

## Bewusste Abnahmegrenze

Die Renderer-Liste virtualisiert feste Zeilen, hält nur ein Fenster mit Overscan im DOM und besitzt
einen UI-Test für 10.000 Einträge, Home/End und begrenzte sichtbare Optionen. Die Suche wird 200 ms
entprellt; eine Anfragengeneration verhindert, dass eine verspätete Antwort neuere Eingaben
überschreibt. Diese Code- und UI-Tests ersetzen jedoch keine Performance-Messung im Chromium-Renderer.

Damit sind die Roadmap-Ziele „unter 200 ms bis zum ersten sinnvollen UI-Feedback“ und „kein
blockierter Renderer-Frame über 100 ms“ **nicht** durch diesen Nachweis erfüllt oder widerlegt. Nicht
gemessen wurden insbesondere IPC-/Structured-Clone-Kosten, React-Rendering, Browser-Frames,
Screenreader-Ausgabe, echte 200-%-Windows-Skalierung und der Zeitpunkt des ersten sichtbaren
Ladefeedbacks. Sie bleiben ein separater manueller beziehungsweise externer Abnahmenachweis auf dem
Referenzsystem.

Der Quelltest `corepack pnpm verify` bestand zum Dokumentstand mit 87 Testdateien und 487 Tests. Das
bestätigt die deterministischen Benchmark-Fixtures und die Cache-/Batch-Semantik, macht aus dem
Einzellauf aber keinen allgemeinen Leistungsgrenzwert.
