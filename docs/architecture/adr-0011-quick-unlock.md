# ADR 0011: Schnellentsperrung (Sicherheitsschlüssel und Windows Hello)

- Status: angenommen für Teil 1 (Sicherheitsschlüssel); Teil 2 (Windows Hello) folgt mit Stufe 7-4
- Datum: 18. Dezember 2026
- Bezug: Stufe 7-2, Entscheidung F1 des Projektinhabers

## Problem

Das Entsperren kostet heute eine Argon2id-Ableitung des Master-Passworts (etwa eine Sekunde, so
kalibriert) und, falls eingerichtet, den Authenticator-Code und den Sicherheitsschlüssel. Wer einen
FIDO2-Sicherheitsschlüssel mit PRF-Erweiterung und eigener PIN besitzt, möchte Kryptris mit diesem
Schlüssel allein öffnen: antippen, Schlüssel-PIN eingeben, fertig.

Diese ADR beschreibt die Schnellentsperrung allgemein. Teil 1 regelt die Direktentsperrung mit
einem Sicherheitsschlüssel. Teil 2 (Windows Hello) ergänzt sie in Stufe 7-4 und nutzt dasselbe
Slot-Schema.

## Entscheidung (Teil 1)

Ein registrierter PRF-Sicherheitsschlüssel kann zusätzlich „direkt entsperren“. Der Projektinhaber
hat dafür F1 = „Schlüssel + PIN reicht“ gewählt:

- Schlüssel antippen und die PIN des Schlüssels (oder seinen Fingerabdruck) eingeben genügt. Auf
  diesem Weg entfallen das Master-Passwort und der Authenticator-Code (TOTP).
- Kein Argon2id: Der Weg leitet das Master-Passwort nicht ab.
- Opt-in je Schlüssel, nur aus einer entsperrten Sitzung und nur nach erneuter Eingabe des
  Master-Passworts (dieselbe Regel wie für jede andere Faktoränderung seit Stufe 5).
- Das Master-Passwort bleibt für alles ein Ersatzweg; die Wiederherstellung bleibt unverändert.
- Der Schalter `KEY_UNLOCK_AVAILABLE` aus Stufe 7-0 ist in der Release-Variante `false`. Dort lehnt der Main-Prozess jeden Einstieg mit `FEATURE_DISABLED` ab.
  Eingeschaltet wird er erst nach dem Test des Projektinhabers mit einem echten Schlüssel unter
  Windows in einem experimentellen Build (eigener Commit, `docs/acceptance.md`).

### Slot im Profilheader

Ein Slot liegt in den öffentlichen Faktordaten des Profilheaders (`publicFactorData`). Diese sind
wie bisher im Klartext lesbar und mit einem HMAC unter dem Master-Gate-Key authentifiziert. Version
2 ergänzt:

```text
quickUnlock: {
  keySlots: [{ slotId, keyId, credentialId, directSalt, epoch, wrapped }],
  windowsHello: null            // reserviert für Teil 2 (Stufe 7-4)
}
```

- `slotId`: zufällige UUID je Einrichtung; `keyId` und `credentialId` verweisen auf den
  registrierten PRF-Schlüssel; höchstens ein Slot je Schlüssel und höchstens 16 Slots je Profil.
  Kryptris lehnt den 17. ab, bevor ein Schlüssel berührt wird, und speichert nie Faktordaten, die
  es beim nächsten Lesen selbst ablehnen würde.
- `directSalt`: 32 zufällige Bytes (base64url), eigener PRF-Eingabewert nur für diesen Slot.
- `epoch`: Zähler des Slots innerhalb des Profils (1 + höchster vorhandener Wert, nach dem
  Ausschalten aller Slots wieder 1). Er bindet den Umschlag an genau diesen Slot, schützt aber
  nicht davor, dass eine ältere `profile.json` zurückgespielt wird (siehe „Wann ein Slot ungültig
  wird“).
- `wrapped`: AES-256-GCM-Umschlag (siehe unten).

Version 2 wird nur geschrieben, solange mindestens ein Slot existiert. Ohne Slot bleibt Version 1,
damit Kryptris 2.0.0 ein solches Profil weiter öffnet. Die Abwärtsregel steht in
[data-migrations.md](../data-migrations.md).

### Einrichtung

Voraussetzung: entsperrte Sitzung, erneut eingegebenes Master-Passwort, und der Schlüssel ist schon
als PRF-Schlüssel registriert. Ein Schlüssel nur für die Anwesenheitsprüfung kann nicht direkt
entsperren.

1. Assertion 1: `allowCredentials = [dieser Schlüssel]`, `userVerification: 'required'`, PRF
   `first = prfSalt` (der vorhandene Salt der Zusatzfaktoren). Der Main-Prozess prüft Origin,
   RP-ID, Signatur, Zähler und das UV-Bit in den signierten `authenticatorData` (zusätzlich
   `requireUserVerification: true`). Ergebnis: `additionalSecret`, das vorhandene Geheimnis des
   PRF-Wraps dieses Schlüssels. Kryptris prüft, dass es den vorhandenen Wrap des Schlüssels
   tatsächlich öffnet. Wurde der Schlüssel ohne PIN registriert, liefert er mit PIN ein anderes
   Ergebnis; dann muss er nach dem Einrichten einer PIN neu registriert werden.
2. Assertion 2: wie 1, aber `first = directSalt` (neu, 32 zufällige Bytes). Ergebnis: `directPrf`.
   Das ist eine zweite Berührung, die bei der Einrichtung zumutbar ist. Sie vermeidet PRF `second`,
   dessen Weg durch `webauthn.dll` nicht geprüft ist.
3. Ableitung und Umschlag, `kek` mit 32 Bytes:

   ```text
   kek     = HKDF-SHA256(IKM = directPrf, salt = directSalt,
               info = 'kryptris/key-unlock/v1|' + profileId + '|' + keyId + '|' + slotId)
   wrapped = AES-256-GCM(kek, Gate-Key || additionalSecret,
               AAD = 'kryptris/key-unlock-wrap/v1|' + profileId + '|' + keyId + '|'
                     + credentialId + '|' + slotId + '|' + epoch)
   ```

   `additionalSecret` fehlt nur, wenn das Profil keinen PRF-Schlüssel verlangt; mit einem
   registrierten PRF-Schlüssel ist das nie der Fall.

4. `directPrf`, `additionalSecret`, `kek` und der Klartext werden überschrieben. Der Slot wird mit
   den übrigen Faktordaten in einer Header-Generation geschrieben (`commitFactorState`).

Fehlt dem Schlüssel eine PIN (UV-Bit 0), lehnt Kryptris die Einrichtung ab: „Der
Sicherheitsschlüssel hat keine PIN. Bitte richte zuerst eine PIN für den Schlüssel ein.“

### Entsperren

1. Beginn (gesperrt, `assertNoStartupProblem`, Fehlversuchsgrenze): Kryptris liest die Slots aus
   dem noch nicht authentifizierten Header und erstellt eine Abfrage mit `allowCredentials` = alle
   Slot-Schlüssel, `userVerification: 'required'` und je Credential dem eigenen `directSalt`
   (`evalByCredential`; bei genau einem Slot setzt die Oberfläche denselben Salt als `eval`). Die
   Abfrage nutzt dieselbe Verwaltung wie die Schlüsselabfrage nach dem
   Master-Passwort: zwei Minuten, einmalig, eine Entsperrung zugleich, verworfen bei Sperre, neuem
   Entsperren und Programmende, Reihenfolge über `authenticationOperations`. Anders als dort hält
   die wartende Abfrage keinen Schlüssel; der Gate-Key entsteht erst beim Abschluss. Der
   Sperrbildschirm erfährt aus demselben Header nur, ob es mindestens einen Slot gibt
   (`keyUnlock: true` im Faktorstatus); welcher Schlüssel, wie viele Slots, Credential-IDs und Salts
   gelangen erst mit der Abfrage und nur als WebAuthn-Optionen in den Renderer. Abgebrochen wird
   die Abfrage über denselben Kanal wie die Schlüsselabfrage nach dem Master-Passwort.
2. Abschluss: Der Main-Prozess prüft die Assertion (Origin, RP-ID `localhost`, Signatur, Zähler,
   UV-Bit, `requireUserVerification: true`), leitet `kek` ab und öffnet `wrapped`.
3. `ProfileService.openMasterGateWithKey(gateKey, …)` prüft den HMAC der Faktordaten mit dem
   ausgepackten Gate-Key und, dass der benutzte Slot (samt `epoch`) und der benutzte Schlüssel
   (samt öffentlichem Schlüssel und Zähler) genau so in den authentifizierten Daten stehen.
4. `continueWithGate` öffnet die Sitzung. Ein verpflichtender PRF-Wrap wird mit dem eingebetteten
   `additionalSecret` geöffnet; ohne dieses Geheimnis bleibt er zu (`AUTH_FACTOR_REQUIRED`). TOTP
   wird auf diesem Weg nicht abgefragt (F1). Das Passwort-Entsperren verlangt TOTP unverändert.

Ein AEAD-Fehler beim Auspacken, ein HMAC-Fehler danach oder ein abweichender Slot zählen als
normaler Fehlversuch (`registerUnlockFailure`, gleiche Wartezeiten wie beim Passwort). Der Slot
wird dabei nicht gelöscht: Er liegt im authentifizierten Header, und die übliche Ursache ist ein
falscher Schlüssel. Wer den Header verändern kann, kann ihn auch löschen; ein Fehlversuch darf das
nicht zusätzlich tun.

### Warum die PIN kryptografisch erzwungen ist

CTAP `hmac-secret` nutzt `CredRandomWithUV`, wenn das UV-Bit 1 ist, und `CredRandomWithoutUV`
sonst (FIDO CTAP 2.1 PS §12.5, gleichlautend in CTAP 2.3 PS vom 26.02.2026). Ein Antippen ohne PIN
liefert also ein anderes PRF-Ergebnis, und das Auspacken scheitert, auch wenn ein veränderter
Client ein gesetztes UV-Bit vortäuscht. Das UV-Bit selbst ist zusätzlich von der Signatur des
Schlüssels gedeckt. Fehlversuche an der PIN zählt der Schlüssel selbst; FIDO2-Schlüssel sperren
sich nach CTAP clientPIN üblicherweise nach acht falschen PINs.

### Wann ein Slot ungültig wird

| Ereignis                                               | Wirkung auf den Slot                                       |
| ------------------------------------------------------ | ---------------------------------------------------------- |
| Schlüssel entfernen                                    | Slot dieses Schlüssels entfällt in derselben Generation    |
| Direktentsperrung ausschalten                          | Slot entfällt, ohne Master-Passwort (schützt nur stärker)  |
| Wiederherstellung mit Wiederherstellungsschlüssel      | neuer Gate-Key, alle Faktordaten entfallen                 |
| Backup-Wiederherstellung (Master-Passwort)             | Slots aus dem Backup entfallen vor der ersten Entsperrung  |
| Backup-Wiederherstellung (Wiederherstellungsschlüssel) | wie Wiederherstellung                                      |
| neues Profil (Ersteinrichtung)                         | neues Profil ohne Slots                                    |
| Master-Passwort ändern                                 | Slot bleibt: Gate-Key und Slot sind unverändert            |
| Tresor-Paket importieren                               | Slot bleibt: ein Paket ersetzt das Profil nicht (ADR 0007) |
| TOTP oder weitere Schlüssel ändern                     | Slot bleibt                                                |
| Sperren, automatische Sperre, Standby                  | Slot bleibt (dafür ist er da)                              |

Die Backup-Wiederherstellung mit Master-Passwort öffnet das Gate des wiederhergestellten Profils
dafür einmal mit dem Passwort, aber nur, wenn es Slots enthält. Scheitert das Entfernen, nimmt
Kryptris die Wiederherstellung zurück.

Die Tabelle gilt nur für die aktuelle `profile.json`. Eine Kopie des Profilordners, die entstand,
solange der Slot bestand, enthält den Slot weiter. Mit Schlüssel und PIN öffnet sie sich auch nach
dem Entfernen des Schlüssels, nach dem Ausschalten und sogar nach der Wiederherstellung mit dem
Wiederherstellungsschlüssel. Ein Backup aus dieser Zeit allein genügt dafür nicht: Seine lesbaren
Kopfdaten enthalten keine Faktordaten (`backupProfileHeader`), der Slot liegt nur im verschlüsselten
Inhalt, und die Wiederherstellung in der App verlangt Master-Passwort oder
Wiederherstellungsschlüssel und entfernt den Slot. Die so ausgepackten Schlüssel öffnen auch
die aktuellen Tresore, denn der Profil-Hauptschlüssel wird nie ersetzt. Weder `epoch` noch ein
anderes Feld verhindert, dass eine ältere `profile.json` zurückgespielt wird. Erst eine Rotation
von Profil-Hauptschlüssel und Gate-Key beendet das (siehe „Ehrliche Einordnung“, nicht Teil von
Stufe 7).

Wer Schlüssel und PIN verliert, schaltet die Direktentsperrung aus oder entfernt den Schlüssel und
löscht Kopien des Profilordners aus der Zeit mit Slot, soweit er sie entbehren kann.
Den Zugang über solche Kopien widerruft Kryptris bis zur Rotation nicht. Zum Entsperren dafür taugt
das Master-Passwort allein nicht, denn ein Profil mit PRF-Schlüssel verlangt immer einen Schlüssel:
Es braucht einen zweiten registrierten Schlüssel oder den Wiederherstellungsschlüssel, der alle
Faktordaten entfernt.

### Bedrohungsmodell

| Angreifer                                                       | Ergebnis                                                                                                                                                                |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kopie von Profil oder Backup, ohne den Schlüssel                | kein Zugang; das interne Geheimnis (`CredRandom`) verlässt den Schlüssel nie, offline nicht angreifbar                                                                  |
| Kopie von `profile.json` und ein mitgeschnittenes PRF-Ergebnis  | Zugang ohne Schlüssel: das PRF-Ergebnis eines Slots ist ein festes Geheimnis, das bei jeder Entsperrung den Schlüssel verlässt                                          |
| Schlüssel ohne PIN (gestohlen)                                  | kein Zugang; PIN-Sperre im Schlüssel nach wenigen Versuchen                                                                                                             |
| Schlüssel **und** PIN                                           | Zugang zum Profil auf jedem PC, auf dem das Profil oder ein Backup davon liegt, auch über eine ältere Kopie mit Slot nach Ausschalten, Entfernen oder Wiederherstellung |
| veränderter Client, der UV vortäuscht                           | kein Zugang (`CredRandomWithoutUV`, siehe oben)                                                                                                                         |
| verändertes `profile.json` (Slot, Salt, öffentlicher Schlüssel) | kein Zugang; Fehlversuch, HMAC unter dem Gate-Key deckt alles                                                                                                           |
| anderer lokaler Benutzer                                        | wie Kopie                                                                                                                                                               |
| Schadsoftware im selben Benutzerkonto (gesperrtes Kryptris)     | Restrisiko, siehe ADR 0005; innerhalb der Grenze aus ADR 0001                                                                                                           |
| Schadsoftware im entsperrten Kryptris-Prozess                   | außerhalb des Modells (ADR 0001), unverändert                                                                                                                           |

### Ehrliche Einordnung: was ein einziges Entsperren freigibt

Ausgepackt wird der **Master-Gate-Key**. Er ist stabil: Ein Wechsel des Master-Passworts verpackt
denselben Gate-Key neu (`changeMasterPassword`); nur die Ersteinrichtung und die Wiederherstellung
erzeugen einen neuen (`beginSetup`, `recover`). Der **Profil-Hauptschlüssel** wird nie ersetzt.

- Jede erfolgreiche Entsperrung, ob mit Passwort, Schlüssel oder (später) Windows Hello, legt
  beide Schlüssel in den Speicher; `isUnlocked()` verlangt beide.
- Der Master-Zugang jedes Backups ist mit `HKDF(Gate-Key, 'backup-access:master')` verpackt, der
  Wiederherstellungszugang mit `HKDF(Profil-Hauptschlüssel, 'backup-access:recovery')`
  (`withBackupAccessKeys`).

Folge: Wer die Schnellentsperrung einmal erfolgreich nutzt (bei diesem Weg: wer Schlüssel und
Schlüssel-PIN hat), kann den Tresor und jedes vorhandene und künftige Backup dieses Profils
entschlüsseln. Ein späterer Passwortwechsel und das Ausschalten der Direktentsperrung machen das
nicht rückgängig. **Das gilt heute schon** für jeden, der einmal das Master-Passwort kannte; die
Schnellentsperrung senkt nur die Hürde, diesen Zugang zu bekommen.

Entscheidung: **keine Rotation des Gate-Keys in Stufe 7**. Den Gate-Key allein zu ersetzen hilft
nicht, denn der statische Profil-Hauptschlüssel, den jede Entsperrung ebenfalls liefert, öffnet das
Profil wieder und leitet bei eingerichteter Wiederherstellung auch den Wiederherstellungszugang
jedes Backups ab. Eine echte Lösung ersetzt Profil-Hauptschlüssel und Gate-Key und verschlüsselt
alle Tresore, künftige Backups und den Wiederherstellungs-Wrap neu. Das ist eine eigene Aufgabe
außerhalb von Stufe 7 und als nächste Stufe danach empfohlen.

Text für Einstellungen und Rückfragen: „Wer die Direktentsperrung einmal erfolgreich nutzt, kann
alle Daten dieses Profils lesen – auch Backups. Ein späterer Passwortwechsel macht das nicht
rückgängig.“ Dazu steht dort, dass Ausschalten oder Entfernen des Schlüssels nur auf das aktuelle
Profil wirkt und ältere Kopien des Datenordners sich weiter mit Schlüssel und PIN öffnen.

### Protokoll und Fehlerprotokoll

Aktivitätsprotokoll ohne Werte: „Direktentsperrung mit Sicherheitsschlüssel eingerichtet“, „…
entfernt“, „Mit Sicherheitsschlüssel entsperrt“; ein Fehlversuch erscheint wie bisher als
„Entsperrversuch fehlgeschlagen“. Weder PRF-Ergebnisse, Salts, Credential-IDs noch Schlüsselbytes
gelangen in Aktivitäts- oder Fehlerprotokoll.

## Folgen

- Sicherheit: eine bewusste, abschaltbare Abschwächung, die das Master-Passwort voraussetzt.
  Schlüssel und Schlüssel-PIN ersetzen Master-Passwort und TOTP und wandern mit dem Profil und
  seinen Backups. Offline-Angriffe auf das Profil bleiben ohne das interne Geheimnis des Schlüssels
  aussichtslos.
- Kompatibilität: Profile mit Slot sind Faktordaten Version 2; Kryptris 2.0.0 öffnet sie nicht.
  Ausschalten aller Slots schreibt wieder Version 1.
- Kein neuer nativer Code, keine neue Abhängigkeit.

## Nachweise

Integration `key-unlock` (Wrap und AAD, UV-Bindung mit nachgebildetem Schlüssel, alle
Ungültigkeitspunkte samt der Grenze älterer Kopien, höchstens 16 Slots, PRF-Pflicht,
TOTP-Verhalten, keine Argon2id-Ableitung, überschriebene Puffer, Protokoll-Canary,
`FEATURE_DISABLED`, Faktorstatus gesperrt und entsperrt), Unit `key-unlock-wrap` und
`factor-service` (Faktordaten Version 1 und 2, keine Faktordaten, die der Parser ablehnt), Unit
`ipc-key-unlock-schemas` und `ipc-channel-coverage` (fünf Kanäle, strikte Schemas), UI
`key-unlock` (Sperrbildschirm und Einstellungen mit nachgebildetem Funktionsmodul) sowie E2E
`key-unlock` in Electron mit dem virtuellen Authenticator des Chrome DevTools Protocol (CTAP 2.1,
`hasPrf`, `hasUserVerification`): in der Release-Variante unsichtbar mit `FEATURE_DISABLED` auf allen
Kanälen, in `dist-e2e-flags` Einrichtung, Entsperren ohne Master-Passwort, Ablehnung einer Antwort
ohne UV-Bit und Ausschalten. Ob der virtuelle Authenticator für Antworten mit und ohne UV
verschiedene PRF-Ergebnisse liefert, ist nicht belegt; die kryptografische UV-Bindung prüft deshalb
nur die Integration mit nachgebildetem Schlüssel. Echte Schlüssel über `webauthn.dll` prüft die
Handmatrix in [docs/acceptance.md](../acceptance.md).
