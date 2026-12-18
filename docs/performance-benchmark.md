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

Der Abschnitt [Entsperren](#entsperren) beschreibt eine eigene Messung des Entsperrens. Sie ist nicht
Teil dieses Befehls.

Der Abschnitt [Stufe 4: Hänger und Stillstände](#stufe-4-hänger-und-stillstände) vergleicht
Blockaden von Main-Prozess und Renderer im gebauten Electron vor und nach Stufe 4. Auch er ist nicht
Teil dieses Befehls.

Der Abschnitt [Stufe 7: Entsperren mit TOTP-Code](#stufe-7-entsperren-mit-totp-code) misst das
Entsperren mit Master-Passwort und TOTP-Code vor und nach dem Codeschritt ohne zweite Ableitung. Auch
er ist nicht Teil dieses Befehls.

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
  Bis Stufe 4 setzte das `updatedAt`, und der Sicherheitsreport wurde vollständig verworfen und neu
  berechnet; bis zum Bewertungs-Memo wurde dabei jedes Passwort neu bewertet. Seit Stufe 4 ist ein
  Favorit keine Änderung des Eintrags mehr: `updatedAt` bleibt, und die Liste nutzt den Report der
  warmen Liste.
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

## Entsperren

Stand: 14. Dezember 2026

Die zweite Stufe der Leistungsarbeiten betrifft das Entsperren. Vier Änderungen wirken zusammen:

- Das Master-Passwort wird je Passwortabgabe einmal mit Argon2id abgeleitet statt zweimal; der
  Schritt mit dem Sicherheitsschlüssel kommt ohne weitere Ableitung aus.
- Die Ableitung läuft in einem eigenen Worker-Thread. Der Main-Prozess kann währenddessen andere
  Anfragen beginnen, etwa einen IPC-Aufruf des Renderers oder eine Sperre.
- Anhänge werden beim Entsperren nicht mehr entschlüsselt; gelesen wird nur noch ihr Header.
- Ein Entsperren, das nichts ändert, schreibt `profile.json` nicht mehr neu.

Argon2id-Parameter, Kalibrierziel, abgeleiteter Schlüssel und alle Dateiformate sind unverändert.

### Messaufbau

Diese Werte stammen nicht aus `pnpm benchmark:performance`, sondern aus eigenen Messskripten, die
nicht im Repository liegen. Sie rufen auf dem gebauten `VaultaController` aus `dist/` dieselben
Methoden auf wie die IPC-Handler (`initialize`, `unlock`, `completeSecurityKey`, `recover`, `lock`);
das Modul `electron` ist dabei durch eine Attrappe ersetzt. Jeder Lauf ist ein neuer Node.js-Prozess
auf einer frischen Kopie eines erfundenen Profils, gemessen wird der erste Ablauf dieses
Prozesses. Die Profile tragen die produktiven Argon2id-Parameter: 256 MiB Speicher, Parallelität 1
und die in diesem Container kalibrierten zwei Durchläufe. TOTP-Codes und die Antworten des
Sicherheitsschlüssels erzeugt ein Software-Authenticator; die Zeit, in der ein Mensch den Code
eintippt oder den Schlüssel berührt, ist nicht enthalten.

Alle Werte wurden am 14. Dezember 2026 in einem Linux-Container gemessen (x64, 4 logische CPUs,
Intel Xeon mit 2,30 GHz, Node.js v22.23.5). **Die absoluten Zahlen sind keine Windows-Werte.**
Angegeben ist der Median aus drei Läufen, in eckigen Klammern der kleinste und der größte Wert.
„Vorher“ ist der Stand unmittelbar vor Stufe 2, „nachher“ der Stand mit allen vier Änderungen; beide
verwenden dieselben Profile. Die Rohdaten dieser Läufe liegen nicht im Repository.

### Ableitungen je Ablauf

Gezählt sind die tatsächlichen Argon2id-Ausführungen, im Main-Thread und in Worker-Threads zusammen.
Nachher lief in allen Abläufen keine einzige davon im Main-Thread.

| Ablauf                                                  | vorher | nachher |
| ------------------------------------------------------- | -----: | ------: |
| Master-Passwort                                         |      2 |       1 |
| Falsches Master-Passwort                                |      1 |       1 |
| Master-Passwort und TOTP-Code                           |      3 |       2 |
| Master-Passwort und falscher TOTP-Code                  |      3 |       2 |
| Master-Passwort und Sicherheitsschlüssel mit PRF        |      2 |       1 |
| Master-Passwort und Sicherheitsschlüssel ohne PRF       |      2 |       1 |
| Wiederherstellungsschlüssel, erster Aufruf im Prozess   |      2 |       2 |
| Wiederherstellungsschlüssel, weiterer Aufruf im Prozess |      1 |       1 |

Mit TOTP schickt der Renderer das Master-Passwort zweimal, erst allein und dann mit dem Code; jede
Abgabe kostet eine Ableitung (seit Stufe 7 nicht mehr, siehe
[Stufe 7: Entsperren mit TOTP-Code](#stufe-7-entsperren-mit-totp-code)). Die Wiederherstellung leitet das neue Master-Passwort ab und misst beim
ersten Aufruf eines Prozesses vorher einmal mit einem Durchlauf, um die Parameter zu kalibrieren;
daran hat Stufe 2 nichts geändert. Ein falsches Master-Passwort kostet weiterhin genau eine Ableitung
und liefert dieselbe Fehlermeldung.

### Dauer und längste Blockade des Main-Threads

Profil mit 300 Einträgen in einem Tresor, sofern nicht anders angegeben. Die Dauer ist die Summe der
Controller-Aufrufe eines Ablaufs, bei TOTP also beider Passwortabgaben und beim Sicherheitsschlüssel
des Passwort- und des Schlüsselschritts. Die Blockade ist die längste Verspätung eines alle 5 ms
fälligen Timers im Main-Thread; die Sonde meldet Verspätungen erst ab 20 ms. Für
„nachher“ steht der größte Wert aus den drei Läufen, „–“ heißt: in keinem Lauf eine Verspätung über
20 ms.

| Ablauf                                 |           Dauer vorher |          Dauer nachher |        Blockade vorher | Blockade nachher |
| -------------------------------------- | ---------------------: | ---------------------: | ---------------------: | ---------------: |
| Master-Passwort                        | 1.547 ms [1.485–1.635] |       889 ms [782–895] |       760 ms [722–854] |                – |
| Master-Passwort, 1.000 Einträge        | 1.566 ms [1.537–1.722] |       914 ms [871–922] |       762 ms [733–868] |            44 ms |
| Falsches Master-Passwort               |       718 ms [693–766] |       770 ms [718–784] |       713 ms [688–761] |            21 ms |
| Master-Passwort und TOTP-Code          | 2.256 ms [2.215–2.266] | 1.715 ms [1.653–1.750] |       779 ms [776–809] |            23 ms |
| Sicherheitsschlüssel mit PRF           | 1.610 ms [1.512–1.663] |       848 ms [823–880] |       777 ms [725–867] |                – |
| Sicherheitsschlüssel ohne PRF          | 1.454 ms [1.444–1.539] |       866 ms [819–907] |       712 ms [700–745] |                – |
| Wiederherstellungsschlüssel, 1. Aufruf | 1.242 ms [1.207–1.246] | 1.347 ms [1.225–1.442] | 1.178 ms [1.134–1.181] |            22 ms |

Vorher stand der Main-Thread je Ableitung einmal für deren ganze Dauer, beim Entsperren mit
Master-Passwort also zweimal hintereinander; bei der Wiederherstellung liefen Kalibrierung und
Ableitung als eine einzige Blockade durch. Nachher blieb jede gemessene Verspätung unter 50 ms. Das
„–“ der Zeile „Master-Passwort“ gilt nur für deren drei Läufe: In den Läufen des nächsten Abschnitts
meldete die Sonde für dasselbe Profil ohne Anhänge einmal 35 ms (im zweiten Durchgang einmal 20 ms)
und mit Anhängen zweimal 21 ms. Die Verspätung bei 1.000 Einträgen fällt nicht in die Ableitung: In
drei eigens dafür aufgezeichneten Läufen lagen alle Verspätungen (21 bis 27 ms) vollständig nach der
Rückkehr der Ableitung und endeten 44 bis 75 ms danach, also während der Tresor geladen wird.

Die einzelne Ableitung ist nicht schneller geworden: Der Argon2id-Aufruf dauerte im Worker im Median
735 ms, vorher im Main-Thread 732 ms. Start und Ende des Threads, das Laden von `hash-wasm` und der
Nachrichtenaustausch kosteten je Ableitung zusätzlich 34 bis 57 ms (Median 43 ms); darin läuft die
Zählsonde der Messung mit, die in jeden Worker geladen wird. Abläufe mit unveränderter Zahl an
Ableitungen, also das falsche Master-Passwort und die Wiederherstellung, sind deshalb nicht kürzer
als vorher.

Ein zweiter vollständiger Durchgang direkt danach ergab in der Reihenfolge der Tabelle 754, 823,
756, 1.506, 782, 804 und 1.186 ms; der Argon2id-Aufruf selbst dauerte dort im Median 683 ms. Derselbe
Stand lag im zweiten Durchgang also um bis zu 15 % niedriger. Die größte Verspätung des zweiten
Durchgangs betrug 32 ms, wieder bei 1.000 Einträgen.

### Anteil außerhalb der Ableitung mit Anhängen

Dauer des Entsperrens mit Master-Passwort abzüglich der Zeit in der Ableitung, für dasselbe Profil mit
300 Einträgen ohne Anhänge, mit zehn Anhängen zu je 1 MB und mit zehn Anhängen zu je 10 MB:

| Anhänge    |                 vorher |       nachher | Gelesene Anhangsbytes vorher | nachher |
| ---------- | ---------------------: | ------------: | ---------------------------: | ------: |
| keine      |          58 ms [58–66] | 58 ms [52–63] |                            0 |       0 |
| 10 × 1 MB  |       193 ms [174–230] | 62 ms [60–81] |                   10.496.540 |   5.980 |
| 10 × 10 MB | 1.147 ms [1.103–1.217] | 71 ms [57–80] |                  104.870.650 |   5.980 |

Vorher wurde jeder Anhang bei jedem Entsperren vollständig gelesen und entschlüsselt, rund 11 ms je
MB. Nachher liest das Entsperren je Anhang nur den Header, unabhängig von der Dateigröße; mit
100 MB Anhängen dauerte es insgesamt 843 ms [794–980] statt 2.599 ms [2.509–2.857]. Im zweiten
Durchgang lagen die drei Werte bei 50, 63 und 54 ms. Die Unterschiede zwischen den drei Zeilen
liegen damit innerhalb der Streuung. Die Dateien kamen in allen Läufen aus dem Seitencache; von
einem kalten Datenträger wäre der frühere Aufwand höher gewesen.

Die Zeile ohne Anhänge misst dasselbe wie die Zeile „Master-Passwort“ der vorigen Tabelle. Über die
sechs Läufe beider Zeilen lag der Anteil außerhalb der Ableitung vorher zwischen 52 und 66 ms und
nachher zwischen 52 und 74 ms. Bei 1.000 Einträgen waren es vorher 99 ms [99–112] und nachher 117 ms
[103–128], im zweiten Durchgang 94 ms [83–106]. Dieser Anteil wächst weiterhin mit der Zahl der
Einträge; das Lesen und Prüfen des Tresors hat Stufe 2 nicht verändert.

Ein Entsperren ohne Änderung schrieb vorher zwei Dateien neu, `profile.json` und `audit.vaulta`.
Nachher ist es nur noch `audit.vaulta` mit dem Auditeintrag zum Entsperren. Ein fehlgeschlagener
Versuch schreibt vorher wie nachher nichts. Beim Entsperren mit Sicherheitsschlüssel kommt
`profile.json` nur dann hinzu, wenn der Schlüssel einen neuen Signaturzähler meldet; der
Software-Schlüssel der Messung zählt bei jeder Antwort hoch.

### Im gebauten Electron

Dieselbe Messung lief zusätzlich mit dem gebauten Workspace in Electron 43.1.0 für Linux (Node.js
v24.18.0) unter Xvfb, je drei App-Starts mit dem Profil mit 300 Einträgen. Gemessen ist die Dauer des
IPC-Aufrufs zum Entsperren im Main-Prozess:

| Entsperren                |                 vorher |              nachher |
| ------------------------- | ---------------------: | -------------------: |
| erstes nach dem App-Start | 1.875 ms [1.737–1.955] | 1.072 ms [851–1.094] |
| zweites nach einer Sperre | 1.785 ms [1.713–1.802] |     913 ms [908–944] |

Vorher stand der Main-Thread in jedem dieser Aufrufe zweimal für 774 bis 976 ms. Die Sonde dieser
Messung meldet Verspätungen erst ab 50 ms; nachher meldete sie in keinem der sechs Aufrufe eine, und
die Ableitung lief jedes Mal im Worker. Der zweite Durchgang ergab 846 ms [843–887] und 836 ms
[796–897], ebenfalls ohne gemeldete Verspätung. Electron lief dabei ohne GPU, ohne Chromium-Sandbox
und mit einer Kopie von `dist/`, in der dafür eine Zeile geändert ist, also nicht in der
ausgelieferten Konfiguration.

### Nicht gemessen

Auf Windows wurde nichts davon gemessen; Dateisystemkosten wie `fsync` und Umbenennen sowie die
Dauer der Ableitung können dort anders ausfallen. Nicht gemessen sind außerdem ein echter
Sicherheitsschlüssel samt Windows-Dialog, der Speicherbedarf während der Ableitung und ein kalter
Datenträger. Renderer-Frames während des Entsperrens wurden nur unter Xvfb ohne GPU beobachtet; das
ist kein Nachweis. Für die Ziele des Abschnitts [Bewusste Abnahmegrenze](#bewusste-abnahmegrenze)
gilt deshalb auch hier, dass sie durch diese Werte weder erfüllt noch widerlegt sind.

## Stufe 4: Hänger und Stillstände

Gemessen mit dem Stufe-4-Harness in einem Linux-Container mit 4 CPUs, im gebauten Workspace in
Electron 43.1.0 für Linux unter Xvfb mit `--disable-gpu`, ohne Chromium-Sandbox und mit einer Kopie
von `dist/`, in der dafür eine Zeile geändert ist. „Vorher“ ist der Stand vor Stufe 4, „nachher“ der
Stand nach Stufe 4, je ein Lauf. Profile: 1.000 und 5.000 realistische Einträge mit
Produktions-Argon2id; Importe aus einer Chrome-CSV-Datei. Die Main-Sonde misst Verspätungen eines
5-ms-Takts; Renderer-Werte sind Long Tasks und Event-Timing-Dauern aus Chromium. Auf Windows wurde
nichts davon gemessen, insbesondere nicht mit Grafikbeschleunigung.

### Längste Blockade des Main-Prozesses

| Ablauf                                   |    vorher | nachher |
| ---------------------------------------- | --------: | ------: |
| alle Aktionen, 1.000 Einträge (Maximum)  |    562 ms |   70 ms |
| Importvorschau 1.000 Zeilen              |    562 ms |   37 ms |
| Importvorschau 5.000 Zeilen in 5.000     | 12.151 ms |   72 ms |
| Import ausführen 5.000 Zeilen in 5.000   |    768 ms |  251 ms |
| Anhang 50 MiB hinzufügen, 1.000 Einträge |     86 ms |   26 ms |
| Anhang 50 MiB hinzufügen, 5.000 Einträge |    470 ms |  131 ms |
| erneutes Entsperren, 5.000 Einträge      |    408 ms |  355 ms |

Die Antwort auf die Importvorschau kam bei 1.000 Zeilen nach 260 ms (vorher 651 ms) und bei 5.000
Zeilen nach 1.947 ms (vorher 12.623 ms); in dieser Zeit beantwortet der Main-Prozess andere Anfragen.
Im Controller-Lauf ohne Electron sank die Vorschau von 1.000 Zeilen in 1.000 Einträge von 436 ms auf
33 ms längste Blockade. Bei 5.000 Einträgen blockieren einzelne Schreibvorgänge den Main-Prozess
weiterhin 100 bis 200 ms, weil das ganze Dokument geprüft, verschlüsselt und geschrieben wird; das
liegt über der typischen Tresorgröße und ist bewusst zurückgestellt.

### Renderer

| Ablauf, 1.000 Einträge                                    |                vorher |    nachher |
| --------------------------------------------------------- | --------------------: | ---------: |
| Sicherheitszentrale öffnen, längster Long Task            |                209 ms |     keiner |
| „Integrität prüfen“, langsamste Interaktion               |                376 ms |      56 ms |
| Sicherheitszentrale 8 s offen, Long Tasks über 50 ms      |          7 (65–86 ms) |          0 |
| Importvorschau 5.000 Zeilen, Long Tasks                   | 325, 639, 331, 251 ms |     keiner |
| „Alle auswählen“ bei 5.000 Zeilen, langsamste Interaktion |              2.160 ms |      48 ms |
| „Alle auswählen“ bei 1.000 Zeilen, langsamste Interaktion |                232 ms |      64 ms |
| Tippen in der Strg+K-Befehlsliste, Median/Maximum         |          160 / 248 ms | 16 / 16 ms |
| Tippen in einer Notiz im Editor, Median/Maximum           |          176 / 288 ms | 16 / 24 ms |
| Passwortgenerator öffnen                                  |                296 ms |      32 ms |

Long Tasks über 100 ms traten in den gemessenen Schritten mit 1.000 Einträgen nachher nicht mehr auf,
und keine Interaktion dauerte länger als 200 ms. Die Werte für die Strg+K-Befehlsliste (seit Stufe 5
der Schnellzugriff) und Editor stammen aus Software-Rendering; mit Grafikbeschleunigung unter Windows
kann der Unterschied kleiner sein.

### Weitere Werte

- Entsperren mit 1.000 Einträgen bis zur ersten Zeile: 1.890 ms vorher und nachher.
- Favorit setzen bei 1.000 Einträgen: 4 statt 8 Anfragen der Oberfläche, Liste nach 57 ms (vorher
  89 ms). In den Papierkorb verschieben: 4 statt 8 Anfragen, Liste nach 218 ms (vorher 320 ms).
- Entsperren der gepackten Linux-Anwendung (Worker aus `app.asar`): 1.390 ms und 1.379 ms (vorher
  1.393 ms und 1.365 ms).
- Eine hängende Schlüsselableitung wird nach 60 s abgebrochen; der nächste Entsperrversuch gelingt.
  Nach einem Absturz der Anzeige erscheint der Sperrbildschirm, und nach einer automatischen Sperre
  während eines Hängers wurde die Anzeige 3 s später neu gestartet.
- In keinem Electron-Lauf gab es Seitenfehler oder nicht behandelte Ablehnungen im Main-Prozess.

## Stufe 5: Optik und Navigation

Stand: 16. Dezember 2026

Gemessen im selben Linux-Container wie Stufe 4, je ein Lauf. „Vorher“ ist der Stand vor Stufe 5,
„nachher“ der Stand nach Stufe 5. Zeilen und Editor wurden im gebauten Workspace in Chromium mit
Software-Rendering gemessen, die Stufe-4-Abläufe in Electron 43.1.0 unter Xvfb. Unter Windows, mit
Grafikbeschleunigung, mit Segoe UI Variable oder mit 150–200 % Skalierung wurde nichts davon
gemessen.

### Zeilenhöhe und sichtbare Einträge

Die virtualisierte Liste rechnet jetzt mit 60 px je Zeile (`ENTRY_ROW_HEIGHT`, vorher 90 px). Die
Oberfläche über der Liste ist bei 1440 × 900 noch 101 px hoch (vorher 371 px).

| Fenstergröße | vollständig sichtbare Zeilen vorher | nachher |
| ------------ | ----------------------------------: | ------: |
| 1080 × 680   |                                   3 |       9 |
| 1280 × 720   |                                   3 |      10 |
| 1440 × 900   |                                   5 |      13 |
| 1920 × 1080  |                                   7 |      16 |

### Editor eines sehr großen Eintrags öffnen

Gemessen wird der Klick auf „Bearbeiten“ bei einem Eintrag mit 60 eigenen Feldern, einer Notiz mit
rund 60.000 Zeichen, 25 Tags und 15 Webseiten, bis zwei Frames gezeichnet sind.

| Lauf                                | vorher                        | nachher            |
| ----------------------------------- | ----------------------------- | ------------------ |
| ohne CPU-Drosselung, 4 Läufe        | 95–101 ms                     | 39–65 ms           |
| Long Tasks über 50 ms, ungedrosselt | 51, 69, 67, 64 ms             | keine              |
| 4-fache CPU-Drosselung, 3 Läufe     | 470–507 ms                    | 127–416 ms         |
| Long Tasks, 4-fach gedrosselt       | 109/90/279, 354/72, 344/67 ms | 139, 288/88, 85 ms |
| DOM-Knoten der Seite danach         | 1.388                         | 1.115              |

Ohne Drosselung entsteht beim Öffnen kein Long Task mehr. Mit 4-facher Drosselung bleiben einzelne
Long Tasks bis 288 ms; sie sind kürzer und seltener als vorher, aber nicht verschwunden.

### Stufe-4-Abläufe nach Stufe 5

Der Stufe-4-Harness lief auf dem Endstand von Stufe 5 erneut. Mit 1.000 Einträgen trat kein Long Task
über 100 ms und keine Interaktion über 200 ms auf. Tippen im Schnellzugriff und in einer Notiz im
Editor lag bei 16 ms im Median und 16 ms im Maximum, das Öffnen des Passwortgenerators bei 24 ms
(Stufe 4: 32 ms). Entsperren bis zur ersten Zeile dauerte 1.930 ms (Stufe 4: 1.890 ms; ein einzelner
Lauf, die Abweichung liegt im Rauschen dieser Umgebung). Es gab keine Seitenfehler.

## Stufe 7: Entsperren mit TOTP-Code

Stand: 17. Dezember 2026

Bisher schickte der Renderer mit TOTP das Master-Passwort zweimal, erst allein und dann mit dem
Code, und jede Abgabe kostete eine Argon2id-Ableitung. Jetzt hält der Main-Prozess nach der
Passwortabgabe das geöffnete Master-Gate höchstens zwei Minuten für den Code bereit; der Codeschritt
(`vaulta:auth:totp-complete`) leitet nicht mehr ab. Argon2id-Parameter, Dateiformate und die Prüfung
des Codes sind unverändert.

Gemessen wie im Abschnitt [Entsperren](#entsperren), mit eigenen Messskripten außerhalb des
Repositorys: Sie rufen auf dem gebauten `VaultaController` aus `dist/` dieselben Methoden auf wie
die IPC-Handler (`initialize`, `unlock`, vorher `unlock` mit Code, nachher `completeTotpUnlock`);
`electron` ist durch eine Attrappe ersetzt. Jeder Lauf ist ein neuer Node.js-Prozess auf einer
frischen Kopie desselben erfundenen Profils mit 300 Einträgen in einem Tresor und den produktiven
Argon2id-Parametern (256 MiB Speicher, Parallelität 1, im Container kalibriert auf zwei Durchläufe).
Das Profil mit TOTP ist eine Kopie des Profils ohne TOTP, beide leiten also mit denselben Parametern
ab. Den Code erzeugt ein Software-Authenticator; die Zeit für die Eingabe ist nicht enthalten.
„Vorher“ ist der Stand unmittelbar vor diesem Schritt, „nachher“ der Stand mit ihm.

Linux-Container, x64, 4 logische CPUs, Intel Xeon mit 2,30 GHz, Node.js v22.23.5. **Die absoluten
Zahlen sind keine Windows-Werte.** Angegeben ist der Median aus drei Läufen, in eckigen Klammern der
kleinste und der größte Wert; die Dauer ist die Summe der Controller-Aufrufe eines Ablaufs.

| Ablauf                        | Ableitungen vorher | nachher |           Dauer vorher |    Dauer nachher |
| ----------------------------- | -----------------: | ------: | ---------------------: | ---------------: |
| Master-Passwort               |                  1 |       1 |       724 ms [693–730] | 746 ms [664–758] |
| Master-Passwort und TOTP-Code |                  2 |       1 | 1.356 ms [1.320–1.430] | 737 ms [718–740] |

Ein zweiter Durchgang direkt danach ergab vorher 724 ms und 1.387 ms, nachher 684 ms und 721 ms.
Mit TOTP dauert das Entsperren damit so lange wie mit dem Master-Passwort allein, etwa halb so lange
wie vorher. Die längste Verspätung des Main-Threads (`monitorEventLoopDelay`, Auflösung 5 ms) lag in
allen Läufen bei höchstens 19 ms. Die Zahl der Ableitungen sichert der Integrationstest
`unlock-derivation-count`.

Mit Sicherheitsschlüssel ändert sich die Zahl der Ableitungen ebenfalls von zwei auf eine, wenn TOTP
eingerichtet ist; diese Dauer wurde nicht eigens gemessen. Auf Windows wurde nichts davon gemessen.

## Stufe 7-4: Entsperren mit Windows Hello

Stand: 18. Dezember 2026. **Noch nicht gemessen.**

Das Entsperren mit Windows Hello leitet kein Argon2id ab; das sichert die Integration
`windows-hello` („entsperrt mit einer Hello-Geste ohne Master-Passwort und ohne Argon2id“). Die Zeit
bestimmen deshalb die Abfrage von Windows, die Signatur im Sicherheitschip und das Öffnen der
Tresore, nicht der Schlüssel aus dem Master-Passwort. Unter Linux gibt es nur den nachgebildeten
Hello-Adapter; Zahlen damit sagten über Windows nichts aus und stehen deshalb hier nicht.

Nachzutragen nach der Handabnahme ([docs/acceptance.md](acceptance.md), Stufe 7-4), mit dem
ZIP-Testbuild der Variante `experimental`, dem Profil mit 300 Einträgen aus dem Abschnitt
[Entsperren](#entsperren) und je drei Läufen. Gerät, Windows-Version, Architektur und Art des
Sicherheitschips (TPM 2.0 oder vTPM) angeben.

| Ablauf                                                                  | Gerät | Dauer |
| ----------------------------------------------------------------------- | ----- | ----- |
| Einrichten: letzte Bestätigung bis Meldung „Windows Hello eingerichtet“ | offen | offen |
| Entsperren: Bestätigung der Geste bis zur ersten Zeile                  | offen | offen |
| zum Vergleich: Abschicken des Master-Passworts bis zur ersten Zeile     | offen | offen |

Die Zeit, in der die Person die Geste ausführt, gehört nicht zur Messung.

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
