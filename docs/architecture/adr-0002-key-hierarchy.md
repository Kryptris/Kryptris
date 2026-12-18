# ADR 0002: Schlüsselhierarchie

- Status: angenommen
- Datum: 14. Juli 2026
- Bezug: Welle 0, 3 und 5

## Entscheidung

Kryptris nutzt eine Umschlagverschlüsselung. Beim Setup entstehen zufällig:

- Profil-Gate-Key: 256 Bit
- Profil-Hauptschlüssel: 256 Bit
- Recovery-Schlüssel: 256 Bit plus Prüfsumme
- pro Tresor ein zufälliges HKDF-Salt
- pro Anhang ein zufälliger Dateischlüssel

Das Master-Passwort wird mit Argon2id und einem 128-Bit-Salt verarbeitet. Produktparameter beginnen bei 262.144 KiB, werden auf ungefähr eine Sekunde kalibriert und samt Formatversion gespeichert. Der abgeleitete Schlüssel verschlüsselt nur den stabilen Profil-Gate-Key. Der Profil-Gate-Key schützt den Profil-Hauptschlüssel. Ein Passwortwechsel muss daher weder Tresore noch PRF-Wraps neu verschlüsseln.

## Ableitungen

HKDF-SHA-256 erzeugt domänenseparierte Schlüssel:

```text
Profil-Hauptschlüssel
  +-- "vaulta/profile-metadata/v1" -> geschützte Profilmetadaten
  +-- "vaulta/audit/v1"            -> Aktivitätsprotokoll
  +-- "vaulta/search/v1"           -> flüchtiger Suchindexkontext
  +-- "vaulta/vault/v1" + Salt     -> jeweiliger Tresorschlüssel

Tresorschlüssel
  +-- "vaulta/attachment-wrap/v1"  -> Umschlag der Dateischlüssel
```

Info-Strings, Profil-/Tresor-ID und Formatversion werden als AAD gebunden.

## Zusätzliche Zugänge

- Recovery: Ein separater HKDF-Schlüssel aus 256 zufälligen Bits schützt eine zweite Kopie des Profil-Gate-/Hauptschlüsselzugangs. Der Klartext wird nicht gespeichert.
- FIDO2 PRF: `HKDF(Profil-Gate-Key, WebAuthn-PRF-Ergebnis, keyId)` bildet einen echten zusätzlichen Wrap. Sobald mindestens ein PRF-Schlüssel verpflichtend ist, existiert kein Master-only-Wrap des Profil-Hauptschlüssels.
- FIDO2 ohne PRF: Nur verifizierte Anwesenheit nach Master-Unlock; sichtbar als schwächer markiert.
- TOTP: Seed liegt in geschützten Profilmetadaten. Es ist eine lokale Sperre und kein gleichwertiger kryptografischer Faktor.

Mindestens zwei PRF-fähige Sicherheitsschlüssel werden empfohlen. Recovery ist der einzige vorgesehene Weg, wenn alle verpflichtenden Schlüssel verloren sind.

## Speicherlebensdauer

Entschlüsselte Schlüssel liegen nur im Main-Prozess in überschreibbaren `Buffer`-Objekten. `lock()`, Prozessende, Windows-Sitzungssperre und Standby überschreiben sie und verwerfen abgeleitete Zustände. Ein Garbage-Collector kann frühere interne Kopien nicht absolut ausschließen; APIs vermeiden unnötige Konvertierung in Strings.

## Nachtrag Stufe 5: Ableitung im Hauptprozess, wenn der Worker nicht startet

Argon2id läuft in einem eigenen Worker-Thread (Stufe 2). Kann dieser Worker nicht gestartet oder
geladen werden (Konstruktor wirft, Fehler vor `online`, fehlendes oder defektes Modul), endet das
Entsperren nicht mehr mit einem Fehler. Dieselbe Ableitung läuft einmal im Hauptprozess, im selben
Platz der Warteschlange:

- exakt mit den Parametern, die der Worker erhalten hätte (Speicher, Iterationen, Parallelität,
  Ausgabelänge); es gibt keine schwächeren oder abgeleiteten Ersatzparameter, und der Schlüssel ist
  bytegleich mit dem des Workers;
- nur bei einem Startfehler des Workers. Eine Zeitüberschreitung oder ein Absturz während der
  Ableitung bleibt ein interner Fehler wie bisher und wird nicht im Hauptprozess wiederholt;
- nach dem Hinweis „Die Schlüsselableitung läuft ausnahmsweise im Hauptprozess. Das Fenster kann
  kurz nicht reagieren.“ (einmal je Sitzung) und einer Pause von 50 ms, damit die Oberfläche ihn
  zeichnen kann, bevor der Hauptprozess rechnet;
- die an `hash-wasm` übergebenen Kopien von Passwort und Salt werden danach überschrieben;
- die nächste Ableitung versucht wieder den Worker;
- fehlt auch `hash-wasm` im Hauptprozess, rät Kryptris zur Neuinstallation; ein gescheiterter
  Rückfall ist ein interner Fehler und kein falsches Master-Passwort.

Jeder Rückfall, jede Zeitüberschreitung und jeder Absturz der Ableitung hinterlässt eine Zeile im
[Fehlerprotokoll](adr-0008-local-error-log.md). Die Build-Prüfung scheitert, wenn ihre eigene
Ableitung den Rückfall gebraucht hat. Nachweise: Unit `key-derivation-fallback`,
`key-derivation-equality`, Integration `unlock-derivation-count`.

## Nachtrag Stufe 7-2: Wrap für die Direktentsperrung

Ein Slot der Direktentsperrung ([ADR 0011](adr-0011-quick-unlock.md)) ist ein weiterer Zugang zum
Profil-Gate-Key, gleichrangig neben dem Argon2id-Wrap des Master-Passworts:

```text
PRF des Sicherheitsschlüssels mit directSalt (nur mit Benutzerverifikation)
  -> HKDF-SHA-256(salt = directSalt,
       info = "kryptris/key-unlock/v1|<profileId>|<keyId>|<slotId>")  -> kek
       -> AES-256-GCM(Profil-Gate-Key || PRF-Geheimnis des Schlüssel-Wraps,
            AAD = "kryptris/key-unlock-wrap/v1|<profileId>|<keyId>|<credentialId>|<slotId>|<epoch>")
```

- Der Slot liegt in den öffentlichen Faktordaten des Profilheaders, die unter dem Gate-Key
  authentifiziert sind (Faktordaten Version 2). Nach dem Auspacken prüft Kryptris diesen HMAC mit
  dem ausgepackten Gate-Key und, dass Slot und Schlüssel genau so dort stehen.
- Das eingebettete PRF-Geheimnis ist dasselbe, das den verpflichtenden Zusatz-Wrap
  `HKDF(Profil-Gate-Key || PRF-Ergebnis, keyId)` dieses Schlüssels öffnet. Dieser Wrap bleibt
  unverändert und verpflichtend; der Profil-Hauptschlüssel wird weiterhin nur über ihn
  freigegeben. Ohne eingebettetes Geheimnis bleibt er zu.
- Der Profil-Hauptschlüssel selbst wird nicht zusätzlich verpackt, und es entsteht kein
  Master-only-Wrap.
- Die Info- und AAD-Texte stehen ohne das sonst übliche Präfix `vaulta:` genau so in ADR 0011;
  jeder Bestandteil ist an Profil, Schlüssel, Credential, Slot und Generation gebunden.
- Ein Passwortwechsel ändert den Gate-Key nicht und lässt den Slot gültig; die Wiederherstellung
  erzeugt einen neuen Gate-Key und entfernt alle Faktordaten samt Slots.
