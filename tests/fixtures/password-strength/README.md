# Passwortstärke-Regressionskorpus

`corpus.json` enthält ausschließlich erfundene Passwörter und zu jedem den Score (0 bis 4), den
`evaluatePassword()` aus `src/main/services/password-strength.ts` beim letzten Aufzeichnen geliefert
hat. Der Test `tests/unit/password-strength-corpus.test.ts` schlägt bei jeder Abweichung fehl. So wird
sichtbar, welche Bewertungen sich durch eine Änderung an der Stärkeprüfung oder ein Update von
zxcvbn-ts verschieben.

Aufgezeichnet ist das tatsächliche Verhalten, auch wo es erkennbar falsch ist, zum Beispiel bei
Tastaturläufen auf dem deutschen QWERTZ-Layout. Der Korpus ist damit kein Soll, sondern ein
Vergleichsstand.

## Klassen

- `short-weak`: kurze, verbreitete Passwörter
- `keyboard-walk-qwertz`: Tastaturläufe auf dem deutschen Layout, etwa `yxcvbnm,.-` oder `1qay2wsx3edc`
- `keyboard-walk-qwerty`: dieselben Läufe auf dem US-Layout als Vergleich
- `dictionary-de` und `dictionary-de-leet`: deutsche Wörter ohne und mit Zeichenersetzung
- `word-year-symbol`: Wort, Jahr und Sonderzeichen
- `passphrase`: mehrere Wörter
- `pattern`: Wiederholungen, Folgen und Datumsangaben
- `generator-20`, `random-16`, `random-32`: Zufallspasswörter, die 20 Zeichen im Stil der
  Generator-Voreinstellung
- `token` und `wifi-hex-63`: Hex- und Base64-Schlüssel; bewusst nur wenige, weil jeder davon die
  Prüfung spürbar verlängert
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
