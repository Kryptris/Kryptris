//! Native Windows components of Kryptris, loaded by the main process only (ADR-0010).
//!
//! Stage 7-4 adds the Windows Hello calls of the quick unlock (ADR 0011), stage 7-5 the pipe
//! server of the browser bridge (ADR 0012). They exist on Windows targets only; `isSupported()`
//! exists everywhere.

#![deny(unsafe_code)]
#![warn(clippy::undocumented_unsafe_blocks)]

use napi_derive::napi;

#[cfg(windows)]
mod hello;
#[cfg(windows)]
mod pipe;
// The only module that may call `unsafe` functions: the Win32 calls of the `windows` crate
// (ADR-0010), with its submodule win32/pipe.rs. Every unsafe block there carries a SAFETY comment.
#[cfg(windows)]
#[allow(unsafe_code)]
mod win32;

/// Whether this module runs on a platform it was built for. Exported to JavaScript as
/// `isSupported()`.
#[napi]
pub fn is_supported() -> bool {
    cfg!(windows)
}
