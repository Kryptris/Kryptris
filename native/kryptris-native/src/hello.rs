//! Windows Hello exports for the quick unlock (ADR 0011, part 2).
//!
//! Each call runs as a napi `AsyncTask` on a libuv worker thread, in the multithreaded apartment,
//! and returns raw data (public key as SPKI, signature) or rejects with an error whose message is
//! one code: `not-supported`, `not-found`, `user-canceled`, `user-prefers-password`,
//! `already-exists`, `security-device-locked`, `unknown-error`, `timeout`, `invalid-argument` or
//! `windows-error:0x<HRESULT>`. No cryptography happens here; main verifies and derives.
//!
//! `helloCancelAll` cancels every call made before it, so that quitting or locking Kryptris never
//! waits for an open prompt: Electron ends the process only once every napi async task has
//! returned. Each call takes the cancel generation when JavaScript makes it, so a call still
//! queued for a libuv worker is cancelled as well and never shows its prompt.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

use napi::bindgen_prelude::{AsyncTask, Buffer, BufferSlice};
use napi::{Env, Error, Status, Task};
use napi_derive::napi;
use windows::Security::Credentials::{
    KeyCredential, KeyCredentialAttestationStatus, KeyCredentialCreationOption,
    KeyCredentialManager, KeyCredentialRetrievalResult, KeyCredentialStatus,
};
use windows::Security::Cryptography::Core::CryptographicPublicKeyBlobType;
use windows::Security::Cryptography::CryptographicBuffer;
use windows::Storage::Streams::IBuffer;
use windows::core::{Array, HRESULT, HSTRING, RuntimeType};
use windows_future::{IAsyncAction, IAsyncOperation};

use crate::win32::{self, Apartment, PromptFocus};

/// Calls that show a Windows Hello prompt wait for the user at most this long.
const PROMPT_LIMIT: Duration = Duration::from_secs(120);
/// Every other call (availability, open, delete) must answer within this.
const QUICK_LIMIT: Duration = Duration::from_secs(10);
/// `GetAttestationAsync` shows no prompt but may ask the TPM for its attestation key first.
const ATTESTATION_LIMIT: Duration = Duration::from_secs(30);
/// How often a waiting call checks for `helloCancelAll`.
const CANCEL_CHECK: Duration = Duration::from_millis(100);
const MAX_NAME_LENGTH: usize = 128;
const MAX_CHALLENGE_LENGTH: usize = 1024;

/// Why a call failed; JavaScript sees only `code()`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Failure {
    NotSupported,
    NotFound,
    UserCanceled,
    UserPrefersPassword,
    AlreadyExists,
    SecurityDeviceLocked,
    UnknownError,
    Timeout,
    InvalidArgument,
    Windows(HRESULT),
}

impl Failure {
    fn code(self) -> String {
        match self {
            Self::NotSupported => "not-supported".into(),
            Self::NotFound => "not-found".into(),
            Self::UserCanceled => "user-canceled".into(),
            Self::UserPrefersPassword => "user-prefers-password".into(),
            Self::AlreadyExists => "already-exists".into(),
            Self::SecurityDeviceLocked => "security-device-locked".into(),
            Self::UnknownError => "unknown-error".into(),
            Self::Timeout => "timeout".into(),
            Self::InvalidArgument => "invalid-argument".into(),
            Self::Windows(code) => format!("windows-error:0x{:08x}", code.0 as u32),
        }
    }

    /// HRESULTs with a clear meaning get their own code; every other one is passed on as is.
    /// `not-found` never comes from an HRESULT: main removes the enrolment for it, so it is only
    /// `KeyCredentialStatus::NotFound` of `OpenAsync` (and a missing key for `DeleteAsync`).
    fn from_hresult(code: HRESULT) -> Self {
        match code.0 as u32 {
            // NTE_NOT_SUPPORTED, E_NOTIMPL, REGDB_E_CLASSNOTREG, ERROR_NOT_SUPPORTED
            0x8009_0029 | 0x8000_4001 | 0x8004_0154 | 0x8007_0032 => Self::NotSupported,
            // ERROR_CANCELLED
            0x8007_04C7 => Self::UserCanceled,
            _ => Self::Windows(code),
        }
    }

    fn from_status(status: KeyCredentialStatus) -> Self {
        match status {
            KeyCredentialStatus::NotFound => Self::NotFound,
            KeyCredentialStatus::UserCanceled => Self::UserCanceled,
            KeyCredentialStatus::UserPrefersPassword => Self::UserPrefersPassword,
            KeyCredentialStatus::CredentialAlreadyExists => Self::AlreadyExists,
            KeyCredentialStatus::SecurityDeviceLocked => Self::SecurityDeviceLocked,
            _ => Self::UnknownError,
        }
    }
}

impl From<windows::core::Error> for Failure {
    fn from(error: windows::core::Error) -> Self {
        Self::from_hresult(error.code())
    }
}

impl From<Failure> for Error {
    fn from(failure: Failure) -> Self {
        Error::new(Status::GenericFailure, failure.code())
    }
}

type Outcome<T> = Result<T, Failure>;

/// Runs `call` in the multithreaded apartment and turns a failure into the JavaScript error. A
/// call cancelled while it was still queued fails without asking Windows anything.
fn in_apartment<T>(call: impl FnOnce() -> Outcome<T>, generation: Generation) -> napi::Result<T> {
    generation.check()?;
    let _apartment = Apartment::enter().map_err(Failure::from_hresult)?;
    Ok(call()?)
}

/// Raised by `helloCancelAll`; a call made before the raise gives up.
static CANCEL_GENERATION: AtomicU64 = AtomicU64::new(0);

/// The cancel generation at the time JavaScript made a call.
#[derive(Debug, Clone, Copy)]
struct Generation(u64);

impl Generation {
    /// Taken on the JavaScript thread, when the call is made.
    fn now() -> Self {
        Self(CANCEL_GENERATION.load(Ordering::Acquire))
    }

    /// `user-canceled` once `helloCancelAll` ran after the call was made.
    fn check(self) -> Outcome<()> {
        if CANCEL_GENERATION.load(Ordering::Acquire) == self.0 {
            Ok(())
        } else {
            Err(Failure::UserCanceled)
        }
    }
}

/// Receives the completion at most `limit`, or until `helloCancelAll` (`user-canceled`).
fn receive<R>(receiver: &mpsc::Receiver<R>, limit: Duration, generation: Generation) -> Outcome<R> {
    let deadline = Instant::now() + limit;
    loop {
        generation.check()?;
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(Failure::Timeout);
        }
        match receiver.recv_timeout(left.min(CANCEL_CHECK)) {
            Ok(result) => return Ok(result),
            Err(RecvTimeoutError::Timeout) => {}
            // The completion handler was released without a result.
            Err(RecvTimeoutError::Disconnected) => return Err(Failure::UnknownError),
        }
    }
}

/// Waits for `operation` (see `receive`); when it does not complete, it is cancelled.
fn wait<T>(operation: &IAsyncOperation<T>, limit: Duration, generation: Generation) -> Outcome<T>
where
    T: RuntimeType + Send + 'static,
{
    let (sender, receiver) = mpsc::sync_channel(1);
    operation.when(move |result| {
        // The receiver is gone after a timeout or a cancel; the late result is dropped.
        let _ = sender.send(result);
    })?;
    match receive(&receiver, limit, generation) {
        Ok(result) => Ok(result?),
        Err(failure) => {
            let _ = operation.Cancel();
            Err(failure)
        }
    }
}

fn wait_action(action: &IAsyncAction, limit: Duration, generation: Generation) -> Outcome<()> {
    let (sender, receiver) = mpsc::sync_channel(1);
    action.when(move |result| {
        let _ = sender.send(result);
    })?;
    match receive(&receiver, limit, generation) {
        Ok(result) => Ok(result?),
        Err(failure) => {
            let _ = action.Cancel();
            Err(failure)
        }
    }
}

/// Overwrites bytes that held a signature before they are freed (best effort, ADR 0011).
fn wipe(bytes: &mut [u8]) {
    bytes.fill(0);
    std::hint::black_box(bytes);
}

/// A JavaScript copy of `data`; `data` itself is wiped. Electron allows no external buffers, so
/// `Buffer::from(Vec)` would copy and free the Vec without wiping it.
fn into_js(env: &Env, mut data: Vec<u8>) -> napi::Result<Buffer> {
    let buffer = BufferSlice::copy_from(env, &data).and_then(|slice| slice.into_buffer(env));
    wipe(&mut data);
    buffer
}

/// A key credential name: the variant's prefix and the profile id, ASCII only.
fn checked_name(name: &str) -> Outcome<HSTRING> {
    let valid = !name.is_empty()
        && name.len() <= MAX_NAME_LENGTH
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'));
    if valid {
        Ok(HSTRING::from(name))
    } else {
        Err(Failure::InvalidArgument)
    }
}

/// The window handle from `BrowserWindow.getNativeWindowHandle()`; empty means no window.
fn checked_window(handle: &[u8]) -> Outcome<usize> {
    if handle.is_empty() {
        return Ok(0);
    }
    let bytes: [u8; size_of::<usize>()] =
        handle.try_into().map_err(|_| Failure::InvalidArgument)?;
    Ok(usize::from_ne_bytes(bytes))
}

/// The bytes of a WinRT buffer; the intermediate array is wiped. The WinRT buffer itself belongs
/// to Windows and is released, not wiped.
fn bytes_of(buffer: &IBuffer) -> Outcome<Vec<u8>> {
    let mut array = Array::<u8>::new();
    CryptographicBuffer::CopyToByteArray(buffer, &mut array)?;
    let bytes = array.to_vec();
    wipe(&mut array);
    Ok(bytes)
}

fn credential_of(result: &KeyCredentialRetrievalResult) -> Outcome<KeyCredential> {
    let status = result.Status()?;
    if status != KeyCredentialStatus::Success {
        return Err(Failure::from_status(status));
    }
    Ok(result.Credential()?)
}

fn public_key_of(credential: &KeyCredential) -> Outcome<Vec<u8>> {
    let key = credential
        .RetrievePublicKeyWithBlobType(CryptographicPublicKeyBlobType::X509SubjectPublicKeyInfo)?;
    bytes_of(&key)
}

fn hello_supported(generation: Generation) -> Outcome<bool> {
    wait(
        &KeyCredentialManager::IsSupportedAsync()?,
        QUICK_LIMIT,
        generation,
    )
}

/// The existing credential `name`. Without Windows Hello in this account, `IsSupportedAsync` is
/// false and the call fails with `not-supported`, never `not-found`; a failing or hanging
/// `IsSupportedAsync` counts as false, as in `helloIsSupported`. A cancel stays a cancel.
fn open_credential(name: &HSTRING, generation: Generation) -> Outcome<KeyCredential> {
    match hello_supported(generation) {
        Ok(true) => {}
        Err(Failure::UserCanceled) => return Err(Failure::UserCanceled),
        Ok(false) | Err(_) => return Err(Failure::NotSupported),
    }
    credential_of(&wait(
        &KeyCredentialManager::OpenAsync(name)?,
        QUICK_LIMIT,
        generation,
    )?)
}

fn attestation_code(credential: &KeyCredential, generation: Generation) -> &'static str {
    let status = credential
        .GetAttestationAsync()
        .map_err(Failure::from)
        .and_then(|operation| wait(&operation, ATTESTATION_LIMIT, generation))
        .and_then(|result| Ok(result.Status()?));
    match status {
        Ok(KeyCredentialAttestationStatus::Success) => "success",
        Ok(KeyCredentialAttestationStatus::NotSupported) => "not-supported",
        Ok(KeyCredentialAttestationStatus::TemporaryFailure) => "temporary-failure",
        // UnknownError, an unknown status or a failed call: never accepted by main.
        _ => "unknown-error",
    }
}

pub struct HelloIsSupported {
    generation: Generation,
}

impl Task for HelloIsSupported {
    type Output = bool;
    type JsValue = bool;

    /// Any failure, including a timeout or a missing WinRT class, means "not supported".
    fn compute(&mut self) -> napi::Result<bool> {
        let generation = self.generation;
        Ok(in_apartment(|| hello_supported(generation), generation).unwrap_or(false))
    }

    fn resolve(&mut self, _env: Env, output: bool) -> napi::Result<bool> {
        Ok(output)
    }
}

/// `KeyCredentialManager.IsSupportedAsync()`: Windows Hello is set up for this Windows account.
#[napi]
pub fn hello_is_supported() -> AsyncTask<HelloIsSupported> {
    AsyncTask::new(HelloIsSupported {
        generation: Generation::now(),
    })
}

/// `GetSystemMetrics(SM_REMOTESESSION)`: true in a Remote Desktop session. Synchronous, no WinRT.
#[napi]
pub fn hello_is_remote_session() -> bool {
    win32::is_remote_session()
}

#[napi(object, object_from_js = false)]
pub struct HelloCreated {
    /// The public key as X.509 SubjectPublicKeyInfo (DER).
    pub spki: Buffer,
    /// `success`, `not-supported`, `temporary-failure` or `unknown-error`.
    pub attestation_status: String,
}

pub struct HelloCreate {
    name: String,
    window: Vec<u8>,
    generation: Generation,
}

impl Task for HelloCreate {
    type Output = (Vec<u8>, &'static str);
    type JsValue = HelloCreated;

    fn compute(&mut self) -> napi::Result<Self::Output> {
        let generation = self.generation;
        in_apartment(
            || {
                let name = checked_name(&self.name)?;
                let window = checked_window(&self.window)?;
                let operation = KeyCredentialManager::RequestCreateAsync(
                    &name,
                    KeyCredentialCreationOption::ReplaceExisting,
                )?;
                let result = {
                    let _focus = PromptFocus::start(window);
                    wait(&operation, PROMPT_LIMIT, generation)?
                };
                let credential = credential_of(&result)?;
                let spki = public_key_of(&credential)?;
                Ok((spki, attestation_code(&credential, generation)))
            },
            generation,
        )
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> napi::Result<HelloCreated> {
        Ok(HelloCreated {
            spki: Buffer::from(output.0),
            attestation_status: output.1.into(),
        })
    }
}

/// `RequestCreateAsync(name, ReplaceExisting)` (Hello prompt), then the public key and the result
/// of `GetAttestationAsync`. `window` is the Kryptris window handle, or empty.
#[napi]
pub fn hello_create(name: String, window: Option<Buffer>) -> AsyncTask<HelloCreate> {
    AsyncTask::new(HelloCreate {
        name,
        window: window.map(|buffer| buffer.to_vec()).unwrap_or_default(),
        generation: Generation::now(),
    })
}

pub struct HelloOpen {
    name: String,
    generation: Generation,
}

impl Task for HelloOpen {
    type Output = Vec<u8>;
    type JsValue = Buffer;

    fn compute(&mut self) -> napi::Result<Vec<u8>> {
        let generation = self.generation;
        in_apartment(
            || {
                let name = checked_name(&self.name)?;
                public_key_of(&open_credential(&name, generation)?)
            },
            generation,
        )
    }

    fn resolve(&mut self, _env: Env, output: Vec<u8>) -> napi::Result<Buffer> {
        // A public key: nothing to wipe.
        Ok(Buffer::from(output))
    }
}

/// `OpenAsync(name)` without a prompt: the public key (SPKI) of an existing credential.
/// `not-supported` without Windows Hello, `not-found` without the credential.
#[napi]
pub fn hello_open(name: String) -> AsyncTask<HelloOpen> {
    AsyncTask::new(HelloOpen {
        name,
        generation: Generation::now(),
    })
}

pub struct HelloSign {
    name: String,
    challenge: Vec<u8>,
    window: Vec<u8>,
    generation: Generation,
}

impl Task for HelloSign {
    type Output = Vec<u8>;
    type JsValue = Buffer;

    fn compute(&mut self) -> napi::Result<Vec<u8>> {
        let generation = self.generation;
        in_apartment(
            || {
                let name = checked_name(&self.name)?;
                let window = checked_window(&self.window)?;
                if self.challenge.is_empty() || self.challenge.len() > MAX_CHALLENGE_LENGTH {
                    return Err(Failure::InvalidArgument);
                }
                let credential = open_credential(&name, generation)?;
                let data = CryptographicBuffer::CreateFromByteArray(&self.challenge)?;
                // A cancel during the open: no prompt at all.
                generation.check()?;
                let operation = credential.RequestSignAsync(&data)?;
                let result = {
                    let _focus = PromptFocus::start(window);
                    wait(&operation, PROMPT_LIMIT, generation)?
                };
                let status = result.Status()?;
                if status != KeyCredentialStatus::Success {
                    return Err(Failure::from_status(status));
                }
                bytes_of(&result.Result()?)
            },
            generation,
        )
    }

    fn resolve(&mut self, env: Env, output: Vec<u8>) -> napi::Result<Buffer> {
        into_js(&env, output)
    }
}

/// `RequestSignAsync(challenge)` (Hello prompt): the raw signature. `window` is the Kryptris
/// window handle, or empty.
#[napi]
pub fn hello_sign(name: String, challenge: Buffer, window: Buffer) -> AsyncTask<HelloSign> {
    AsyncTask::new(HelloSign {
        name,
        challenge: challenge.to_vec(),
        window: window.to_vec(),
        generation: Generation::now(),
    })
}

pub struct HelloDelete {
    name: String,
    generation: Generation,
}

impl Task for HelloDelete {
    type Output = ();
    type JsValue = ();

    fn compute(&mut self) -> napi::Result<()> {
        let generation = self.generation;
        in_apartment(
            || {
                let name = checked_name(&self.name)?;
                wait_action(
                    &KeyCredentialManager::DeleteAsync(&name)?,
                    QUICK_LIMIT,
                    generation,
                )
                .map_err(|failure| match failure {
                    // NTE_NOT_FOUND, NTE_NO_KEY, ERROR_NOT_FOUND, ERROR_FILE_NOT_FOUND
                    Failure::Windows(code)
                        if matches!(
                            code.0 as u32,
                            0x8009_0011 | 0x8009_000D | 0x8007_0490 | 0x8007_0002
                        ) =>
                    {
                        Failure::NotFound
                    }
                    other => other,
                })
            },
            generation,
        )
    }

    fn resolve(&mut self, _env: Env, _output: ()) -> napi::Result<()> {
        Ok(())
    }
}

/// `DeleteAsync(name)`: removes the credential; `not-found` if there is none.
#[napi]
pub fn hello_delete(name: String) -> AsyncTask<HelloDelete> {
    AsyncTask::new(HelloDelete {
        name,
        generation: Generation::now(),
    })
}

/// Cancels every call made before it, also one still queued for a worker thread; each fails with
/// `user-canceled` within 100 ms. Synchronous; calls made afterwards are not affected.
#[napi]
pub fn hello_cancel_all() {
    CANCEL_GENERATION.fetch_add(1, Ordering::AcqRel);
}
