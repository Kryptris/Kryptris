//! `kryptris-browser-host.exe`: started by Chrome and Edge through Native Messaging (ADR 0012).
//! Console subsystem, so that it stays invisible whether the browser starts it directly or
//! through `cmd.exe`. All logic lives in the library (src/lib.rs).

#![forbid(unsafe_code)]

use std::process::ExitCode;

fn main() -> ExitCode {
    ExitCode::from(kryptris_browser_host::run() as u8)
}
