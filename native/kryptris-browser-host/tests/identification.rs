//! Windows CI only (ADR 0012, S1): the relay opens the pipe at identification level, so a server
//! that holds the pipe name can identify the user but never act as that user. A test pipe server
//! made with the `windows` crate (a dev-dependency, never linked into the relay) reads one frame,
//! calls `ImpersonateNamedPipeClient` and reads the impersonation level of the thread token.
//!
//! The tests run the real relay executable as well (`CARGO_BIN_EXE_*`). A watchdog ends the
//! test process after 60 seconds, so that a hung pipe call fails CI instead of blocking it.
#![cfg(windows)]
// Test code only: the relay itself forbids unsafe code (src/lib.rs, src/main.rs).
#![allow(unsafe_code, clippy::undocumented_unsafe_blocks)]

use std::io::Write;
use std::process::{Command, Stdio};
use std::sync::Once;
use std::sync::atomic::{AtomicU32, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use kryptris_browser_host::{
    Exit, PIPE_PREFIX, SECURITY_IDENTIFICATION, SECURITY_SQOS_PRESENT, open_pipe, pipe_name,
    read_frame, write_frame,
};
use windows::Win32::Foundation::{CloseHandle, ERROR_PIPE_CONNECTED, HANDLE};
use windows::Win32::Security::{
    RevertToSelf, SECURITY_IMPERSONATION_LEVEL, SecurityIdentification, SecurityImpersonation,
    TOKEN_QUERY, TokenImpersonationLevel,
};
use windows::Win32::Storage::FileSystem::{
    PIPE_ACCESS_DUPLEX, ReadFile, SECURITY_IDENTIFICATION as WIN_SECURITY_IDENTIFICATION,
    SECURITY_SQOS_PRESENT as WIN_SECURITY_SQOS_PRESENT, WriteFile,
};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, ImpersonateNamedPipeClient, PIPE_READMODE_BYTE,
    PIPE_TYPE_BYTE, PIPE_WAIT,
};
use windows::Win32::System::Threading::{GetCurrentThread, OpenThreadToken};
use windows::core::HSTRING;

const WATCHDOG: Duration = Duration::from_secs(60);

fn watchdog() {
    static START: Once = Once::new();
    START.call_once(|| {
        thread::spawn(|| {
            thread::sleep(WATCHDOG);
            eprintln!("identification: no result after {WATCHDOG:?}");
            std::process::exit(99);
        });
    });
}

fn unique_appdata() -> String {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    format!(
        r"C:\kryptris-relay-test\{}\{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    )
}

/// A synchronous test pipe server with `instances` instances, owned by this process.
struct Server(HANDLE);

impl Server {
    fn create(name: &str, instances: u32) -> Self {
        let handle = unsafe {
            CreateNamedPipeW(
                &HSTRING::from(name),
                PIPE_ACCESS_DUPLEX,
                PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
                instances,
                70_000,
                70_000,
                0,
                None,
            )
        };
        assert!(!handle.is_invalid(), "CreateNamedPipeW failed");
        Self(handle)
    }

    fn accept(&self) {
        if let Err(error) = unsafe { ConnectNamedPipe(self.0, None) } {
            assert_eq!(
                error.code(),
                ERROR_PIPE_CONNECTED.to_hresult(),
                "ConnectNamedPipe"
            );
        }
    }

    fn read_exact(&self, buffer: &mut [u8]) {
        let mut filled = 0;
        while filled < buffer.len() {
            let mut count = 0u32;
            unsafe { ReadFile(self.0, Some(&mut buffer[filled..]), Some(&mut count), None) }
                .expect("ReadFile");
            assert!(count > 0, "pipe ended");
            filled += count as usize;
        }
    }

    /// Reads one frame of the client and returns it.
    fn read_frame(&self) -> Vec<u8> {
        let mut header = [0u8; 4];
        self.read_exact(&mut header);
        let mut payload = vec![0u8; u32::from_le_bytes(header) as usize];
        self.read_exact(&mut payload);
        payload
    }

    fn write_frame(&self, payload: &[u8]) {
        let mut frame = Vec::new();
        write_frame(&mut frame, payload).expect("frame");
        let mut written = 0u32;
        unsafe { WriteFile(self.0, Some(&frame), Some(&mut written), None) }.expect("WriteFile");
        assert_eq!(written as usize, frame.len());
    }

    /// The impersonation level of the connected client, read through impersonation.
    fn client_level(&self) -> SECURITY_IMPERSONATION_LEVEL {
        unsafe { ImpersonateNamedPipeClient(self.0) }.expect("ImpersonateNamedPipeClient");
        let mut token = HANDLE::default();
        let opened = unsafe { OpenThreadToken(GetCurrentThread(), TOKEN_QUERY, true, &mut token) };
        let mut level = SECURITY_IMPERSONATION_LEVEL(-1);
        let mut length = 0u32;
        let queried = opened.and_then(|()| unsafe {
            windows::Win32::Security::GetTokenInformation(
                token,
                TokenImpersonationLevel,
                Some((&raw mut level).cast()),
                size_of::<SECURITY_IMPERSONATION_LEVEL>() as u32,
                &mut length,
            )
        });
        unsafe { RevertToSelf() }.expect("RevertToSelf");
        if !token.is_invalid() {
            let _ = unsafe { CloseHandle(token) };
        }
        queried.expect("token level");
        level
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = unsafe { CloseHandle(self.0) };
    }
}

#[test]
fn uses_the_documented_flag_values() {
    assert_eq!(SECURITY_SQOS_PRESENT, WIN_SECURITY_SQOS_PRESENT.0);
    assert_eq!(SECURITY_IDENTIFICATION, WIN_SECURITY_IDENTIFICATION.0);
    assert_eq!(
        SECURITY_IDENTIFICATION,
        (SecurityIdentification.0 as u32) << 16
    );
}

#[test]
fn the_relay_library_opens_the_pipe_at_identification_level() {
    watchdog();
    let name = pipe_name(PIPE_PREFIX, &unique_appdata());
    let server = Server::create(&name, 1);
    let client = thread::spawn({
        let name = name.clone();
        move || {
            let mut pipe = open_pipe(&name).expect("open_pipe");
            write_frame(&mut pipe, b"ping").expect("write");
            read_frame(&mut pipe).expect("read").expect("reply")
        }
    });
    server.accept();
    assert_eq!(server.read_frame(), b"ping");
    assert_eq!(server.client_level(), SecurityIdentification);
    server.write_frame(b"pong");
    assert_eq!(client.join().expect("client"), b"pong");
}

#[test]
fn a_client_without_quality_of_service_can_be_impersonated() {
    // Control: the check above can tell the levels apart.
    watchdog();
    let name = pipe_name(PIPE_PREFIX, &unique_appdata());
    let server = Server::create(&name, 1);
    let client = thread::spawn({
        let name = name.clone();
        move || {
            let mut pipe = std::fs::OpenOptions::new()
                .read(true)
                .write(true)
                .open(&name)
                .expect("open");
            write_frame(&mut pipe, b"ping").expect("write");
            read_frame(&mut pipe).expect("read").expect("reply")
        }
    });
    server.accept();
    assert_eq!(server.read_frame(), b"ping");
    assert_eq!(server.client_level(), SecurityImpersonation);
    server.write_frame(b"pong");
    assert_eq!(client.join().expect("client"), b"pong");
}

#[test]
fn the_relay_executable_relays_in_turns_at_identification_level() {
    watchdog();
    let appdata = unique_appdata();
    let server = Server::create(&pipe_name(PIPE_PREFIX, &appdata), 1);
    let mut relay = Command::new(env!("CARGO_BIN_EXE_kryptris-browser-host"))
        .env("APPDATA", &appdata)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("relay");
    let mut stdin = relay.stdin.take().expect("stdin");
    let mut stdout = relay.stdout.take().expect("stdout");

    server.accept();
    write_frame(&mut stdin, b"{\"v\":1,\"t\":\"one\"}").expect("frame one");
    assert_eq!(server.read_frame(), b"{\"v\":1,\"t\":\"one\"}");
    assert_eq!(server.client_level(), SecurityIdentification);
    server.write_frame(b"reply one");
    assert_eq!(
        read_frame(&mut stdout).expect("read").expect("reply"),
        b"reply one"
    );

    write_frame(&mut stdin, b"two").expect("frame two");
    assert_eq!(server.read_frame(), b"two");
    server.write_frame(b"reply two");
    assert_eq!(
        read_frame(&mut stdout).expect("read").expect("reply"),
        b"reply two"
    );

    // The browser disconnects: stdin ends, the relay exits 0 and writes nothing to stderr.
    drop(stdin);
    let output = relay.wait_with_output().expect("wait");
    assert_eq!(output.status.code(), Some(Exit::BrowserClosed as i32));
    assert!(output.stderr.is_empty());
}

#[test]
fn the_relay_executable_exits_when_kryptris_closes_the_pipe() {
    watchdog();
    let appdata = unique_appdata();
    let server = Server::create(&pipe_name(PIPE_PREFIX, &appdata), 1);
    let mut relay = Command::new(env!("CARGO_BIN_EXE_kryptris-browser-host"))
        .env("APPDATA", &appdata)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("relay");
    let mut stdin = relay.stdin.take().expect("stdin");
    server.accept();
    write_frame(&mut stdin, b"hello").expect("frame");
    assert_eq!(server.read_frame(), b"hello");
    // Kryptris locks: the pipe closes while the relay waits for the answer.
    drop(server);
    let status = relay.wait().expect("wait");
    assert_eq!(status.code(), Some(Exit::KryptrisClosed as i32));
    let _ = stdin.flush();
}

#[test]
fn the_relay_executable_exits_at_once_without_a_pipe_or_appdata() {
    watchdog();
    let started = Instant::now();
    let missing = Command::new(env!("CARGO_BIN_EXE_kryptris-browser-host"))
        .env("APPDATA", unique_appdata())
        .stdin(Stdio::null())
        .output()
        .expect("relay");
    assert_eq!(missing.status.code(), Some(Exit::PipeMissing as i32));
    assert!(missing.stdout.is_empty() && missing.stderr.is_empty());

    let no_appdata = Command::new(env!("CARGO_BIN_EXE_kryptris-browser-host"))
        .env_remove("APPDATA")
        .stdin(Stdio::null())
        .output()
        .expect("relay");
    assert_eq!(no_appdata.status.code(), Some(Exit::NoAppData as i32));
    assert!(started.elapsed() < Duration::from_secs(10));
}

#[test]
fn a_busy_pipe_is_retried_for_two_seconds_only() {
    watchdog();
    let name = pipe_name(PIPE_PREFIX, &unique_appdata());
    let server = Server::create(&name, 1);
    let first = thread::spawn({
        let name = name.clone();
        move || open_pipe(&name)
    });
    server.accept();
    // The first client keeps its handle until the end of the test: had it closed before
    // ConnectNamedPipe, the instance would be closing and ConnectNamedPipe would fail.
    let _first = first.join().expect("first").expect("first client");
    // The only instance is taken, so a second client finds the pipe busy.
    let started = Instant::now();
    assert_eq!(open_pipe(&name).map(|_pipe| ()), Err(Exit::PipeBusy));
    let waited = started.elapsed();
    assert!(waited >= Duration::from_millis(1_900), "{waited:?}");
    assert!(waited < Duration::from_secs(5), "{waited:?}");
}
