import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/studio/', ['studio/studio.html', 'text/html; charset=utf-8']],
  ['/studio/studio.css', ['studio/studio.css', 'text/css; charset=utf-8']],
  ['/samples/desk.json', ['samples/desk.json', 'application/json; charset=utf-8']],
]);
for (const name of ['profile', 'scan', 'input', 'practice', 'journal', 'ui']) {
  publicFiles.set('/src/' + name + '.js', ['src/' + name + '.js', 'text/javascript; charset=utf-8']);
}
const training = {
  config: ['profile'],
  engine: ['scan', 'input', 'practice'],
  trace: ['journal'],
  trainer: ['ui'],
};
for (const [module, files] of Object.entries(training)) {
  for (const file of files) {
    const path = 'src/' + module + '/' + file + '.js';
    publicFiles.set('/' + path, [path, 'text/javascript; charset=utf-8']);
  }
}
const studio = {
  browser: ['studio', 'dom', 'shelf', 'planning', 'briefing', 'rehearsal'],
  shelf: ['record', 'library', 'transfer'],
  plan: ['grid', 'budget', 'rehearsal'],
  handout: ['material', 'export'],
  workshop: ['state', 'planning'],
};
for (const [module, files] of Object.entries(studio)) {
  for (const file of files) {
    const path = 'studio/' + module + '/' + file + '.js';
    publicFiles.set('/' + path, [path, 'text/javascript; charset=utf-8']);
  }
}
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';

createServer(async (request, response) => {
  const path = request.url.split('?')[0];
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, {Allow: 'GET, HEAD'}).end();
    return;
  }
  const entry = publicFiles.get(path);
  if (!entry) {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const [file, type] = entry;
    const content = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, {
      'Content-Type': type,
      'Content-Length': content.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }).end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end('Could not read the app');
  }
}).listen(port, host, () => console.log('SwitchScan · http://' + host + ':' + port));
