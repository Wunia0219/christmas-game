import { copyFile, mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { createActivity, serveApi } from './activity.mjs';
import { activityDocument, productionWorkerOrigin } from './activity-environment.mjs';

const root = new URL('../', import.meta.url);
const [mode, portArgument, environment = 'test'] = process.argv.slice(2);
const dist = new URL(mode === 'cloud' ? '.cloud-site/' : 'dist/', root);
const files = new Map([
  ['index.html', 'index.html'],
  ['game.html', 'index.html'],
  ['vendor/pixi.mjs', 'node_modules/pixi.js/dist/pixi.min.mjs'],
  ['vendor/archivo-black.woff2', 'node_modules/@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff2'],
  ['vendor/space-mono.woff2', 'node_modules/@fontsource/space-mono/files/space-mono-latin-400-normal.woff2'],
  ['vendor/space-mono-bold.woff2', 'node_modules/@fontsource/space-mono/files/space-mono-latin-700-normal.woff2'],
  ['vendor/pixi-license.txt', 'node_modules/pixi.js/LICENSE'],
  ['vendor/archivo-black-license.txt', 'node_modules/@fontsource/archivo-black/LICENSE'],
  ['vendor/space-mono-license.txt', 'node_modules/@fontsource/space-mono/LICENSE'],
]);

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
};

async function* walk(base, directory) {
  const entries = await readdir(new URL(directory, base), { withFileTypes: true });
  for (const entry of entries) {
    const path = directory + entry.name;
    if (entry.isDirectory()) yield* walk(base, path + '/');
    else if (entry.isFile()) yield path;
  }
}

// Keep the editable masters in the repository. Ship only assets used by this player.
const masters = new Set(['assets/backgrounds/lobby-dongshi-winter.webp', 'assets/sprites/intro-gift-unwrapping.webp',
  ...['walk','warm-hands','watch-snow'].map(name => 'assets/sprites/deer/' + name + '.webp')]);
for (const directory of ['src/', 'assets/']) {
  for await (const path of walk(root, directory)) {
    if (!masters.has(path) && Object.hasOwn(types, extname(path))) files.set(path, path);
  }
}

async function findSource(file) {
  const source = files.get(file);
  if (source || mode !== 'dev' || !Object.hasOwn(types, extname(file))) return source;
  const directory = ['src/', 'assets/'].find((directory) => file.startsWith(directory));
  if (!directory) return;
  // 本機開發期間新增的檔案也能直接載入。
  for await (const path of walk(root, directory)) {
    if (path === file) {
      files.set(file, path);
      return path;
    }
  }
}

if (mode === 'build' || mode === 'cloud') {
  if (mode === 'cloud') {
    files.set('admin/index.html', 'scripts/admin.html');
    files.set('admin.js', 'scripts/admin.js');
    files.set('admin-login.js', 'cloud/admin-login.js');
  }
  for (const [file, source] of files) {
    const destination = new URL(file, dist);
    await mkdir(new URL('.', destination), { recursive: true });
    await copyFile(new URL(source, root), destination);
  }
  // 全部複製成功後才清除舊版輸出。
  for (const directory of ['src/', 'assets/', 'vendor/']) {
    for await (const path of walk(dist, directory)) {
      if (!files.has(path) && Object.hasOwn(types, extname(path))) await unlink(new URL(path, dist));
    }
  }
  if (mode === 'build') {
    const redirects = new URL('_redirects', dist);
    if (process.env.CLOUD_API_ORIGIN) {
      const origin = new URL(process.env.CLOUD_API_ORIGIN);
      if (origin.href !== productionWorkerOrigin + '/') throw Error('Netlify requires the production activity Worker');
      await writeFile(redirects, '/api/* ' + origin.origin + '/api/:splat 200!\n/admin ' + origin.origin + '/admin/ 302\n');
    } else {
      await unlink(redirects).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  console.log('Built', dist.pathname);
} else if (mode === 'dev' || mode === 'preview') {
  const port = Number(portArgument ?? 4276);
  activityDocument(environment);
  const activity = createActivity(undefined, undefined, undefined, { environment });
  const server = createServer(async (request, response) => {
    if (!['127.0.0.1', 'localhost'].some((host) => request.headers.host === host + ':' + port)) {
      response.writeHead(403).end();
      return;
    }
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (pathname.startsWith('/api/')) return serveApi(request, response, activity, pathname);
    if (pathname === '/admin') {
      response.writeHead(302, { Location: '/admin/', 'Cache-Control': 'no-store' }).end();
      return;
    }
    try {
      if (pathname === '/admin/' || pathname === '/admin.js') {
        const script = pathname === '/admin.js';
        const body = await readFile(new URL(script ? 'admin.js' : 'admin.html', import.meta.url));
        response.writeHead(200, { 'Content-Type': script ? types['.js'] : types['.html'], 'Cache-Control': 'no-store',
          'X-Frame-Options': 'DENY' }).end(body);
        return;
      }
      // Local-only visual performance fixture. Neither route is copied to a build.
      if (pathname === '/__profile.js') {
        response.writeHead(200, { 'Content-Type': types['.js'], 'Cache-Control': 'no-store' });
        response.end(await readFile(new URL('./game-profile.js', import.meta.url)));
        return;
      }
      const profiling = pathname === '/__profile';
      const file = pathname === '/' || profiling ? 'index.html' : pathname.slice(1);
      const source = await findSource(file);
      if (!source) {
        response.writeHead(404).end();
        return;
      }
      const body = await readFile(new URL(mode === 'dev' ? source : `dist/${file}`, root));
      response.writeHead(200, { 'Content-Type': types[extname(file)], 'Cache-Control': 'no-store' });
      response.end(profiling ? body.toString().replace('./src/activity/gate.js', '/__profile.js') : body);
    } catch (error) {
      console.error(error.message);
      response.writeHead(500).end('Cannot read game files. Run npm install and, for preview, npm run build.');
    }
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`玩家 http://127.0.0.1:${port}/\n活動管理 http://127.0.0.1:${port}/admin/`);
  });
}
