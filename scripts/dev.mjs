import { spawn } from 'node:child_process';

/** Runs the Parley server (:8787) and Vite G2 app (:5173) concurrently with prefixed logs. */
const TARGETS = [
  { name: 'server', command: 'npm --prefix server run dev' },
  { name: 'app', command: 'npm --prefix app run dev' },
];

const managed = [];
let shuttingDown = false;

function pipePrefixed(stream, prefix, writer) {
  if (!stream) return;
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        writer.write(`[${prefix}] ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      writer.write(`[${prefix}] ${buffer}\n`);
      buffer = '';
    }
  });
}

function shutdown(exitCode) {
  if (shuttingDown) return;
  shuttingDown = true;

  for (const { child } of managed) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }

  setTimeout(() => {
    for (const { child } of managed) {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
    }
    process.exit(exitCode);
  }, 800).unref();
}

for (const target of TARGETS) {
  const child = spawn(target.command, {
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  managed.push({ name: target.name, child });

  pipePrefixed(child.stdout, target.name, process.stdout);
  pipePrefixed(child.stderr, target.name, process.stderr);

  child.on('exit', (code) => {
    if (!shuttingDown) {
      process.stderr.write(`[${target.name}] exited with code ${code ?? 1}; stopping Parley workspace.\n`);
      shutdown(code && code !== 0 ? code : 0);
    }
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
