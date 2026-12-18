//! Native Windows components of Kryptris, loaded by the main process only (ADR-0010).
//!
//! Stage 7-3 builds, checks and smoke-loads this module in CI; nothing ships it yet.

#![deny(unsafe_code)]

use napi_derive::napi;

/// Whether this module runs on a platform it was built for. Exported to JavaScript as
/// `isSupported()`.
#[napi]
pub fn is_supported() -> bool {
    cfg!(windows)
}
