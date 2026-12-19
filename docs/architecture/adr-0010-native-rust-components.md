# ADR 0010: Native Rust-Komponenten (kein Umschreiben)

- Status: angenommen
- Datum: 18. Dezember 2026
- Bezug: Stufe 7-3 (Fundament, noch ohne Wirkung); genutzt ab Stufe 7-4 (Windows Hello) und 7-5
  (Autofill in Chrome und Edge)

## Problem

Windows Hello und die Browser-Anbindung brauchen Windows-Schnittstellen, die weder Node noch
Electron anbieten: WinRT `KeyCredentialManager` für Hello, eine Named Pipe mit eigener
Zugriffsliste und `PIPE_REJECT_REMOTE_CLIENTS` für den Browser-Weg, dazu ein kleines
Relay-Programm, das Chrome und Edge starten. Dafür braucht Kryptris nativen Code. Damit stellt sich
auch die Frage, ob Kryptris gleich ganz in Rust neu geschrieben werden sollte.

## Entscheidung

Kein Umschreiben. Kryptris bleibt eine Electron-App in TypeScript. Nativ kommen genau zwei kleine
Rust-Teile hinzu:

- das Node-API-Modul `kryptris-native` (napi-rs) für Windows Hello und den abgesicherten
  Pipe-Server;
- das Relay-Programm `kryptris-browser-host.exe`, das nur die Rust-Standardbibliothek nutzt.

Gründe gegen ein Umschreiben:

- Die gemessenen Engpässe sind in Stufe 0–6 in TypeScript behoben. Entsperren mit Master-Passwort
  dauert im Median 889 ms, davon 735 ms Argon2id, das absichtlich auf etwa eine Sekunde kalibriert
  ist ([Leistungsnachweis](../performance-benchmark.md)). AES-GCM und HKDF laufen schon nativ über
  `node:crypto`.
- Natives Argon2 ist nur 1,2- bis 2,5-mal schneller (Linux-Messung vom 17. Dezember 2026). Wegen
  der Zeitkalibrierung hätten davon nur bestehende Profile etwas.
- Ein Umschreiben kostet 4–7 Personenmonate mit Tauri oder 9–15 mit nativer Oberfläche; etwa zehn
  Dateiformate müssten bytegenau nachgebaut und rund 920 Main-Prozess-Tests ersetzt werden.
- Tauri bricht das Offline-Versprechen: WebView2 sendet Pflicht-Diagnosedaten an Microsoft.
- Tauri bricht vorhandene Sicherheitsschlüssel: Seine Origin kann die RP-ID `localhost` nicht
  nutzen ([ADR 0005](adr-0005-local-webauthn-origin.md)).

Der eigentliche Geschwindigkeitshebel ist die Schnellentsperrung ohne Argon2
([ADR 0011](adr-0011-quick-unlock.md)).

Neu geprüft wird ein Umschreiben erst, wenn einer dieser Auslöser eintritt:

- „kein Geheimnis im JS-Heap nach dem Sperren“ wird zur harten Anforderung;
- ein Speicherformat v2 für 5.000 und mehr Einträge wird beschlossen;
- der Update-Takt von Electron ist nicht mehr zu halten;
- drei oder mehr native Funktionen sind beschlossen.

## Regeln für nativen Code

- **Nur im Main-Prozess, nur unter Windows, erst bei Bedarf geladen.** Renderer und Preload laden
  nie nativen Code. Main lädt das Modul erst, wenn die zugehörige Funktion eingeschaltet ist und
  `process.platform === 'win32'` gilt.
- **Ein Ladefehler schaltet nur die Funktion ab.** Kryptris startet und entsperrt weiter mit
  Master-Passwort und Sicherheitsschlüssel.
- **Keine Fuse-Änderung.** Die Electron-Fuses bleiben, wie sie sind
  ([ADR 0004](adr-0004-electron-boundary.md)).
- **`unsafe` nur in einem Modul.** Das Modul verbietet `unsafe` (`#![deny(unsafe_code)]`). Die
  einzige Ausnahme ist das Modul `win32` (`src/win32.rs`, seit Stufe 7-5 mit dem Untermodul
  `src/win32/pipe.rs` für den Pipe-Server der Browser-Anbindung,
  [ADR 0012](adr-0012-browser-bridge.md)) mit den Win32-Aufrufen des `windows`-Crates; `lib.rs`
  erlaubt `unsafe` dort ausdrücklich und begründet das. Jeder `unsafe`-Block trägt einen
  `SAFETY`-Kommentar (Clippy `undocumented_unsafe_blocks`), und jede Funktion dort kapselt genau
  einen Aufruf mit einfachen Rust-Typen. Ausnahme davon sind die überlappten Lese- und
  Schreibaufrufe der Pipe: Ihre Typen besitzen Puffer und `OVERLAPPED`, bis Windows fertig ist, und
  brechen beim Freigeben ab und warten. Alles andere, auch die WinRT-Aufrufe für Windows Hello und
  die Logik des Pipe-Servers, kommt ohne `unsafe` aus. (Nachtrag Stufe 7-4: vorher hieß die Regel
  „nur an den Aufrufstellen“; ein einzelnes Modul ist leichter zu prüfen.)
- **Keine Panik über die Node-API-Grenze.** Exporte geben Fehler als Ablehnung mit einem
  Fehlercode zurück und rufen weder `unwrap` noch `expect` auf Werte von Windows auf.
- **Kryptografie bleibt in TypeScript.** Das Modul liefert nur Fehlercodes und Rohdaten der
  Windows-Schnittstellen.
- **Statische C-Laufzeit.** `native/.cargo/config.toml` setzt `+crt-static`, dazu `/Brepro` für
  einen festen Link-Zeitstempel. `scripts/build-native.mjs` liest die Importtabelle der erzeugten
  Datei und lehnt `VCRUNTIME*`, `MSVCP*`, `MSVCR*`, `ucrtbase` und `api-ms-win-crt-*` ab, auch als
  verzögerten Import. So braucht Kryptris kein Visual-C++-Redistributable.
- **Keine fremden Binärdateien.** Keine vorgebauten `.node`-Dateien Dritter (etwa
  `@node-rs/argon2`) und kein `cargo-xwin`; gebaut wird nur aus eigenem Quellcode auf
  GitHub-gehosteten Windows-Runnern mit dem MSVC-Linker. `cargo-deny` lehnt Crates ab, die zur
  Bauzeit laufen (Build-Skripte, Proc-Makros), und deren Abhängigkeiten, wenn sie ausführbare
  Dateien, statische oder Import-Bibliotheken (`.lib`, `.a`) oder Skripte mitbringen. Ausnahmen
  stehen einzeln mit Version und SHA-256 in `native/deny.toml`; zurzeit ist das nur ein
  CI-Testskript von `winresource`, das beim Bauen nicht läuft.
- **Gleiche Datei für Node und Electron.** napi-rs löst die Node-API-Symbole zur Laufzeit im
  laufenden Prozess auf; das Modul importiert weder `node.exe` noch `node.dll`. Die CI lädt es in
  Node 24; Electron lädt dieselbe Datei.

## Werkzeugkette und Lieferkette

- `native/` ist ein Cargo-Workspace mit committetem `Cargo.lock`; jeder Aufruf nutzt `--locked`.
- `native/rust-toolchain.toml` pinnt Rust exakt (zurzeit 1.100.1, Profil `minimal` mit `clippy`,
  `rustfmt` und `rust-src`, Ziele `x86_64-pc-windows-msvc` und `aarch64-pc-windows-msvc`).
- Direkte Abhängigkeiten sind exakt gepinnt (`=x.y.z`).
- **Aktualisierungsregel:** Eine Crate-Version und eine Rust-Version werden erst übernommen, wenn
  sie mindestens 14 Tage veröffentlicht sind; das gilt auch für transitive Crates im `Cargo.lock`
  (notfalls mit `cargo update --precise` auf eine ältere Version). Mit jedem Wechsel der
  Rust-Version wird die Lizenzergänzung für die Standardbibliothek neu erzeugt und geprüft.
- `cargo-deny` 0.22.3 prüft in der CI Sicherheitsmeldungen (RustSec), zurückgezogene Versionen,
  Lizenzen, ausführbare Dateien und Bibliotheken in Crates der Bauzeit und Quellen (nur
  crates.io).
- Die CI baut und lädt das Modul auf `windows-2025` (x64) und `windows-11-arm` (arm64), jeweils
  nativ auf der eigenen Architektur. `scripts/native-smoke.mjs` prüft dabei die Liste der Exporte
  und ruft jede Windows-Hello-Funktion auf, die ohne Nutzer auskommt (Verfügbarkeit,
  Remotedesktop, Öffnen eines fehlenden Schlüssels, ungültige Argumente). Jeder Aufruf hat
  10 Sekunden; das Skript beendet seinen Prüfprozess nach 60 Sekunden, damit ein hängender
  WinRT-Aufruf die CI nicht aufhält.

## Lizenzen und Hinweise

- **Gleiche Allowlist wie für npm.** `scripts/check-licenses.mjs` prüft die Crates mit derselben
  Allowlist (0BSD, Apache-2.0, BSD-3-Clause, ISC, MIT) und denselben Regeln
  (`scripts/license-expression.mjs`): Ein SPDX-`OR` oder das alte `/` gilt, wenn eine Alternative
  erlaubt ist. `AND`, `WITH`, Klammern und `+` schlagen fehl, außer bei einer einzeln geprüften
  Ausnahme mit exakt festgelegtem Ausdruck. Zurzeit gibt es genau eine: `compiler_builtins`
  (`MIT AND Apache-2.0 WITH LLVM-exception AND (MIT OR Apache-2.0)`, enthält Code aus LLVM
  compiler-rt; alle Teile sind GPL-3.0-kompatibel).
- **Gelinkte Crates.** Gezählt werden nur Crates, die normal in das Modul gelinkt werden
  (`cargo metadata` für beide Ziele). Build-Skripte, Proc-Makros und ihre Abhängigkeiten sowie
  Entwicklungsabhängigkeiten landen nicht in der Datei und stehen nicht in den Hinweisen.
- **Rust-Standardbibliothek.** Das Modul enthält Teile von `std`, `core`, `alloc` und weiteren
  Crates der Standardbibliothek, die `cargo metadata` nicht nennt.
  `native/rust-std-licenses.json` hält sie mit Lizenzausdruck und Lizenztexten fest. Das Skript
  `scripts/rust-std-notices.mjs` erzeugt die Datei aus `rust-src` der gepinnten Toolchain: aus
  dem Abschluss von `std` in `library/Cargo.lock`, beschränkt auf Crates, die `rust-std` für beide
  Windows-Ziele als Bibliothek mitbringt. `pnpm licenses:prod` prüft die Datei bei jedem Lauf gegen
  `native/rust-toolchain.toml`, die CI erzeugt sie zusätzlich neu und vergleicht.
- **Hinweise mit der Auslieferung.** Mit `--include-native` nimmt
  `scripts/generate-third-party-notices.mjs` die Crates und die Standardbibliothek in die Hinweise
  auf. Seit Stufe 7-4 liegt das Modul im Paket; `THIRD_PARTY_NOTICES.txt` wird seitdem mit
  `--include-native` erzeugt und von `pnpm licenses:prod` so geprüft. Liegt `resources/native/`
  im Paket, verlangt `scripts/check-shipped-notices.mjs` den Schalter `--include-native`.
- **Versionsangaben.** Das Modul trägt eine VERSIONINFO mit Produktname, Version und Copyright von
  Kryptris; `tests/unit/native-workspace.test.ts` und die CI halten die Werte gleich mit
  `package.json`.

## Folgen

- Stufe 7-3 liefert nichts aus: `native/dist/` und `native/target/` stehen nicht im Git und nicht
  im Dateisatz von electron-builder, `src/` importiert nichts aus `native/`. App, Installer und
  `THIRD_PARTY_NOTICES.txt` bleiben unverändert.
- Ab Stufe 7-4 nennt nur `src/main/native/windows-hello.ts` das Modul: Es lädt es zur Laufzeit per
  `process.dlopen` aus `resources/native/`, nur unter Windows und nur bei eingeschaltetem
  `WINDOWS_HELLO_AVAILABLE`. Einen Import aus `native/` gibt es weiterhin nicht;
  `tests/unit/native-workspace.test.ts` hält das fest. (Nachtrag Stufe 7-5: Seitdem nennt nur
  `src/main/native/native-module.ts` das Modul und lädt es höchstens einmal je Prozess; die Lader
  von Windows Hello und der Pipe der Browser-Anbindung ([ADR 0012](adr-0012-browser-bridge.md))
  nutzen beide diese Datei, jeweils nur bei eingeschaltetem Schalter und nur unter Windows.)
- Stufe 7-4 verpackt das Modul: `extraResources` legt es je Architektur nach `resources/native/`,
  Lizenzprüfung und Hinweise laufen mit `--include-native`, und die Release-Prüfungen decken es ab
  (SHA-256 gegen `SHA256SUMS`, PE-Prüfung und Versionsangaben vor dem Verpacken, dieselbe Datei in
  beiden Paketbäumen und im Installationsordner, `check-asar` verlangt genau diese Datei, der
  Artefakt-Scan duldet ein Node-API-Modul nur dort). `windows-release.yml` lädt es im verpackten
  Kryptris unter den ausgelieferten Fuses auf x64 und arm64 (`tests/e2e/packaged-native.spec.ts`).
- **Auch das Release trägt das Modul, solange `WINDOWS_HELLO_AVAILABLE` aus ist** (Entscheidung
  Stufe 7-4). Die Paketprüfung braucht die Inspector-Kopie der installierten App, die nur der
  Release-Job erzeugt; Installer-Nutzlast, Scan, Hinweise und Prüfsummen sind damit vor dem
  Einschalten erprobt, und das Einschalten ändert nur den Schalter. Bei ausgeschaltetem Schalter
  kehrt der Lader zurück, bevor er den Pfad anfasst (`tests/unit/windows-hello-loader.test.ts`); im
  Programmordner liegt dann eine ungenutzte DLL ([Release-Ablauf](../release.md)). Nach der
  Handabnahme ist der Schalter seit dem 19. Dezember 2026 auch im Release an; der Release-Main lädt
  das Modul seitdem unter Windows (`tests/unit/windows-hello-release-main.test.ts`).
- Die Kryptris-eigenen Binärdateien werden mit der späteren Signatur über die SignPath Foundation
  mitsigniert ([Release-Ablauf](../release.md)).
