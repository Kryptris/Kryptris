//! The named-pipe server of the browser bridge (ADR 0012), in place of libuv/`node:net`: only the
//! user of the Kryptris process and SYSTEM may open the pipe, remote clients are rejected, and a
//! name that another process holds already is reported as squatted instead of shared.
//!
//! - `pipeStart(name, onEvent)` creates the first instance (`FILE_FLAG_FIRST_PIPE_INSTANCE`) and
//!   starts the accept thread; at most four instances exist at once. Every connection gets its
//!   own thread, which owns the instance and does all of its overlapped I/O.
//! - Frames are a 4-byte little-endian length plus 1 to 65,536 bytes. The length is checked
//!   before anything is allocated. `onEvent` gets `{ kind: 'open' | 'frame' | 'close' | 'error',
//!   connId, data, reason }` through a weak threadsafe function, so it never keeps Node alive.
//! - Turns (ADR 0012): Kryptris answers each frame with exactly one `pipeSend` and sends nothing
//!   unsolicited. A frame that arrives before the answer to the previous one closes the
//!   connection (`out-of-turn`), so at most one frame per connection waits for JavaScript.
//! - `pipeClose` ends a connection once the client has had its answer: the write finishes and
//!   the client closes its end, or two seconds pass; then the instance is disconnected.
//!   `pipeStop` cancels all I/O, waits for every thread and returns promptly, also while a
//!   client waits for an answer.
//! - Every instance is disconnected before it is closed (win32/pipe.rs), so a client that keeps
//!   its handle holds neither an instance nor the name.
//!
//! Errors are codes only: `invalid-argument`, `already-running`, `squatted`, `not-running`,
//! `not-connected`, `out-of-turn`, `thread-failed` or `windows-error:0x<code>`. Close reasons:
//! `local`, `remote`, `stopped`, `invalid-frame`, `out-of-turn` or `windows-error:0x<code>`.

use std::collections::HashMap;
use std::iter;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use napi::bindgen_prelude::{Buffer, Function};
use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};
use napi::{Error, Status};
use napi_derive::napi;

use crate::win32::pipe::{Code, Completion, Event, Instance, Security, wait_any};

const MAX_INSTANCES: u32 = 4;
const MAX_FRAME_BYTES: usize = 65_536;
const HEADER_BYTES: usize = 4;
/// The pipe's buffer quota in each direction: one whole frame.
const BUFFER_BYTES: u32 = (MAX_FRAME_BYTES + HEADER_BYTES) as u32;
/// How long `pipeClose` waits for the answer to be written and for the client to close its end
/// before it disconnects the instance.
const CLOSE_LINGER_LIMIT: Duration = Duration::from_secs(2);
/// How long the accept thread waits before it tries again when Windows still counts four
/// instances of the name.
const BUSY_RETRY: Duration = Duration::from_millis(250);
const NAME_PREFIX: &str = r"\\.\pipe\";
const MAX_NAME_SUFFIX: usize = 100;

const ERROR_ACCESS_DENIED: Code = 5;
const ERROR_BROKEN_PIPE: Code = 109;
const ERROR_PIPE_BUSY: Code = 231;
const ERROR_NO_DATA: Code = 232;
const ERROR_PIPE_NOT_CONNECTED: Code = 233;
const ERROR_OPERATION_ABORTED: Code = 995;

/// What JavaScript receives for every event of the server.
#[napi(object, object_from_js = false)]
pub struct PipeEvent {
    /// `open`, `frame`, `close` or `error`.
    pub kind: String,
    /// The connection; 0 for `error`, which concerns the server.
    pub conn_id: u32,
    /// The payload of a `frame`, without the length prefix; empty otherwise.
    pub data: Buffer,
    /// Why a connection closed or the server stopped accepting (`close`, `error`); empty
    /// otherwise.
    pub reason: String,
}

/// An event on its way from a server thread to the JavaScript thread.
enum Message {
    Open(u32),
    Frame(u32, Vec<u8>),
    Close(u32, String),
    Error(String),
}

impl Message {
    fn into_event(self) -> PipeEvent {
        let (kind, conn_id, data, reason) = match self {
            Self::Open(id) => ("open", id, Vec::new(), String::new()),
            Self::Frame(id, data) => ("frame", id, data, String::new()),
            Self::Close(id, reason) => ("close", id, Vec::new(), reason),
            Self::Error(reason) => ("error", 0, Vec::new(), reason),
        };
        PipeEvent {
            kind: kind.into(),
            conn_id,
            data: Buffer::from(data),
            reason,
        }
    }
}

/// Weak: a running server never keeps the Node event loop alive.
type Sink = ThreadsafeFunction<Message, (), PipeEvent, Status, false, true, 0>;

/// What the JavaScript thread asks of one connection.
#[derive(Default)]
struct Request {
    /// A frame arrived and its answer is still due.
    awaiting_answer: bool,
    /// The answer, framed, until the connection thread starts writing it.
    outgoing: Option<Vec<u8>>,
    /// `pipeClose` was called.
    close: bool,
    /// The connection thread has finished.
    closed: bool,
}

struct Control {
    /// Auto-reset; set after every change of `request`.
    wake: Event,
    request: Mutex<Request>,
}

struct Connection {
    control: Arc<Control>,
    thread: Option<JoinHandle<()>>,
}

struct State {
    /// Instances that exist (listening or connected). Changed only together with creating or
    /// closing one, under this lock: when it is 0, none of ours exists, and the next one is
    /// created as the first instance again.
    instances: u32,
    next_id: u32,
    connections: HashMap<u32, Connection>,
}

struct Shared {
    name: Vec<u16>,
    security: Security,
    /// Manual-reset; set once by `pipeStop`.
    stop: Event,
    /// Auto-reset; set whenever an instance was closed.
    instance_closed: Event,
    sink: Sink,
    state: Mutex<State>,
}

struct Server {
    shared: Arc<Shared>,
    accept: Option<JoinHandle<()>>,
}

static SERVER: Mutex<Option<Server>> = Mutex::new(None);

/// A panic never happens while a lock is held; should one have, the data is still consistent
/// enough to stop the server.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn failure(code: &str) -> Error {
    Error::new(Status::GenericFailure, code.to_owned())
}

fn windows_code(code: Code) -> String {
    format!("windows-error:0x{code:08x}")
}

fn close_reason(code: Code) -> String {
    match code {
        ERROR_BROKEN_PIPE | ERROR_NO_DATA | ERROR_PIPE_NOT_CONNECTED => "remote".into(),
        ERROR_OPERATION_ABORTED => "stopped".into(),
        code => windows_code(code),
    }
}

/// `\\.\pipe\` plus 1 to 100 characters of `a-z`, `0-9` and `-`.
fn valid_name(name: &str) -> bool {
    name.strip_prefix(NAME_PREFIX).is_some_and(|suffix| {
        (1..=MAX_NAME_SUFFIX).contains(&suffix.len())
            && suffix
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    })
}

impl Shared {
    fn emit(&self, message: Message) {
        // Fails only once Node has torn the function down (quitting); then nobody listens.
        let _ = self
            .sink
            .call(message, ThreadsafeFunctionCallMode::NonBlocking);
    }

    fn stopping(&self) -> bool {
        matches!(wait_any(&[&self.stop], Some(Duration::ZERO)), Ok(Some(0)))
    }

    /// Creates an instance, as the first instance when none of ours exists.
    fn create_instance(&self, state: &mut State) -> Result<Instance, (Code, bool)> {
        let first = state.instances == 0;
        let instance = Instance::create(
            &self.name,
            first,
            MAX_INSTANCES,
            BUFFER_BYTES,
            &self.security,
        )
        .map_err(|code| (code, first))?;
        state.instances += 1;
        Ok(instance)
    }

    fn close_instance(&self, mut instance: Instance) {
        // Cancelling waits for pending I/O; that happens outside the lock.
        instance.cancel();
        let mut state = lock(&self.state);
        drop(instance);
        state.instances = state.instances.saturating_sub(1);
        drop(state);
        self.instance_closed.set();
    }
}

/// Starts the server on `name`; `onEvent` receives every event. Exported as `pipeStart()`.
#[napi]
pub fn pipe_start(name: String, on_event: Function<'_, PipeEvent, ()>) -> napi::Result<()> {
    if !valid_name(&name) {
        return Err(failure("invalid-argument"));
    }
    let mut server = lock(&SERVER);
    if server.is_some() {
        return Err(failure("already-running"));
    }
    let to_error = |code: Code| failure(&windows_code(code));
    let security = Security::current_user_only().map_err(to_error)?;
    let stop = Event::new(true).map_err(to_error)?;
    let instance_closed = Event::new(false).map_err(to_error)?;
    let sink = on_event
        .build_threadsafe_function::<Message>()
        .callee_handled::<false>()
        .weak::<true>()
        .build_callback(|context| Ok(context.value.into_event()))?;
    let shared = Arc::new(Shared {
        name: name.encode_utf16().chain(iter::once(0)).collect(),
        security,
        stop,
        instance_closed,
        sink,
        state: Mutex::new(State {
            instances: 0,
            next_id: 1,
            connections: HashMap::new(),
        }),
    });
    let first =
        shared
            .create_instance(&mut lock(&shared.state))
            .map_err(|(code, _)| match code {
                // Someone else holds the name: never share it, never fall back (ADR 0012).
                ERROR_ACCESS_DENIED | ERROR_PIPE_BUSY => failure("squatted"),
                code => to_error(code),
            })?;
    let worker = Arc::clone(&shared);
    let accept = thread::Builder::new()
        .name("kryptris-pipe-accept".into())
        .spawn(move || accept_loop(&worker, first))
        .map_err(|_| failure("thread-failed"))?;
    *server = Some(Server {
        shared,
        accept: Some(accept),
    });
    Ok(())
}

/// Queues `data` as the answer to the last frame of `connId`. Exported as `pipeSend()`.
#[napi]
pub fn pipe_send(conn_id: u32, data: Buffer) -> napi::Result<()> {
    let length = data.len();
    if length == 0 || length > MAX_FRAME_BYTES {
        return Err(failure("invalid-argument"));
    }
    let control = connection(conn_id)?.ok_or_else(|| failure("not-connected"))?;
    let mut request = lock(&control.request);
    if request.closed || request.close {
        return Err(failure("not-connected"));
    }
    if !request.awaiting_answer || request.outgoing.is_some() {
        return Err(failure("out-of-turn"));
    }
    let mut frame = Vec::with_capacity(HEADER_BYTES + length);
    frame.extend_from_slice(&(length as u32).to_le_bytes());
    frame.extend_from_slice(&data);
    request.outgoing = Some(frame);
    request.awaiting_answer = false;
    drop(request);
    control.wake.set();
    Ok(())
}

/// Closes `connId` once its answer is written; unknown or closed connections, and a stopped
/// server, are ignored. Exported as `pipeClose()`.
#[napi]
pub fn pipe_close(conn_id: u32) {
    if let Ok(Some(control)) = connection(conn_id) {
        lock(&control.request).close = true;
        control.wake.set();
    }
}

/// Stops the server: closes every instance and waits for every thread. Events still queued
/// for JavaScript arrive afterwards. Exported as `pipeStop()`.
#[napi]
pub fn pipe_stop() {
    let Some(mut server) = lock(&SERVER).take() else {
        return;
    };
    server.shared.stop.set();
    if let Some(accept) = server.accept.take() {
        let _ = accept.join();
    }
    let threads: Vec<JoinHandle<()>> = lock(&server.shared.state)
        .connections
        .drain()
        .filter_map(|(_, connection)| connection.thread)
        .collect();
    for thread in threads {
        let _ = thread.join();
    }
}

/// The control of a connection; `Ok(None)` if the server runs but does not know it.
fn connection(conn_id: u32) -> napi::Result<Option<Arc<Control>>> {
    let server = lock(&SERVER);
    let Some(server) = server.as_ref() else {
        return Err(failure("not-running"));
    };
    let state = lock(&server.shared.state);
    Ok(state
        .connections
        .get(&conn_id)
        .map(|connection| Arc::clone(&connection.control)))
}

enum Accepted {
    Client,
    /// The client left before the connection was complete.
    Gone,
    Stop,
    Failed(Code),
}

fn accept_loop(shared: &Arc<Shared>, first: Instance) {
    let mut next = Some(first);
    loop {
        reap(shared);
        let mut instance = match next.take() {
            Some(instance) => instance,
            None => match next_instance(shared) {
                Ok(Some(instance)) => instance,
                Ok(None) => return,
                Err(reason) => {
                    shared.emit(Message::Error(reason));
                    return;
                }
            },
        };
        match accept(shared, &mut instance) {
            Accepted::Client => spawn_connection(shared, instance),
            Accepted::Gone => shared.close_instance(instance),
            Accepted::Stop => {
                shared.close_instance(instance);
                return;
            }
            Accepted::Failed(code) => {
                shared.close_instance(instance);
                shared.emit(Message::Error(windows_code(code)));
                return;
            }
        }
    }
}

/// The next listening instance once fewer than four exist; None when stopping.
fn next_instance(shared: &Shared) -> Result<Option<Instance>, String> {
    loop {
        if shared.stopping() {
            return Ok(None);
        }
        let mut retry = None;
        {
            let mut state = lock(&shared.state);
            if state.instances < MAX_INSTANCES {
                match shared.create_instance(&mut state) {
                    Ok(instance) => return Ok(Some(instance)),
                    Err((ERROR_ACCESS_DENIED | ERROR_PIPE_BUSY, true)) => {
                        return Err("squatted".into());
                    }
                    // Windows counts more instances than we do (one of ours is not gone yet,
                    // or another process of this user made one): not fatal, try again.
                    Err((ERROR_PIPE_BUSY, false)) => retry = Some(BUSY_RETRY),
                    Err((code, _)) => return Err(windows_code(code)),
                }
            }
        }
        match wait_any(&[&shared.stop, &shared.instance_closed], retry) {
            Ok(Some(0)) => return Ok(None),
            Ok(_) => {}
            Err(code) => return Err(windows_code(code)),
        }
    }
}

fn accept(shared: &Shared, instance: &mut Instance) -> Accepted {
    match instance.begin_connect() {
        Ok(true) => return Accepted::Client,
        Ok(false) => {}
        Err(ERROR_NO_DATA) => return Accepted::Gone,
        Err(code) => return Accepted::Failed(code),
    }
    loop {
        match wait_any(&[&shared.stop, instance.read_event()], None) {
            Ok(Some(1)) => {}
            Ok(_) => return Accepted::Stop,
            Err(code) => return Accepted::Failed(code),
        }
        match instance.finish_read() {
            None => {}
            Some(Completion { result: Ok(_), .. }) => return Accepted::Client,
            Some(Completion {
                result: Err(ERROR_NO_DATA),
                ..
            }) => return Accepted::Gone,
            Some(Completion {
                result: Err(code), ..
            }) => return Accepted::Failed(code),
        }
    }
}

/// Joins the threads of connections that have ended.
fn reap(shared: &Shared) {
    let finished: Vec<JoinHandle<()>> = {
        let mut state = lock(&shared.state);
        let ended: Vec<u32> = state
            .connections
            .iter()
            .filter(|(_, connection)| {
                connection
                    .thread
                    .as_ref()
                    .is_none_or(JoinHandle::is_finished)
            })
            .map(|(&id, _)| id)
            .collect();
        ended
            .into_iter()
            .filter_map(|id| state.connections.remove(&id)?.thread)
            .collect()
    };
    for thread in finished {
        let _ = thread.join();
    }
}

fn spawn_connection(shared: &Arc<Shared>, instance: Instance) {
    let Ok(wake) = Event::new(false) else {
        shared.close_instance(instance);
        return;
    };
    let control = Arc::new(Control {
        wake,
        request: Mutex::new(Request::default()),
    });
    // The lock is held until the connection is registered, so `pipeSend` finds it as soon as
    // JavaScript has seen its `open` event.
    let mut state = lock(&shared.state);
    let id = state.next_id;
    state.next_id = state.next_id.checked_add(1).unwrap_or(1);
    let worker = Arc::clone(shared);
    let worker_control = Arc::clone(&control);
    let spawned = thread::Builder::new()
        .name("kryptris-pipe-connection".into())
        .spawn(move || serve(&worker, &worker_control, id, instance));
    match spawned {
        Ok(thread) => {
            state.connections.insert(
                id,
                Connection {
                    control,
                    thread: Some(thread),
                },
            );
        }
        Err(_) => {
            // The closure, and with it the instance, was dropped by `spawn`.
            state.instances = state.instances.saturating_sub(1);
            drop(state);
            shared.instance_closed.set();
        }
    }
}

fn serve(shared: &Shared, control: &Control, id: u32, mut instance: Instance) {
    shared.emit(Message::Open(id));
    let reason = run(shared, control, id, &mut instance);
    lock(&control.request).closed = true;
    shared.close_instance(instance);
    shared.emit(Message::Close(id, reason));
}

enum Part {
    Header,
    Body,
}

/// The I/O of one connection until it ends; the close reason.
fn run(shared: &Shared, control: &Control, id: u32, instance: &mut Instance) -> String {
    let mut part = Part::Header;
    let mut received = 0usize;
    if let Err((code, _)) = instance.begin_read(vec![0; HEADER_BYTES], 0) {
        return close_reason(code);
    }
    loop {
        let signalled = {
            let mut events = vec![&shared.stop, &control.wake, instance.read_event()];
            if instance.writing() {
                events.push(instance.write_event());
            }
            wait_any(&events, None)
        };
        match signalled {
            Ok(Some(0)) => return "stopped".into(),
            Ok(Some(1)) => {
                if let Err(code) = start_answer(control, instance) {
                    return close_reason(code);
                }
                if lock(&control.request).close {
                    return finish_close(shared, instance);
                }
            }
            Ok(Some(2)) => {
                let Some(Completion { result, buffer }) = instance.finish_read() else {
                    continue;
                };
                let count = match result {
                    Ok(count) => count,
                    Err(code) => return close_reason(code),
                };
                received += count;
                if received < buffer.len() {
                    if let Err((code, _)) = instance.begin_read(buffer, received) {
                        return close_reason(code);
                    }
                    continue;
                }
                let next = match part {
                    Part::Header => {
                        let length = buffer
                            .first_chunk::<HEADER_BYTES>()
                            .map_or(0, |header| u32::from_le_bytes(*header) as usize);
                        if length == 0 || length > MAX_FRAME_BYTES {
                            return "invalid-frame".into();
                        }
                        part = Part::Body;
                        vec![0; length]
                    }
                    Part::Body => {
                        {
                            let mut request = lock(&control.request);
                            if request.awaiting_answer {
                                return "out-of-turn".into();
                            }
                            request.awaiting_answer = true;
                        }
                        shared.emit(Message::Frame(id, buffer));
                        part = Part::Header;
                        vec![0; HEADER_BYTES]
                    }
                };
                received = 0;
                if let Err((code, _)) = instance.begin_read(next, 0) {
                    return close_reason(code);
                }
            }
            Ok(Some(_)) => {
                let Some(Completion { result, buffer }) = instance.finish_write() else {
                    continue;
                };
                match result {
                    Ok(count) if count == buffer.len() => {}
                    Ok(_) => return windows_code(ERROR_BROKEN_PIPE),
                    Err(code) => return close_reason(code),
                }
                if let Err(code) = start_answer(control, instance) {
                    return close_reason(code);
                }
            }
            Ok(None) => {}
            Err(code) => return windows_code(code),
        }
    }
}

/// Starts writing the queued answer, unless a write is still running (it starts after that one).
fn start_answer(control: &Control, instance: &mut Instance) -> Result<(), Code> {
    if instance.writing() {
        return Ok(());
    }
    let Some(frame) = lock(&control.request).outgoing.take() else {
        return Ok(());
    };
    instance.begin_write(frame).map_err(|(code, _)| code)
}

/// `pipeClose`: lets a running write finish, then waits until the client has closed its end or
/// sent anything more (the read ends), all within CLOSE_LINGER_LIMIT. Disconnecting at once
/// would drop an answer the client has not read yet. Afterwards the caller disconnects and
/// closes the instance.
fn finish_close(shared: &Shared, instance: &mut Instance) -> String {
    let deadline = Instant::now() + CLOSE_LINGER_LIMIT;
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        let writing = instance.writing();
        let signalled = if writing {
            wait_any(&[&shared.stop, instance.write_event()], Some(left))
        } else {
            wait_any(&[&shared.stop, instance.read_event()], Some(left))
        };
        match signalled {
            Ok(Some(0)) => return "stopped".into(),
            Ok(Some(_)) if writing => {
                if let Some(Completion {
                    result: Err(code), ..
                }) = instance.finish_write()
                {
                    return close_reason(code);
                }
            }
            Ok(Some(_)) => {
                if instance.finish_read().is_some() {
                    break;
                }
            }
            // Time is up or the wait failed: dropping the instance cancels what still runs.
            Ok(None) | Err(_) => break,
        }
    }
    "local".into()
}
