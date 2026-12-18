//! The relay between Chrome or Edge (Native Messaging over stdin/stdout) and the named pipe of
//! Kryptris (ADR 0012). It reads only the 4-byte length of each frame, passes the frame on
//! unchanged, logs nothing and never starts Kryptris. Standard library only, no `unsafe`.
//!
//! The relay works strictly in turns: one frame from the browser to Kryptris, then exactly one
//! frame back. A pipe handle opened without `FILE_FLAG_OVERLAPPED` serialises its I/O, so a
//! read waiting for Kryptris would block a write in another thread, and the standard library
//! offers no overlapped I/O. kryptris-browser/1 is built for this: Kryptris answers every frame
//! of the extension with exactly one frame and sends nothing else; to end a connection it closes
//! the pipe.

#![forbid(unsafe_code)]

use std::io::{self, ErrorKind, Read, Write};

mod sha256;

/// The largest frame content in bytes, in both directions (src/shared/browser-protocol.ts).
pub const MAX_FRAME_BYTES: usize = 65_536;

/// The pipe prefix of this build variant (build.rs, from scripts/write-features.mjs).
pub const PIPE_PREFIX: &str = env!("KRYPTRIS_RELAY_PIPE_PREFIX");

/// How the relay ended; the process exit code. Chrome and Edge ignore it; it is for tests and
/// for a user who starts the relay by hand.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Exit {
    /// The browser closed stdin (the extension disconnected).
    BrowserClosed = 0,
    /// Kryptris closed the pipe (locked, quit or ended the connection).
    KryptrisClosed = 1,
    /// No pipe: Kryptris is not running, is locked or has the bridge switched off.
    PipeMissing = 2,
    /// Every pipe instance stayed busy for `BUSY_LIMIT`.
    PipeBusy = 3,
    /// A frame with length 0, more than `MAX_FRAME_BYTES` or cut off.
    InvalidFrame = 4,
    /// Any other I/O error, including a pipe this user may not open.
    Io = 5,
    /// `%APPDATA%` is missing, empty or not valid Unicode.
    NoAppData = 6,
    /// Not a Windows build.
    Unsupported = 7,
}

/// Why a frame could not be read.
#[derive(Debug)]
pub enum FrameError {
    /// Length 0 or more than `MAX_FRAME_BYTES`, or the stream ended inside a frame.
    Invalid,
    Io(io::Error),
}

/// Reads one frame: a 4-byte little-endian length, then that many bytes. `Ok(None)` when the
/// stream ends exactly before a frame. The length is checked before anything is allocated.
pub fn read_frame<R: Read + ?Sized>(reader: &mut R) -> Result<Option<Vec<u8>>, FrameError> {
    let mut header = [0u8; 4];
    let mut filled = 0;
    while filled < header.len() {
        match reader.read(&mut header[filled..]) {
            Ok(0) if filled == 0 => return Ok(None),
            Ok(0) => return Err(FrameError::Invalid),
            Ok(count) => filled += count,
            Err(error) if error.kind() == ErrorKind::Interrupted => {}
            Err(error) => return Err(FrameError::Io(error)),
        }
    }
    let length = u32::from_le_bytes(header) as usize;
    if length == 0 || length > MAX_FRAME_BYTES {
        return Err(FrameError::Invalid);
    }
    let mut payload = vec![0u8; length];
    match reader.read_exact(&mut payload) {
        Ok(()) => Ok(Some(payload)),
        Err(error) if error.kind() == ErrorKind::UnexpectedEof => Err(FrameError::Invalid),
        Err(error) => Err(FrameError::Io(error)),
    }
}

/// Writes one frame in a single write and flushes it.
pub fn write_frame<W: Write + ?Sized>(writer: &mut W, payload: &[u8]) -> io::Result<()> {
    if payload.is_empty() || payload.len() > MAX_FRAME_BYTES {
        return Err(io::Error::from(ErrorKind::InvalidInput));
    }
    let mut frame = Vec::with_capacity(4 + payload.len());
    frame.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    frame.extend_from_slice(payload);
    writer.write_all(&frame)?;
    writer.flush()
}

/// Whether an error means that the other end closed its side.
fn is_closed(error: &io::Error) -> bool {
    // ERROR_NO_DATA (232) and ERROR_PIPE_NOT_CONNECTED (233): the pipe is being closed or the
    // server disconnected it. The standard library maps only ERROR_BROKEN_PIPE to an end of file.
    matches!(
        error.kind(),
        ErrorKind::BrokenPipe
            | ErrorKind::ConnectionReset
            | ErrorKind::ConnectionAborted
            | ErrorKind::NotConnected
            | ErrorKind::UnexpectedEof
    ) || (cfg!(windows) && matches!(error.raw_os_error(), Some(232 | 233)))
}

/// Passes frames in turns until one side ends: a frame from `browser` to `pipe`, then exactly one
/// frame from `pipe` to `browser_out`.
pub fn relay<B, O, P>(browser: &mut B, browser_out: &mut O, pipe: &mut P) -> Exit
where
    B: Read + ?Sized,
    O: Write + ?Sized,
    P: Read + Write + ?Sized,
{
    loop {
        let request = match read_frame(browser) {
            Ok(Some(frame)) => frame,
            Ok(None) => return Exit::BrowserClosed,
            Err(FrameError::Invalid) => return Exit::InvalidFrame,
            Err(FrameError::Io(error)) if is_closed(&error) => return Exit::BrowserClosed,
            Err(FrameError::Io(_)) => return Exit::Io,
        };
        match write_frame(pipe, &request) {
            Ok(()) => {}
            Err(error) if is_closed(&error) => return Exit::KryptrisClosed,
            Err(_) => return Exit::Io,
        }
        let reply = match read_frame(pipe) {
            Ok(Some(frame)) => frame,
            Ok(None) => return Exit::KryptrisClosed,
            Err(FrameError::Invalid) => return Exit::InvalidFrame,
            Err(FrameError::Io(error)) if is_closed(&error) => return Exit::KryptrisClosed,
            Err(FrameError::Io(_)) => return Exit::Io,
        };
        match write_frame(browser_out, &reply) {
            Ok(()) => {}
            Err(error) if is_closed(&error) => return Exit::BrowserClosed,
            Err(_) => return Exit::Io,
        }
    }
}

/// `\\.\pipe\<prefix><hex(SHA-256(appdata with ASCII letters in lower case))[0..32]>`, the same
/// name main computes (src/main/native/browser-pipe.ts). Only ASCII letters are lowered, so
/// both sides agree whatever Unicode tables their runtimes carry.
pub fn pipe_name(prefix: &str, appdata: &str) -> String {
    let lowered = appdata.to_ascii_lowercase();
    let digest = sha256::hex(&sha256::digest(lowered.as_bytes()));
    format!(r"\\.\pipe\{prefix}{}", &digest[..32])
}

/// `SECURITY_SQOS_PRESENT`: the next flag is a security quality of service.
pub const SECURITY_SQOS_PRESENT: u32 = 0x0010_0000;
/// `SECURITY_IDENTIFICATION` (`SecurityIdentification << 16`): the server may identify the
/// relay's user but not act as that user (ADR 0012, S1).
pub const SECURITY_IDENTIFICATION: u32 = 0x0001_0000;

/// How long the relay waits while every pipe instance is busy (it retries every 100 ms).
pub const BUSY_LIMIT: std::time::Duration = std::time::Duration::from_secs(2);

/// Opens the pipe for reading and writing at identification level. A busy pipe is retried for
/// `BUSY_LIMIT`; a missing one fails at once.
#[cfg(windows)]
pub fn open_pipe(name: &str) -> Result<std::fs::File, Exit> {
    use std::os::windows::fs::OpenOptionsExt;

    // ERROR_PIPE_BUSY
    const PIPE_BUSY: i32 = 231;
    const BUSY_STEP: std::time::Duration = std::time::Duration::from_millis(100);
    let deadline = std::time::Instant::now() + BUSY_LIMIT;
    loop {
        let opened = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .security_qos_flags(SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION)
            .open(name);
        match opened {
            Ok(file) => return Ok(file),
            Err(error) if error.raw_os_error() == Some(PIPE_BUSY) => {
                if std::time::Instant::now() >= deadline {
                    return Err(Exit::PipeBusy);
                }
                std::thread::sleep(BUSY_STEP);
            }
            Err(error) if error.kind() == ErrorKind::NotFound => return Err(Exit::PipeMissing),
            Err(_) => return Err(Exit::Io),
        }
    }
}

/// The whole relay: pipe name from `%APPDATA%`, open, then `relay` over stdin and stdout. The
/// standard library reads and writes pipes as raw bytes (no text mode).
#[cfg(windows)]
pub fn run() -> Exit {
    let Some(appdata) = std::env::var_os("APPDATA")
        .and_then(|value| value.into_string().ok())
        .filter(|value| !value.is_empty())
    else {
        return Exit::NoAppData;
    };
    let mut pipe = match open_pipe(&pipe_name(PIPE_PREFIX, &appdata)) {
        Ok(pipe) => pipe,
        Err(exit) => return exit,
    };
    relay(&mut io::stdin().lock(), &mut io::stdout().lock(), &mut pipe)
}

#[cfg(not(windows))]
pub fn run() -> Exit {
    Exit::Unsupported
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn frame(payload: &[u8]) -> Vec<u8> {
        let mut bytes = (payload.len() as u32).to_le_bytes().to_vec();
        bytes.extend_from_slice(payload);
        bytes
    }

    /// A pipe that answers each complete request frame with the next scripted reply and fails
    /// the test if the relay reads before it has written a whole frame (the turn rule).
    struct ScriptedPipe {
        replies: Vec<Vec<u8>>,
        written: Vec<u8>,
        requests: Vec<Vec<u8>>,
        current: Cursor<Vec<u8>>,
        ended: bool,
    }

    impl ScriptedPipe {
        fn new(replies: Vec<Vec<u8>>) -> Self {
            Self {
                replies,
                written: Vec::new(),
                requests: Vec::new(),
                current: Cursor::new(Vec::new()),
                ended: false,
            }
        }
    }

    impl Read for ScriptedPipe {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            let count = self.current.read(buf)?;
            if count > 0 || buf.is_empty() {
                return Ok(count);
            }
            // The previous reply is used up: the next one belongs to the request written since.
            if let Some(request) = read_frame(&mut Cursor::new(self.written.clone()))
                .ok()
                .flatten()
            {
                assert_eq!(self.written, frame(&request), "read before a whole frame");
                self.written.clear();
                self.requests.push(request);
            } else {
                panic!("the relay read from the pipe without writing a frame first");
            }
            if self.replies.is_empty() {
                self.ended = true;
                return Ok(0);
            }
            self.current = Cursor::new(self.replies.remove(0));
            self.current.read(buf)
        }
    }

    impl Write for ScriptedPipe {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.written.extend_from_slice(buf);
            Ok(buf.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn reads_and_writes_frames() {
        let mut input = Cursor::new([frame(b"{\"v\":1}"), frame(b"x")].concat());
        assert_eq!(read_frame(&mut input).unwrap().unwrap(), b"{\"v\":1}");
        assert_eq!(read_frame(&mut input).unwrap().unwrap(), b"x");
        assert!(read_frame(&mut input).unwrap().is_none());

        let mut out = Vec::new();
        write_frame(&mut out, b"abc").unwrap();
        assert_eq!(out, frame(b"abc"));
    }

    #[test]
    fn accepts_exactly_64_kib_and_refuses_more_before_allocating() {
        let largest = vec![7u8; MAX_FRAME_BYTES];
        let mut input = Cursor::new(frame(&largest));
        assert_eq!(
            read_frame(&mut input).unwrap().unwrap().len(),
            MAX_FRAME_BYTES
        );

        // Only the header: a reader that fails the test if more than the header is read.
        struct HeaderOnly([u8; 4], usize);
        impl Read for HeaderOnly {
            fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
                assert!(self.1 < 4, "read past the length");
                let count = buf.len().min(4 - self.1);
                buf[..count].copy_from_slice(&self.0[self.1..self.1 + count]);
                self.1 += count;
                Ok(count)
            }
        }
        for length in [65_537u32, u32::MAX, 0] {
            let mut reader = HeaderOnly(length.to_le_bytes(), 0);
            assert!(matches!(read_frame(&mut reader), Err(FrameError::Invalid)));
        }
        assert!(write_frame(&mut Vec::new(), &vec![0u8; MAX_FRAME_BYTES + 1]).is_err());
        assert!(write_frame(&mut Vec::new(), b"").is_err());
    }

    #[test]
    fn refuses_a_cut_off_frame() {
        assert!(matches!(
            read_frame(&mut Cursor::new(vec![5u8, 0])),
            Err(FrameError::Invalid)
        ));
        let mut cut = frame(b"hello");
        cut.pop();
        assert!(matches!(
            read_frame(&mut Cursor::new(cut)),
            Err(FrameError::Invalid)
        ));
    }

    #[test]
    fn relays_in_turns_until_the_browser_closes() {
        let mut browser = Cursor::new([frame(b"one"), frame(b"two")].concat());
        let mut out = Vec::new();
        let mut pipe = ScriptedPipe::new(vec![frame(b"re-one"), frame(b"re-two")]);
        assert_eq!(
            relay(&mut browser, &mut out, &mut pipe),
            Exit::BrowserClosed
        );
        assert_eq!(pipe.requests, vec![b"one".to_vec(), b"two".to_vec()]);
        assert_eq!(out, [frame(b"re-one"), frame(b"re-two")].concat());
    }

    #[test]
    fn ends_when_kryptris_closes_or_sends_an_invalid_frame() {
        let mut out = Vec::new();
        let mut pipe = ScriptedPipe::new(vec![]);
        assert_eq!(
            relay(&mut Cursor::new(frame(b"hello")), &mut out, &mut pipe),
            Exit::KryptrisClosed
        );
        assert!(pipe.ended && out.is_empty());

        let mut pipe = ScriptedPipe::new(vec![(70_000u32).to_le_bytes().to_vec()]);
        assert_eq!(
            relay(&mut Cursor::new(frame(b"hello")), &mut out, &mut pipe),
            Exit::InvalidFrame
        );
        assert!(out.is_empty());
    }

    #[test]
    fn ends_on_an_invalid_browser_frame_without_touching_the_pipe() {
        let mut pipe = ScriptedPipe::new(vec![frame(b"never")]);
        let mut out = Vec::new();
        let oversized = (MAX_FRAME_BYTES as u32 + 1).to_le_bytes().to_vec();
        assert_eq!(
            relay(&mut Cursor::new(oversized), &mut out, &mut pipe),
            Exit::InvalidFrame
        );
        assert!(pipe.written.is_empty() && pipe.requests.is_empty() && out.is_empty());
    }

    #[test]
    fn derives_the_pipe_name_like_main() {
        // Computed with node:crypto (tests/unit/browser-pipe.test.ts uses the same values).
        assert_eq!(
            pipe_name("kryptris-browser-", r"C:\Users\Tester\AppData\Roaming"),
            r"\\.\pipe\kryptris-browser-91f9c51f472ed1865385fefe93d8d213"
        );
        assert_eq!(
            pipe_name("kryptris-browser-", r"c:\USERS\tester\appdata\ROAMING"),
            r"\\.\pipe\kryptris-browser-91f9c51f472ed1865385fefe93d8d213"
        );
        // Only ASCII letters are lowered: Ö stays as it is.
        assert_eq!(
            pipe_name("kryptris-browser-", r"C:\Users\JÖRG\AppData\Roaming"),
            r"\\.\pipe\kryptris-browser-f763a69a06b19f329048b7c423767e62"
        );
    }

    #[test]
    fn uses_the_release_prefix_without_a_variant() {
        // Tests are built without KRYPTRIS_PIPE_PREFIX unless scripts/build-native.mjs sets it.
        if std::env::var_os("KRYPTRIS_PIPE_PREFIX").is_none() {
            assert_eq!(PIPE_PREFIX, "kryptris-browser-");
        }
    }
}
