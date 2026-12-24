import { createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { resolve } from 'node:path';
import { Engine } from './engine.ts';

export type ServeOptions = {
  file: string;
  args?: string[];
  port?: number;
  host?: string;
  timeout?: number;
  dev?: boolean;
  log?(text: string): void;
};
export type Running = { host: string; port: number; close(): Promise<void> };

export const LIMITS = {
  head: 16 * 1024,
  body: 64 * 1024,
  queue: 100,
  connections: 1000,
  boot: 5000,
  receive: 10_000,
  send: 10_000,
};
const END = Buffer.from('\r\n\r\n');

class Refused extends Error {
  status: number;

  constructor(status: number) {
    super(String(status));
    this.status = status;
  }
}

class Reader {
  got = Buffer.alloc(0);
  private socket: Socket;
  private ended = false;
  private wake = () => {};

  constructor(socket: Socket) {
    this.socket = socket;
    socket.on('data', (chunk: Buffer) => {
      this.got = Buffer.concat([this.got, chunk]);
      socket.pause();
      this.wake();
    });
    const end = () => {
      this.ended = true;
      this.wake();
    };
    socket.on('end', end);
    socket.on('close', end);
    socket.pause();
  }

  async until(enough: () => boolean): Promise<void> {
    while (!enough()) {
      if (this.ended) throw new Refused(400);
      await new Promise<void>((wake) => {
        this.wake = wake;
        this.socket.resume();
      });
    }
  }
}

const label = (head: Buffer) => {
  const [method = '', target = ''] = head.subarray(0, 200).toString('latin1').split(/\r?\n/, 1)[0].split(' ');
  return `${method} ${target}`.replace(/[^\x20-\x7e]/g, '?').trim() || '(읽을 수 없는 요청)';
};

function within<T>(work: Promise<T>, limit: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Refused(408)), limit);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function serve({ file, args = [], port, host = '127.0.0.1', timeout = 1000, dev = false, log = (text) => process.stdout.write(text) }: ServeOptions, limits = LIMITS): Promise<Running> {
  const engine = new Engine({ file: resolve(file), args, dev }, timeout, limits.boot, log);
  const wanted = await engine.start();
  const sockets = new Set<Socket>();
  let next = 1;

  const handle = async (socket: Socket): Promise<void> => {
    const id = next++;
    const started = performance.now();
    const reader = new Reader(socket);
    const gone = () => socket.destroyed;
    let line = '(읽을 수 없는 요청)';
    let status = 500;
    let sent: Uint8Array = new Uint8Array();
    try {
      const deadline = performance.now() + limits.receive;
      const receive = (enough: () => boolean) => within(reader.until(enough), Math.max(0, deadline - performance.now()));
      const cut = () => reader.got.indexOf(END);
      await receive(() => cut() >= 0 || reader.got.length > limits.head);
      const end = cut();
      line = label(reader.got);
      if (end < 0 || end > limits.head) throw new Refused(431);
      if (engine.waiting >= limits.queue) throw new Refused(503);
      const head = Uint8Array.from(reader.got.subarray(0, end));
      const opened = await engine.ask(id, { kind: 'open', head }, gone);
      if (opened.kind !== 'opened') throw new Refused(opened.status);
      if (opened.size > limits.body) throw new Refused(413);
      const start = end + END.length;
      const full = () => reader.got.length >= start + opened.size;
      if (opened.ahead.length && !full()) socket.write(opened.ahead);
      await receive(full);
      const body = Uint8Array.from(reader.got.subarray(start, start + opened.size));
      const answered = await engine.ask(id, { kind: 'answer', head, body, date: new Date().toUTCString() }, gone);
      if (answered.kind !== 'answered') throw new Refused(answered.kind === 'refused' ? answered.status : 500);
      if (answered.error) log(`${answered.error}\n`);
      ({ status, bytes: sent } = answered);
    } catch (err) {
      if (!reader.got.length) return void socket.destroy();
      status = err instanceof Refused ? err.status : 500;
      sent = engine.refusals.get(status) ?? engine.refusals.get(500) ?? sent;
    }
    if (gone()) return;
    socket.setTimeout(limits.send, () => socket.destroy());
    socket.end(sent);
    socket.resume();
    log(`${line} ${status} ${Math.round(performance.now() - started)}ms\n`);
  };

  const server = createServer({ allowHalfOpen: true }, (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    void handle(socket);
  });
  server.maxConnections = limits.connections;
  try {
    await new Promise<void>((ready, fail) => {
      server.once('error', fail);
      server.listen(port ?? wanted, host, ready);
    });
  } catch (err) {
    await engine.close();
    throw err;
  }
  return {
    host,
    port: (server.address() as AddressInfo).port,
    close: async () => {
      const closed = new Promise<void>((done) => server.close(() => done()));
      await engine.close();
      for (const socket of sockets) socket.destroy();
      await closed;
    },
  };
}
