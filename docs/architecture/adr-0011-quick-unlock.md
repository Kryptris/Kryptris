# ADR 0011: Schnellentsperrung (Sicherheitsschlüssel und Windows Hello)

- Status: angenommen für Teil 1 (Sicherheitsschlüssel, Stufe 7-2) und Teil 2 (Windows Hello,
  Stufe 7-4); beide sind nach den Hardwaretests des Projektinhabers seit dem 19. Dezember 2026 in
  der Release-Variante eingeschaltet
- Datum: 18. Dezember 2026
- Bezug: Stufe 7-2 und 7-4, Entscheidungen F1, F2 und F4 des Projektinhabers

## Problem

Das Entsperren kostet heute eine Argon2id-Ableitung des Master-Passworts (etwa eine Sekunde, so
kalibriert) und, falls eingerichtet, den Authenticator-Code und den Sicherheitsschlüssel. Wer einen
FIDO2-Sicherheitsschlüssel mit PRF-Erweiterung und eigener PIN besitzt, möchte Kryptris mit diesem
Schlüssel allein öffnen: antippen, Schlüssel-PIN eingeben, fertig.

Diese ADR beschreibt die Schnellentsperrung allgemein. Teil 1 regelt die Direktentsperrung mit
einem Sicherheitsschlüssel. Teil 2 regelt Windows Hello (Stufe 7-4) und nutzt dasselbe Schema der
Faktordaten.

## Entscheidung (Teil 1)

Ein registrierter PRF-Sicherheitsschlüssel kann zusätzlich „direkt entsperren“. Der Projektinhaber
hat dafür F1 = „Schlüssel + PIN reicht“ gewählt:

- Schlüssel antippen und die PIN des Schlüssels (oder seinen Fingerabdruck) eingeben genügt. Auf
  diesem Weg entfallen das Master-Passwort und der Authenticator-Code (TOTP).
- Kein Argon2id: Der Weg leitet das Master-Passwort nicht ab.
- Opt-in je Schlüssel, nur aus einer entsperrten Sitzung und nur nach erneuter Eingabe des
  Master-Passworts (dieselbe Regel wie für jede andere Faktoränderung seit Stufe 5).
- Das Master-Passwort bleibt für alles ein Ersatzweg; die Wiederherstellung bleibt unverändert.
- Der Schalter `KEY_UNLOCK_AVAILABLE` aus Stufe 7-0 war in der Release-Variante `false`. Dort
  lehnte der Main-Prozess jeden Einstieg mit `FEATURE_DISABLED` ab. Eingeschaltet wird er erst
  nach dem Test des Projektinhabers mit einem echten Schlüssel unter Windows in einem
  experimentellen Build (eigener Commit, `docs/acceptance.md`). Diesen Test hat der
  Projektinhaber am 19. Dezember 2026 bestanden; seitdem ist der Schalter auch in der
  Release-Variante `true`.

### Slot im Profilheader

Ein Slot liegt in den öffentlichen Faktordaten des Profilheaders (`publicFactorData`). Diese sind
wie bisher im Klartext lesbar und mit einem HMAC unter dem Master-Gate-Key authentifiziert. Version
2 ergänzt:

```text
quickUnlock: {
  keySlots: [{ slotId, keyId, credentialId, directSalt, epoch, wrapped }],
  windowsHello: null            // Zeiger aus Teil 2, siehe dort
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

Version 2 wird nur geschrieben, solange mindestens ein Slot existiert (ein Schlüssel-Slot oder der
Windows-Hello-Zeiger aus Teil 2). Ohne Slot bleibt Version 1,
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

- Jede erfolgreiche Entsperrung, ob mit Passwort, Schlüssel oder Windows Hello, legt beide
  Schlüssel in den Speicher; `isUnlocked()` verlangt beide.
- Der Master-Zugang jedes Backups ist mit `HKDF(Gate-Key, 'backup-access:master')` verpackt, der
  Wiederherstellungszugang mit `HKDF(Profil-Hauptschlüssel, 'backup-access:recovery')`
  (`withBackupAccessKeys`).

Folge: Wer die Schnellentsperrung einmal erfolgreich nutzt (bei der Direktentsperrung: wer
Schlüssel und Schlüssel-PIN hat; bei Windows Hello: wer die Windows-PIN kennt, Schadsoftware im
selben Benutzerkonto, die eine echte Hello-Abfrage auslöst und bestätigt bekommt, und bei
eingerichtetem Zusatzfaktor nur zusammen mit diesem), kann den Tresor und jedes vorhandene und
künftige Backup dieses Profils entschlüsseln. Ein späterer Passwortwechsel, das Ausschalten der
Schnellentsperrung und der Ablauf nach sieben Tagen machen das nicht rückgängig. **Das gilt heute
schon** für jeden, der einmal das Master-Passwort kannte; die Schnellentsperrung senkt nur die
Hürde, diesen Zugang zu bekommen.

Entscheidung: **keine Rotation des Gate-Keys in Stufe 7**. Den Gate-Key allein zu ersetzen hilft
nicht, denn der statische Profil-Hauptschlüssel, den jede Entsperrung ebenfalls liefert, öffnet das
Profil wieder und leitet bei eingerichteter Wiederherstellung auch den Wiederherstellungszugang
jedes Backups ab. Eine echte Lösung ersetzt Profil-Hauptschlüssel und Gate-Key und verschlüsselt
alle Tresore, künftige Backups und den Wiederherstellungs-Wrap neu. Das ist eine eigene Aufgabe
außerhalb von Stufe 7 und als nächste Stufe danach empfohlen.

Text für Einstellungen und Rückfragen: „Wer die Direktentsperrung einmal erfolgreich nutzt, kann
alle Daten dieses Profils lesen – auch Backups. Ein späterer Passwortwechsel macht das nicht
rückgängig.“ Dazu steht dort, dass Ausschalten oder Entfernen des Schlüssels nur auf das aktuelle
Profil wirkt und ältere Kopien des Datenordners sich weiter mit Schlüssel und PIN öffnen. Für
Windows Hello lautet der Satz: „Wer die Schnellentsperrung einmal erfolgreich nutzt, kann alle
Daten dieses Profils lesen – auch Sicherungen. Ein späterer Passwortwechsel macht das nicht
rückgängig.“

### Protokoll und Fehlerprotokoll

Aktivitätsprotokoll ohne Werte: „Direktentsperrung mit Sicherheitsschlüssel eingerichtet“, „…
entfernt“, „Mit Sicherheitsschlüssel entsperrt“; ein Fehlversuch erscheint wie bisher als
„Entsperrversuch fehlgeschlagen“. Weder PRF-Ergebnisse, Salts, Credential-IDs noch Schlüsselbytes
gelangen in Aktivitäts- oder Fehlerprotokoll.

## Entscheidung (Teil 2: Windows Hello)

Nach einer Sperre oder einem Neustart von Kryptris ersetzt eine Windows-Hello-Geste (Gesicht,
Fingerabdruck oder die Windows-PIN) das Master-Passwort. Der Projektinhaber hat dafür F2 =
„Neustartfest, 7 Tage“ gewählt und F4 = „Unsigniert nach Hardwaretest“:

- Opt-in, nur aus einer entsperrten Sitzung und nur nach erneuter Eingabe des Master-Passworts.
- Gilt nur auf diesem PC und in diesem Windows-Konto; über Remotedesktop gesperrt.
- Funktioniert auch nach einem Neustart von Kryptris oder Windows, aber höchstens sieben Tage nach
  dem letzten Entsperren mit dem Master-Passwort.
- Ersetzt **nur** das Master-Passwort. Der Authenticator-Code (TOTP) und ein verpflichtender
  PRF-Sicherheitsschlüssel bleiben erforderlich, falls eingerichtet. Das ist anders als bei der
  Direktentsperrung aus Teil 1.
- Sicherungen, andere PCs, die Wiederherstellung und das Einrichten von Faktoren brauchen weiter
  das Master-Passwort oder den Wiederherstellungsschlüssel. Ein Backup öffnet sich nie mit Windows
  Hello.
- Der Schalter `WINDOWS_HELLO_AVAILABLE` war in der Release-Variante `false`. Dort lehnte der
  Main-Prozess jeden Einstieg mit `FEATURE_DISABLED` ab und lud das native Modul nicht.
  Eingeschaltet wird er erst nach dem Hardwaretest des Projektinhabers in einem experimentellen
  Build (eigener Commit, `docs/acceptance.md`); ausgeliefert wird dann unsigniert, die Signatur
  folgt mit SignPath (F4, [Erweiterungsplan](../extensions.md) Abschnitt 13.2). Diesen Test hat
  der Projektinhaber am 19. Dezember 2026 bestanden; seitdem ist der Schalter auch in der
  Release-Variante `true`.

### Mechanismus: Schlüssel von Windows Hello, Kek aus der Signatur

Kryptris nutzt die WinRT-Schnittstelle `KeyCredentialManager`. Sie legt im Windows-Hello-Container
des Windows-Kontos einen RSA-2048-Schlüssel an, mit TPM meist im Sicherheitschip; der private
Schlüssel verlässt Windows nie, und jede Signatur verlangt eine Hello-Geste. Der Name des
Schlüssels ist das Präfix der Build-Variante und die Profil-ID (`Kryptris-<profileId>` in der
Release-Variante, eigene Präfixe in Testbuilds). Kryptris leitet aus der Signatur einer festen
Abfrage einen Schlüssel ab, der den Master-Gate-Key verpackt. Das funktioniert, weil
RSASSA-PKCS1-v1_5 deterministisch ist: Dieselbe Abfrage ergibt dieselbe Signatur. Microsoft nennt
in der Dokumentation von `KeyCredentialManager` RSA-PSS, das zufällig wäre; Chromium,
Bitwarden und KeePassXC beobachten PKCS #1 v1.5. Kryptris verlässt sich deshalb nicht darauf und
prüft das Verfahren bei der Einrichtung (Schritt 5).

Verworfen wurden ein WebAuthn-Plattform-Authenticator mit PRF (erst ab Windows 11 24H2 mit einem
Update vom Februar 2026, das PRF-Ergebnis liefe durch den Renderer) und DPAPI mit
`UserConsentVerifier` (jeder Prozess des Benutzers entschlüsselt ohne Abfrage; die Abfrage ist
nicht kryptografisch gebunden).

### Einrichtung

Voraussetzung: entsperrte Sitzung und erneut eingegebenes Master-Passwort; Windows Hello ist
eingerichtet (`helloIsSupported()`), und die Sitzung ist keine Remotedesktop-Sitzung
(`helloIsRemoteSession()`).

1. `slotId` = neue zufällige UUID, `epoch` = 1 + `epoch` des vorherigen Zeigers (sonst 1).
2. `helloCreate(Präfix + profileId)` mit `ReplaceExisting` (Hello-Abfrage). Ein älterer Schlüssel
   mit diesem Namen wird dabei ersetzt.
3. **Nachweis des Sicherheitschips (Allowlist):** Nur `KeyCredentialAttestationStatus.Success` wird
   angenommen. Jeder andere Status führt zum Abbruch, und der Schlüssel wird gelöscht:
   `NotSupported` und `UnknownError` mit „Windows Hello ist auf diesem Gerät nicht nachweisbar an
   einen Sicherheitschip (TPM) gebunden und wird deshalb nicht unterstützt.“, `TemporaryFailure`
   mit „Windows konnte gerade nicht nachweisen, dass Windows Hello an einen Sicherheitschip (TPM)
   gebunden ist. Kryptris hat nichts eingerichtet. Versuche es später erneut.“ Kryptris wertet den
   Nachweis nicht selbst aus, sondern nimmt das Ergebnis von Windows. Im Hardwaretest baute dabei
   weder Kryptris noch Windows eine Verbindung auf, auch ohne Netz gelang die Einrichtung; das
   AIK-Zertifikat des TPM lag auf diesem PC schon vor. Fehlt es noch, kann Windows selbst es
   einmalig bei Microsoft abholen und bis dahin `TemporaryFailure` melden; Kryptris lehnt die
   Einrichtung dann mit dieser Meldung ab, ein späterer Versuch kann gelingen
   ([docs/acceptance.md](../acceptance.md), Zeile 18).
4. `challenge` = 32 zufällige Bytes; `sig = helloSign(Name, challenge, Fenster)` (Hello-Abfrage;
   Windows kann sie mit der aus Schritt 2 zusammenfassen).
5. `sig` muss als RSASSA-PKCS1-v1_5 mit SHA-256 zum öffentlichen Schlüssel (SPKI aus Schritt 2)
   passen, sonst Abbruch mit „Diese Windows-Version wird für Windows Hello nicht unterstützt.“, und
   der Schlüssel wird gelöscht.
6. Ableitung und Umschlag, `kek` mit 32 Bytes:

   ```text
   kek     = HKDF-SHA256(IKM = sig, salt = challenge,
               info = 'kryptris/windows-hello/v1|' + profileId + '|' + slotId)
   wrapped = AES-256-GCM(kek, Gate-Key,
               AAD = 'kryptris/windows-hello-wrap/v1|' + profileId + '|' + slotId + '|'
                     + epoch + '|' + sha256(passwordAccess(header)))
   ```

   `passwordAccess(header)` sind die Passwortfelder des Profilheaders (KDF-Parameter,
   Prüfwert und verpackter Gate-Key), `sha256` als Hexadezimaltext. Der Wert steht auch in der
   Gerätedatei (`passwordAccessDigest`); beim Entsperren kommt er für die AAD von dort, nicht aus
   dem noch nicht geprüften Header. Nur der Gate-Key wird verpackt; das Geheimnis eines
   PRF-Schlüssels nicht.

7. `sig`, `kek` und die Zwischenwerte werden überschrieben, im nativen Modul auch dessen eigene
   Kopien der Signatur. Den Puffer, in dem Windows die Signatur liefert, und Kopien innerhalb von
   WinRT kann Kryptris nicht überschreiben; der Speicher des laufenden Prozesses liegt außerhalb
   des Modells ([ADR 0001](adr-0001-threat-model.md)). Kryptris schreibt die Gerätedatei,
   danach den Zeiger im Profilheader. Scheitert der Header, entfernt Kryptris Gerätedatei und
   Hello-Schlüssel wieder.

Endet die Sitzung, in der die Einrichtung begann, während einer Abfrage (Sperren, auch mit
erneutem Entsperren danach), übernimmt Kryptris sie nicht und löscht den neuen Hello-Schlüssel;
das prüft es nach jeder Abfrage und vor jedem Schreiben.

### Gerätedatei

`%LOCALAPPDATA%\<Datenordnername>\device\windows-hello-<profileId>.json`, geschrieben mit
`storage/atomic-file.ts`. Der Ordner liegt außerhalb des Datenordners: Er wandert nicht mit einem
servergespeicherten Profil, steht in keinem Backup, Tresor-Paket oder Export und wird bei einer
Wiederherstellung nicht mitkopiert. Inhalt, ohne Klartextgeheimnis:

```text
{ version: 1, profileId, slotId, epoch, credentialName, challenge, publicKeySha256,
  passwordAccessDigest, wrapped, attempts, createdAt }
```

Eine Windows-Benutzer-SID steht nicht darin: `%LOCALAPPDATA%` und die Hello-Schlüssel gehören
schon einem Windows-Konto. Testbuilds nutzen ihren eigenen Datenordnernamen, E2E-Läufe den
Testordner aus `KRYPTRIS_E2E_DATA_DIR`; die Gerätedatei der installierten Kryptris berühren sie
nie. Ohne `%LOCALAPPDATA%` gibt es kein Windows Hello.

Als fehlend gilt die Gerätedatei nur, wenn es sie nicht gibt. Blieb nach einem unterbrochenen
Schreiben nur die vorige Fassung (`.previous`) übrig, nimmt Kryptris sie vor dem Lesen zurück.
Lässt sie sich nicht lesen (von einem anderen Programm gesperrt, beschädigt, aus einer anderen
Version), lehnt Windows Hello ab, und Kryptris ändert nichts an Zeiger, Datei und Hello-Schlüssel;
erst „Windows Hello ausschalten“ oder eine Neueinrichtung räumt sie weg.

### Zeiger im Profilheader

`quickUnlock.windowsHello = { slotId, epoch, validUntil }` in den öffentlichen Faktordaten, mit dem
HMAC unter dem Gate-Key authentifiziert. `validUntil` ist Einrichtung oder letzte Entsperrung mit
dem Master-Passwort plus sieben Tage; jede Entsperrung, die mit dem Master-Passwort beginnt (auch
mit TOTP oder Schlüssel danach), schreibt den Wert neu. Der Zeiger allein öffnet nichts: Der
Umschlag liegt nur in der Gerätedatei.

### Entsperren

`VaultaController.quickUnlockHello`, in der Reihenfolge von `authenticationOperations`; ein zweiter
Aufruf, solange einer läuft, wird abgelehnt.

1. `assertNoStartupProblem`, Fehlversuchsgrenze, `AuthenticationSession.begin`.
2. Remotedesktop: Abbruch mit „Über Remotedesktop ist die Entsperrung mit Windows Hello nicht
   möglich.“ Das zählt nicht als Fehlversuch. Deshalb sperrt der Sperrbildschirm die Schaltfläche
   dafür nicht, er zeigt nur den Hinweis: Eine inzwischen beendete Remotesitzung soll nicht bis zum
   Master-Passwort nachwirken. Nach dem Entsperren der Windows-Sitzung (`unlock-screen`) schickt
   Main den Zustand neu, und der Sperrbildschirm fragt ihn beim Zurückkehren ins Fenster ab.
3. Gerätedatei: Es muss eine für diese Profil-ID geben, deren Slot und `epoch` zum noch nicht
   authentifizierten Zeiger passen; sonst „nicht eingerichtet“, und nichts wird gelöscht.
   `attempts < 5` und der noch nicht authentifizierte `validUntil` liegt in der Zukunft; sonst
   pausiert Windows Hello bis zum nächsten Entsperren mit dem Master-Passwort.
4. `helloOpen(Name)` liefert den öffentlichen Schlüssel; sein SHA-256 muss `publicKeySha256`
   gleichen.
5. Kryptris holt sein Fenster nach vorn; `helloSign(Name, challenge, Fenster)` (Hello-Abfrage).
   Die Signatur muss wie bei der Einrichtung als RSASSA-PKCS1-v1_5 zum öffentlichen Schlüssel
   passen, sonst lehnt Kryptris ab, ohne etwas zu löschen. Dann `kek` ableiten und `wrapped`
   öffnen; alle Werte der AAD stammen aus der Gerätedatei.
6. `ProfileService.openMasterGateWithKey` prüft den HMAC der Faktordaten mit dem Gate-Key, dass der
   Zeiger mit Slot und `epoch` genau so in den authentifizierten Daten steht, den authentifizierten
   `validUntil` und dass die Passwortfelder des Headers noch die aus der AAD sind.
7. `continueWithGate` setzt fort wie nach dem Master-Passwort: erst der Codeschritt aus Stufe 7-1,
   falls TOTP eingerichtet ist, dann die Abfrage des Sicherheitsschlüssels, falls einer registriert
   ist, sonst öffnet sich die Sitzung. Ein verpflichtender PRF-Wrap öffnet sich nur mit dem
   PRF-Ergebnis des Schlüssels.

Kein Argon2id auf diesem Weg. Der Gate-Key entsteht erst in Schritt 5 und wird an die Sitzung, den
Codeschritt oder die Schlüsselabfrage übergeben oder überschrieben.

### Fehlversuche und Ablauf: Regeln der Oberfläche, keine Kryptografie

- Jedes Ergebnis von Windows Hello außer Erfolg, auch ein Abbruch durch den Benutzer, erhöht
  `attempts` in der Gerätedatei. Bei 5 pausiert Windows Hello, bis Kryptris wieder mit dem
  Master-Passwort entsperrt wurde. Ein Erfolg und jede Entsperrung mit dem Master-Passwort setzen
  den Zähler auf 0.
- `validUntil` und `attempts` binden nur die Oberfläche von Kryptris. Wer die Gerätedatei oder den
  noch nicht geprüften Header ändern kann, setzt den Zähler zurück; einen späteren `validUntil`
  lehnt Kryptris aber nach der Hello-Geste ab, weil der HMAC ihn deckt. Die echte Grenze gegen
  Raten ist die Sperre des TPM gegen wiederholte falsche PINs (Anti-Hammering) und die
  Biometrie-Sperre von Windows. Echte Widerrufe sind nur `DeleteAsync` des Hello-Schlüssels und
  das Löschen der Gerätedatei.

### Wann Windows Hello ungültig wird

Sofort gelöscht (Gerätedatei, Hello-Schlüssel per `DeleteAsync`; den Zeiger entfernt die nächste
entsperrte Sitzung) wird nur, wenn die Ursache sicher beim Gerät liegt:

- der Umschlag der Gerätedatei öffnet sich nicht (AEAD-Fehler; zählt auch als Fehlversuch);
- `helloOpen` meldet `NotFound`, und zwar nur als Status von `OpenAsync`, nie aus einem anderen
  Windows-Fehler: Die Datei ist lokal, also fehlt wirklich der Hello-Schlüssel (zum Beispiel PIN
  zurückgesetzt oder TPM gelöscht);
- der öffentliche Schlüssel weicht ab (ein anderer Prozess hat den Namen ersetzt; zählt als
  Fehlversuch).

Fehlt die Gerätedatei ganz, entfernt die nächste entsperrte Sitzung Zeiger und Hello-Schlüssel;
eine nur nicht lesbare Gerätedatei löscht nichts (Abschnitt „Gerätedatei“). Ist Windows Hello in
diesem Windows-Konto ausgeschaltet (keine PIN mehr), meldet Windows nur „nicht unterstützt“, nicht
`NotFound`: Kryptris lehnt mit dem Hinweis auf die Anmeldeoptionen ab und zählt einen Fehlversuch,
löscht aber nichts. Die Einrichtung bleibt dann ungenutzt, bis Windows Hello wieder eingerichtet
ist (fehlt der Schlüssel danach, meldet `OpenAsync` `NotFound`) oder sie in Kryptris ausgeschaltet
wird.

Ein HMAC-Fehler, ein abweichender Zeiger oder abweichende Passwortfelder **nach** erfolgreichem
Auspacken heißen dagegen, dass `profile.json` ersetzt oder verändert wurde. Kryptris lehnt ab und
zählt einen Fehlversuch, löscht die Einrichtung aber nicht: Eine veränderbare Datei darf sie nicht
zerstören können. Weil die AAD nur Werte der Gerätedatei nutzt, kann eine Änderung an
`profile.json` den Umschlag nicht scheitern lassen. Stellen die Passwortfelder in einer mit dem
Master-Passwort entsperrten Sitzung nicht mehr die der Gerätedatei dar (das Passwort wurde in einer
anderen Kopie des Profils geändert), passt die Einrichtung nie mehr; Kryptris entfernt sie dann.

| Ereignis                                                   | Wirkung auf Windows Hello                              |
| ---------------------------------------------------------- | ------------------------------------------------------ |
| Windows Hello ausschalten                                  | entfällt, ohne Master-Passwort (schützt nur stärker)   |
| Master-Passwort ändern                                     | entfällt; zusätzlich lehnt das Gate es ab              |
| Wiederherstellung mit Wiederherstellungsschlüssel          | entfällt (neuer Gate-Key, alle Faktordaten entfallen)  |
| Backup-Wiederherstellung                                   | entfällt, auch der Zeiger aus dem Backup               |
| Tresor-Paket importieren                                   | entfällt (vorsichtshalber)                             |
| neues Profil (Ersteinrichtung) oder verworfene Einrichtung | jede Gerätedatei dieses Datenordners entfällt          |
| Sicherheitsschlüssel oder TOTP hinzufügen oder entfernen   | entfällt (vorsichtshalber; neu einrichten ist einfach) |
| Sperren, automatische Sperre, Standby, Neustart            | bleibt (dafür ist sie da)                              |

Gelöscht wird nur der Hello-Schlüssel mit dem Namen aus Präfix und Profil-ID, nie ein Name aus der
Gerätedatei, damit eine veränderte Datei keinen fremden Schlüssel löschen lässt.

Endet die Einrichtung in der entsperrten Sitzung, schickt Main den neuen Zustand, und Kryptris zeigt
die Meldung „Windows Hello ausgeschaltet“ mit dem Hinweis, dass es sich neu einrichten lässt, gleich
ob der Schalter, ein Passwortwechsel, ein Faktor oder ein Paketimport es beendet hat.

### Die Windows-PIN

Windows Hello erlaubt immer auch die Windows-PIN; einen Modus „nur Gesicht oder Finger“ gibt es für
diese Schnittstelle nicht. Wer die Windows-PIN kennt und an diesem PC im selben Windows-Konto
angemeldet ist, kann Kryptris also entsperren, sofern kein Authenticator-Code oder
Sicherheitsschlüssel eingerichtet ist. Kryptris empfiehlt deshalb, mindestens einen davon vor
Windows Hello einzurichten, denn das spätere Hinzufügen beendet Windows Hello (siehe oben).
Texte in den Einstellungen (Abschnitt „Windows Hello“ unter „Zugang & Faktoren“; die ersten drei
auch im Dialog „Windows Hello einrichten“):

- „Eine Windows-Hello-Geste (Gesicht, Fingerabdruck oder Windows-PIN) ersetzt beim Entsperren das
  Master-Passwort. Gilt nur auf diesem PC und in diesem Windows-Konto.“
- „Wichtig: Windows Hello erlaubt immer auch deine Windows-PIN – wer sie kennt und an diesem PC in
  deinem Windows-Konto angemeldet ist, kann Kryptris entsperren, sofern weder Authenticator-Code
  noch Sicherheitsschlüssel eingerichtet sind. Beide bleiben mit Windows Hello erforderlich; wir
  empfehlen, mindestens eines davon vor Windows Hello einzurichten.“
- „Wer die Schnellentsperrung einmal erfolgreich nutzt, kann alle Daten dieses Profils lesen –
  auch Backups. Ein späterer Passwortwechsel macht das nicht rückgängig.“
- „Nach 7 Tagen ohne Master-Passwort und nach 5 Versuchen ohne Erfolg pausiert Windows Hello bis
  zum nächsten Entsperren mit dem Master-Passwort. Über Remotedesktop ist Windows Hello gesperrt.
  Für Backups, auf anderen PCs und für die Wiederherstellung hilft Windows Hello nicht.“
- „Ein neues Master-Passwort, die Wiederherstellung mit dem Wiederherstellungsschlüssel, ein
  wiederhergestelltes Backup, ein importiertes Tresor-Paket und das Hinzufügen oder Entfernen von
  Authenticator-Code oder Sicherheitsschlüssel schalten Windows Hello aus; danach kannst du es neu
  einrichten.“

### Bedrohungsmodell (Windows Hello)

| Angreifer                                                        | Ergebnis                                                                                                                   |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Kopie von Profil, Backup und Gerätedatei, ohne diesen PC         | kein Zugang; der Hello-Schlüssel liegt im TPM dieses PCs                                                                   |
| gestohlener PC, ausgeschaltet                                    | kein Zugang ohne Windows-Anmeldung und Hello-Geste; TPM-Sperre gegen PIN-Raten                                             |
| kennt die Windows-PIN und sitzt am angemeldeten PC               | Zugang, falls weder TOTP noch Sicherheitsschlüssel eingerichtet sind; sonst braucht er diese zusätzlich                    |
| Remotedesktop-Sitzung                                            | Kryptris lehnt ab (`GetSystemMetrics(SM_REMOTESESSION)`)                                                                   |
| Schadsoftware im selben Benutzerkonto (gesperrtes Kryptris)      | kann eine echte Hello-Abfrage mit dem Namen auslösen; Zugang nur, wenn der Benutzer sie bestätigt. Restrisiko wie ADR 0005 |
| verändertes `profile.json` oder veränderte Gerätedatei           | kein Zugang; Ablehnung. Zähler und Ablauf lassen sich nur als Oberflächenregel umgehen, nicht kryptografisch               |
| anderes Windows-Konto am selben PC                               | kein Zugang; `%LOCALAPPDATA%` und Hello-Schlüssel gehören dem eigenen Konto                                                |
| Gerät ohne nachweisbares TPM (auch VM ohne vTPM)                 | Einrichtung abgelehnt (Allowlist)                                                                                          |
| Administrator oder Schadsoftware im entsperrten Kryptris-Prozess | außerhalb des Modells (ADR 0001), unverändert                                                                              |

### Natives Modul und Fenster

Die Aufrufe liegen im Modul `kryptris-native` ([ADR 0010](adr-0010-native-rust-components.md)): je
Aufruf eine napi-`AsyncTask` auf einem Thread des libuv-Pools, WinRT im Multithread-Apartment
(das Modul hält es ab dem ersten Aufruf bis zum Prozessende offen, weil windows-core die
WinRT-Klassenfabriken prozessweit zwischenspeichert),
Rückgabe nur Rohdaten (SPKI, Signatur) oder ein Fehlercode, keine Kryptografie. Jeder Aufruf hat eine
Zeitgrenze im Modul (Abfragen mit Hello-Geste zwei Minuten, der Nachweis des Sicherheitschips
30 Sekunden, alle anderen zehn Sekunden) und bricht die WinRT-Operation danach ab. Electron beendet
den Prozess erst, wenn jede laufende napi-Aufgabe zurückgekehrt ist. Damit Beenden und Sperren nicht
auf eine offene Hello-Abfrage warten, bricht `helloCancelAll` jeden vorher begonnenen Aufruf binnen
100 ms ab, auch einen, der noch auf einen freien Thread wartet; der Main-Prozess ruft es beim Beenden
und beim Sperren, solange eine Abfrage läuft, und eine Einrichtung oder Entsperrung, die davor
begann, öffnet danach keine weitere Abfrage. Der Main-Prozess lädt das Modul erst beim ersten
Gebrauch und nur, wenn `WINDOWS_HELLO_AVAILABLE` gilt und Kryptris unter Windows läuft
([ADR 0004](adr-0004-electron-boundary.md)); scheitert das Laden, fehlt nur Windows Hello.

Die Hello-Abfrage muss vor dem Kryptris-Fenster erscheinen. `KeyCredentialManager` bietet in den
Metadaten des `windows`-Crates (0.62.2, auch 0.101.0) keine Variante mit Fensterbezug
(`…ForWindowAsync`); die neueren Varianten aus dem Windows SDK 26100 fehlen dort und sind nicht
dokumentiert. Deshalb gilt: Der Main-Prozess holt das Kryptris-Fenster vor jeder Abfrage nach vorn
(wiederherstellen, zeigen, fokussieren) und übergibt sein Fensterhandle. Das Modul erlaubt dem
Dialog von Windows den Wechsel in den Vordergrund (`AllowSetForegroundWindow`) und holt ihn,
solange das Kryptris-Fenster vorn ist, höchstens fünf Sekunden lang nach vorn, falls Windows ihn
dahinter öffnet. Ob das auf echter Hardware genügt, prüft die Handmatrix.

### Protokoll (Windows Hello)

Aktivitätsprotokoll ohne Werte: „Schnellentsperrung mit Windows Hello eingerichtet“, „… entfernt“
(auch wenn Kryptris sie wegen eines Ereignisses aus der Tabelle oben entfernt), „Mit Windows Hello
entsperrt“; ein Fehlversuch erscheint wie bisher als „Entsperrversuch fehlgeschlagen“. Das
Fehlerprotokoll enthält nur Fehlercodes und HRESULT-Werte, nie Signaturen, Abfragen, öffentliche
Schlüssel, Profil-IDs oder Pfade.

## Folgen

- Sicherheit (Teil 1): eine bewusste, abschaltbare Abschwächung, die das Master-Passwort
  voraussetzt. Schlüssel und Schlüssel-PIN ersetzen Master-Passwort und TOTP und wandern mit dem
  Profil und seinen Backups. Offline-Angriffe auf das Profil bleiben ohne das interne Geheimnis des
  Schlüssels aussichtslos.
- Sicherheit (Teil 2): eine bewusste, abschaltbare Abschwächung auf diesem PC und in diesem
  Windows-Konto. Eine Windows-Hello-Geste (auch die Windows-PIN) ersetzt nur das Master-Passwort;
  TOTP und ein verpflichtender PRF-Schlüssel bleiben. Kopien von Profil, Gerätedatei oder Backup
  sind ohne den Hello-Schlüssel im TPM nutzlos.
- Kompatibilität: Profile mit Slot oder Windows-Hello-Zeiger sind Faktordaten Version 2;
  Kryptris 2.0.0 öffnet sie nicht. Ausschalten aller Slots und von Windows Hello schreibt wieder
  Version 1.
- Teil 1 bringt keinen nativen Code und keine Abhängigkeit. Teil 2 nutzt das native Modul
  `kryptris-native` ([ADR 0010](adr-0010-native-rust-components.md)) mit den Crates `windows` und
  `windows-future` von Microsoft.

## Nachweise

Integration `key-unlock` (Wrap und AAD, UV-Bindung mit nachgebildetem Schlüssel, alle
Ungültigkeitspunkte samt der Grenze älterer Kopien, höchstens 16 Slots, PRF-Pflicht,
TOTP-Verhalten, keine Argon2id-Ableitung, überschriebene Puffer, Protokoll-Canary,
`FEATURE_DISABLED`, Faktorstatus gesperrt und entsperrt), Unit `key-unlock-wrap` und
`factor-service` (Faktordaten Version 1 und 2, keine Faktordaten, die der Parser ablehnt), Unit
`ipc-key-unlock-schemas` und `ipc-channel-coverage` (fünf Kanäle, strikte Schemas), UI
`key-unlock` (Sperrbildschirm und Einstellungen mit nachgebildetem Funktionsmodul) sowie E2E
`key-unlock` in Electron mit dem virtuellen Authenticator des Chrome DevTools Protocol (CTAP 2.1,
`hasPrf`, `hasUserVerification`): im Release-Build und in `dist-e2e-flags` Einrichtung, Entsperren
ohne Master-Passwort, Ablehnung einer Antwort ohne UV-Bit und Ausschalten (bis zur Freischaltung
zeigte der Release-Build nichts und antwortete auf allen Kanälen mit `FEATURE_DISABLED`). Unit
`key-unlock-release-main` prüft den Release-Main mit den erzeugten Schaltern. Ob der virtuelle
Authenticator für Antworten mit und ohne UV verschiedene PRF-Ergebnisse liefert, ist nicht
belegt; die kryptografische UV-Bindung prüft deshalb nur die Integration mit nachgebildetem
Schlüssel. Echte Schlüssel über `webauthn.dll` prüft die
Handmatrix in [docs/acceptance.md](../acceptance.md).

Teil 2 (Stufe 7-4): Integration `windows-hello` mit nachgebildetem Hello-Adapter (`src/e2e-support`)
und echten RSA-Schlüsseln aus `node:crypto` (Umschlag, AAD und `epoch`, jeder Ungültigkeitspunkt,
Pause nach 5 Fehlversuchen samt Abbruch, gefälschter `validUntil`, kein Löschen bei HMAC-Fehler,
Remotedesktop, Allowlist des Nachweises, TOTP über den Codeschritt, PRF-Pflicht, Protokoll-Canary)
und Unit `windows-hello-loader` (bei ausgeschaltetem Schalter wird das Modul nie geladen, in der
Release-Variante unter Windows schon). Das Modul selbst prüft die CI auf `windows-2025` und
`windows-11-arm` ohne Hello-Abfrage (Rückgabetypen, keine Remotesitzung, `helloOpen` eines fehlenden
Namens). Echtes Windows Hello prüft nur die Handmatrix in [docs/acceptance.md](../acceptance.md).

Dazu (Stufe 7-4, Oberfläche und Paket): Unit `ipc-windows-hello-schemas` (strikte Schemas), UI
`windows-hello` (Sperrbildschirm, Einstellungen und Einrichtungsdialog mit nachgebildetem
Funktionsmodul, je nur eine Anfrage bei Doppelklick), E2E `windows-hello` in Electron (Release ohne
Windows Hello: Schalter sichtbar, aber als nicht verfügbar gesperrt, Kanäle mit `NOT_FOUND`; bis zur
Freischaltung ohne Oberfläche und mit `FEATURE_DISABLED`; in `dist-e2e-flags` Einrichtung,
Entsperren, Pause nach fünf Abbrüchen, Ablauf nach sieben Tagen, Ausschalten) und Unit
`windows-hello-release-main` (der Release-Main lädt das mitgelieferte Modul aus `resources/native/`,
kein Einstieg antwortet mit `FEATURE_DISABLED`, ohne Windows Hello oder ohne ladbares Modul ist es
nur nicht verfügbar; bis zur Freischaltung lud er es nie). `windows-release.yml` lädt das gepackte
Modul in der App unter x64 und ARM64 (`tests/e2e/packaged-native.spec.ts`, ohne Hello-Abfrage).
