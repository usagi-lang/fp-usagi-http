import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import pkg from '../package.json' with { type: 'json' };

const cli = new URL('../src/cli.ts', import.meta.url).pathname;
const example = (name: string) => new URL(`../examples/${name}.yaha`, import.meta.url).pathname;
const folder = mkdtempSync(join(tmpdir(), 'usagi-http-cli-'));
after(() => rmSync(folder, { recursive: true, force: true }));

function start(...args: string[]) {
  const child = spawn(process.execPath, [cli, ...args], { cwd: folder });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.on('data', (chunk) => { err += chunk; });
  const ended = new Promise<{ code: number | null; out: string; err: string }>((done) => child.on('close', (code) => done({ code, out, err })));
  const address = async () => {
    for (let k = 0; k < 200; k++) {
      const found = out.match(/http:\/\/[^ ]+/);
      if (found) return found[0];
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error(`${out}${err}`);
  };
  return { child, ended, address };
}

describe('ura-http', () => {
  test('버전과 도움말', async () => {
    assert.equal((await start('--version').ended).out, `${pkg.version}\n`);
    const [help, empty] = await Promise.all([start('--help').ended, start().ended]);
    assert.ok(help.out.includes('사용법:'));
    assert.deepEqual([help.code, empty.code], [0, 1]);
  });

  test('서버를 실행하고 Ctrl+C로 끝낸다', async () => {
    const server = start(example('hello'), '--port', '0');
    assert.equal(await (await fetch(await server.address())).text(), '우라! 야하!');
    server.child.kill('SIGINT');
    const { code, out, err } = await server.ended;
    assert.deepEqual([code, err], [0, '']);
    assert.match(out, /^http:\/\/127\.0\.0\.1:\d+ 에서 듣고 있어! 끝내려면 Ctrl\+C\nGET \/ 200 \d+ms\n$/);
  });

  test('틀린 옵션, 없는 파일, 쓰고 있는 포트', async () => {
    const taken = createServer().listen(0, '127.0.0.1');
    await new Promise((done) => taken.once('listening', done));
    const { port } = taken.address() as AddressInfo;
    const cases: [string[], RegExp][] = [
      [['nope.yaha'], /'nope\.yaha' 파일을 못 찾았어/],
      [[example('hello'), '--port', 'yaha'], /--port에는 0부터 65535까지의 정수를/],
      [[example('hello'), '--timeout', '0'], /--timeout에는 1부터/],
      [[example('hello'), '--yaha'], /모르는 옵션이 있대!/],
      [[example('hello'), '--port', String(port)], new RegExp(`${port}번 포트는 다른 프로그램이 쓰고 있대!`)],
      [['check'], /파일을 적어 줘!/],
    ];
    const seen = await Promise.all(cases.map(([args]) => start(...args).ended));
    seen.forEach(({ code, err }, k) => {
      assert.equal(code, 1);
      assert.match(err, /^하아\? 하아\? /);
      assert.match(err, cases[k][1]);
    });
    taken.close();
  });

  test('check는 http 모듈 안까지 보고, test는 포트 없이 테스트를 실행한다', async () => {
    const wrong = join(folder, 'wrong.yaha');
    writeFileSync(wrong, '미야아아 유후 우 야 야푸푸푸푸푸 이야하!!\n미이이야하 야앗 우 우이\n푸루! 야하! 야하!!\n');
    writeFileSync(join(folder, '우랏.yaha'), '푸루야 이 유후후후후후후\n');
    const right = join(folder, 'right.yaha');
    writeFileSync(right, '미야아아 우 야푸푸푸푸푸 우랏\n푸루! 우- 유후 야하! 유후 야하!! 우이 유후 야하!! 유후 야하! 우이\n');
    const [bad, good, failed, passed] = await Promise.all([start('check', wrong), start('check', right, example('router')), start('test', wrong), start('test', right)].map(({ ended }) => ended));
    assert.match(bad.err, /'야앗'에 넘긴 함수는 매개변수가 1개여야 하는데 2개네!/);
    assert.deepEqual([bad.code, good.code, good.err, failed.code, passed.code], [1, 0, '', 1, 0]);
    assert.equal(passed.out, `야하! ${right} 테스트 통과!\n`);
  });
});
