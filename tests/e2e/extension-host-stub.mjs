// The Native Messaging host of tests/e2e/extension.spec.ts in place of kryptris-browser-host:
// Chromium starts it (through the shell script the test writes) and it passes the frames between
// stdin/stdout and the fake pipe of the test, like the relay passes them to the named pipe. It
// parses nothing. Exit codes as the relay: 0 the browser closed stdin, 1 Kryptris closed the
// pipe, 2 no pipe. Every start and exit is appended to the log file the test reads.
import { appendFileSync } from 'node:fs';
import net from 'node:net';

const [socketPath, logFile] = process.argv.slice(2);
const log = (line) => appendFileSync(logFile, `${line}\n`);
const exit = (code) => {
  log(`exit ${code}`);
  process.exit(code);
};

log(`start ${process.argv[4] ?? ''}`);
const socket = net.connect(socketPath);
socket.once('error', () => exit(2));
socket.once('connect', () => {
  socket.removeAllListeners('error');
  socket.on('error', () => exit(1));
  socket.on('close', () => exit(1));
  socket.pipe(process.stdout);
  process.stdin.pipe(socket);
  process.stdin.on('end', () => exit(0));
});
