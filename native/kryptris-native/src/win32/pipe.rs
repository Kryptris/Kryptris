//! The Win32 calls of the browser bridge pipe server (ADR 0012), part of the only `unsafe` module
//! of the crate (ADR-0010). Every type owns its handles and closes them on drop. An overlapped
//! operation owns its buffer and its `OVERLAPPED` until Windows has finished with both: it can only
//! be finished, or cancelled and waited for, never abandoned.

use std::time::Duration;

use windows::Win32::Foundation::{
    CloseHandle, GetLastError, HANDLE, HLOCAL, INVALID_HANDLE_VALUE, LocalFree, WAIT_EVENT,
    WAIT_OBJECT_0, WAIT_TIMEOUT,
};
use windows::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows::Win32::Security::{
    GetTokenInformation, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER,
    TokenUser,
};
use windows::Win32::Storage::FileSystem::{
    FILE_FLAG_FIRST_PIPE_INSTANCE, FILE_FLAG_OVERLAPPED, PIPE_ACCESS_DUPLEX, ReadFile, WriteFile,
};
use windows::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, PIPE_READMODE_BYTE,
    PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_WAIT,
};
use windows::Win32::System::Threading::{
    CreateEventW, GetCurrentProcess, INFINITE, OpenProcessToken, ResetEvent, SetEvent,
    WaitForMultipleObjects,
};
use windows::core::{PCWSTR, PWSTR};

/// A Win32 error code (`GetLastError`).
pub type Code = u32;

const ERROR_INVALID_PARAMETER: Code = 87;
const ERROR_BUSY: Code = 170;
const ERROR_IO_INCOMPLETE: Code = 996;
const ERROR_IO_PENDING: Code = 997;
const ERROR_PIPE_CONNECTED: Code = 535;

/// The Win32 code of an error of the `windows` crate (HRESULT_FROM_WIN32 undone).
fn code_of(error: &windows::core::Error) -> Code {
    let hresult = error.code().0 as u32;
    if hresult & 0xFFFF_0000 == 0x8007_0000 {
        hresult & 0xFFFF
    } else {
        hresult
    }
}

fn last_error() -> Code {
    // SAFETY: GetLastError only reads the calling thread's last-error value.
    unsafe { GetLastError() }.0
}

/// A handle closed on drop.
struct Owned(HANDLE);

impl Drop for Owned {
    fn drop(&mut self) {
        // SAFETY: the handle was returned open by Windows and is closed exactly once, here.
        let _ = unsafe { CloseHandle(self.0) };
    }
}

/// A Win32 event object.
pub struct Event(Owned);

// SAFETY: an event handle may be signalled, waited for and closed from any thread; the handle is
// only closed in Drop, when no other reference to the Event exists.
unsafe impl Send for Event {}
// SAFETY: as above; `set` and `wait_any` only pass the handle by value to thread-safe calls.
unsafe impl Sync for Event {}

impl Event {
    pub fn new(manual_reset: bool) -> Result<Self, Code> {
        // SAFETY: no security attributes and no name; the returned handle is owned by the Event.
        let handle = unsafe { CreateEventW(None, manual_reset, false, PCWSTR::null()) }
            .map_err(|error| code_of(&error))?;
        Ok(Self(Owned(handle)))
    }

    /// Signals the event. Cannot fail for a valid handle; a failure is ignored.
    pub fn set(&self) {
        // SAFETY: the handle is a valid event until Drop.
        let _ = unsafe { SetEvent(self.0.0) };
    }

    fn reset(&self) {
        // SAFETY: the handle is a valid event until Drop.
        let _ = unsafe { ResetEvent(self.0.0) };
    }
}

/// Waits until one of `events` is signalled: its index, or None when `timeout` passed first.
pub fn wait_any(events: &[&Event], timeout: Option<Duration>) -> Result<Option<usize>, Code> {
    let handles: Vec<HANDLE> = events.iter().map(|event| event.0.0).collect();
    let milliseconds = timeout.map_or(INFINITE, |limit| {
        u32::try_from(limit.as_millis()).unwrap_or(INFINITE - 1)
    });
    // SAFETY: `handles` holds at most a handful of valid event handles (the Events are borrowed
    // for the whole call); WaitForMultipleObjects only reads the array.
    let result = unsafe { WaitForMultipleObjects(&handles, false, milliseconds) };
    if result == WAIT_TIMEOUT {
        return Ok(None);
    }
    let index = result.0.wrapping_sub(WAIT_OBJECT_0.0) as usize;
    if index < handles.len() {
        Ok(Some(index))
    } else {
        Err(if result == WAIT_EVENT(u32::MAX) {
            last_error()
        } else {
            result.0
        })
    }
}

/// The security descriptor `D:P(A;;GA;;;<user SID>)(A;;GA;;;SY)`: only the user of this process
/// and SYSTEM may open the pipe; the DACL is protected against inheritance.
pub struct Security(PSECURITY_DESCRIPTOR);

// SAFETY: the descriptor is immutable after creation and only read by CreateNamedPipeW; it is
// freed only in Drop.
unsafe impl Send for Security {}
// SAFETY: as above.
unsafe impl Sync for Security {}

impl Security {
    pub fn current_user_only() -> Result<Self, Code> {
        let sid = current_user_sid()?;
        let text: Vec<u16> = format!("D:P(A;;GA;;;{sid})(A;;GA;;;SY)")
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let mut descriptor = PSECURITY_DESCRIPTOR::default();
        // SAFETY: `text` is NUL-terminated and outlives the call; on success Windows allocates the
        // descriptor with LocalAlloc and the Security owns it.
        unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                PCWSTR(text.as_ptr()),
                SDDL_REVISION_1,
                &mut descriptor,
                None,
            )
        }
        .map_err(|error| code_of(&error))?;
        Ok(Self(descriptor))
    }
}

impl Drop for Security {
    fn drop(&mut self) {
        // SAFETY: the descriptor was allocated by ConvertStringSecurityDescriptorToSecurityDescriptorW
        // and is freed exactly once, here.
        unsafe { LocalFree(Some(HLOCAL(self.0.0))) };
    }
}

/// The SID of the process token's user as `S-1-…`; anything else is refused, so the SDDL string
/// cannot be changed through it.
fn current_user_sid() -> Result<String, Code> {
    let mut token = HANDLE::default();
    // SAFETY: GetCurrentProcess returns a pseudo handle; OpenProcessToken writes the token handle,
    // which Owned closes.
    unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }
        .map_err(|error| code_of(&error))?;
    let token = Owned(token);
    let mut size = 0u32;
    // SAFETY: a size query without a buffer; it fails with ERROR_INSUFFICIENT_BUFFER and only
    // writes `size`.
    let _ = unsafe { GetTokenInformation(token.0, TokenUser, None, 0, &mut size) };
    let length = size as usize;
    if length < size_of::<TOKEN_USER>() || length > 1024 {
        return Err(ERROR_INVALID_PARAMETER);
    }
    // u64 elements: TOKEN_USER needs pointer alignment.
    let mut buffer = vec![0u64; length.div_ceil(8)];
    // SAFETY: `buffer` holds at least `size` writable, 8-aligned bytes for the call.
    unsafe {
        GetTokenInformation(
            token.0,
            TokenUser,
            Some(buffer.as_mut_ptr().cast()),
            size,
            &mut size,
        )
    }
    .map_err(|error| code_of(&error))?;
    // SAFETY: GetTokenInformation filled the aligned buffer with a TOKEN_USER whose SID points
    // into the same buffer, which lives until the end of this function.
    let user = unsafe { &*buffer.as_ptr().cast::<TOKEN_USER>() };
    let mut text = PWSTR::null();
    // SAFETY: the SID is valid (see above); Windows allocates `text` with LocalAlloc.
    unsafe { ConvertSidToStringSidW(user.User.Sid, &mut text) }.map_err(|error| code_of(&error))?;
    // SAFETY: `text` is the NUL-terminated string just returned by ConvertSidToStringSidW.
    let sid = unsafe { text.to_string() };
    // SAFETY: `text` was allocated by ConvertSidToStringSidW and is freed exactly once, here.
    unsafe { LocalFree(Some(HLOCAL(text.0.cast()))) };
    let sid = sid.map_err(|_| ERROR_INVALID_PARAMETER)?;
    let valid = sid.starts_with("S-1-")
        && sid.len() <= 200
        && sid
            .bytes()
            .all(|byte| byte.is_ascii_digit() || byte == b'-' || byte == b'S');
    if valid {
        Ok(sid)
    } else {
        Err(ERROR_INVALID_PARAMETER)
    }
}

/// A finished overlapped read or write: the transferred byte count or the error, and the buffer.
pub struct Completion {
    pub result: Result<usize, Code>,
    pub buffer: Vec<u8>,
}

/// One overlapped operation slot: its OVERLAPPED (boxed, so its address never changes), its
/// manual-reset event and, while an operation is pending, the buffer Windows reads or writes.
struct Slot {
    overlapped: Box<OVERLAPPED>,
    event: Event,
    buffer: Option<Vec<u8>>,
    pending: bool,
}

impl Slot {
    fn new() -> Result<Self, Code> {
        let event = Event::new(true)?;
        let overlapped = Box::new(OVERLAPPED {
            hEvent: event.0.0,
            ..Default::default()
        });
        Ok(Self {
            overlapped,
            event,
            buffer: None,
            pending: false,
        })
    }

    /// Prepares a new operation: a cleared OVERLAPPED (same event) and a reset event.
    fn prepare(&mut self) {
        let event = self.overlapped.hEvent;
        *self.overlapped = OVERLAPPED {
            hEvent: event,
            ..Default::default()
        };
        self.event.reset();
    }

    /// The result of the call that started an operation: pending, or failed at once.
    fn started(&mut self, result: windows::core::Result<()>) -> Result<(), (Code, Vec<u8>)> {
        match result {
            Ok(()) => {
                self.pending = true;
                Ok(())
            }
            Err(error) if code_of(&error) == ERROR_IO_PENDING => {
                self.pending = true;
                Ok(())
            }
            Err(error) => Err((code_of(&error), self.buffer.take().unwrap_or_default())),
        }
    }

    /// The finished operation, or None while it is still running (or none was started).
    fn finish(&mut self, handle: HANDLE) -> Option<Completion> {
        if !self.pending {
            return None;
        }
        let mut transferred = 0u32;
        // SAFETY: the OVERLAPPED belongs to the pending operation on `handle`; without waiting,
        // GetOverlappedResult only reads it and writes `transferred`.
        let result =
            unsafe { GetOverlappedResult(handle, &*self.overlapped, &mut transferred, false) };
        if let Err(error) = &result
            && code_of(error) == ERROR_IO_INCOMPLETE
        {
            return None;
        }
        self.pending = false;
        Some(Completion {
            result: result
                .map(|()| transferred as usize)
                .map_err(|error| code_of(&error)),
            buffer: self.buffer.take().unwrap_or_default(),
        })
    }

    /// Cancels a pending operation and waits until Windows has finished with buffer and
    /// OVERLAPPED. Cancelled pipe I/O completes promptly.
    fn cancel(&mut self, handle: HANDLE) {
        if !self.pending {
            return;
        }
        // SAFETY: cancels only the operation of this OVERLAPPED on `handle`; it fails harmlessly
        // with ERROR_NOT_FOUND when the operation has completed already.
        let _ = unsafe { CancelIoEx(handle, Some(&*self.overlapped)) };
        let mut transferred = 0u32;
        // SAFETY: waits for the operation of this OVERLAPPED to complete; afterwards Windows no
        // longer touches the OVERLAPPED or the buffer.
        let _ = unsafe { GetOverlappedResult(handle, &*self.overlapped, &mut transferred, true) };
        self.pending = false;
        self.buffer = None;
    }
}

/// One instance of the named pipe (server end), opened for overlapped I/O, with one slot for
/// reads (and the connect) and one for writes.
pub struct Instance {
    handle: HANDLE,
    read: Slot,
    write: Slot,
}

// SAFETY: the pipe handle and the slots are used by one thread at a time (the owner of the
// Instance); moving the Instance does not move the boxed OVERLAPPEDs or the buffers' heap memory.
unsafe impl Send for Instance {}

impl Instance {
    /// `CreateNamedPipeW` with `PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED` (plus
    /// `FILE_FLAG_FIRST_PIPE_INSTANCE` for `first`) and `PIPE_TYPE_BYTE | PIPE_READMODE_BYTE |
    /// PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS`. `name` must end with a NUL.
    pub fn create(
        name: &[u16],
        first: bool,
        max_instances: u32,
        buffer_size: u32,
        security: &Security,
    ) -> Result<Self, Code> {
        if name.last() != Some(&0) {
            return Err(ERROR_INVALID_PARAMETER);
        }
        let read = Slot::new()?;
        let write = Slot::new()?;
        let mut open_mode = PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED;
        if first {
            open_mode |= FILE_FLAG_FIRST_PIPE_INSTANCE;
        }
        let attributes = SECURITY_ATTRIBUTES {
            nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: security.0.0,
            bInheritHandle: false.into(),
        };
        // SAFETY: `name` is NUL-terminated and `attributes` points to a valid descriptor; both
        // outlive the call. The returned handle is owned by the Instance.
        let handle = unsafe {
            CreateNamedPipeW(
                PCWSTR(name.as_ptr()),
                open_mode,
                PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                max_instances,
                buffer_size,
                buffer_size,
                0,
                Some(&attributes),
            )
        };
        if handle == INVALID_HANDLE_VALUE || handle.is_invalid() {
            return Err(last_error());
        }
        Ok(Self {
            handle,
            read,
            write,
        })
    }

    /// Starts waiting for a client in the read slot. `Ok(true)`: a client is connected already
    /// and nothing is pending; `Ok(false)`: wait for `read_event`, then `finish_read`.
    pub fn begin_connect(&mut self) -> Result<bool, Code> {
        if self.read.pending {
            return Err(ERROR_BUSY);
        }
        self.read.prepare();
        // SAFETY: the boxed OVERLAPPED stays valid and unmoved until the operation is finished
        // or cancelled (Slot::finish/cancel, Drop).
        let result = unsafe { ConnectNamedPipe(self.handle, Some(&mut *self.read.overlapped)) };
        match result {
            Ok(()) => Ok(true),
            Err(error) if code_of(&error) == ERROR_PIPE_CONNECTED => Ok(true),
            Err(error) if code_of(&error) == ERROR_IO_PENDING => {
                self.read.pending = true;
                Ok(false)
            }
            Err(error) => Err(code_of(&error)),
        }
    }

    /// Starts reading into `buffer[offset..]`. The buffer comes back with the completion.
    pub fn begin_read(&mut self, buffer: Vec<u8>, offset: usize) -> Result<(), (Code, Vec<u8>)> {
        if self.read.pending {
            return Err((ERROR_BUSY, buffer));
        }
        if offset >= buffer.len() || buffer.len() > u32::MAX as usize {
            return Err((ERROR_INVALID_PARAMETER, buffer));
        }
        self.read.prepare();
        let target = &mut self.read.buffer.insert(buffer)[offset..];
        // SAFETY: the target lies in the heap memory of the buffer owned by the slot, which is
        // neither touched nor freed until the operation is finished or cancelled; the same holds
        // for the boxed OVERLAPPED.
        let result = unsafe {
            ReadFile(
                self.handle,
                Some(target),
                None,
                Some(&mut *self.read.overlapped),
            )
        };
        self.read.started(result)
    }

    /// Starts writing all of `buffer`. The buffer comes back with the completion.
    pub fn begin_write(&mut self, buffer: Vec<u8>) -> Result<(), (Code, Vec<u8>)> {
        if self.write.pending {
            return Err((ERROR_BUSY, buffer));
        }
        if buffer.is_empty() || buffer.len() > u32::MAX as usize {
            return Err((ERROR_INVALID_PARAMETER, buffer));
        }
        self.write.prepare();
        let source = self.write.buffer.insert(buffer).as_slice();
        // SAFETY: as for begin_read: buffer and OVERLAPPED stay valid and unmoved until the
        // operation is finished or cancelled.
        let result = unsafe {
            WriteFile(
                self.handle,
                Some(source),
                None,
                Some(&mut *self.write.overlapped),
            )
        };
        self.write.started(result)
    }

    pub fn read_event(&self) -> &Event {
        &self.read.event
    }

    pub fn write_event(&self) -> &Event {
        &self.write.event
    }

    pub fn writing(&self) -> bool {
        self.write.pending
    }

    /// The finished read (or connect, with an empty buffer); None while it is still running.
    pub fn finish_read(&mut self) -> Option<Completion> {
        self.read.finish(self.handle)
    }

    /// The finished write; None while it is still running.
    pub fn finish_write(&mut self) -> Option<Completion> {
        self.write.finish(self.handle)
    }

    /// Cancels both slots and waits until Windows has finished with them.
    pub fn cancel(&mut self) {
        self.read.cancel(self.handle);
        self.write.cancel(self.handle);
    }
}

impl Drop for Instance {
    /// Cancels, disconnects and closes. Without the disconnect, a client that keeps its handle
    /// would keep the instance alive (closing): it would still count toward the instance limit
    /// and hold the name, so the next first instance would fail as if squatted. Disconnecting
    /// forces the client's end closed (its next call fails), and the instance is deleted with
    /// the server handle. Data the client has not read yet is lost, which is why `pipeClose` lets
    /// the client read its answer first (pipe.rs).
    fn drop(&mut self) {
        self.cancel();
        // SAFETY: no operation is pending any more (cancel waited for them). The call only
        // fails, harmlessly, for an instance that is not connected (listening or already
        // disconnected).
        let _ = unsafe { DisconnectNamedPipe(self.handle) };
        // SAFETY: the handle is closed exactly once, here, before the slots' events are closed.
        let _ = unsafe { CloseHandle(self.handle) };
    }
}
