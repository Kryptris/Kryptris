# Artefakt- und Canary-Scan

`npm run security:scan-artifacts` prüft die erzeugten `dist`- und `release`-Bäume
vor einer Veröffentlichung auf die festgelegten Canary-Geheimnisse. Geprüft werden
Dateipfade sowie Inhalte in UTF-8, UTF-16LE und UTF-16BE.

Der Scan behandelt Container inhaltlich:

- ZIP, JAR und NUPKG werden ohne Schreiben auf die Platte rekursiv gestreamt.
- ASAR-Header werden begrenzt geparst; gepackte Dateien und darin liegende Archive
  werden rekursiv geprüft.
- Ein NSIS-Installer ist selbst kein verlässlich direkt lesbares ZIP. Deshalb wird
  die rohe Setup-EXE geprüft und zusätzlich werden die beiden exakt im selben
  electron-builder-Lauf erzeugten Bäume `win-unpacked` und
  `win-arm64-unpacked` rekursiv geprüft. Fehlen diese reproduzierbaren
  Staging-Bäume, schlägt der Scan des NSIS-Installers geschlossen fehl.
- Der Windows-Release-Workflow installiert zusätzlich genau den erzeugten NSIS-Installer still in
  ein isoliertes Benutzerziel und scannt den tatsächlich extrahierten Installationsbaum. Erst danach
  wird ausschließlich eine markierte Kopie für den Playwright-Inspector angepasst; die
  Release-EXE bleibt unverändert.

Symbolische Verknüpfungen, verschlüsselte oder unsichere Archiveinträge sowie
Traversal-Pfade werden abgelehnt. Seit Stufe 7-4 lehnt der Scan außerdem jede
Windows-Hello-Gerätedatei (`windows-hello-<id>.json` und ihre Vorgängerin `.previous`,
[ADR 0011](architecture/adr-0011-quick-unlock.md)) in jedem Artefakt ab und duldet ein
Node-API-Modul (`.node`) nur als `resources/native/kryptris_native.node`, nie in `app.asar` oder
anderswo. Grenzen für Datei- und Headergröße,
Eintragszahl, Kompressionsrate, gesamte entpackte Datenmenge und
Verschachtelungstiefe verhindern, dass der Release-Check selbst zur
Zip-Bomb-Senke wird.

Die fokussierten Tests liegen in `tests/unit/artifact-scanner.test.ts`. Sie decken
komprimierte Canary-Inhalte, verschachtelte ASARs, Pfad-Canaries, das
NSIS-Staging, Symlinks, hohe Kompressionsraten und harte Größenlimits ab.

`npm run security:check-fuses` prüft parallel die Electron-Fuses beider Architekturen: alle neun
Fuses der Fuse-Leitung einzeln, und eine Leitung mit mehr oder weniger Fuses schlägt fehl.
Der Release-Workflow verifiziert dieselben Fuses nochmals an der unveränderten installierten EXE,
lässt sie einen angelegten Ordner `%APPDATA%\Vaulta` mit Sentinel nach `%APPDATA%\Kryptris`
umziehen (ADR-0009), deinstalliert Kryptris anschließend still und prüft über das Sentinel im
echten `%APPDATA%\Kryptris`, dass lokale Nutzerdaten gemäß Produktentscheidung erhalten bleiben.

`scripts/build-native.mjs` prüft das native Modul aus `native/`
([ADR 0010](architecture/adr-0010-native-rust-components.md)), bevor es nach `native/dist/<arch>/`
und von dort per `extraResources` nach `resources/native/` des Pakets gelangt. Ein kleiner PE-Leser ohne Abhängigkeiten prüft den Maschinentyp (0x8664 für x64, 0xAA64
für arm64), dass es eine 64-Bit-DLL ist, und die Namen aller importierten und verzögert geladenen
DLLs. Abgelehnt werden die dynamische C-Laufzeit (`VCRUNTIME*`, `MSVCP*`, `MSVCR*`, `ucrtbase`,
`api-ms-win-crt-*`) und `node.exe`/`node.dll`. Fehlerhafte Tabellen, Verweise außerhalb der Datei
oder eines Abschnitts und unvollständige Namen lassen die Prüfung geschlossen scheitern. Die Tests
in `tests/unit/build-native.test.ts` laufen auf vier echten, mit `rust-lld` gelinkten DLLs für x64
und arm64 (`tests/fixtures/native/`) und auf künstlich erzeugten Headern.
