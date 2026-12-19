# ADR 0001: Bedrohungsmodell

- Status: angenommen
- Datum: 14. Juli 2026
- Bezug: Welle 0

## Entscheidung

Kryptris priorisiert den Schutz ruhender lokaler Daten. Ein Angreifer darf `profile.json`, Tresorcontainer, Anhänge, Backups und temporäre Schreibstände vollständig kopieren und verändern können, ohne Inhalte zu lesen oder unbemerkt zu manipulieren. Das Master-Passwort oder der Wiederherstellungsschlüssel bleibt für eine erfolgreiche Entschlüsselung zwingend.

## Im Modell

- Diebstahl/Kopie einer ausgeschalteten oder gesperrten Festplatte
- anderer lokaler Benutzer ohne Kontrolle über den entsperrten Kryptris-Prozess
- Offline-Brute-Force gegen kopierte Dateien
- Änderung, Kürzung, Vertauschung oder Wiederholung von Container-/Anhangsdaten
- Absturz oder Stromausfall während eines Schreibvorgangs
- kompromittierter Renderer durch einen UI-/Markdown-/Importfehler
- unbeabsichtigte Offenlegung über Logs, Dateinamen, Zwischenablage oder Tempdateien
- Verlust von Master-Passwort, TOTP-Gerät oder Sicherheitsschlüssel

## Außerhalb des garantierbaren Modells

- Schadsoftware mit Zugriff auf den bereits entsperrten Benutzerprozess
- Administrator-/Kernel-Kompromittierung, DLL-Injektion oder manipuliertes Betriebssystem
- Keylogger, Kamera, physisches Abfilmen oder kompromittierte Zwischenablage
- forensisch garantiertes Überschreiben freier SSD-Blöcke
- Verfügbarkeit bei Verlust sowohl des Master- als auch des Wiederherstellungsschlüssels

Kryptris reduziert diese Risiken durch kurze Klartextlebensdauer, Sperren bei Sitzungswechsel/Standby, Content Protection, Prozessisolation und kryptografisches Löschen. Die UI benennt die Grenzen sichtbar.

## Sicherheitsinvarianten

1. Kein fachlicher Inhalt liegt absichtlich unverschlüsselt auf dem Datenträger.
2. Jeder verschlüsselte Gegenstand/Chunk erhält einen frischen Nonce; Nonces werden nie mit demselben Schlüssel wiederverwendet.
3. Headerwerte, Reihenfolge und Chunkabschluss sind authentifiziert.
4. Renderer und Importdaten bestimmen niemals ungeprüfte Dateipfade.
5. Kopieraktionen geben den Geheimwert nicht als IPC-Antwort zurück.
6. Sperren nullt aktive `Buffer`, verwirft Suchindex, Pending-Faktoren und entschlüsselte Dokumente.
7. Fehlermeldungen und Auditereignisse enthalten IDs/Aktionstypen, aber keine Feldwerte.
8. Recovery entfernt alle Zusatzfaktoren und erzwingt ein neues Master-Passwort.

## Restrisiko

JavaScript-Strings sind unveränderlich und können nicht zuverlässig überschrieben werden. Geheimnisse werden deshalb bevorzugt als `Buffer` verarbeitet und nicht länger gehalten als erforderlich; eine absolute Speicherbereinigung kann Electron/Node nicht garantieren.

## Nachtrag Stufe 7: Codeschritt ohne zweite Ableitung

Ist TOTP eingerichtet, prüft Kryptris das Master-Passwort und den Code in zwei Schritten, leitet das
Passwort aber nur noch einmal mit Argon2id ab. Nach dem richtigen Master-Passwort hält der
Main-Prozess das geöffnete Master-Gate (den Gate-Key als überschreibbaren `Buffer`, nicht das
Passwort) für den Code bereit, so wie seit Stufe 2 für die Abfrage des Sicherheitsschlüssels:

- höchstens zwei Minuten und höchstens eine solche Abfrage zugleich;
- die Sitzung bleibt währenddessen gesperrt: keine Tresor-IPC, und der Zustand verrät weiterhin
  nicht, ob TOTP eingerichtet ist;
- ein neues Entsperren, jede Sperre (auch beim Schließen des Fensters), die Windows-Sitzungssperre
  und Standby (unabhängig von den Sperreinstellungen, auch wenn sie eintreffen, während das Passwort
  oder ein Code noch geprüft wird), „Zurück“ im Codeschritt, eine Wiederherstellung, das
  Programmende und der Ablauf verwerfen die Abfrage und überschreiben den Gate-Key. Die automatische
  Sperre läuft erst nach dem Entsperren; vorher begrenzt der Ablauf nach zwei Minuten. Minimieren
  und Fokusverlust beenden die Abfrage nicht, damit der Code aus einer Authenticator-App am selben
  PC eingegeben werden kann;
- ein falscher Code zählt wie ein falsches Master-Passwort für die Fehlversuchsgrenze und die
  Wartezeit. Nach fünf falschen Codes wird die Abfrage verworfen, und das Master-Passwort ist erneut
  nötig. Ein Code für eine schon verworfene Abfrage zählt nicht als Fehlversuch: Er prüft nichts,
  und der nächste Versuch kostet wieder eine Ableitung des Master-Passworts;
- der Code wird wie bisher gegen den Seed in den geschützten Profilmetadaten geprüft; dafür ist der
  Profilschlüssel kurz geladen und wird bei einem falschen Code sofort wieder gelöscht.

Mit Sicherheitsschlüssel folgt auf den Code die Abfrage des Schlüssels mit demselben Gate. Sie
übernimmt die Restzeit der Codeabfrage und keine neuen zwei Minuten: Das Gate bleibt auch dann
höchstens zwei Minuten nach dem Master-Passwort offen. Der Seed ist dann erst nach dem Schlüssel
lesbar, deshalb prüft Kryptris den Code wie bisher nach dem Schlüssel; ist er falsch, ist das
Master-Passwort erneut nötig.

Sicherheitswirkung: neutral. Der Gate-Key liegt nicht länger im Speicher als bei der Abfrage des
Sicherheitsschlüssels; Schadsoftware mit Zugriff auf den Kryptris-Prozess bleibt außerhalb des
Modells. TOTP bleibt eine lokale Sperre und kein kryptografischer Faktor (ADR 0002). Nachweise: Unit
`factor-service`, Integration `unlock-derivation-count`, UI `App`, Electron-E2E
`electron-vault-flow`.

## Nachtrag Stufe 7-2: Direktentsperrung mit Sicherheitsschlüssel

Neuer, abschaltbarer Entsperrweg ([ADR 0011](adr-0011-quick-unlock.md)): Ein registrierter
PRF-Sicherheitsschlüssel mit eigener PIN kann Kryptris ohne Master-Passwort und ohne
Authenticator-Code öffnen (Entscheidung F1 „Schlüssel + PIN reicht“). Eingerichtet wird er nur aus
einer entsperrten Sitzung mit erneut eingegebenem Master-Passwort. Nach der Handabnahme ist der
Schalter `KEY_UNLOCK_AVAILABLE` seit dem 19. Dezember 2026 auch in der Release-Variante an.

Damit gilt der Satz der Entscheidung oben für Profile mit eingerichteter Direktentsperrung nur
eingeschränkt: Für eine Entschlüsselung genügen dann das Master-Passwort, der
Wiederherstellungsschlüssel **oder** dieser Sicherheitsschlüssel zusammen mit seiner PIN. Für
ruhende Daten bleibt der Schutz bestehen: Eine Kopie von `profile.json` oder eines Backups enthält
nur einen mit einem PRF-Ergebnis des Schlüssels verpackten Gate-Key; ohne das interne Geheimnis des
Schlüssels ist sie offline nicht angreifbar. Das PRF-Ergebnis selbst ist dagegen ein festes
Geheimnis, das bei jeder Entsperrung den Schlüssel verlässt: Wer es einmal mitschneidet, braucht
zusammen mit einer Kopie von `profile.json` den Schlüssel nicht mehr. Wer Schlüssel und PIN hat,
kommt auf jedem PC in das Profil, auf dem das Profil oder ein Backup davon liegt.

- Der Weg leitet das Master-Passwort nicht ab. Solange die Abfrage auf den Schlüssel wartet
  (höchstens zwei Minuten), hält der Main-Prozess keinen Schlüssel. Der Gate-Key entsteht erst beim
  Abschluss und wird dort an die Sitzung übergeben oder überschrieben.
- Ein Fehlversuch (falscher Schlüssel, falsches PRF-Ergebnis, veränderter Header) zählt wie ein
  falsches Master-Passwort für Fehlversuchsgrenze und Wartezeit.
- Invariante 8 gilt auch hier: Die Wiederherstellung entfernt jede Direktentsperrung aus der
  aktuellen `profile.json`. Ältere Kopien des Profils mit Slot bleiben mit Schlüssel und PIN
  nutzbar, auch für die aktuellen Tresore, weil der Profil-Hauptschlüssel bleibt (ADR 0011,
  „Wann ein Slot ungültig wird“). Ein Wechsel des Master-Passworts lässt die Direktentsperrung
  bestehen, weil Gate-Key und Slot unverändert bleiben.
- Invariante 7 gilt auch hier: Aktivitäts- und Fehlerprotokoll nennen nur Ereignistypen.

Wer einmal so entsperrt, kann alle Daten des Profils lesen, auch Backups; ein späterer
Passwortwechsel macht das nicht rückgängig (ADR 0011, Abschnitt „Ehrliche Einordnung“). Das galt
schon bisher für jeden, der einmal das Master-Passwort kannte.

## Nachtrag Stufe 7-4: Schnellentsperrung mit Windows Hello

Zweiter neuer, abschaltbarer Entsperrweg ([ADR 0011](adr-0011-quick-unlock.md), Teil 2): Eine
Windows-Hello-Geste (Gesicht, Fingerabdruck oder Windows-PIN) ersetzt auf diesem PC und in diesem
Windows-Konto das Master-Passwort, höchstens sieben Tage nach dem letzten Entsperren mit dem
Master-Passwort (Entscheidung F2). Authenticator-Code und ein verpflichtender PRF-Schlüssel bleiben
erforderlich. Eingerichtet wird der Weg nur aus einer entsperrten Sitzung mit erneut eingegebenem
Master-Passwort. Nach der Handabnahme ist der Schalter `WINDOWS_HELLO_AVAILABLE` seit dem 19.
Dezember 2026 auch in der Release-Variante an; dort lädt der Main-Prozess unter Windows das native
Modul.

Damit genügt für eine Entschlüsselung auf dem PC mit eingerichtetem Windows Hello auch eine
Hello-Geste in diesem Windows-Konto, zusammen mit den eingerichteten Zusatzfaktoren. Für ruhende
Daten bleibt der Schutz bestehen: Der mit einer Hello-Signatur verpackte Gate-Key liegt nur in einer
Gerätedatei unter `%LOCALAPPDATA%`, nie im Datenordner, in Backups, Tresor-Paketen oder Exporten.
Ohne den Hello-Schlüssel im TPM dieses PCs öffnet weder diese Datei noch eine Kopie davon etwas;
Kopien von `profile.json` und Backups brauchen weiter Master-Passwort oder
Wiederherstellungsschlüssel.

- Die Windows-PIN genügt immer als Geste. Wer sie kennt und am angemeldeten PC sitzt, entsperrt
  Kryptris, falls kein Zusatzfaktor eingerichtet ist; Kryptris sagt das in den Einstellungen.
- Über Remotedesktop lehnt Kryptris Windows Hello ab.
- Fehlversuchszähler (fünf, auch Abbrüche) und Ablauf nach sieben Tagen sind Regeln der Oberfläche,
  keine kryptografische Sperre; die Grenze gegen Raten setzt das TPM.
- Invariante 8 gilt auch hier: Die Wiederherstellung entfernt Windows Hello, ebenso ein Wechsel des
  Master-Passworts, eine Backup-Wiederherstellung, der Import eines Tresor-Pakets und jede Änderung
  an TOTP oder Sicherheitsschlüsseln. Sperren, automatische Sperre und Standby lassen es bestehen.
- Invariante 7 gilt auch hier: Aktivitäts- und Fehlerprotokoll nennen nur Ereignistypen und
  Fehlercodes.

Wer Kryptris einmal so entsperrt, kann alle Daten des Profils lesen, auch Backups; ein späterer
Passwortwechsel, das Ausschalten oder der Ablauf machen das nicht rückgängig (ADR 0011, Abschnitt
„Ehrliche Einordnung“).

## Nachtrag Stufe 7-5: Browser-Anbindung für Chrome und Edge

Neuer, abschaltbarer Weg, auf dem Anmeldedaten Kryptris verlassen
([ADR 0012](adr-0012-browser-bridge.md)). Er ist in der Release-Variante noch nicht vorhanden:
Solange `BROWSER_BRIDGE_AVAILABLE` aus ist, legt Kryptris keine Pipe an und schreibt nichts in die
Registry.

- Auf einen Klick in der Kryptris-Erweiterung liefert Kryptris Benutzername und Passwort eines
  Eintrags an den Browser, nur für die exakt gleiche `https`-Origin des Tabs, nur im obersten
  Frame, nur entsperrt und nur nach einer zweiseitigen Kopplung: Der Benutzer bestätigt sie in
  Kryptris und tippt den dort gezeigten Code in die Erweiterung.
- „Anderer lokaler Benutzer“ bleibt im Modell: Die Named Pipe lässt nur den eigenen Benutzer und
  SYSTEM zu und lehnt Netzwerk-Clients ab. Besetzt ein anderer Benutzer den Namen, solange
  Kryptris ihn nicht hält, kann er die Anbindung blockieren und unverschlüsselte Fehlermeldungen
  senden, aber ohne Kopplungsgeheimnis keine Anfrage lesen und keine verschlüsselte Antwort
  fälschen; das Relay erlaubt ihm nur, den Client zu identifizieren.
- Schadsoftware mit den Rechten des Benutzers bleibt außerhalb des Modells, und der Klick auf
  „Verbinden“ hält sie nicht auf. Sie kann das Kopplungsgeheimnis aus der IndexedDB der
  Erweiterung lesen (Chromium speichert auch nicht exportierbare Schlüssel unverschlüsselt im
  Browserprofil) und eine bestehende Kopplung ohne Dialog nutzen; dann gelten nur die Grenzen. Sie
  kann außerdem den entsperrten Tresor aus dem Kryptris-Prozess lesen, Code in Kryptris oder den
  Browser einschleusen und bei gesperrtem Kryptris selbst einen gefälschten Dialog zeigen.
- Ein übernommenes Store-Konto der Erweiterung kann für jede Origin, die es errät, still Titel und
  Benutzernamen erfragen (bis 30 Anfragen pro Minute, ohne Hinweis) und Passwörter anfordern. Für
  Passwörter begrenzen Grenzen (3 Übergaben pro Minute, 30 pro Stunde, dann Pause), ein
  Windows-Hinweis, sofern Windows Benachrichtigungen zulässt, und die Liste „Verbundene Browser“
  den Schaden und zeigen ihn; verhindern können sie ihn nicht.
- Invariante 5 gilt für den Renderer unverändert: Die Übergabe läuft vom Main-Prozess über die Pipe
  zur Erweiterung, nie über die IPC-Grenze.
- Invariante 7 gilt auch hier: Das Aktivitätsprotokoll nennt nur Eintrags-ID und Kopplungs-ID, nie
  die Adresse; der Windows-Hinweis nennt nur den Browsernamen.
- Offline bleibt: Kryptris baut keine Netzwerkverbindung auf. Den Seiten und dem Service Worker
  der Erweiterung verbietet ihre Content-Security-Policy jede Anfrage; die zum Füllen in die Seite
  eingeschleuste Funktion deckt die Richtlinie nicht ab, für sie sichert nur die Prüfung im
  Bauprozess, dass sie keine Anfrage enthält. Nur der Browser fragt beim Store nach Updates der
  Erweiterung.
