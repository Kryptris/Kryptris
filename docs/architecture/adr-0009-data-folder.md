# ADR-0009: Datenordner von `%APPDATA%\Vaulta` nach `%APPDATA%\Kryptris`

- Status: akzeptiert
- Datum: 16. Dezember 2026
- Bezug: Veröffentlichung 2.0.0, Entscheidung des Projektinhabers

## Kontext

Kryptris hieß während der Entwicklung „Vaulta“. Versionen vor 2.0 legen ihre Daten deshalb in
`%APPDATA%\Vaulta` ab (`app.setPath('userData', …)` in `src/main/index.ts`). Der Ordner enthält:

- `data\` mit Profil (`profile.json`), Tresoren (`vaults\`), Anhängen (`attachments\`), dem
  verschlüsselten Protokoll (`audit.vaulta`) und Sicherheitsdateien (`security\`);
- `logs\kryptris-fehler.jsonl`, das inhaltsfreie Fehlerprotokoll (ADR-0008);
- die technischen Dateien von Chromium: `Local State` mit dem durch DPAPI geschützten Schlüssel
  für Cookies, `Local Storage`, `IndexedDB`, `Preferences`, Caches und die Sperrdatei der
  Einzelinstanz (`lockfile` unter Windows, `SingletonLock` sonst).

Electron legt den Standardordner `<appData>\<Paketname>` an, also `%APPDATA%\kryptris`, sobald
`app.getPath('userData')` vor `app.setPath('userData', …)` gelesen wird oder der Main-Prozess vor
diesem Aufruf mit einem Fehler endet (auf Linux mit Electron 43 und 45 nachgewiesen). NTFS
unterscheidet Groß- und Kleinschreibung nicht: `kryptris` ist dort derselbe Ordner wie
`Kryptris`.

## Entscheidung

Der Eigentümer hat entschieden, dass der Datenordner zum Produktnamen umzieht, entgegen der
Empfehlung, ihn zu behalten. Umgesetzt wird das mit diesen Regeln:

- Nie löschen, nie kopieren, nie zusammenführen, nie überschreiben.
- Es gibt genau eine Änderung: ein einziges `rename` des ganzen Ordners `Vaulta` nach `Kryptris`
  im selben Elternordner, also auf demselben Laufwerk und atomar.
- Der Umzug geschieht, bevor irgendetwas eine Datei im Ordner öffnet: vor der Sperre der
  Einzelinstanz (sie liegt im Ordner) und vor dem Fehlerprotokoll.
- Scheitert das Umbenennen aus irgendeinem Grund, nutzt Kryptris für diese Sitzung den alten
  Ordner unverändert und versucht es beim nächsten Start erneut. Kein Zustand lässt beide Ordner
  ohne die Daten zurück.
- Gibt es `Kryptris` schon, bleibt `Vaulta` unberührt.

Der Code liegt in `src/main/data-folder.ts` (`resolveDataFolder`, `stillSameFolder`). Das Modul
braucht nur `node:fs` und `node:path`, arbeitet synchron, legt selbst keinen Ordner an und wirft
nie: Ein unerwarteter Fehler ergibt `resolver-error` und den alten Ordner, falls es ihn gibt,
sonst den neuen. Es gibt im Modul genau eine Stelle mit `renameSync`.

Reihenfolge in `src/main/index.ts`:

1. `app.setName('Kryptris')`;
2. Entscheidung mit `resolveDataFolder({ appData: app.getPath('appData') })`;
3. `app.setPath('userData', Entscheidung.folder)`;
4. Fehlerprotokoll in `<userData>\logs` und `installDiagnosticSink`;
5. Protokollzeile zur Entscheidung (siehe unten);
6. Chromium-Schalter und `app.enableSandbox()`;
7. `app.requestSingleInstanceLock()`;
8. Identitätsprüfung (siehe unten).

Ein Unit-Test lädt `index.ts` mit einem nachgebildeten Electron und prüft, dass `userData` erst
nach `setPath` gelesen wird und die Entscheidung vor Fehlerprotokoll und Sperre fällt.

„Enthält Tresordaten“ heißt: `data\profile.json` oder `data\audit.vaulta` existiert, oder
`data\vaults` beziehungsweise `data\attachments` ist nicht leer. Das ist dieselbe Prüfung wie beim
Einrichten (`assertNoDataWithoutProfile`) zusammen mit dem Profil.

## Entscheidungstabelle

Höchstens zwei Durchläufe; „alt“ ist `%APPDATA%\Vaulta`, „neu“ ist `%APPDATA%\Kryptris`.

| Lage                                                      | Ergebnis (`outcome`)       | Ordner                          |
| --------------------------------------------------------- | -------------------------- | ------------------------------- |
| neu lässt sich nicht prüfen (anderer Fehler als `ENOENT`) | `target-unreadable`        | alt, falls vorhanden, sonst neu |
| neu vorhanden, alt fehlt                                  | `already-moved`            | neu                             |
| beide Namen zeigen auf denselben Ordner (Link, Junction)  | `same-folder`              | neu, kein Hinweis               |
| beide vorhanden, alt ohne Tresordaten                     | `both-legacy-without-data` | neu                             |
| beide vorhanden, nur alt mit Tresordaten                  | `target-without-data`      | alt, nichts wird angefasst      |
| beide mit Tresordaten                                     | `both-with-data`           | neu, einmaliger Hinweis         |
| nichts vorhanden                                          | `fresh`                    | neu                             |
| alt lässt sich nicht prüfen                               | `legacy-unreadable`        | alt, nichts wird angefasst      |
| alt ist weder Ordner noch Link                            | `legacy-not-directory`     | neu                             |
| eine ältere Version läuft (Sperrdatei in alt)             | `legacy-in-use`            | alt                             |
| Umbenennen gelungen                                       | `moved`                    | neu                             |
| Umbenennen gescheitert, ein anderer Start hat umbenannt   | `moved-by-other`           | neu                             |
| Umbenennen gescheitert                                    | `rename-failed`            | alt                             |
| zweimal hintereinander ein Wettlauf                       | `raced`                    | neu, falls vorhanden, sonst alt |
| unerwarteter Fehler                                       | `resolver-error`           | alt, falls vorhanden, sonst neu |

`target-without-data` ist eine bewusste Verfeinerung der Regel „Gibt es den neuen Ordner, wird er
genutzt“: Ein leerer oder nur von Chromium angelegter Ordner `Kryptris` neben einem Tresor in
`Vaulta` würde sonst die Einrichtung zeigen, als wären die Daten verloren.

Unter Windows wiederholt Kryptris ein Umbenennen, das mit `EPERM`, `EBUSY` oder `EACCES` scheitert
(Defender, Indexdienst oder OneDrive halten kurz eine Datei), nach 50, 100, 200, 300 und 350 ms,
zusammen höchstens eine Sekunde. `ENOENT`, `EEXIST` oder `ENOTEMPTY` im ersten Durchlauf bedeuten,
dass ein anderer Start gleichzeitig umbenannt hat; die Lage wird dann einmal neu bewertet. Nur in
diesem Fall kann ein zweiter Versuch folgen, der Start wartet dann höchstens zwei Sekunden.

Ein Ordner `Vaulta`, der ein Link oder eine Junction ist, wird als Link umbenannt; die Daten
bleiben, wo der Link hinzeigt.

## Gleichzeitige Starts und Identitätsprüfung

Starten zwei Instanzen gleichzeitig, wird der Ordner genau einmal umbenannt, und beide wählen
`Kryptris`. Die andere meldet meist `already-moved` oder `moved-by-other`, unter Windows aber unter
Umständen ebenfalls `moved`: `MoveFileExW` öffnet erst `Vaulta` und benennt dann den geöffneten
Ordner um. Hat sie ihn geöffnet, bevor der erste Start umbenannt hat, benennt sie ihn danach auf
den Namen um, den er schon trägt, und NTFS meldet dafür Erfolg, ohne etwas zu ändern (MS-FSA,
Abschnitt 2.1.5.15.12). Fallen ihre beiden Blicke auf die Ordner genau um das Umbenennen herum,
sieht sie keinen und meldet `fresh`. Danach entscheidet die Sperre der Einzelinstanz, welche
weiterläuft.

Eine Instanz, die den alten Ordner gewählt hat, merkt sich dessen Kennung (`dev:ino`). Hat ein
anderer Start den Ordner umbenannt, bevor diese Instanz ihre Sperre bekommt, legt Electron beim
Sperren einen leeren Ordner `Vaulta` neu an. Nach `requestSingleInstanceLock()` prüft
`stillSameFolder` deshalb, ob es noch derselbe Ordner ist. Wenn nicht, protokolliert Kryptris
`identity-changed`, gibt die Sperre frei, startet sich einmal mit `--kryptris-relaunched` neu und
beendet sich. Der Neustart findet `Kryptris` mit den Daten. Ein zweiter Neustart wird nicht
ausgelöst.

Läuft noch eine ältere Version (`legacy-in-use`), benennt Kryptris nichts um. Die Sperre gehört
dann der älteren Version: Der neue Start beendet sich, die ältere Version läuft weiter. Nach ihrem
Ende zieht der nächste Start um.

## Protokoll und Hinweis

Jede Entscheidung außer `fresh` und `already-moved` ergibt eine Zeile im Fehlerprotokoll mit dem
Bereich `startup.data-folder` und dem Ergebnis als `reason`. Ein gescheiterter Zugriff hängt einen
Fehler an, der nur den Code trägt (zum Beispiel `EPERM`); Pfade, Ordnernamen oder Inhalte stehen
nie darin (ADR-0008).

Damit dieselbe Lage nicht bei jedem Start eine Zeile schreibt, liegt im gewählten Ordner die Datei
`data-folder-note.json` mit `outcome`, `code`, `legacy` (Kennung `dev:ino` des alten Ordners) und
`hintShownFor`. Eine Zeile entsteht nur, wenn sich Ergebnis oder Code gegenüber dieser Notiz
ändern; `moved` steht also nach einem Umzug genau einmal im Protokoll. Gleichzeitige Starts
schreiben ihre Zeile vor der Sperre und können sie deshalb wiederholen, unter Windows auch als
weitere Zeile `moved`. Die Notiz enthält keinen Pfad, wird erst in eine temporäre Datei geschrieben
und dann umbenannt, und nur im gewählten Ordner, nie im anderen.

Haben beide Ordner Tresordaten (`both-with-data`), zeigt Kryptris einmal je altem Ordner einen
ruhigen Hinweis „Älterer Datenordner gefunden“. Er nennt beide Pfade in der Form
`%APPDATA%\…`, sagt, dass Kryptris den alten Ordner nicht verändert hat und nicht verändern wird,
und bietet keine Schaltfläche und keine automatische Aktion an. Er bleibt stehen, bis die
Nutzerin oder der Nutzer ihn schließt, und gilt erst als gezeigt, wenn das Fenster mit der geladenen
Seite den Fokus hat. Startet Kryptris im Infobereich, erscheint er also beim ersten Öffnen des
Fensters oder beim nächsten Start.

Ein in den Einstellungen gewählter Backup-Ordner ist der einzige gespeicherte absolute Pfad. Liegt
er im alten Ordner und wurde der Ordner umgezogen (`moved` oder `already-moved`), schreibt Kryptris
nach dem Entsperren denselben Pfad unter `%APPDATA%\Kryptris` in die Einstellungen. Sonst würde
das nächste automatische Backup `Vaulta` neu anlegen. Alle anderen Pfade (Transaktionsjournale,
Migrationsstände, Fehlerprotokoll) sind relativ oder werden zur Laufzeit
berechnet.

Die Chromium-Dateien ziehen mit um, weil der ganze Ordner umbenannt wird. Der Cookie-Schlüssel in
`Local State` ist mit DPAPI an das Windows-Konto gebunden, nicht an den Pfad (abgeleitet aus dem
Chromium-Quelltext, nur unter Windows zu prüfen). Passkeys hängen an der Relying-Party-ID
`localhost` (ADR-0005), nicht am Ordner.

## Rückstufung

Eine Version vor 2.0, die nach dem Umzug startet, kennt `Kryptris` nicht. Sie legt einen leeren
Ordner `Vaulta` an und zeigt die Einrichtung; die Daten sind nicht verloren. Kryptris verhindert
das nicht mit Tricks (keine Junction, kein Registry-Merker). Die Versionshinweise zu 2.0.0 und das
README beschreiben das und den Weg zurück: Kryptris beenden, einen neu entstandenen Ordner
`Vaulta` umbenennen (etwa in `Vaulta-leer`) und dann `%APPDATA%\Kryptris` in `Vaulta` umbenennen.

Startet 2.0 danach wieder, findet es `Kryptris` mit Daten und ein `Vaulta` ohne Tresordaten und
nutzt `Kryptris` ohne Hinweis. Hat jemand in der älteren Version ein neues Profil angelegt, haben
beide Ordner Tresordaten, und der Hinweis erscheint einmal.

## Deinstallation

`build.nsis.deleteAppDataOnUninstall` bleibt `false`; ein Unit-Test hält das fest. Der
Deinstallierer von electron-builder löscht mit dem Schalter `--delete-app-data` die Ordner
`%APPDATA%\Kryptris` und `%APPDATA%\kryptris`. Vor dem Umzug lagen die Daten dort nicht; jetzt
löscht dieser Schalter den Datenordner samt Tresoren. Kryptris ruft ihn nie auf; das README warnt
davor.

## E2E-Isolation

Der Umzug läuft nur, wenn weder `VAULTA_E2E_MODE` noch `KRYPTRIS_E2E_DATA_DIR` gesetzt ist. Mit
`KRYPTRIS_E2E_DATA_DIR` setzt Kryptris `userData` auf `<KRYPTRIS_E2E_DATA_DIR>\chromium`, passend zu
`--user-data-dir` der E2E-Spezifikation. So landen Chromium-Dateien und Sperre nicht mehr im
echten `%APPDATA%` des Rechners, und ein E2E-Lauf benennt nie einen echten Ordner `Vaulta` um. Ist
nur `VAULTA_E2E_MODE` gesetzt, bleibt alles wie bisher.

## Was nur Windows-CI prüft

Auf Linux sind diese Annahmen nicht nachweisbar. `tests/unit/data-folder-windows.test.ts` (nur
unter Windows) prüft, dass NTFS das Umbenennen verweigert, solange eine Datei ohne Löschfreigabe
offen ist (wie Chromiums Sperre), dass eine laufende ältere Version an `Vaulta\lockfile` erkannt
wird und dass ein kleingeschriebener Ordner `kryptris` als vorhandenes Ziel gilt. Die Datei hält der
Test selbst offen, ohne Hilfsprozess: Der erste Start von `powershell.exe` auf einem frischen
Runner dauerte mehrere Sekunden und ließ den Test einmal an seiner Zeitgrenze von 20 Sekunden
scheitern.

Der Release-Workflow (`windows-release.yml`, siehe [docs/release.md](../release.md)) prüft mit der
installierten App im echten Roaming-AppData des Runners:

- dass vor dem Paketbau weder `Vaulta` noch `Kryptris` im Shell-Ordner liegt, die Tests also
  isoliert liefen, und dass der stille Installer den Datenordner nicht anfasst;
- dass eine offen gehaltene Datei das Umbenennen verhindert, die App dann mit `%APPDATA%\Vaulta`
  läuft, `rename-failed` protokolliert und kein `Kryptris` anlegt;
- dass der nächste Start ohne offene Datei genau einmal umbenennt, die Inhalte unverändert ankommen,
  das Protokoll genau eine Zeile `moved` und keinen Pfad enthält und der Ordner exakt `Kryptris`
  heißt;
- dass die Sperrdatei `lockfile` beim Beenden verschwindet und im jeweils benutzten Ordner liegt;
- dass die Deinstallation `%APPDATA%\Kryptris` erhält.

Nicht automatisch geprüft ist, dass der DPAPI-Schlüssel in `Local State` den Umzug übersteht; das
kann nur der manuelle Update-Test von 1.1.0 in [docs/release.md](../release.md) zeigen.

## Verworfen

- Kopieren und Zusammenführen: verdoppelt Daten, kann halb fertig enden und widerspricht der
  Regel „nie kopieren, nie zusammenführen“.
- Eine Junction `Vaulta` → `Kryptris` für ältere Versionen: ein Trick, der eine Rückstufung
  scheinbar gelingen lässt, aber zwei Versionen auf dieselben Dateien loslässt.
- Ein Registry-Merker für den Umzug: zusätzlicher Zustand außerhalb des Datenordners, der mit dem
  Ordner auseinanderlaufen kann.
- Ein leeres `Kryptris` automatisch zu entfernen: wäre ein Löschen und bräuchte eine eigene
  Entscheidung des Eigentümers.
