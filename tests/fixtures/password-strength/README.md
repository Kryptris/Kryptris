# Passwortstärke-Regressionskorpus

`corpus.json` enthält ausschließlich erfundene Passwörter und zu jedem den Score (0 bis 4), den
`evaluatePassword()` aus `src/main/services/password-strength.ts` beim letzten Aufzeichnen geliefert
hat. Der Test `tests/unit/password-strength-corpus.test.ts` schlägt bei jeder Abweichung fehl. So wird
sichtbar, welche Bewertungen sich durch eine Änderung an der Stärkeprüfung oder ein Update von
zxcvbn-ts verschieben.

Aufgezeichnet ist das tatsächliche Verhalten, auch wo es erkennbar falsch ist, zum Beispiel
`ichliebedich` mit Score 3 oder der Tastaturlauf `yaq1xsw2cde3` mit Score 4. Der Korpus ist damit
kein Soll, sondern ein Vergleichsstand. Bis `@zxcvbn-ts/core` 4.1.2 galten auch einfache Läufe auf
dem deutschen QWERTZ-Layout wie `yxcvbnm,.-` als stark; seit 4.3.0 werden sie erkannt.

Dasselbe Update hat auch in die andere Richtung gewirkt: Passwörter mit einem englischen Wort vom
Anfang der Diceware-Liste gelten seit 4.3.0 als eine Stufe stärker. `Afar1992#`, `Animation1975-`
oder `ouch.absurd` stiegen von Score 2 auf 3 und verloren damit den Befund „Schwaches Passwort“. Die
Klasse `diceware-en` hält diesen Stand fest, damit eine weitere Verschiebung auffällt.

## Klassen

- `short-weak`: kurze, verbreitete Passwörter
- `keyboard-walk-qwertz`: Tastaturläufe auf dem deutschen Layout, etwa `yxcvbnm,.-` oder `1qay2wsx3edc`
- `keyboard-walk-qwerty`: dieselben Läufe auf dem US-Layout als Vergleich
- `dictionary-de` und `dictionary-de-leet`: deutsche Wörter ohne und mit Zeichenersetzung
- `word-year-symbol`: Wort, Jahr und Sonderzeichen
- `diceware-en`: englische Wörter der Diceware-Liste vom Anfang und vom Ende des Alphabets, allein,
  mit Ziffern, mit Jahr und Sonderzeichen und zu zweit
- `passphrase`: mehrere Wörter
- `pattern`: Wiederholungen, Folgen und Datumsangaben
- `generator-20`, `random-16`, `random-32`: Zufallspasswörter, die 20 Zeichen im Stil der
  Generator-Voreinstellung
- `token` und `wifi-hex-63`: Hex- und Base64-Schlüssel
- `user-inputs`: Passwörter, die Titel, Benutzername, Webseite oder Tags des Eintrags enthalten;
  `userInputs` wird wie im Sicherheitscheck an die Bewertung übergeben

## Scores neu aufzeichnen

Nach einer beabsichtigten Änderung:

```powershell
corepack pnpm exec cross-env KRYPTRIS_UPDATE_STRENGTH_CORPUS=1 vitest run tests/unit/password-strength-corpus.test.ts
```

Der Lauf überschreibt nur die Scores; Passwörter und Klassen bleiben unverändert. Die Änderung an
`corpus.json` gehört in denselben Commit wie ihre Ursache und sollte Zeile für Zeile geprüft werden.

zxcvbn bewertet Jahreszahlen und Datumsangaben relativ zum aktuellen Jahr. Der Test stellt die Uhr
deshalb fest auf den 1. Juli 2026, damit die aufgezeichneten Scores nicht vom Tag der Ausführung
abhängen.
