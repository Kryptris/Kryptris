# Release-Ablauf

Dieses Dokument beschreibt, wie eine Kryptris-Version auf
[GitHub Releases](https://github.com/Kryptris/Kryptris/releases) erscheint. Das ist der einzige
Verteilungsweg: Kryptris hat keine Update-Prüfung und baut keine Netzwerkverbindung auf.

## Festlegungen

- Versionen folgen Semantic Versioning. 2.0.0 ist die erste allgemein öffentliche Version (Lizenz
  GPL-3.0-or-later, Datenordner `%APPDATA%\Kryptris`).
- Ausgeliefert werden genau sechs Dateien: `Kryptris-<v>-x64-Setup.exe`,
  `Kryptris-<v>-arm64-Setup.exe`, `Kryptris-<v>-x64.zip`, `Kryptris-<v>-arm64.zip`,
  `Kryptris-<v>-browser-extension.zip` und `SHA256SUMS.txt`. Der Workflow lehnt jede Abweichung
  ab. Das Erweiterungs-ZIP ist der Release-Build von `dist-extension/` für den Upload in die
  Stores (ADR 0012), nicht Teil der App; `scripts/pack-extension.mjs` lehnt die Testvariante und
  eine andere Version als die von `package.json` ab. Weil die Erweiterung für sich verteilt wird,
  liegen `LICENSE.txt` und `THIRD_PARTY_NOTICES.txt` in ihrer Wurzel (`vite.extension.config.ts`);
  der Bau bricht ab, wenn die Hinweise ein gebündeltes Paket (zod) nicht nennen, und
  `scripts/check-extension.mjs` verlangt beide Dateien unverändert aus dem Repository.
- Gebaut wird ausschließlich von `.github/workflows/windows-release.yml` auf von GitHub gehosteten
  Runnern, nie lokal: `windows-2025` verpackt, `windows-11-arm` baut das arm64-Modul und prüft das
  arm64-Paket.
- Die Dateien sind bis auf Weiteres **nicht signiert** (`"signExecutable": false`). Die spätere
  Signatur über die SignPath Foundation ist unten vorbereitet.
- Der Tag heißt `v<version>` und muss exakt zur Version in `package.json` passen; der Workflow
  bricht sonst ab. Tags werden nie verschoben oder gelöscht.
- Der Workflow legt nur einen **Release-Entwurf** an. Veröffentlicht wird von Hand, nachdem die
  Dateien des Entwurfs geprüft sind.

## Was `windows-release.yml` macht

Auslöser: ein Push eines Tags `v*` oder ein manueller Start („Run workflow“) mit den Eingaben
`publish` (Standard aus), `release_tag` (Standard `v<package.json-Version>`) und `variant`
(Standard `release`). Mit `variant` = `experimental` läuft statt `build`,
`packaged-smoke-arm64`, `browser-bridge-update` und `publish` nur der Job `experimental` (siehe
„Experimentelle Testbuilds“).

Job `preflight` (`ubuntu-24.04`, nur Leserechte, in wenigen Sekunden): alles, was keinen Build
braucht, damit ein falscher Tag, eine falsche Eingabe oder ein fehlendes Datum nicht erst nach dem
arm64-Modul auffällt.

- Variante `experimental`: „Testbuild weder aus einem Tag noch zur Veröffentlichung“ (siehe
  „Experimentelle Testbuilds“).
- Variante `release`: „Release-Tag und Paketversion abgleichen“: Tag beziehungsweise `release_tag`
  muss `v<package.json-Version>` sein. „Veröffentlichungsdatum im CHANGELOG prüfen“: Bei einem
  Tag-Push oder mit `publish` bricht der Lauf ab, solange der Abschnitt der Version noch
  `JJJJ-MM-TT` trägt; im Probebau ist das nur eine Warnung.

Job `native-arm64` (`windows-11-arm`, nur Leserechte, nach `preflight`, läuft für beide Varianten):
baut das native Modul für arm64 auf der eigenen Architektur, prüft es, lädt es in Node 24 arm64
(`scripts/native-smoke.mjs`) und übergibt `kryptris_native.node` mit `SHA256SUMS` als
Workflow-Artefakt an den Job, der verpackt. GitHub bewahrt es drei Tage auf, damit „Re-run failed
jobs“ eines Paketjobs es auch am Folgetag noch findet; danach braucht ein neuer Versuch „Re-run all
jobs“.

Job `build` (Windows, nur Leserechte, nach `preflight` und `native-arm64`; den Release-Tag übernimmt
er aus `preflight`):

1. pnpm, Node 24 und die Abhängigkeiten mit `--frozen-lockfile`.
2. Die gepinnte Rust-Toolchain, das native Modul für x64 (`build-native.mjs --arch=x64`)
   und das arm64-Modul aus `native-arm64`. „Native Module vor dem Verpacken prüfen“: für beide
   Architekturen SHA-256 gegen `SHA256SUMS`, Maschinentyp und Importe (`--check`) und die
   VERSIONINFO gegen `package.json`. Dann `pnpm verify`, `pnpm audit:prod`,
   `pnpm licenses:prod` (Lizenzen und Hinweise einschließlich der Rust-Crates) und
   `pnpm test:e2e`.
3. „Echten AppData-Ordner prüfen und Datenordner einer 1.x anlegen“: Im echten Roaming-AppData des
   Runners darf noch kein Ordner `Vaulta` oder `Kryptris` liegen (das belegt zugleich, dass die
   Tests isoliert liefen). Danach legt der Schritt `%APPDATA%\Vaulta` mit einer Kontrolldatei an,
   wie ihn eine Version 1.x hinterlässt.
4. `pnpm make` (NSIS und ZIP für x64 und ARM64), `pnpm security:check-fuses`,
   `pnpm security:check-asar` und `pnpm security:check-notices`. „Release-Variante mit abgenommenen
   Schaltern und ohne Testattrappen prüfen“: `dist/` und beide `app.asar` sind als Variante
   `release` gebaut, schalten mit `--release-features` genau die abgenommenen Funktionen ein und
   enthalten weder die Markierung `KRYPTRIS_FAKE_ADAPTER_DO_NOT_SHIP` der Testattrappen noch eine
   Datei aus `src/e2e-support`. „Natives Modul in beiden Paketbäumen prüfen“: In
   `resources/native/` beider Bäume liegt genau die zuvor geprüfte Datei (electron-builder
   überspringt eine fehlende Quelle von `extraResources` nur mit einer Warnung; `check-asar`
   verlangt das Modul zusätzlich).
5. „Windows-Metadaten, WER-Hilfsdatei und NSIS-Nutzlast prüfen“: Produktname, Firmenname,
   Dateibeschreibung und Copyright von `Kryptris.exe` (x64 und ARM64) und beiden Installern,
   dazu `FileVersion` und `ProductVersion` als genau die Version aus `package.json` (nicht
   `2.0.0.0`; `scripts/set-product-version.cjs` setzt sie in `Kryptris.exe`);
   `Kryptris_wer.dll` statt `electron_wer.dll`; das App-Paket im Installer ist nur mit Filtern
   gepackt, die der Installer entpacken kann (geprüft mit 7-Zip). Beide Installer enthalten
   `resources\native\kryptris_native.node` mit demselben SHA-256 wie `native/dist/<arch>`; den
   arm64-Installer installiert kein Job, hier ist die einzige Prüfung seiner Nutzlast.
6. „NSIS installieren, installierte App prüfen und E2E-Kopie vorbereiten“: stille Installation des
   x64-Installers „nur für mich“ in ein temporäres Verzeichnis. Der Installer darf den Datenordner
   nicht anfassen. Fuses, Artefakt-Scan sowie Lizenz- und Drittanbieter-Hinweise im
   Installationsordner werden geprüft, ebenso, dass der Installer das native Modul unverändert
   ausgepackt hat.
7. „Umzug des Datenordners mit der installierten App prüfen“, mit der installierten `Kryptris.exe`
   ohne Testvariablen:
   - B1: Eine offen gehaltene Datei in `%APPDATA%\Vaulta` verhindert das Umbenennen. Kryptris muss
     mit dem alten Ordner laufen, `rename-failed` protokollieren und darf keinen Ordner `Kryptris`
     anlegen.
   - B2: Beim nächsten Start ohne offene Datei wird genau einmal umbenannt. Die Kontrolldatei kommt
     unverändert an, das Protokoll enthält genau eine Zeile `moved` und keinen Pfad, und der Ordner
     heißt exakt `Kryptris` (Groß- und Kleinschreibung).
8. „Installiertes x64-Paket offline durchtesten“: `tests/e2e/electron-vault-flow.spec.ts` mit
   `VAULTA_E2E_MODE=packaged` gegen eine Kopie der installierten App. „Natives Modul im
   installierten x64-Paket laden“: `tests/e2e/packaged-native.spec.ts` lädt in derselben Kopie
   (nur die Inspector-Fuse ist an) `resources/native/kryptris_native.node` direkt im Main-Prozess,
   unabhängig vom Schalter `WINDOWS_HELLO_AVAILABLE`, und ruft `isSupported()` und
   `helloOpen('kryptris-ci-missing')` mit 10 Sekunden Frist auf; der Schritt hat 5 Minuten.
9. „NSIS deinstallieren und Datenerhalt prüfen“: Der Uninstaller entfernt das Programmverzeichnis,
   `%APPDATA%\Kryptris` mit der Kontrolldatei bleibt.
10. „Release-Erweiterung als eigenes ZIP verpacken“, `pnpm security:scan-artifacts`,
    `SHA256SUMS.txt` erzeugen und die sechs Dateien als Workflow-Artefakt
    `kryptris-windows-<tag>` hochladen. Solange `BROWSER_BRIDGE_AVAILABLE` aus ist, darf kein
    Paketbaum und kein Installer `resources/browser-host` enthalten.

Job `packaged-smoke-arm64` (`windows-11-arm`, nach `build`): prüft das arm64-ZIP aus dem Artefakt
gegen `SHA256SUMS.txt`, entpackt es, prüft die Fuses und das native Modul, schaltet in einer
markierten Kopie nur die Inspector-Fuse ein und führt dort `tests/e2e/packaged-native.spec.ts` aus.

Job `browser-bridge-update` (`windows-2025`, ADR 0012, R6 und R7): baut das Relay und die App der
Testvariante `e2e-flags` (Browser-Anbindung an, Test-Erweiterungs-ID) und mit
`electron-builder.e2e-flags.cjs` je einen x64-Installer in Version 0.9.0 und in der aktuellen
Version. Er installiert die ältere still, lässt die installierte App ihr Relay mit dem echten Code
registrieren (`--kryptris-e2e-register-browser-host`, nur in `e2e-flags`) und prüft Manifest und
beide Schlüssel. Dann verbindet er das installierte Relay und eine Kopie außerhalb des
Installationsordners mit einer Test-Pipe und aktualisiert still: Das Update muss gelingen, beide
Relays beenden und Schlüssel und Manifest unverändert lassen. Die Kopie beendet nur das `taskkill`
aus `build/installer.nsh`; was im Installationsordner läuft, beendet electron-builder selbst.
Zuletzt deinstalliert er still und prüft, dass Schlüssel, Manifest und Programmordner weg sind. Bei
einem Fehler gibt er die Exitcodes von Installern, Registrierung und Relays, Bericht, Registry,
Manifest, Ordner und Prozesse aus; die Schritte mit Installer haben je 10 Minuten, damit die
Diagnose auch nach einem Hänger läuft. Die Installer verlassen den Job nie; `publish` wartet auf
ihn.

Job `publish` (Linux, Schreibrecht nur hier): läuft nur nach grünem `build`,
`packaged-smoke-arm64` und `browser-bridge-update` und nur bei einem
Tag-Push `v*` oder einem manuellen Start mit `publish` an. Er lädt das Artefakt, prüft die sechs
Dateien und die Prüfsummen mit `sha256sum --check`, verlangt eine nicht leere Datei
`docs/release-notes/v<version>.md` im gebauten Commit, die auf die „Code signing policy“ im README
verlinkt, prüft, dass der Tag auf GitHub existiert und genau auf den gebauten Commit zeigt, und
legt dann mit
`gh release create … --verify-tag --draft --notes-file docs/release-notes/v<version>.md` den Entwurf
an.

Was der Runner nicht prüfen kann: ARM64-Geräte, Windows 10, SmartScreen, eine Installation für alle
Benutzer, eine Aktualisierung über eine installierte 1.x und alles, was einen Bildschirm braucht.
Dafür gibt es die Liste in Schritt 2.

## Ablauf für eine Version (Beispiel 2.0.0)

### 1. Vorbereiten

1. `main` ist in CI (`ci.yml`) grün.
2. Version setzen, falls noch nicht geschehen:
   `corepack pnpm version 2.0.0 --no-git-tag-version` (ändert nur `package.json`).
3. `CHANGELOG.md`: Den Abschnitt der Version mit dem Datum versehen
   (`## [2.0.0] – JJJJ-MM-TT` → das Datum des Release-Commits), darüber steht ein leerer
   `[Unreleased]`, unten stehen die Vergleichslinks.
4. Release Notes `docs/release-notes/v2.0.0.md` nach der Vorlage unten anlegen oder prüfen. Sie
   müssen im getaggten Commit liegen, sonst bricht `publish` ab.
5. `pnpm-workspace.yaml`: Kein Eintrag unter `minimumReleaseAgeExclude` für ein ausgeliefertes
   Paket (etwa `electron@…`). Ein solcher Eintrag umgeht die Wartezeit für frisch veröffentlichte
   Versionen; er wird entfernt, sobald die Version alt genug ist, und
   `pnpm install --frozen-lockfile` muss danach ohne ihn durchlaufen.
6. Sprachen: Ist `installerLanguages` in `package.json` zweisprachig, muss
   `LANGUAGE_CHOICE_AVAILABLE` in der Release-Variante eingeschaltet sein
   (`scripts/write-features.mjs`), sonst bekäme ein englisches Windows einen englischen Installer
   und danach eine nur deutsche App. Seit dem 19. Dezember 2026 ist beides auf `main`: Der
   zweisprachige Installer und die Sprachauswahl gehen im selben Release hinaus
   ([ADR 0013](architecture/adr-0013-ui-languages.md)). Der Prüfschritt bleibt: Wird die
   Sprachauswahl später wieder ausgeschaltet, wird auch der zweisprachige Installer zurückgenommen.
7. Commit „Release 2.0.0“, Push nach `main`, CI abwarten.

### 2. Probebau ohne Veröffentlichung

1. GitHub › Actions › „Windows Release“ › „Run workflow“, Branch `main`, `publish` aus,
   `release_tag` leer.
2. Der Lauf muss grün sein. Das Artefakt `kryptris-windows-v2.0.0` herunterladen und mit
   `SHA256SUMS.txt` prüfen.
3. Von Hand auf echtem Windows prüfen:
   - [ ] Windows 11 x64, frisches Benutzerkonto: SmartScreen-Text und „Trotzdem ausführen“,
         Installer in der Sprache von Windows ohne Sprachdialog, Wahl „nur für mich“,
         Ersteinrichtung, Eintrag anlegen, Backup auf einen USB-Stick, Probelauf, Sperren,
         Entsperren, Deinstallation; `%APPDATA%\Kryptris` bleibt erhalten.
   - [ ] Installation „für alle Benutzer“ (Administratorrechte), Start, Deinstallation.
   - [ ] Windows 10 x64: dasselbe in Kurzform, dazu die ZIP-Version.
   - [ ] Update von 1.1.0 mit Daten in `%APPDATA%\Vaulta` und einem Backup-Ordner in
         Einstellungen › Backups: Nach dem ersten Start liegt alles in `%APPDATA%\Kryptris`,
         Entsperren klappt, ein Backup-Ordner innerhalb des alten Ordners zeigt auf den neuen, das
         Fehlerprotokoll liegt unter `%APPDATA%\Kryptris\logs`. Ein zweiter Start ändert nichts.
   - [ ] Update von 1.1.0, während eine Datei in `%APPDATA%\Vaulta` in einem anderen Programm
         offen ist: Kryptris startet mit dem alten Ordner; beim nächsten Start ohne offene Datei
         wird umbenannt.
   - [ ] Kryptris 2.0 starten, während 1.1.0 noch läuft: Das Fenster der alten Version kommt nach
         vorn, 2.0 beendet sich, nichts wird umbenannt.
   - [ ] Daten in beiden Ordnern: Kryptris nutzt `%APPDATA%\Kryptris` und zeigt einmal „Älterer
         Datenordner gefunden“; der alte Ordner bleibt unverändert.
   - [ ] ARM64-Gerät: Installer und ZIP starten, Entsperren funktioniert.
   - [ ] Dateieigenschaften von `Kryptris.exe` und beiden Installern: Produktname „Kryptris“,
         Version 2.0.0, „Copyright © 2026 Kryptris contributors“; das Kryptris-Symbol in Explorer,
         Taskleiste, Startmenü und Infobereich.
   - [ ] Werkzeuge › Über Kryptris und „Über Kryptris“ auf dem Startbildschirm zeigen Version,
         Lizenz und Drittanbieter-Hinweise; `LICENSE.txt`, `THIRD_PARTY_NOTICES.txt`,
         `LICENSE.electron.txt` und `LICENSES.chromium.html` liegen im Programmordner.
   - [ ] Mit getrennter Netzwerkverbindung und mit Firewall-Protokollierung: keine ausgehende
         Verbindung.
   - [ ] Update von 2.0.0: Sprache bleibt deutsch, Entsperren klappt; Windows Hello und
         Direktentsperrung laut [acceptance.md](acceptance.md); keine Browser-Anbindung sichtbar
         und kein HKCU-Eintrag für `org.kryptris.browser`.
   - [ ] Die offenen Windows-Prüfungen aus [acceptance.md](acceptance.md) (Infobereich, Schriften,
         Inhaltsschutz, Skalierung 150–200 %, hoher Kontrast, Sicherheitsschlüssel mit PRF).

### 3. Tag setzen und Entwurf anlegen lassen

1. Den Tag auf genau den geprüften Commit setzen und pushen:

   ```sh
   git tag -a v2.0.0 -m "Kryptris 2.0.0"
   git push origin v2.0.0
   ```

2. Der Tag-Push startet `windows-release.yml` vollständig neu; `publish` legt den Entwurf an. Die
   Dateien des Entwurfs sind ein neuer Build desselben Commits, nicht die Dateien aus dem Probebau.
3. Scheitert nur `publish` (zum Beispiel an einer Störung bei GitHub), den Workflow von Hand mit
   „Use workflow from“ › Tags › `v2.0.0` und `publish` an erneut starten. Einen halb angelegten
   Entwurf vorher löschen. Fehlen die Release Notes im getaggten Commit, wird nicht neu getaggt,
   sondern die nächste Patch-Version vorbereitet.

### 4. Entwurf prüfen und veröffentlichen

1. Auf der Releases-Seite den Entwurf öffnen: Text der Release Notes, genau sechs Dateien.
2. Die sechs Dateien aus dem Entwurf herunterladen, mit `SHA256SUMS.txt` prüfen (Befehl im README),
   den x64-Installer einmal installieren, starten und deinstallieren.
3. „Set as the latest release“ wählen und „Publish release“. Mit eingeschalteter Unveränderlichkeit
   von Releases lassen sich Dateien und Tag danach nicht mehr ändern.
4. Nur bei 2.0.0: Die Releases v1.0.0 und v1.1.0 bekommen den Hinweis „Veraltet, bitte 2.0.0 oder
   neuer verwenden“, solange sie sich noch bearbeiten lassen.

Ein fehlerhaftes Release wird nicht überschrieben: Es bekommt den Hinweis „Nicht verwenden“, und
eine neue Patch-Version (zum Beispiel 2.0.1) folgt.

## Release Notes

Der Workflow verwendet `docs/release-notes/v<version>.md` unverändert als Text des Releases. Die
Dateien früherer Versionen liegen in [release-notes/](release-notes/), zuletzt
[v2.1.0.md](release-notes/v2.1.0.md). Vorlage für spätere Versionen:

```markdown
Kryptris <version> – lokaler Passwort-Manager für Windows 10 und 11, ohne Konto, Cloud und
Internetverbindung.

## Download

| Datei                                       | Für                                                                |
| ------------------------------------------- | ------------------------------------------------------------------ |
| `Kryptris-<version>-x64-Setup.exe`          | die meisten PCs (Intel/AMD), mit Installation                      |
| `Kryptris-<version>-arm64-Setup.exe`        | Windows auf ARM, mit Installation                                  |
| `Kryptris-<version>-x64.zip` / `-arm64.zip` | ohne Installation                                                  |
| `Kryptris-<version>-browser-extension.zip`  | Browser-Erweiterung, noch nicht freigeschaltet: nicht installieren |
| `SHA256SUMS.txt`                            | Prüfsummen                                                         |

Prüfe den Download mit `SHA256SUMS.txt`, wie im
[README](https://github.com/Kryptris/Kryptris#download-prüfen) beschrieben.

## Hinweis: Windows SmartScreen

Kryptris ist noch nicht digital signiert. Windows zeigt deshalb „Der Computer wurde durch Windows
geschützt“ und „Unbekannter Herausgeber“. Nach geprüfter Prüfsumme: „Weitere Informationen“ ›
„Trotzdem ausführen“. Mit eingeschalteter intelligenter App-Steuerung (Windows 11) lässt sich
Kryptris derzeit nicht starten.

Eine kostenlose Signatur über die SignPath Foundation ist beantragt, siehe
[Code signing policy](https://github.com/Kryptris/Kryptris#code-signing-policy).

## Update

Schließe Kryptris vollständig (auch im Infobereich), erstelle ein Backup und installiere die neue
Version über die alte. Deine Daten bleiben erhalten.

## Änderungen

(Der Abschnitt dieser Version aus CHANGELOG.md, ohne die Einzelheiten.)

## Lizenz und Quellcode

Kryptris ist freie Software unter der GPL-3.0-or-later. Der Quellcode dieser Version ist der Tag
`v<version>` (Archive unten unter „Assets“). Die Lizenzen der enthaltenen Bibliotheken stehen in
`THIRD_PARTY_NOTICES.txt` im Programmordner und unter Werkzeuge › Über Kryptris.
```

## Experimentelle Testbuilds

Funktionen in Arbeit (Stufe 7) stecken hinter Schaltern in `src/shared/features.generated.ts`.
Diese Datei ist nicht im Repository: `scripts/write-features.mjs` schreibt sie vor jedem Build,
Typecheck, Lint und Testlauf aus `KRYPTRIS_BUILD_VARIANT`. Ohne Angabe gilt `release`; darin ist
jede unfertige Funktion aus, und die CI prüft das bei jedem Push auf `main` und bei jedem Pull
Request. Eine Funktion wird erst mit
ihrem letzten Commit im Release eingeschaltet, nach der Abnahme in [acceptance.md](acceptance.md).

Zum Ausprobieren gibt es Testbuilds der Variante `experimental`. Sie sind von einer installierten
Kryptris vollständig getrennt:

- Name „Kryptris Experimentell“, App-ID `de.kryptris.desktop.experimental`, eigener Datenordner
  `%APPDATA%\Kryptris-Experimentell`. Der Testbuild liest, verschiebt und verändert
  `%APPDATA%\Kryptris` und `%APPDATA%\Vaulta` nie, auch nicht beim ersten Start; er hat einen
  eigenen Autostart-Eintrag und läuft neben der installierten Version.
- Jedes Fenster zeigt oben „EXPERIMENTELL – nicht für echte Daten“. Nur Testdaten verwenden.
- Nur als ZIP (`Kryptris-experimentell-<v>-x64.zip` und `-arm64.zip`), ohne Installer.
- Die Browser-Anbindung ist dort an, registriert aber nichts, solange es keine Entwickler-ID der
  Erweiterung gibt (`BROWSER_EXTENSION_IDS` leer); die Einstellung zeigt dann „Die
  Browser-Erweiterung ist für diese Version von Kryptris noch nicht veröffentlicht.“ Geprüft wird
  die Anbindung mit den Probebauten P1 und P2 aus [acceptance.md](acceptance.md).

So entsteht ein Testbuild:

1. GitHub › Actions › „Windows Release“ › „Run workflow“: einen Branch wählen (nie einen Tag),
   `publish` aus, `variant` = `experimental`.
2. Der Job `preflight` bricht bei einem Tag oder mit `publish` sofort ab, bevor `native-arm64`
   etwas baut. Sonst baut der Job `experimental` die nativen Module wie im Job `build` (x64 selbst
   gebaut, arm64 aus `native-arm64`) und ebenso das Browser-Relay mit dem Pipe-Präfix des
   Testbuilds und prüft die Relays wie die Module, dazu `BUILD_VARIANT`. Dann `pnpm verify`, Build
   mit `KRYPTRIS_BUILD_VARIANT=experimental` und `electron-builder.experimental.cjs`, Prüfung von
   Variante, Fuses, `app.asar`, nativem Modul, Relay (Hash und VERSIONINFO) und Hinweisen. Dann
   startet er die `Kryptris Experimentell.exe` aus dem x64-ZIP: Sie muss in
   `%APPDATA%\Kryptris-Experimentell` laufen, und die vorher angelegten Ordner `Vaulta` und
   `Kryptris` bleiben unverändert.
3. Das Artefakt `kryptris-windows-experimentell-<commit>` enthält die beiden ZIPs und
   `SHA256SUMS.txt`. GitHub löscht es nach 3 Tagen. Ein Testbuild wird nie an ein Release gehängt
   und nie weitergegeben.
4. Nach dem Test den Ordner der ZIP-Version und `%APPDATA%\Kryptris-Experimentell` löschen.

Für Tests in der CI gibt es die Variante `e2e-flags` mit allen Stufe-7-Schaltern an und den
Testattrappen aus `src/e2e-support`. Sie entsteht nur mit `pnpm build:e2e-flags` in
`dist-e2e-flags/`. Der Job `verify` baut sie und belegt damit, dass die Suche nach der Markierung
die Attrappen findet. Der Job `e2e` führt nach `pnpm test:e2e` (Release-Build, Direktentsperrung,
Windows Hello und Sprachauswahl an) noch `pnpm test:e2e-flags` aus: Das baut `dist-e2e-flags/` und
startet die Specs, die einen eingeschalteten Schalter brauchen (seit Stufe 7-2
`tests/e2e/key-unlock.spec.ts` mit dem virtuellen Sicherheitsschlüssel von Chromium über CDP, seit
der Freischaltung vom 19.12.2026 auch im Release-Build, seit Stufe 7-4
`tests/e2e/windows-hello.spec.ts` mit dem nachgebildeten Windows Hello, das der Main-Prozess dieser
Variante statt des nativen Moduls nutzt). Im Release-Build prüft `windows-hello.spec.ts` seit der
Freischaltung vom 19.12.2026, dass Kryptris ohne Windows Hello den Schalter als nicht verfügbar
zeigt; das nicht verpackte Electron der CI findet kein natives Modul. `tests/e2e/language.spec.ts`
wechselt seit der Freischaltung vom 19.12.2026 auch im Release-Build die Sprache auf dem ersten
Bildschirm. `tests/e2e/browser-bridge.spec.ts` koppelt in `dist-e2e-flags` über den Dialog mit
einer nachgebildeten Pipe, sucht und übergibt; im Release-Build prüft es, dass von der
Browser-Anbindung nichts sichtbar ist.
`pnpm build` und `windows-release.yml` lehnen jeden Build ab, der die Markierung der Attrappen oder
eine Datei aus `src/e2e-support` enthält. ESLint lässt Importe aus diesem Ordner nur in den
generierten Dateien zu: `src/shared/features.generated.ts` (Markierung) und
`src/main/e2e-adapters.generated.ts` (Attrappen nur für den Main-Prozess, damit der Renderer sie
nie bündelt); in allen anderen Varianten exportiert diese `null`.

## Native Komponenten (Rust)

Ab Stufe 7-4 bringt Kryptris eigenen nativen Code mit ([ADR 0010](architecture/adr-0010-native-rust-components.md)).
`package.json` legt per `build.extraResources` das Modul der jeweiligen Architektur
(`native/dist/<arch>/kryptris_native.node`) nach `resources/native/`, außerhalb von `app.asar`.

- **Entscheidung (Stufe 7-4): Auch die Release-Pakete tragen das Modul, solange
  `WINDOWS_HELLO_AVAILABLE` aus ist.** Gründe: Die Paketprüfung (R4) läuft auf der Inspector-Kopie
  der installierten App, und die gibt es nur im Job `build`. Installer-Nutzlast, Artefakt-Scan,
  Hinweise und Prüfsummen decken das Modul damit in jedem Release-Lauf ab, nicht erst mit dem
  Einschalten; Stufe 7-4 Schritt 7 ändert dann nur den Schalter. Bei ausgeschaltetem Schalter kehrt
  der Lader zurück, bevor er den Pfad anfasst (`tests/unit/windows-hello-loader.test.ts`). Der Preis
  bis zum Einschalten: eine ungenutzte, wie `Kryptris.exe` noch unsignierte DLL im Programmordner
  und die Rust-Crates in `THIRD_PARTY_NOTICES.txt`. Der Testbuild `experimental` braucht das Modul
  ohnehin, weil Windows Hello darin eingeschaltet ist. Seit der Handabnahme vom 19.12.2026 ist
  `WINDOWS_HELLO_AVAILABLE` auch in der Release-Variante an; der Release-Main lädt das Modul unter
  Windows (`tests/unit/windows-hello-release-main.test.ts`), und es wird unsigniert ausgeliefert
  (F4).
- Folge für lokale Builds: `pnpm licenses:prod` und die Vitest-Suite lesen die Crates mit
  `cargo metadata` und brauchen die gepinnte Toolchain. `pnpm make` braucht vorher
  `native/dist/x64/` und `native/dist/arm64/`; fehlt ein Modul, lehnt `pnpm security:check-asar`
  das Paket ab.

- **Werkzeugkette:** `native/rust-toolchain.toml` pinnt Rust 1.100.1 (Profil `minimal` mit `clippy`,
  `rustfmt` und `rust-src`; Ziele x64 und arm64). `native/.cargo/config.toml` linkt die C-Laufzeit
  statisch (`+crt-static`) und setzt `/Brepro`. Abhängigkeiten stehen exakt gepinnt in
  `Cargo.lock`; jeder Aufruf nutzt `--locked`. Neue Crate- und Rust-Versionen werden erst übernommen,
  wenn sie mindestens 14 Tage alt sind.
- **Bauen:** `node scripts/build-native.mjs --arch=x64` (oder `arm64`) baut unter Windows mit
  `cargo build --locked --release`, kopiert `kryptris_native.node` nach `native/dist/<arch>/`,
  prüft Maschinentyp und Importtabelle und schreibt `native/dist/<arch>/SHA256SUMS`.
  `node scripts/build-native.mjs --check=<datei> --arch=<arch>` prüft eine vorhandene Datei. Unter
  Linux und macOS lässt sich das Modul nicht linken; dort gehen nur `cargo fmt`, `cargo clippy`
  und `cargo check` mit `--target x86_64-pc-windows-msvc` bzw. `aarch64-pc-windows-msvc`.
- **CI:** Die Jobs `native-x64` (`windows-2025`) und `native-arm64` (`windows-11-arm`) in `ci.yml`
  installieren die gepinnte Toolchain ausdrücklich mit `rustup toolchain install` (automatische
  Installation aus, `RUSTUP_AUTO_INSTALL=0`), prüfen `cargo fmt` und `cargo clippy -D warnings`,
  bauen das Modul auf der eigenen Architektur, prüfen es und laden es in Node 24
  (`isSupported()` muss `true` liefern). Bringt das `windows-11-arm`-Image kein rustup mit, lädt
  `native-arm64` `rustup-init` 1.29.3 und prüft es gegen den SHA-256 im Workflow. `native-x64`
  führt zusätzlich `cargo-deny` 0.22.3 aus (`native/deny.toml`: RustSec-Meldungen, zurückgezogene
  Versionen, Lizenzen, Binärdateien und statische Bibliotheken in Crates der Bauzeit, nur
  crates.io). cargo-deny wird mit `cargo install --locked` aus dem Quellcode gebaut und je
  Runner-Architektur im Actions-Cache abgelegt.
- **Lizenzen:** `pnpm licenses:prod` prüft bei jedem Lauf auch
  `native/rust-std-licenses.json` (Lizenzen der Rust-Standardbibliothek) und schlägt fehl, wenn sie
  nicht zur Toolchain in `native/rust-toolchain.toml` passt; seit Stufe 7-4 prüft es mit
  `--include-native` auch die gelinkten Crates und die Hinweise auf das Modul. Nach einer Änderung
  an Crates neu erzeugen mit `node scripts/generate-third-party-notices.mjs --include-native`. Nach jedem Wechsel der Rust-Version
  die Datei neu erzeugen und committen: `node scripts/rust-std-notices.mjs` (braucht die gepinnte
  Toolchain mit `rust-src`; `--check` vergleicht nur). `native-x64` prüft ebenfalls die gelinkten
  Crates (`node scripts/check-licenses.mjs --include-native`) und, dass
  `THIRD_PARTY_NOTICES.txt` mit `--include-native` aktuell ist und das Modul nennt. Beide Jobs
  prüfen die VERSIONINFO der gebauten Datei gegen `package.json`. Die Module im Paket baut
  `windows-release.yml` selbst (siehe oben).

## Browser-Erweiterung veröffentlichen

Die Browser-Anbindung ([ADR 0012](architecture/adr-0012-browser-bridge.md)) ist in Vorbereitung,
`BROWSER_BRIDGE_AVAILABLE` ist in der Release-Variante aus. Bis zum Einschalten ist
`Kryptris-<v>-browser-extension.zip` ein Release-Artefakt zum Vergleich, und Release-Pakete
enthalten kein Relay (Job `build`, Schritt 10). Die Erweiterung veröffentlicht der Projektinhaber
von Hand; der Workflow lädt nichts in einen Store.

Konten, Einträge, Texte, Datenschutzangaben und Bilder für beide Stores beschreibt
[browser-stores.md](browser-stores.md) Schritt für Schritt. Einmalig, vor und beim ersten Upload:

- Je ein Konto für den Chrome Web Store und für Edge-Add-ons (Microsoft Partner Center) unter
  einer eigenen Projekt-Mailbox, nicht unter einer privaten Adresse. Anmeldung nur mit
  Hardware-Zweitfaktor (Sicherheitsschlüssel, ein zweiter als Reserve); SMS und andere schwächere
  Wege zur Wiederherstellung entfernen, soweit der Anbieter das erlaubt.
- Der erste Upload in beide Stores ist das unveränderte ZIP aus Release 2.1.0, nicht das eines
  Probebaus; bei Chrome mit „Add new item“, noch ohne CRX-Signatur. Beide Einträge beginnen als
  Entwurf; wann sie zur Prüfung eingereicht werden, steht in
  [browser-stores.md](browser-stores.md#entscheidungen-und-offene-fragen) unter S1. Die Schritte
  unten gelten für jede Version danach.
- Chrome Web Store: „Verified CRX Uploads“ ist eingeschaltet, schon für den Entwurf
  (22.12.2026). Seitdem nimmt der Store nur noch Pakete an, die mit dem privaten Schlüssel
  des Projekts signiert sind. Den Schlüssel auf einem Rechner ohne Netzwerk erzeugen und dort
  offline verwahren, mit einer Sicherung an einem zweiten Ort; er kommt nie in das Repository, in
  GitHub-Secrets oder auf einen Runner.
- Sichtbarkeit in beiden Stores „nicht gelistet“ (Chrome „Unlisted“, Edge „Hidden“): Die
  Erweiterung ist nur über ihren direkten Link zu finden; ihn nennt das README, sobald die
  Anbindung eingeschaltet ist.
- Die beiden Store-IDs kommen in `BROWSER_EXTENSION_IDS` der Release-Variante
  (`scripts/write-features.mjs`), zusammen mit dem Schalter in einem eigenen Commit, der erst nach
  der Handabnahme in [acceptance.md](acceptance.md) auf `main` kommt. Dieser Commit und der
  Versionssprung werden auf einem eigenen Branch probegebaut und abgenommen
  ([acceptance.md](acceptance.md#handabnahme-in-chrome-und-edge)) und kommen danach unverändert
  (Fast-Forward) auf `main`; vor dem Tag ändern sich seit P2 nur `*.md`-Dateien. Der Chrome Web
  Store vergibt seine ID schon beim ersten Hochladen des Entwurfs. Bei Edge-Add-ons ist nicht
  bestätigt, ob Partner Center die ID schon vor der Prüfung zeigt; spätestens danach steht sie am
  Ende der Adresse des Eintrags ([browser-stores.md](browser-stores.md#edge-add-ons)). Ab dann trägt
  das Release-Paket das Relay; vorher die Prüfungen des Jobs `build` erweitern (unten).

Für jede Version, nachdem das Release auf GitHub veröffentlicht ist:

1. `Kryptris-<v>-browser-extension.zip` aus dem Release herunterladen und mit `SHA256SUMS.txt`
   prüfen. Die Version im Manifest ist genau die Version aus `package.json`.
2. Edge-Add-ons: dieses ZIP unverändert hochladen.
3. Chrome Web Store: auf dem Rechner mit dem privaten Schlüssel dasselbe ZIP in einen Ordner
   entpacken, ohne etwas zu ändern (nie aus der Abnahmekopie; vor dem Packen ergibt die Suche nach
   `"key"` im Manifest nichts), mit
   `chrome.exe --pack-extension=<Ordner> --pack-extension-key=<Schlüssel>.pem` zu `<Ordner>.crx`
   signieren und diese Datei hochladen
   ([browser-stores.md](browser-stores.md#chrome-web-store-element-anlegen-und-id)).
4. Nach der Freigabe durch die Stores die installierte Erweiterung in Chrome und Edge mit dem ZIP
   vergleichen (Version, Dateien) und einmal koppeln und füllen.

Das Relay `kryptris-browser-host.exe` wird wie das native Modul zunächst unsigniert ausgeliefert
(F4) und später über die SignPath Foundation signiert (Auftrag 1, unten). Es trägt ProductName und
CompanyName „Kryptris“, FileDescription „Kryptris (Browser-Relay)“ und als `FileVersion` und
`ProductVersion` genau die Version aus `package.json`; der Job `experimental` prüft das schon
heute. Sobald der Job `build` das Relay verpackt, prüft er es ebenso mit `Assert-VersionInfo` in
beiden Paketbäumen und Installern.

## Repository-Einstellungen (einmalig, von Hand)

In dieser Reihenfolge, die erste vor dem ersten Push von `SECURITY.md`:

1. Settings › Advanced Security (Code security): **„Private vulnerability reporting“ einschalten.**
   `SECURITY.md` verweist ausschließlich auf dieses Formular; ohne die Einstellung gibt es keinen
   vertraulichen Meldeweg.
2. Settings › General › Releases: „Enable release immutability“ einschalten. Veröffentlichte
   Releases, ihre Dateien und ihr Tag lassen sich danach nicht mehr ändern; Entwürfe schon.
3. Settings › Advanced Security: Dependency graph, Dependabot alerts, Dependabot malware alerts,
   Dependabot security updates, Secret scanning und Push protection einschalten. Die Update-PRs
   steuert `.github/dependabot.yml`.
4. Settings › Rules › Rulesets: für `main` „Restrict deletions“ und „Block force pushes“. Nicht
   „Require a pull request“, „Require status checks“ oder „Require linear history“: Es wird direkt
   auf `main` gepusht, die CI läuft danach. Für Tags `v*` „Restrict updates“ und „Restrict
   deletions“.
5. Organisation: Zwei-Faktor-Anmeldung für alle Mitglieder verpflichtend.
6. Settings › Actions › General: Workflow-Berechtigungen „Read repository contents and packages
   permissions“, „Allow GitHub Actions to create and approve pull requests“ aus.
7. Startseite des Repositorys: Beschreibung („Lokaler, vollständig offline nutzbarer
   Passwort-Manager für Windows“) und Themen (zum Beispiel `password-manager`, `offline`,
   `windows`, `electron`) setzen; Wiki ausschalten, solange es nicht gepflegt wird.

## Signatur über die SignPath Foundation (später)

Bis einschließlich 2.1.0 erscheint Kryptris unsigniert. Signiert werden soll über das kostenlose
Open-Source-Programm der [SignPath Foundation](https://signpath.org/). Bedingungen:
[signpath.org/terms](https://signpath.org/terms), Bewerbung:
[signpath.org/apply](https://signpath.org/apply) (Stand beider Seiten: 19. Dezember 2026).

| Bedingung                                      | Stand bei Kryptris                               |
| ---------------------------------------------- | ------------------------------------------------ |
| OSI-Lizenz, kein Dual-Licensing                | GPL-3.0-or-later, `pnpm licenses:prod`           |
| kein proprietärer Code                         | keiner seit 2.0.0; zu v1.x siehe unten           |
| keine Schadsoftware, keine Hacking-Tools       | die Seite Sicherheit prüft nur eigene Einträge   |
| aktiv gepflegt                                 | Commits, Releases                                |
| in der zu signierenden Form veröffentlicht     | 2.1.0 (NSIS, ZIP, Modul); das Relay noch nicht   |
| Funktion auf der Download-Seite beschrieben    | README, Release Notes                            |
| Deinstallation, Systemänderungen angekündigt   | NSIS-Uninstaller; Autostart nur auf Wunsch       |
| Datenschutz                                    | README „Datenschutz“ und die Policy              |
| nachvollziehbar aus dem Quellcode gebaut       | `windows-release.yml` auf GitHub-Runnern         |
| MFA für alle (GitHub und SignPath)             | 2FA-Pflicht der Organisation: Inhaber prüft      |
| Rollen Authors, Reviewers, Approvers           | alle drei: @TDSTOS                               |
| „Code signing policy“ auf Start-/Release-Seite | README-Abschnitt, Link in jeder Release Note     |
| Produktname und Produktversion überall gleich  | „Kryptris“, genau die Version aus `package.json` |
| nur eigene Binärdateien                        | siehe „Was signiert wird“                        |
| jede Signatur von Hand freigegeben             | zwei Freigaben in SignPath je Release            |
| Reputation                                     | junges Projekt, Ablehnung möglich                |

Zur Lizenz: Daten in `@zxcvbn-ts/language-*` stehen unter CC BY 4.0 (EFF-Wortliste), ODC-BY
(OpenSubtitles/OPUS) oder sind gemeinfrei (Passwortsammlung von Mark Burnett). Sie stehen in
`THIRD_PARTY_NOTICES.txt` und werden in der Bewerbung offengelegt, ebenso dass `Kryptris.exe` das
vorgebaute `electron.exe` mit eigenen Ressourcen und Fuses ist.

Die Releases v1.0.0 und v1.1.0 erschienen ohne Lizenz (`UNLICENSED`), vor dem Wechsel zur GPL. Sie
bleiben als Historie auf der Releases-Seite, bekommen den Hinweis, dass sie keine
Open-Source-Lizenz haben, nicht unter der GPL stehen und nicht signiert werden, und sind in der
Bewerbung genannt.

### Was signiert wird

Alle Dateien je Architektur (x64 und arm64), in zwei Aufträgen pro Release:

- Auftrag 1: `Kryptris.exe`, das native Modul `resources\native\kryptris_native.node`,
  `Uninstall Kryptris.exe` und, sobald es ausgeliefert wird, das Relay
  `kryptris-browser-host.exe`.
- Auftrag 2: die Installer `Kryptris-<v>-<arch>-Setup.exe`.

Nicht signiert werden:

- die DLLs von Electron und Chromium (`Kryptris_wer.dll`, `ffmpeg.dll`, `libEGL.dll` und andere):
  Sie stammen nicht aus diesem Projekt. electron-builder 26.18.1 signiert ohne `win.signExts` nur
  `.exe`-Dateien; eine Option `signDlls` gibt es nicht, `win.sign` erst in der noch nicht
  erschienenen Version 27.
- `elevate.exe` aus electron-builder: Es fällt mit `nsis.packElevateHelper: false` aus dem Paket
  (siehe unten).
- die ZIP-Dateien: Sie entstehen aus den signierten Bäumen; darin sind `Kryptris.exe` und das
  native Modul signiert, die DLLs von Electron und Chromium nicht.
- die geplante Browser-Erweiterung: Sie soll über Chrome Web Store und Edge-Add-ons erscheinen,
  die sie signieren; sie kommt in keinen SignPath-Auftrag.
- der Testbuild „Kryptris Experimentell“ (Job `experimental`): nie. Die Einschränkung auf den
  Produktnamen „Kryptris“ würde ihn ohnehin ablehnen.

Alle signierten Dateien tragen ProductName „Kryptris“ und als `FileVersion` und `ProductVersion`
genau die Version aus `package.json`: `Kryptris.exe` über `scripts/set-product-version.cjs`,
Modul und Relay über ihr `build.rs`, Installer und Uninstaller über electron-builder. Der Workflow
prüft Programm, Installer und Module; den Uninstaller prüft er erst mit dem Hook unten. Ob SignPath
den Text oder den numerischen Wert (überall `2.0.0.0`) vergleicht, wird bei der Einrichtung
geklärt.

### Ablauf im Workflow nach der Zusage

SignPath kann einen NSIS-Installer nicht von innen signieren. Deshalb wird in zwei Stufen gebaut:

1. `electron-builder --win --dir` für x64 und arm64. Fuses, ASAR, Hinweise, Variante, VERSIONINFO
   und das **unsignierte** Modul gegen `native/dist` prüfen; die Signatur ändert die Hashes.
2. Je Architektur ein Wegwerf-NSIS-Lauf mit `--prepackaged`, in dem ein eigener Hook
   (`win.signtoolOptions.sign`, Modus `capture`) den Uninstaller `…Setup.__uninstaller.exe`
   herauskopiert. Nur in den Hook-Läufen ist `signExecutable` an, mit `signingHashAlgorithms`
   `sha256`.
3. Auftrag 1 (Programm, Modul, Uninstaller, später Relay) als GitHub-Artefakt hochladen und mit
   `signpath/github-action-submit-signing-request` (auf einen Commit gepinnt) einreichen. Nach der
   Freigabe in SignPath die Signaturen prüfen und die Dateien zurückkopieren.
4. Finaler Lauf `electron-builder --win nsis zip --prepackaged` aus den signierten Bäumen; der Hook
   setzt im Modus `inject` den signierten Uninstaller ein.
5. Auftrag 2 mit beiden `Setup.exe`, Freigabe, prüfen, zurückkopieren.
6. Danach wie heute: Metadaten und NSIS-Nutzlast (das Modul jetzt gegen das signierte),
   Installation, Umzug, E2E, Deinstallation, Artefakt-Scan, `SHA256SUMS.txt` über die signierten
   Dateien, Entwurf. Dazu `Get-AuthenticodeSignature` für jede signierte Datei, auch im Installer
   und im ZIP.

`nsis.packElevateHelper: false` gilt in beiden NSIS-Läufen, sonst legt electron-builder
`elevate.exe` in den vorgebauten Baum und damit ins ZIP. Vorher unsigniert prüfen, ob die
Installation „nur für mich“ und „für alle Benutzer“ ohne `elevate.exe` funktioniert und ob der
Uninstaller in beiden Läufen bytegleich entsteht. `"signExecutable": false` bleibt die
Grundeinstellung. Jedes Release braucht damit zwei Freigaben in SignPath; das Zeitlimit des Jobs
muss die Wartezeit abdecken. Der API-Schlüssel liegt nur als Secret in einer Environment
`signpath`, die nur `main` und Tags `v*` zulässt.

### Reihenfolge

1. Am Tag der Bewerbung, unmittelbar davor pushen (sonst stimmt „beantragt“ nicht):
   README-Abschnitt „Code signing policy“ in Variante A („beantragt“). Er nennt die SignPath
   Foundation, wie es das Formular für die Download-Seite verlangt, aber noch nicht den Satz „Free
   code signing provided by SignPath.io, certificate by SignPath Foundation“; der gilt erst nach
   der Zusage. Die Release Notes verlinken den Abschnitt.
2. Inhaber: 2FA-Pflicht der Organisation bestätigen (Organisation › Settings › Authentication
   security), Bewerbung über das Formular. Rollen: @TDSTOS als Author, Reviewer und Approver.
3. Nach der Zusage: SignPath-Konto mit MFA, Projekt mit zwei Artefakt-Konfigurationen
   (Einschränkungen auf Produktname und Produktversion), Signaturrichtlinie mit Freigabe von Hand,
   GitHub als vertrauenswürdiges Build-System mit Origin verification.
4. Workflow wie oben umbauen, Probelauf per „Run workflow“ von `main` ohne Veröffentlichung.
5. Mit dem ersten signierten Release: README auf Variante B umstellen (mit dem Pflichtsatz und dem
   Herausgeber „SignPath Foundation“), dazu SmartScreen-Abschnitt, `SECURITY.md` und die Vorlage
   der Release Notes.

### Risiken und offene Fragen

- **Herausgeber:** Das Zertifikat lautet auf die SignPath Foundation. Windows zeigt sie als
  Herausgeber, nicht „Kryptris“; README und `SECURITY.md` müssen das erklären.
- **SmartScreen:** Auch signierte Dateien können anfangs warnen, bis Datei oder Zertifikat
  Reputation haben.
- **Intelligente App-Steuerung:** ungeprüft, ob die signierte Version mit unsignierten
  Electron-DLLs startet; vor der README-Änderung unter Windows 11 testen.
- **Origin verification und `cache: pnpm`:** SignPath nennt „Prevent caching from previous
  (possibly unverified) builds“ als typische Prüfung. Im signierenden Job ohne Cache bauen oder
  nachfragen.
- **Tag-Läufe:** Ob „Allowed branch names“ (`main`) Läufe aus einem Tag `v*` zulässt, ist offen.
  Sonst wird nur per „Run workflow“ von `main` signiert.
- **`.node` als `<pe-file>`:** Die Endung fehlt in der Liste von SignPath, andere Projekte signieren
  `.node` trotzdem; mit einer Beispieldatei bestätigen.
- **Reputation und Widerruf:** Es gibt keinen Anspruch auf Aufnahme. Bei Verstößen kann die
  Foundation pausieren und das Zertifikat widerrufen; deshalb nur eigene Dateien, nur aus dem
  Workflow, jede Signatur von Hand freigegeben.
