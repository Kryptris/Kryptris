# PE-Fixtures für `scripts/build-native.mjs`

Vier echte, mit `rust-lld` (Rust 1.100.1) gelinkte Windows-DLLs von je 3,5 KB. Sie enthalten
keinen ausführbaren Nutzcode und werden nie geladen; `tests/unit/build-native.test.ts` prüft an
ihnen den PE-Leser und die Importregeln.

| Datei                 | Maschine       | Importe                            | Verzögert geladen                   | Erwartung |
| --------------------- | -------------- | ---------------------------------- | ----------------------------------- | --------- |
| `x64-static.dll`      | x64 (0x8664)   | `KERNEL32.dll`                     | `USER32.dll`                        | besteht   |
| `arm64-static.dll`    | arm64 (0xAA64) | `KERNEL32.dll`                     | `USER32.dll`                        | besteht   |
| `x64-vcruntime.dll`   | x64 (0x8664)   | `KERNEL32.dll`, `VCRUNTIME140.dll` | `USER32.dll`                        | scheitert |
| `arm64-crt-delay.dll` | arm64 (0xAA64) | `KERNEL32.dll`                     | `api-ms-win-crt-runtime-l1-1-0.dll` | scheitert |

Erzeugt unter Linux ohne MSVC: Jede Quelle ist eine `#![no_std]`-Bibliothek mit einer exportierten
Funktion `fixture`, die je eine Funktion aus den genannten DLLs aufruft, und einem eigenen, nie
aufgerufenen `__delayLoadHelper2` (sonst bräuchte `/delayload` die `delayimp.lib` von MSVC). Die
Importbibliotheken entstehen aus `.def`-Dateien mit je einer Funktion
(`LIBRARY KERNEL32.dll` / `EXPORTS` / `GetTickCount`, ebenso `USER32.dll` `MessageBeep`,
`VCRUNTIME140.dll` `__std_terminate`, `api-ms-win-crt-runtime-l1-1-0.dll` `_initterm_e`):

```sh
LLD="$(rustc --print sysroot)/lib/rustlib/x86_64-unknown-linux-gnu/bin/rust-lld"
rustc --target x86_64-pc-windows-msvc --crate-type=lib --emit=obj -C panic=abort -C opt-level=1 \
  -o static-x64.o static.rs
"$LLD" -flavor link /machine:x64 /def:kernel32.def /out:kernel32-x64.lib
"$LLD" -flavor link /machine:x64 /def:user32.def /out:user32-x64.lib
"$LLD" -flavor link /dll /noentry /nodefaultlib /machine:x64 /brepro /out:x64-static.dll \
  static-x64.o kernel32-x64.lib user32-x64.lib /delayload:USER32.dll /export:fixture
```

Für arm64 `--target aarch64-pc-windows-msvc` und `/machine:arm64`; die beiden anderen Dateien
entsprechend mit `vcruntime140.def` bzw. `crt.def` (dort `/delayload:api-ms-win-crt-runtime-l1-1-0.dll`).

## Relay-Programme (`--browser-host`)

Vier echte, ebenso mit `rust-lld` gelinkte Programme von je 2,5 KB für die Prüfung des Relays
`kryptris-browser-host.exe` (ADR 0012). Auch sie werden nie gestartet.

| Datei               | Maschine       | Subsystem | Importe                        | Erwartung |
| ------------------- | -------------- | --------- | ------------------------------ | --------- |
| `x64-console.exe`   | x64 (0x8664)   | Konsole   | `KERNEL32.dll`, `ntdll.dll`    | besteht   |
| `arm64-console.exe` | arm64 (0xAA64) | Konsole   | `KERNEL32.dll`, `ntdll.dll`    | besteht   |
| `x64-gui.exe`       | x64 (0x8664)   | Windows   | `KERNEL32.dll`, `ntdll.dll`    | scheitert |
| `x64-ws2.exe`       | x64 (0x8664)   | Konsole   | wie oben und dazu `WS2_32.dll` | scheitert |

Die Quelle ist eine `#![no_std]`-Bibliothek mit der Funktion `fixture` als Einsprungpunkt, die
`GetTickCount`, `RtlGetVersion` und (nur für `x64-ws2.exe`) `WSAGetLastError` aufruft;
Importbibliotheken wie oben aus `.def`-Dateien:

```sh
rustc --target x86_64-pc-windows-msvc --crate-type=lib --emit=obj -C panic=abort -C opt-level=1 \
  --cfg feature_ntdll -o console-x64.o exe.rs
"$LLD" -flavor link /nodefaultlib /machine:x64 /brepro /entry:fixture /subsystem:console \
  /out:x64-console.exe console-x64.o kernel32-x64.lib ntdll-x64.lib
```

`x64-gui.exe` entsteht aus demselben Objekt mit `/subsystem:windows`, `x64-ws2.exe` aus einem mit
zusätzlich `--cfg feature_ws2` und `ws2_32-x64.lib`; arm64 mit `/machine:arm64`.
