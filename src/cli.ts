#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { Session, UsagiError, check, explain } from '@usagi-lang/fp-usagi';
import { Stopped } from './engine.ts';
import { MODULES } from './modules.ts';
import { serve } from './server.ts';
import pkg from '../package.json' with { type: 'json' };

const USAGE = `우사기랭 HTTP ${pkg.version} — 우라-야하!

사용법:
  ura-http <파일.yaha> [인자…]   서버를 띄움 (인자는 '야푸푸푸푸'로 받음)
  ura-http check <파일.yaha…>    실행하지 않고 오류와 경고를 찾음 (오류가 있으면 1로 끝남)
  ura-http test <파일.yaha…>     포트를 열지 않고 실행해서 '푸루!'로 쓴 확인을 돌림 (틀리면 1로 끝남)
  ura-http --version             버전 보기

옵션:
  --port <번호>      파일에 적은 포트 대신 쓸 포트 (0이면 빈 포트를 고름)
  --host <주소>      연결을 받을 주소 (기본 127.0.0.1)
  --timeout <ms>     요청 하나를 처리할 시간 (기본 1000)
  --dev              오류 내용을 응답 본문에도 보여 줌`;

function whole(name: string, text: string | undefined, most: number, least = 0): number | undefined {
  if (text === undefined) return undefined;
  const value = Number(text);
  if (/^\d+$/.test(text) && value >= least && value <= most) return value;
  throw new Stopped(`하아? 하아? --${name}에는 ${least}부터 ${most}까지의 정수를 쓰면 돼. '${text}'... 이건 아니래!`);
}

const neighbor = (file: string) => (name: string) => {
  const path = join(dirname(file), name);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
};

function inspect(files: string[]): number {
  let failed = false;
  for (const file of files) {
    const locate = (name: string) => join(dirname(file), name);
    for (const { kind, message } of check(readFileSync(file, 'utf8'), { file, hosts: MODULES, load: neighbor(file), locate })) {
      console.error(message);
      failed ||= kind === 'error';
    }
  }
  return failed ? 1 : 0;
}

function verify(files: string[]): number {
  let failed = false;
  for (const file of files) {
    const session = new Session({
      write: (text) => process.stdout.write(text),
      read: () => -1,
      hosts: MODULES,
      load: neighbor(file),
      warn: ({ message }) => console.error(message),
      peek: ({ text, pos }) => console.error(`(${pos.file ?? file} ${pos.line}줄 ${pos.col}칸) ${text}`),
    });
    try {
      session.run(readFileSync(file, 'utf8'), basename(file));
      console.log(`야하! ${file} 확인 끝!`);
    } catch (err) {
      if (!(err instanceof UsagiError)) throw err;
      console.error(explain(err));
      failed = true;
    }
  }
  return failed ? 1 : 0;
}

function explained(err: unknown): string {
  if (err instanceof Stopped) return err.message;
  const { code, path, port, message } = err as { code?: string; path?: string; port?: number; message: string };
  if (code === 'ENOENT') return `하아? 하아? '${path}' 파일을 못 찾았어... 경로를 다시 볼까?`;
  if (code === 'EADDRINUSE') return `하아? 하아? ${port}번 포트는 다른 프로그램이 쓰고 있대! --port로 다른 번호를 골라 보자`;
  if (code === 'EACCES') return `하아? 하아? ${port}번 포트는 열 수 없대... 1024보다 큰 번호를 골라 보자`;
  if (code?.startsWith('ERR_PARSE_ARGS')) return `하아? 하아? 모르는 옵션이 있대! ura-http --help로 쓰는 법을 볼 수 있어`;
  return `하아? 하아? ${message}`;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: 'string' },
      host: { type: 'string' },
      timeout: { type: 'string' },
      dev: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  const [first, ...rest] = positionals;
  if (values.version) return console.log(pkg.version);
  if (values.help || !first) {
    console.log(USAGE);
    process.exitCode = values.help ? 0 : 1;
    return;
  }
  if (first === 'check' || first === 'test') {
    if (!rest.length) throw new Stopped(`하아? 하아? 파일을 적어 줘! ura-http ${first} server.yaha처럼 쓰면 돼`);
    process.exitCode = first === 'check' ? inspect(rest) : verify(rest);
    return;
  }
  readFileSync(first);
  const running = await serve({
    file: first,
    args: rest,
    port: whole('port', values.port, 65535),
    timeout: whole('timeout', values.timeout, 600_000, 1),
    host: values.host,
    dev: values.dev,
  });
  console.log(`http://${running.host.includes(':') ? `[${running.host}]` : running.host}:${running.port} 에서 듣고 있어! 끝내려면 Ctrl+C`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void running.close());
}

main().catch((err: unknown) => {
  console.error(explained(err));
  process.exitCode = 1;
});
