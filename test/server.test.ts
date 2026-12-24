import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, serve } from '../src/server.ts';
import type { Running, ServeOptions } from '../src/server.ts';

const folder = mkdtempSync(join(tmpdir(), 'usagi-http-'));
const running = new Set<Running>();
after(async () => {
  await Promise.all([...running].map((server) => server.close()));
  rmSync(folder, { recursive: true, force: true });
});

const lines = (...rows: string[]) => rows.join('\n') + '\n';
const example = (name: string) => new URL(`../examples/${name}.yaha`, import.meta.url).pathname;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const TWO_HUNDRED = '푸리리릿 야하!!!!!!!!!! 야하!!!!!!!!!!!!!!!!!!!!';
const COUNT = lines(
  '미야아아 유후 야 유후 야 유후 야 유후 우 야 야푸푸푸푸푸 이야하!',
  '미야아아 유후 우라 야 야푸푸푸푸푸 이야하!!',
  '미야아아 유후 우라라 야 야푸푸푸푸푸 이야하!!!',
  '',
  '우라-야하! 하아! 우라라라',
  '푸루야 하아- 우라라라',
  '하아?',
  '',
  '우라-야하! 하아아! 우라라라 우라라라라',
  `푸루 우라라- 우라라라라 우이 푸루야 유후 푸릿 우라라라 야하! 유후 우라- ${TWO_HUNDRED} 미이야하 푸릿 우라라라 야하! 우이`,
  '푸루야 하아- 우라라라',
  '하아아?',
  '',
  '푸루야 우- 야하 야하 하아아',
);

async function open(file: string, options: Partial<ServeOptions> = {}, limits: Partial<typeof LIMITS> = {}) {
  const log: string[] = [];
  const server = await serve({ file, port: 0, log: (text) => log.push(text), ...options }, { ...LIMITS, ...limits });
  running.add(server);
  const url = `http://127.0.0.1:${server.port}`;
  const send = async (path = '/', init: RequestInit = {}) => {
    const response = await fetch(url + path, init);
    return `${response.status} ${await response.text()}`;
  };
  const raw = (parts: (string | Buffer)[], { end = false, pause = 15 } = {}) =>
    new Promise<string>((done) => {
      const socket = connect(server.port, '127.0.0.1');
      const got: Buffer[] = [];
      socket.on('data', (chunk) => got.push(chunk));
      socket.on('error', () => {});
      socket.on('close', () => done(Buffer.concat(got).toString()));
      void (async () => {
        for (const part of parts) {
          socket.write(part);
          await wait(pause);
        }
        if (end) socket.end();
      })();
    });
  return { server, send, raw, log, url };
}

function write(name: string, source: string): string {
  const path = join(folder, `${name}.yaha`);
  writeFileSync(path, source);
  return path;
}

const answering = (response: string) =>
  lines('미야아아 유후 우 야 야푸푸푸푸푸 이야하!', '미야아아 유후 우라 야 야푸푸푸푸푸 이야하!!', '', `푸루야 우- 야하 우라-야하! 우라라 하! 푸루야 ${response} 하?`);

describe('예제', () => {
  test('hello', async () => {
    const { send } = await open(example('hello'));
    assert.equal(await send(), '200 우라! 야하!');
  });

  test('router: 길, 직접 쓴 길, 앞뒤로 붙인 미들웨어', async () => {
    const { send, url } = await open(example('router'));
    assert.equal(await send('/echo', { method: 'POST', body: '하야 라우 é😀' }), '200 😀é 우라 야하');
    assert.deepEqual(await Promise.all(['/square/12', '/square/-3', '/square/abc', '/square', '/nope', '/echo'].map((path) => send(path))), ['200 144', '200 9', '400 정수를 적어 주세요.', '404 ', '404 ', '404 ']);
    for (const path of ['/', '/nope']) assert.equal((await fetch(url + path)).headers.get('x-powered-by'), 'usagi');
  });

  test('guard: 처리 함수를 부르지 않고 돌려보내는 미들웨어', async () => {
    const { send } = await open(example('guard'));
    assert.equal(await send(), '401 열쇠가 필요합니다.');
    assert.equal(await send('/', { headers: { 'X-Key': 'usagi' } }), '200 들어오세요!');
  });

  test('counter: 동시에 온 요청도 하나씩 세고 상태를 이어 간다', async () => {
    const { send } = await open(example('counter'));
    const seen = await Promise.all(Array.from({ length: 30 }, () => send()));
    assert.deepEqual(seen.map((text) => Number(text.slice(4))).sort((a, b) => a - b), Array.from({ length: 30 }, (_, k) => k + 1));
  });
});

describe('소켓', () => {
  const HOST = 'Host: x\r\n';

  test('응답의 모양', async () => {
    const { raw } = await open(example('hello'));
    const answer = await raw([`GET / HTTP/1.1\r\n${HOST}\r\n`]);
    assert.match(answer, /^HTTP\/1\.1 200 \r\ncontent-length: 15\r\ncontent-type: text\/plain; charset=utf-8\r\ndate: \w{3}, \d\d \w{3} \d{4} [\d:]{8} GMT\r\nconnection: close\r\n\r\n우라! 야하!$/);
    assert.match(await raw([`HEAD / HTTP/1.1\r\n${HOST}\r\n`]), /content-length: 15\r\n[\s\S]*\r\n\r\n$/);
  });

  test('여러 조각으로 나뉘어 와도 읽고, 글자 중간에서 잘려도 된다', async () => {
    const { raw } = await open(example('router'));
    const body = Buffer.from('야하');
    const answer = await raw(['POST /ec', 'ho HTTP/1.1\r', `\n${HOST}Content-Length: 6\r\n\r`, '\n', body.subarray(0, 2), body.subarray(2)]);
    assert.ok(answer.endsWith('\r\n\r\n하야'), answer);
  });

  test('Expect: 100-continue에 먼저 답한다', async () => {
    const { raw } = await open(example('router'));
    const answer = await raw([`POST /echo HTTP/1.1\r\n${HOST}Content-Length: 2\r\nExpect: 100-continue\r\n\r\n`, 'ab']);
    assert.match(answer, /^HTTP\/1\.1 100 Continue\r\n\r\nHTTP\/1\.1 200 /);
    assert.ok(answer.endsWith('ba'));
  });

  test('잘못된 요청은 처리 함수를 부르지 않고 거절한다', async () => {
    const { raw, send, log } = await open(write('count', COUNT));
    const cases: [number, string | Buffer][] = [
      [400, 'GET / HTTP/1.1\r\n\r\n'],
      [400, `GET / HTTP/1.1\r\n${HOST}${HOST}\r\n`],
      [400, `GET / HTTP/1.1\r\n${HOST}X : 1\r\n\r\n`],
      [400, `GET / HTTP/1.1\r\n${HOST}X: 1\r\n 2\r\n\r\n`],
      [400, `GET / HTTP/1.1\r\n${HOST}X: 1\nY: 2\r\n\r\n`],
      [400, `POST / HTTP/1.1\r\n${HOST}Content-Length: 1\r\nContent-Length: 5\r\n\r\nabcde`],
      [400, `POST / HTTP/1.1\r\n${HOST}Content-Length: +5\r\n\r\nabcde`],
      [400, `GET /%zz HTTP/1.1\r\n${HOST}\r\n`],
      [400, '\x16\x03\x01\x02\r\n\r\n'],
      [400, Buffer.concat([Buffer.from(`POST / HTTP/1.1\r\n${HOST}Content-Length: 2\r\n\r\n`), Buffer.from([0xe2, 0x82])])],
      [413, `POST / HTTP/1.1\r\n${HOST}Content-Length: 65537\r\n\r\n`],
      [413, `POST / HTTP/1.1\r\n${HOST}Content-Length: ${'9'.repeat(400)}\r\n\r\n`],
      [431, `GET / HTTP/1.1\r\n${HOST}X: ${'a'.repeat(17_000)}\r\n\r\n`],
      [501, `BREW / HTTP/1.1\r\n${HOST}\r\n`],
      [501, `POST / HTTP/1.1\r\n${HOST}Transfer-Encoding: chunked\r\n\r\n0\r\n\r\n`],
      [505, `GET / HTTP/1.0\r\n${HOST}\r\n`],
    ];
    const seen = await Promise.all(cases.map(([, text]) => raw([text])));
    assert.deepEqual(seen.map((answer) => Number(answer.split(' ')[1])), cases.map(([status]) => status));
    assert.equal(await send(), '200 1');
    assert.ok(log.every((line) => /^[\x20-\x7e가-힣ㄱ-ㅎ…]*\n$/.test(line)), JSON.stringify(log));
  });

  test('본문이 모자란 채 끊기거나 너무 오래 걸리면 기다리지 않는다', async () => {
    const { raw, send } = await open(example('hello'), {}, { receive: 200 });
    const start = `POST / HTTP/1.1\r\n${HOST}Content-Length: 9\r\n\r\nabc`;
    const [ended, slow, head] = await Promise.all([raw([start], { end: true }), raw([start]), raw(['GET / HT'])]);
    assert.deepEqual([ended, slow, head].map((answer) => answer.split(' ')[1]), ['400', '408', '408']);
    assert.equal(await send(), '200 우라! 야하!');
  });

  test('아무것도 보내지 않은 연결은 답도 기록도 없이 닫는다', async () => {
    const { raw, log } = await open(example('hello'), {}, { receive: 150 });
    assert.deepEqual(await Promise.all([raw([], { end: true }), raw([])]), ['', '']);
    assert.deepEqual(log, []);
  });

  test('본문 한도까지는 받는다', async () => {
    const { send } = await open(example('router'), { timeout: 5000 });
    const body = '우'.repeat(21_845);
    assert.equal(await send('/echo', { method: 'POST', body }), `200 ${body}`);
  });
});

describe('실행', () => {
  test('끝나지 않는 요청만 500이고, 기다리던 요청은 이어서 처리한다', async () => {
    const { send, log } = await open(write('count', COUNT), { timeout: 300 });
    assert.equal(await send(), '200 1');
    assert.equal(await send(), '200 2');
    const loop = send('/', { method: 'POST', body: 'x' });
    await wait(50);
    const waiting = await Promise.all([send(), send(), send()]);
    assert.equal((await loop).slice(0, 3), '500');
    assert.deepEqual(waiting.sort(), ['200 1', '200 2', '200 3']);
    assert.ok(log.some((line) => line.includes('300ms를 넘겨서 멈췄어') && line.includes('상태는 처음으로')));
  });

  test('밀린 요청이 너무 많으면 503', async () => {
    const { send } = await open(write('count', COUNT), { timeout: 400 }, { queue: 2 });
    const loop = send('/', { method: 'POST', body: 'x' });
    await wait(80);
    const waiting = await Promise.all(Array.from({ length: 6 }, () => send()));
    assert.equal((await loop).slice(0, 3), '500');
    const refused = waiting.filter((text) => text.startsWith('503'));
    assert.ok(refused.length > 0 && refused.length < 6, waiting.join(' | '));
  });

  test('처리 함수의 오류는 500이고, 내용은 로그와 --dev에서만 보인다', async () => {
    const file = write('broken', answering('유후후 우이'));
    const [plain, dev] = await Promise.all([open(file), open(file, { dev: true })]);
    assert.equal(await plain.send(), '500 서버에서 오류가 났습니다.');
    assert.match(await dev.send(), /^500 하아\? 하아\? \(broken\.yaha 4줄 \d+칸\) '유후후'\.\.\. 빈 리스트에는 첫 원소가 없어!/);
    assert.ok(plain.log.some((line) => line.includes('빈 리스트에는 첫 원소가 없어!')));
  });

  test('응답의 모양이 틀리면 무엇이 틀렸는지 알려 준다', async () => {
    const cases: [string, string][] = [
      ['야하!', '[상태 코드, 헤더, 본문] 모양이어야 한대!'],
      ['우라- 야하! 우이', '200부터 599까지의 정수여야 한대!'],
      [`유후 ${TWO_HUNDRED} 유후 우이 유후 우이 우이`, '헤더는 딕셔너리여야 한대!'],
      [`유후 ${TWO_HUNDRED} 유후 피야야 우랏 우이 피야 유후 우이 우이`, '헤더 이름과 값은 문자열이어야'],
      [`우라- ${TWO_HUNDRED} 야하!!!`, '본문은 문자열이어야 한대!'],
    ];
    await Promise.all(
      cases.map(async ([response, message], k) => {
        const { send } = await open(write(`wrong${k}`, answering(response)), { dev: true });
        const answer = await send();
        assert.ok(answer.startsWith('500 하아? 하아? ') && answer.includes(message), answer);
      }),
    );
  });

  test('처리 함수의 출력, 인자, 같은 폴더의 모듈', async () => {
    write('우랏', '푸루야 이 유후후후후후후\n');
    const file = write('print', answering(`우라- ${TWO_HUNDRED} 야푸푸푸푸푸 우랏`).replace('푸루야 우라-', '미이이이이이야하 유후후 야푸푸푸푸 푸루야 우라-').replace('야푸푸푸푸푸 우랏', '후으으응 유후후 야푸푸푸푸 야푸푸푸푸푸 우랏'));
    const { send, log } = await open(file, { args: ['라우'] });
    assert.equal(await send(), '200 우라');
    assert.equal(log[0], '라우\n');
    assert.match(log[1], /^GET \/ 200 \d+ms\n$/);
  });

  test('서버 파일이 잘못되면 띄우지 않고 이유를 알려 준다', async () => {
    const server = (port: string, handle: string) => lines('미야아아 유후 우 야 야푸푸푸푸푸 이야하!', `푸루야 우- ${port} ${handle}`);
    const cases: [string, RegExp][] = [
      ['미이이야하 야하!\n', /bad0\.yaha에서 서버가 안 나왔대!/],
      ['미이이야하 우\n', /\(bad1\.yaha 1줄 7칸\) '우'\.\.\. 처음 보는 변수래!/],
      [server('우이', '이 푸릿'), /포트는 0부터 65535까지의 정수여야/],
      [server('이야하!', '이 유후후'), /포트는 0부터 65535까지의 정수여야/],
      [server('야하', '야하!'), /함수가 와야 한대!/],
      [server('야하', '이 푸릿'), /처리 함수는 매개변수가 1개여야 하는데 2개네!/],
      ['우라-야하! 하아! 우\n푸루야 하아- 우\n하아?\n푸루야 하아- 야하\n', /0\.3초가 지나도 안 끝나서 멈췄어!/],
    ];
    await Promise.all(cases.map(([source, message], k) => assert.rejects(open(write(`bad${k}`, source), {}, { boot: k === 6 ? 300 : 5000 }), message)));
  });

  test('닫으면 포트를 놓고, 처리하던 요청도 정리한다', async () => {
    const { server, send } = await open(write('count', COUNT), { timeout: 5000 });
    const loop = send('/', { method: 'POST', body: 'x' }).catch(() => 'closed');
    await wait(50);
    const started = performance.now();
    await server.close();
    assert.notEqual((await loop).slice(0, 3), '200');
    assert.ok(performance.now() - started < 1500);
    await assert.rejects(send());
  });
});
