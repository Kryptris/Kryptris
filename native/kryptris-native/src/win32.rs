//! The Win32 calls of the Windows Hello exports and, in the submodule `pipe`, of the pipe server:
//! the only `unsafe` code of the module (ADR-0010). Each function wraps one documented Win32 call
//! with plain Rust types; nothing here keeps a pointer beyond the call, except the overlapped
//! operations of `pipe`, which own their buffers until Windows has finished with them.

pub mod pipe;

use std::marker::PhantomData;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::CoIncrementMTAUsage;
use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize};
use windows::Win32::UI::WindowsAndMessaging::{
    ASFW_ANY, AllowSetForegroundWindow, FindWindowW, GetForegroundWindow, GetSystemMetrics,
    SM_REMOTESESSION, SetForegroundWindow,
};
use windows::core::{HRESULT, w};

/// `GetSystemMetrics(SM_REMOTESESSION)`: non-zero in a Remote Desktop session.
pub fn is_remote_session() -> bool {
    // SAFETY: GetSystemMetrics takes an index by value, has no preconditions and touches no
    // memory of the caller.
    unsafe { GetSystemMetrics(SM_REMOTESESSION) != 0 }
}

/// Keeps the calling thread in the Windows Runtime's multithreaded apartment until dropped. The raw
/// pointer marker keeps it on the thread that entered (not Send).
pub struct Apartment(PhantomData<*const ()>);

/// The process-wide hold on the multithreaded apartment, taken once and never released.
static MTA_USAGE: OnceLock<Result<(), HRESULT>> = OnceLock::new();

impl Apartment {
    /// `RoInitialize(RO_INIT_MULTITHREADED)`. A libuv worker thread is never single-threaded;
    /// if it were, the call fails with `RPC_E_CHANGED_MODE` and nothing is initialised.
    ///
    /// The first call also takes `CoIncrementMTAUsage` for the rest of the process. windows-core
    /// caches agile activation factories (KeyCredentialManager) in a process-wide static; if the
    /// last thread left the apartment with RoUninitialize, the apartment would be torn down and
    /// the next call through the cached factory would crash (0xC0000005 in the native CI smoke).
    pub fn enter() -> Result<Self, HRESULT> {
        let held = *MTA_USAGE.get_or_init(|| {
            // SAFETY: CoIncrementMTAUsage takes no caller memory except the returned cookie.
            // The cookie is deliberately never passed to CoDecrementMTAUsage: the apartment
            // must outlive every cached factory, i.e. the process.
            unsafe { CoIncrementMTAUsage() }
                .map(|_cookie| ())
                .map_err(|error| error.code())
        });
        held?;
        // SAFETY: RoInitialize only initialises COM/WinRT for the calling thread. Every success
        // (S_OK or S_FALSE) is balanced by exactly one RoUninitialize in Drop on the same thread:
        // Apartment is neither Send nor Clone.
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(|error| error.code())?;
        Ok(Self(PhantomData))
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: balances the successful RoInitialize of `enter` on the same thread, after
        // every WinRT object of the call has been dropped (the guard is created first).
        unsafe { RoUninitialize() }
    }
}

/// Brings the Windows Hello dialog in front of the Kryptris window while a prompt is open.
///
/// `KeyCredentialManager` has no variant that takes a window in the metadata of the `windows`
/// crate, and Windows may open its dialog behind the calling app. Main brings the Kryptris window
/// to the front first. This helper allows the dialog's process to take the foreground and, for at
/// most five seconds and only while the Kryptris window (`owner`) is the foreground window, brings
/// the dialog to the front once it appears. Best effort: if anything fails, the prompt still works
/// from the taskbar.
pub struct PromptFocus {
    done: Arc<AtomicBool>,
    worker: Option<JoinHandle<()>>,
}

/// The class name of the Windows Hello dialog window (observed, not documented by Microsoft).
const DIALOG_CLASS: windows::core::PCWSTR = w!("Credential Dialog Xaml Host");
const FOCUS_STEP: Duration = Duration::from_millis(250);
const FOCUS_STEPS: u32 = 20;

impl PromptFocus {
    /// Starts the helper for the window handle `owner` (0 = no window: nothing to do).
    pub fn start(owner: usize) -> Self {
        if owner == 0 {
            return Self {
                done: Arc::new(AtomicBool::new(true)),
                worker: None,
            };
        }
        allow_any_foreground();
        let done = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&done);
        let worker = thread::Builder::new()
            .name("kryptris-hello-focus".into())
            .spawn(move || {
                for _ in 0..FOCUS_STEPS {
                    thread::sleep(FOCUS_STEP);
                    if flag.load(Ordering::Acquire) {
                        return;
                    }
                    if foreground_window() != owner {
                        continue;
                    }
                    if let Some(dialog) = find_dialog() {
                        bring_to_front(dialog);
                        return;
                    }
                }
            })
            .ok();
        Self { done, worker }
    }
}

impl Drop for PromptFocus {
    fn drop(&mut self) {
        self.done.store(true, Ordering::Release);
        if let Some(worker) = self.worker.take() {
            // Ends within one FOCUS_STEP; a panic there must not reach the caller.
            let _ = worker.join();
        }
    }
}

fn allow_any_foreground() {
    // SAFETY: AllowSetForegroundWindow takes a process id by value. It fails harmlessly when the
    // calling process is not in the foreground; the result is deliberately ignored.
    let _ = unsafe { AllowSetForegroundWindow(ASFW_ANY) };
}

fn foreground_window() -> usize {
    // SAFETY: GetForegroundWindow has no parameters; the returned handle is only compared as a
    // number and never dereferenced.
    unsafe { GetForegroundWindow() }.0 as usize
}

fn find_dialog() -> Option<usize> {
    // SAFETY: both arguments are valid for the call: a static NUL-terminated class name and a
    // null window name. The returned handle is only passed back to Win32 as a number.
    let found = unsafe { FindWindowW(DIALOG_CLASS, windows::core::PCWSTR::null()) };
    found
        .ok()
        .map(|window| window.0 as usize)
        .filter(|&window| window != 0)
}

fn bring_to_front(window: usize) {
    // SAFETY: SetForegroundWindow takes a window handle by value and validates it itself; a
    // handle that closed meanwhile makes the call fail, which is ignored.
    let _ = unsafe { SetForegroundWindow(HWND(window as *mut core::ffi::c_void)) };
}
