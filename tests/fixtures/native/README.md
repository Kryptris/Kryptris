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
