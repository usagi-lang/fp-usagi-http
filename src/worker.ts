import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { Session, UsagiError, arity, explain, isFunction, show, toValue } from '@usagi-lang/fp-usagi';
import type { Func, List, Value } from '@usagi-lang/fp-usagi';
import { MODULES, RECEIVE, SEND, SERVER } from './modules.ts';

export type Setup = { file: string; args: string[]; dev: boolean };
export type Message = { id: number; head: Uint8Array } & ({ kind: 'open' } | { kind: 'answer'; body: Uint8Array; date: string });
export type Reply =
  | { kind: 'log'; text: string }
  | { kind: 'ready'; port: number; refusals: Map<number, Uint8Array> }
  | { kind: 'failed'; message: string }
  | { kind: 'refused'; id: number; status: number }
  | { kind: 'opened'; id: number; size: number; ahead: Uint8Array }
  | { kind: 'answered'; id: number; status: number; bytes: Uint8Array; error?: string };

const REFUSALS: [number, string][] = [
  [400, '잘못된 요청입니다.'],
  [408, '요청을 다 받기 전에 시간이 지났습니다.'],
  [413, '본문이 너무 큽니다.'],
  [431, '요청 머리가 너무 큽니다.'],
  [500, '서버에서 오류가 났습니다.'],
  [501, '지원하지 않는 요청입니다.'],
  [503, '요청이 너무 많습니다. 잠시 뒤에 다시 보내 주세요.'],
  [505, 'HTTP/1.1만 지원합니다.'],
];

const WRONG = [
  '',
  '응답은 [상태 코드, 헤더, 본문] 모양이어야 한대!',
  '응답의 상태 코드는 200부터 599까지의 정수여야 한대!',
  "응답의 헤더는 딕셔너리여야 한대! 헤더가 없으면 '피야'를 쓰면 돼.",
  '응답의 헤더 이름과 값은 문자열이어야 하고, 줄바꿈처럼 헤더에 쓸 수 없는 글자는 안 된대!',
  "응답의 본문은 문자열이어야 한대! 정수라면 '미이야하'로 문자열로 바꾸면 돼.",
];

const { file, args, dev } = workerData as Setup;
const port = parentPort!;
const reply = (message: Reply) => port.postMessage(message);
let pending = '';

function flush(): void {
  if (pending) reply({ kind: 'log', text: pending });
  pending = '';
}

function items(value: Value): Value[] {
  const found: Value[] = [];
  for (let list = value as List; list.kind === 'cons'; list = list.tail) found.push(list.head);
  return found;
}

const bytes = (value: Value) => Uint8Array.from(items(value), Number);
const brief = (value: Value) => {
  const text = show(value);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
};

const session = new Session({
  write: (text) => { pending += text; },
  read: () => -1,
  args,
  hosts: MODULES,
  load: (name) => {
    try {
      return readFileSync(join(dirname(file), name), 'utf8');
    } catch (err) {
      if ((err as { code?: string }).code === 'ENOENT') return null;
      throw err;
    }
  },
  warn: ({ message }) => { pending += `${message}\n`; },
  peek: ({ text, pos }) => { pending += `(${pos.file ?? basename(file)} ${pos.line}줄 ${pos.col}칸) ${text}\n`; },
});

const module = (number: number) => items(session.run(`푸루야 야푸푸푸푸푸 이야하${'!'.repeat(number)}\n`)) as Func[];
const [begin, fill] = module(RECEIVE);
const [check, render, failure] = module(SEND);
const [view, call] = module(SERVER);

function start(): { port: number; state: Value; handle: Func; count: Value } {
  const name = basename(file);
  const [where, state, handle, count] = items(session.invoke(view, [session.run(readFileSync(file, 'utf8'), name)]));
  if (where === undefined) throw new UsagiError(`${name}에서 서버가 안 나왔대! 맨 위에서 '푸루야'로 http 모듈의 서버를 반환하면 돼`);
  if (typeof where !== 'bigint' || where < 0n || where > 65535n) throw new UsagiError(`포트는 0부터 65535까지의 정수여야 하는데 ${brief(where)}... 이건 아니래!`);
  if (!isFunction(handle)) throw new UsagiError(`처리 함수 자리에 ${brief(handle)}... 함수가 와야 한대!`);
  if (arity(handle) !== Number(count)) throw new UsagiError(`처리 함수는 매개변수가 ${count}개여야 하는데 ${arity(handle)}개네!`);
  return { port: Number(where), state, handle, count };
}

function answer(head: Value[], body: Uint8Array, date: string, server: ReturnType<typeof start>): { status: number; bytes: Uint8Array; error?: string } | null {
  const [, , , request, bare] = head;
  const [filled] = items(session.invoke(fill, [request, toValue([...body])]));
  if (filled === undefined) return null;
  const when = toValue(date);
  try {
    const [state, response] = items(session.invoke(call, [server.count, server.handle, server.state, filled]));
    if (response === undefined) throw new UsagiError('상태 서버의 처리 함수는 [새 상태, 응답]을 반환해야 한대!');
    const wrong = Number(session.invoke(check, [response]));
    if (wrong) throw new UsagiError(`${WRONG[wrong]} 나온 응답은 ${brief(response)}`);
    const sent = bytes(session.invoke(render, [response, bare, when]));
    server.state = state;
    return { status: Number(items(response)[0]), bytes: sent };
  } catch (err) {
    if (!(err instanceof UsagiError)) throw err;
    const error = explain(err);
    const shown = dev ? error : REFUSALS.find(([status]) => status === 500)![1];
    return { status: 500, bytes: bytes(session.invoke(failure, [500n, toValue(shown), when])), error };
  }
}

function serve(server: ReturnType<typeof start>): void {
  port.on('message', (message: Message) => {
    const { id } = message;
    const head = items(session.invoke(begin, [toValue([...message.head])]));
    const [status, size, ahead] = head;
    if (status !== 0n) return reply({ kind: 'refused', id, status: Number(status) });
    if (message.kind === 'open') return reply({ kind: 'opened', id, size: Number(size), ahead: bytes(ahead) });
    const answered = answer(head, message.body, message.date, server);
    flush();
    if (answered) reply({ kind: 'answered', id, ...answered });
    else reply({ kind: 'refused', id, status: 400 });
  });
}

try {
  const server = start();
  flush();
  serve(server);
  const refusals = new Map(REFUSALS.map(([status, text]) => [status, bytes(session.invoke(failure, [toValue(status), toValue(text), toValue('')]))]));
  reply({ kind: 'ready', port: server.port, refusals });
} catch (err) {
  flush();
  if (!(err instanceof UsagiError)) throw err;
  reply({ kind: 'failed', message: explain(err) });
}

