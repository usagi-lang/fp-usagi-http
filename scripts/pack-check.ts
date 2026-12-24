import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from '../package.json' with { type: 'json' };

type Packed = { filename: string; size: number; files: { path: string }[] };

const root = fileURLToPath(new URL('..', import.meta.url));
const shell = process.platform === 'win32';
const lines = (...rows: string[]) => rows.join('\n') + '\n';

function npm(args: string[], cwd: string): string {
  return execFileSync('npm', args, { cwd, encoding: 'utf8', shell, stdio: ['ignore', 'pipe', 'pipe'] });
}

function expected(): string[] {
  const built = readdirSync(join(root, 'src')).flatMap((file) => ['js', 'd.ts'].map((kind) => `lib/${file.replace(/\.ts$/, `.${kind}`)}`));
  const modules = readdirSync(join(root, 'yaha')).map((file) => `yaha/${file}`);
  return [...built, ...modules, 'CHANGELOG.md', 'LICENSE', 'README.md', 'package.json'].sort();
}

const work = mkdtempSync(join(tmpdir(), 'usagi-http-pack-'));
try {
  const [packed] = JSON.parse(npm(['pack', '--json', '--pack-destination', work], root)) as Packed[];
  const files = packed.files.map((file) => file.path).sort();
  const want = expected();
  assert.deepEqual(
    { extra: files.filter((file) => !want.includes(file)), missing: want.filter((file) => !files.includes(file)) },
    { extra: [], missing: [] },
    '패키지 파일 목록이 다릅니다. lib/에 지난 빌드의 파일이 남아 있다면 lib/을 지우고 다시 실행하세요.',
  );

  const app = join(work, 'app');
  mkdirSync(app);
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'pack-check', private: true, type: 'module' }));
  npm(['install', '--prefer-offline', '--no-audit', '--no-fund', join(work, packed.filename)], app);
  copyFileSync(join(root, 'examples/hello.yaha'), join(app, 'hello.yaha'));

  assert.equal(npm(['exec', '--offline', '--', 'ura-http', '--version'], app).trim(), pkg.version, 'ura-http --version');
  assert.equal(npm(['exec', '--offline', '--', 'ura-http', 'check', 'hello.yaha'], app), '', 'ura-http check');

  const server = spawn(process.execPath, [join(app, 'node_modules', pkg.name, 'lib/cli.js'), 'hello.yaha', '--port', '0'], { cwd: app });
  const address = await new Promise<string>((done, fail) => {
    server.stdout.once('data', (chunk) => done(String(chunk).match(/http:\/\/\S+/)![0]));
    server.stderr.once('data', (chunk) => fail(new Error(String(chunk))));
  });
  assert.equal(await (await fetch(address)).text(), '우라! 야하!', 'ura-http hello.yaha');
  server.kill();

  writeFileSync(
    join(app, 'host.js'),
    lines(
      `import { serve } from '${pkg.name}';`,
      "const running = await serve({ file: 'hello.yaha', port: 0, log: () => {} });",
      'console.log(await (await fetch(`http://${running.host}:${running.port}`)).text());',
      'await running.close();',
    ),
  );
  assert.equal(execFileSync(process.execPath, ['host.js'], { cwd: app, encoding: 'utf8' }), '우라! 야하!\n', `import from ${pkg.name}`);

  writeFileSync(join(app, 'types.ts'), lines(`import { MODULES, serve } from '${pkg.name}';`, `import type { Running } from '${pkg.name}';`, "export const running: Promise<Running> = serve({ file: 'hello.yaha' });", 'export const count: number = MODULES.length;'));
  writeFileSync(join(app, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'nodenext', target: 'es2022', lib: ['es2022'], types: [], strict: true, noEmit: true }, include: ['types.ts'] }));
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', app], { encoding: 'utf8' });

  console.log(`패키지 확인 통과: ${packed.filename} (파일 ${files.length}개, ${(packed.size / 1024).toFixed(1)}kB)`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
