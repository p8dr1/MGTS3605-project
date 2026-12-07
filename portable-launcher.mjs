import { spawn } from 'node:child_process';
import path from 'node:path';

const root = import.meta.dirname;
const server = spawn(process.execPath, ['--env-file-if-exists=.env', 'server.mjs'], {
  cwd: root,
  env: process.env,
  windowsHide: true,
  stdio: ['inherit', 'pipe', 'pipe'],
});
let opened = false;
let output = '';
server.stdout.on('data', chunk => {
  process.stdout.write(chunk);
  output = (output + chunk).slice(-4000);
  const match = output.match(/HyperLearn local: (http:\/\/127\.0\.0\.1:\d+)/);
  if (match && !opened) {
    opened = true;
    console.log('\nKeep this window open while using HyperKnow. Press Ctrl+C to stop.');
    if (process.env.HYPERKNOW_NO_BROWSER !== '1') {
      const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', match[1]], {
        detached: true, windowsHide: true, stdio: 'ignore',
      });
      browser.on('error', () => console.log('Please open the URL above in your browser.'));
      browser.unref();
    }
  }
});
server.stderr.on('data', chunk => {
  process.stderr.write(chunk);
  if (String(chunk).includes('EADDRINUSE')) {
    console.error('\nThe port is already in use. Close the earlier HyperKnow window and try again.');
  }
});
server.on('error', err => {
  console.error('Unable to start:', err.message);
  process.exitCode = 1;
});
server.on('close', code => { process.exitCode = code ?? 0; });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.kill());
}
