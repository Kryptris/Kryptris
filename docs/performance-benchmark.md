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
Passwörter sind länger, und mit `@zxcvbn-ts/core` 4.1.2 wuchs der Aufwand der Bewertung mit Länge und
Zeichenvielfalt stark. Im unten genannten Container kostete ein Passwort im Mittel:

| Passwortklasse                           | Mittlere Bewertungszeit mit 4.1.2 | mit 4.3.0 |
| ---------------------------------------- | --------------------------------: | --------: |
| Markierung des synthetischen Datensatzes |                            0,4 ms |   0,06 ms |
| `keyboard-walk`                          |                              2 ms |    0,5 ms |
| `leet-word`                              |                              6 ms |    0,4 ms |
| `random-16`                              |                             16 ms |    0,5 ms |
| `passphrase`                             |                             19 ms |    1,2 ms |
| `reused`                                 |                             26 ms |    0,5 ms |
| `word-year-symbol`                       |                             29 ms |    0,6 ms |
| `generator-20`                           |                             60 ms |    0,5 ms |
| `random-32`                              |                            146 ms |    0,8 ms |
| `token`                                  |                            246 ms |    1,3 ms |
| `wifi-hex-63`                            |                            624 ms |    2,6 ms |

Die Klassen sind im nächsten Abschnitt beschrieben. Gemittelt wurde über die 300 Einträge des
realistischen und die 1.000 Einträge des synthetischen Datensatzes, jeweils mit denselben
Zusatzangaben (Titel, Benutzername, Webseite, Tags), die auch der Sicherheitscheck übergibt. Im
realistischen Mix waren das mit 4.1.2 rund 68 ms je Eintrag, mit 4.3.0 sind es rund 0,65 ms. Die
Spalte für 4.3.0 ist das Mittel aus zwei Läufen, die bei so kurzen Zeiten um bis zu 50 % voneinander
abwichen.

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

Gemessen wird der Weg, den auch der Controller nimmt: `EntryViewService.listAsync()` für die Liste und
`EntryViewService.securityReportAsync()` für den Sicherheitscheck des Tresors, beide mit
Autorisierungs-Callback und der produktiven Batchgröße. Bis zu den
[Werten nach Stufe 1](#werte-nach-stufe-1) lief der Sicherheitscheck als eigener
`SecurityCheckService.scanAsync()`.

- **Kalte Liste:** die erste Liste einer Sitzung. Sie ist erst fertig, wenn jedes Passwort bewertet
  ist.
- **Kalte Liste neben dem Sicherheitscheck:** Direkt nach dem Entsperren fordert der Renderer den
  Sicherheitscheck und die erste Liste gleichzeitig an. Seit Stufe 1 teilen sich beide einen Scan.
  Davor ging jeder für sich jeden Eintrag durch, und bis zum
  [Bewertungs-Memo](#werte-mit-bewertungs-memo) bewerteten auch beide jedes Passwort selbst.
  Angegeben ist die Zeit, bis die Liste vorliegt.
- **Warme Liste:** dieselbe Liste erneut, solange der Sicherheitsreport noch im Speicher liegt.
- **Liste nach einer Änderung:** die Liste, nachdem ein einziger Eintrag als Favorit markiert wurde.
  Das ändert kein Geheimnis, setzt aber `updatedAt`. Der Sicherheitsreport wird dadurch vollständig
  verworfen und neu berechnet; bis zum Bewertungs-Memo wurde dabei jedes Passwort neu bewertet.
- **Längste Blockade der Event-Loop:** der längste Abstand zwischen zwei Durchläufen der Event-Loop,
  während die Messung läuft. So lange kann der Main-Prozess keine andere Anfrage beginnen, etwa einen
  IPC-Aufruf des Renderers.

Ohne weitere Angabe laufen 100, 300 und 1.000 Einträge. 5.000 Einträge kommen nur mit
`--realistic-5000` dazu, weil allein dieser Teil mit 4.1.2 nach den Werten unten hochgerechnet über
20 Minuten dauerte (mit 4.3.0 wenige Sekunden):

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

### Werte nach dem Update auf `@zxcvbn-ts/core` 4.3.0

`@zxcvbn-ts/core` 4.3.0 sucht Wörterbuchtreffer über einen Präfixindex statt für jede Teilzeichenkette
einzeln. Die folgenden Werte stammen wieder aus **einem einzelnen Lauf** am 13. Dezember 2026 im
selben Container, mit demselben Datensatz und denselben Wörterbüchern; die Spalte „4.1.2“ wiederholt
die Ausgangswerte von oben.

| Einträge | Ablauf                                 |   4.1.2 |   4.3.0 | Faktor |
| -------: | -------------------------------------- | ------: | ------: | -----: |
|      100 | Kalte Liste                            |   6,3 s |   31 ms |    204 |
|      100 | Kalte Liste neben dem Sicherheitscheck |  11,9 s |   54 ms |    219 |
|      100 | Warme Liste                            |  1,9 ms |  1,5 ms |      – |
|      100 | Liste nach einer Änderung              |   6,0 s |   25 ms |    242 |
|      300 | Kalte Liste                            |  19,3 s |   87 ms |    221 |
|      300 | Kalte Liste neben dem Sicherheitscheck |  35,6 s |  163 ms |    218 |
|      300 | Warme Liste                            |  6,1 ms |  6,1 ms |      – |
|      300 | Liste nach einer Änderung              |  20,1 s |   96 ms |    209 |
|    1.000 | Kalte Liste                            |  66,5 s |  271 ms |    245 |
|    1.000 | Kalte Liste neben dem Sicherheitscheck | 135,7 s |  594 ms |    228 |
|    1.000 | Warme Liste                            | 23,9 ms | 24,1 ms |      – |
|    1.000 | Liste nach einer Änderung              |  67,2 s |  302 ms |    223 |

Längste Blockade der Event-Loop:

| Einträge | Ablauf                                 |    4.1.2 |   4.3.0 |
| -------: | -------------------------------------- | -------: | ------: |
|      100 | Kalte Liste                            | 1.107 ms |  4,9 ms |
|      100 | Kalte Liste neben dem Sicherheitscheck | 1.714 ms |  6,7 ms |
|      100 | Warme Liste                            |   1,6 ms |  1,3 ms |
|      100 | Liste nach einer Änderung              |   953 ms |  3,8 ms |
|      300 | Kalte Liste                            | 1.159 ms |  5,6 ms |
|      300 | Kalte Liste neben dem Sicherheitscheck | 2.157 ms | 10,6 ms |
|      300 | Warme Liste                            |   5,0 ms |  5,3 ms |
|      300 | Liste nach einer Änderung              | 1.246 ms |  6,9 ms |
|    1.000 | Kalte Liste                            | 1.336 ms | 19,5 ms |
|    1.000 | Kalte Liste neben dem Sicherheitscheck | 2.710 ms | 29,4 ms |
|    1.000 | Warme Liste                            |  20,7 ms | 21,4 ms |
|    1.000 | Liste nach einer Änderung              | 1.348 ms | 19,9 ms |

Die Bewertung aller Passwörter kostet damit rund ein Zweihundertstel der bisherigen Zeit. Zwei weitere
Läufe direkt danach brauchten bei 1.000 Einträgen 315 und 226 ms für die kalte Liste und 398 und
434 ms neben dem Sicherheitscheck; bei so kurzen Zeiten weichen einzelne Läufe um ein Drittel
voneinander ab. Die warme Liste bewertet nichts und ist unverändert. Ihre Blockade ist bei
1.000 Einträgen inzwischen so lang wie die der kalten Liste. Was an Blockade bleibt, stammt also nicht
mehr aus der Stärkebewertung.

Ein zusätzlicher Lauf mit `--realistic-5000` brauchte für 5.000 Einträge 1,1 s für die kalte Liste,
2,1 s neben dem Sicherheitscheck, 128 ms für die warme Liste und 1,1 s nach einer Änderung. Die
längste Blockade lag dabei in allen vier Abläufen zwischen 117 und 129 ms.

Der Sicherheitscheck meldet im Datensatz mit 1.000 Einträgen jetzt 1.457 statt 1.442 Befunde. Die
15 zusätzlichen Befunde sind Tastaturläufe auf dem deutschen Layout, die 4.1.2 nicht erkannt hat,
weil die Tastaturbelegungen aus `@zxcvbn-ts/language-common` 4.1.2 in einer Form ankamen, die der
Abgleich nicht auswerten konnte. Kein Eintrag des Datensatzes hat einen Befund verloren.

Auch der synthetische Datensatz oben läuft im selben Container schneller: Die kalte Liste mit 10.000
Einträgen brauchte 0,54 s statt 11,4 s, bei unveränderten Befundzahlen. Die Tabelle vom August auf
Windows wurde nicht neu gemessen. Die Rohdatensätze dieser Läufe liegen nicht im Repository.

### Werte mit Bewertungs-Memo

`evaluatePassword()` merkt sich die Bewertung je Kombination aus Passwort und Zusatzangaben für die
Dauer der entsperrten Sitzung. Abgelegt wird sie unter einem HMAC mit einem zufälligen
Sitzungsschlüssel, nie unter dem Passwort selbst. Beim Sperren werden alle Bewertungen und der
Schlüssel verworfen; der Passwortgenerator nutzt das Memo nicht. Der Benchmark leert das Memo vor
jeder kalten Messung, sodass „kalt“ weiterhin den Zustand direkt nach dem Entsperren beschreibt.

Die folgenden Werte stammen aus **einem einzelnen Lauf** am 13. Dezember 2026 im selben Container;
die Spalte „4.3.0“ wiederholt die Werte von oben. Kalte und warme Liste bewerten so viel
beziehungsweise so wenig wie zuvor und sind deshalb nicht aufgeführt.

| Einträge | Ablauf                                 |  4.3.0 | mit Memo |
| -------: | -------------------------------------- | -----: | -------: |
|      100 | Kalte Liste neben dem Sicherheitscheck |  54 ms |    33 ms |
|      100 | Liste nach einer Änderung              |  25 ms |   4,3 ms |
|      300 | Kalte Liste neben dem Sicherheitscheck | 163 ms |    93 ms |
|      300 | Liste nach einer Änderung              |  96 ms |   9,1 ms |
|    1.000 | Kalte Liste neben dem Sicherheitscheck | 594 ms |   458 ms |
|    1.000 | Liste nach einer Änderung              | 302 ms |    47 ms |

Nach einer Metadatenänderung wird kein Passwort mehr neu bewertet; übrig bleibt der Durchlauf über
alle Einträge. Neben dem Sicherheitscheck wird jedes Passwort nur noch einmal bewertet statt zweimal.
Drei weitere Läufe brauchten bei 1.000 Einträgen 318, 276 und 254 ms neben dem Sicherheitscheck, bei
290, 275 und 244 ms für die kalte Liste allein, und 33, 40 und 35 ms nach einer Änderung. Der Wert
von 458 ms in der Tabelle ist also ein Ausreißer nach oben. Die längste Blockade der Event-Loop
bleibt in allen Abläufen, wie sie war (bei 1.000 Einträgen 19 bis 31 ms).

Ein zusätzlicher Lauf mit `--realistic-5000` brauchte für 5.000 Einträge 1,3 s neben dem
Sicherheitscheck (zuvor 2,1 s) und 214 ms nach einer Änderung (zuvor 1,1 s), bei 1,4 s für die kalte
Liste. Die längste Blockade lag zwischen 119 und 154 ms.

Befunde und Listeneinträge sind mit und ohne Memo identisch. Die Rohdatensätze dieser Läufe liegen
nicht im Repository.

### Werte nach Stufe 1

Nach dem Update auf 4.3.0 und dem Bewertungs-Memo schließen zwei weitere Änderungen die erste Stufe
der Leistungsarbeiten ab:

- Der Sicherheitscheck eines einzelnen Tresors nimmt seinen Bericht aus demselben Scan wie die
  Eintragsliste. Fordert der Renderer beides gleichzeitig oder nacheinander für denselben Stand des
  Tresors an, läuft ein Scan statt zwei, und eine Sperre beendet ihn für beide beim nächsten Eintrag.
  Ein Bericht aus dem Cache nennt als `generatedAt` den Zeitpunkt seiner Berechnung; zeitabhängige
  Befunde (Rotation, Ablauf-Erinnerung, Alter) gelten für diesen Zeitpunkt, so wie der
  Sicherheitsstatus in der Liste. Der Bericht wird neu berechnet, sobald sich ein aktiver Eintrag
  ändert, sobald ein neuer UTC-Tag begonnen hat, und nach jedem Sperren.
- Die Liste sortiert Titel mit einem einzigen `Intl.Collator` statt mit `localeCompare()` samt
  Optionen, das für jeden Vergleich einen neuen Collator anlegt. Die Reihenfolge ist dieselbe. Diese
  Sortierung war der Block, der die Event-Loop auch bei der warmen Liste anhielt.

Die folgenden Werte stammen aus **einem einzelnen Lauf** am 13. Dezember 2026 im selben Container;
die übrigen Spalten wiederholen die Läufe von oben.

| Einträge | Ablauf                                 |   4.1.2 |   4.3.0 | mit Memo | nach Stufe 1 |
| -------: | -------------------------------------- | ------: | ------: | -------: | -----------: |
|      100 | Kalte Liste                            |   6,3 s |   31 ms |    47 ms |        53 ms |
|      100 | Kalte Liste neben dem Sicherheitscheck |  11,9 s |   54 ms |    33 ms |        36 ms |
|      100 | Warme Liste                            |  1,9 ms |  1,5 ms |   1,6 ms |       0,5 ms |
|      100 | Liste nach einer Änderung              |   6,0 s |   25 ms |   4,3 ms |       1,7 ms |
|      300 | Kalte Liste                            |  19,3 s |   87 ms |    87 ms |        97 ms |
|      300 | Kalte Liste neben dem Sicherheitscheck |  35,6 s |  163 ms |    93 ms |        95 ms |
|      300 | Warme Liste                            |  6,1 ms |  6,1 ms |   6,4 ms |       1,7 ms |
|      300 | Liste nach einer Änderung              |  20,1 s |   96 ms |   9,1 ms |       5,3 ms |
|    1.000 | Kalte Liste                            |  66,5 s |  271 ms |   290 ms |       315 ms |
|    1.000 | Kalte Liste neben dem Sicherheitscheck | 135,7 s |  594 ms |   458 ms |       277 ms |
|    1.000 | Warme Liste                            | 23,9 ms | 24,1 ms |  29,7 ms |       6,0 ms |
|    1.000 | Liste nach einer Änderung              |  67,2 s |  302 ms |    47 ms |        14 ms |

Längste Blockade der Event-Loop:

| Einträge | Ablauf                                 |    4.1.2 |   4.3.0 | mit Memo | nach Stufe 1 |
| -------: | -------------------------------------- | -------: | ------: | -------: | -----------: |
|      100 | Kalte Liste                            | 1.107 ms |  4,9 ms |  11,2 ms |      13,2 ms |
|      100 | Kalte Liste neben dem Sicherheitscheck | 1.714 ms |  6,7 ms |   4,1 ms |       4,5 ms |
|      100 | Warme Liste                            |   1,6 ms |  1,3 ms |   1,3 ms |       0,1 ms |
|      100 | Liste nach einer Änderung              |   953 ms |  3,8 ms |   1,6 ms |       0,2 ms |
|      300 | Kalte Liste                            | 1.159 ms |  5,6 ms |   5,7 ms |       4,6 ms |
|      300 | Kalte Liste neben dem Sicherheitscheck | 2.157 ms | 10,6 ms |   6,0 ms |       4,4 ms |
|      300 | Warme Liste                            |   5,0 ms |  5,3 ms |   5,3 ms |       0,4 ms |
|      300 | Liste nach einer Änderung              | 1.246 ms |  6,9 ms |   5,8 ms |       0,5 ms |
|    1.000 | Kalte Liste                            | 1.336 ms | 19,5 ms |  21,6 ms |       5,4 ms |
|    1.000 | Kalte Liste neben dem Sicherheitscheck | 2.710 ms | 29,4 ms |  26,9 ms |       6,3 ms |
|    1.000 | Warme Liste                            |  20,7 ms | 21,4 ms |  25,4 ms |       1,3 ms |
|    1.000 | Liste nach einer Änderung              | 1.348 ms | 19,9 ms |  20,9 ms |       1,2 ms |

Die erste Liste neben dem Sicherheitscheck kostet jetzt so viel wie die erste Liste allein; im Lauf
der Tabelle lag der Sicherheitscheck bei 1.000 Einträgen nach 276 ms vor, die Liste nach 277 ms. Drei
weitere Läufe brauchten bei 1.000 Einträgen 230, 218 und 273 ms neben dem Sicherheitscheck, bei 244,
269 und 301 ms für die kalte Liste allein, 3,2 bis 5,9 ms für die warme Liste und 9,7 bis 14,3 ms
nach einer Änderung. Die längste Blockade lag bei 1.000 Einträgen in allen vier Läufen und allen
Abläufen zwischen 0,7 und 6,3 ms. Die kalte Liste mit 100 Einträgen ist die erste Messung jedes
Laufs; ihre Blockade lag in den vier Läufen zwischen 8 und 14 ms.

Der Zeitgewinn des gemeinsamen Scans ist klein und liegt innerhalb der Streuung einzelner Läufe: Der
zweite Durchlauf war seit dem Bewertungs-Memo bereits billig, und der Wert von 458 ms in der Spalte
„mit Memo“ ist der oben genannte Ausreißer. Gesichert ist, dass nach dem Entsperren nur noch ein Scan
läuft statt zwei. Ein Lauf nur mit dem gemeinsamen Scan, noch ohne den Collator, brauchte bei
1.000 Einträgen 232 ms neben dem Sicherheitscheck, aber weiterhin 26,5 ms für die warme Liste bei
18,8 ms Blockade. Die kürzere warme Liste und die kürzere Blockade stammen also vom Collator.

Ein zusätzlicher Lauf mit `--realistic-5000` brauchte für 5.000 Einträge 1,3 s für die kalte Liste,
1,4 s neben dem Sicherheitscheck, 16 ms für die warme Liste (mit 4.3.0: 128 ms) und 53 ms nach einer
Änderung (mit Memo: 214 ms). Die längste Blockade lag zwischen 3,4 und 11,7 ms (mit Memo: 119 bis
154 ms).

Die Befundzahlen und die Ergebniszahlen der Listen sind in allen Läufen unverändert (1.457 Befunde
bei 1.000 Einträgen). Die Rohdatensätze dieser Läufe liegen nicht im Repository.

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
