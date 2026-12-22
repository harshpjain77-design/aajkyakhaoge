const { spawn } = require('child_process');

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const server = spawn(npmCmd, ['--prefix', 'server', 'run', 'dev'], {
  stdio: 'inherit',
  env: process.env,
  shell: process.platform === 'win32', // current Node versions refuse to start npm.cmd without it
});

const client = spawn(npmCmd, ['--prefix', 'client', 'run', 'dev'], {
  stdio: 'inherit',
  env: process.env,
  shell: process.platform === 'win32', // current Node versions refuse to start npm.cmd without it
});

function shutdown(signal) {
  if (!server.killed) server.kill(signal);
  if (!client.killed) client.kill(signal);
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.on('exit', (code) => {
  if (code && code !== 0) shutdown('SIGTERM');
});
client.on('exit', (code) => {
  if (code && code !== 0) shutdown('SIGTERM');
});
