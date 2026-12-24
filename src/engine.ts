import { extname } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Message, Reply, Setup } from './worker.ts';

type Answer = Extract<Reply, { id: number }>;
type Work = Message extends infer M ? (M extends Message ? Omit<M, 'id'> : never) : never;
type Job = { message: Message; gone(): boolean; resolve(answer: Answer): void; reject(err: Error): void };

export class Stopped extends Error {}

export class Engine {
  refusals = new Map<number, Uint8Array>();
  private setup: Setup;
  private timeout: number;
  private limit: number;
  private log: (text: string) => void;
  private worker: Worker | null = null;
  private booting: Promise<number> | null = null;
  private queue: Job[] = [];
  private active: Job | null = null;
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(setup: Setup, timeout: number, limit: number, log: (text: string) => void) {
    this.setup = setup;
    this.timeout = timeout;
    this.limit = limit;
    this.log = log;
  }

  get waiting(): number {
    return this.queue.length;
  }

  start(): Promise<number> {
    return (this.booting ??= this.boot().catch((err) => {
      this.booting = null;
      throw err;
    }));
  }

  ask(id: number, work: Work, gone: () => boolean): Promise<Answer> {
    return new Promise((resolve, reject) => {
      this.queue.push({ message: { id, ...work } as Message, gone, resolve, reject });
      void this.pump();
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    clearTimeout(this.timer);
    for (const job of this.queue.splice(0)) job.reject(new Stopped('서버를 닫았습니다.'));
    this.active?.reject(new Stopped('서버를 닫았습니다.'));
    this.active = null;
    await this.worker?.terminate();
  }

  private boot(): Promise<number> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL(`./worker${extname(new URL(import.meta.url).pathname)}`, import.meta.url), { workerData: this.setup });
      const fail = (message: string) => {
        clearTimeout(slow);
        void worker.terminate();
        reject(new Stopped(message));
      };
      const slow = setTimeout(() => fail(`하아? 하아? 서버 파일이 ${this.limit / 1000}초가 지나도 안 끝나서 멈췄어! 맨 위에 끝나지 않는 코드가 있는지 볼까?`), this.limit);
      this.worker = worker;
      worker.on('message', (reply: Reply) => {
        if (reply.kind === 'log') return this.log(reply.text);
        if (reply.kind === 'failed') return fail(reply.message);
        if (reply.kind === 'ready') {
          clearTimeout(slow);
          this.refusals = reply.refusals;
          return resolve(reply.port);
        }
        if (worker === this.worker) this.settle((job) => job.resolve(reply));
      });
      worker.on('error', (err) => {
        fail(err.message);
        if (worker === this.worker) this.halt(`하아? 서버가 멈춰 버렸어... ${err.message}`);
      });
    });
  }

  private async pump(): Promise<void> {
    if (this.active || this.closed) return;
    const job = this.queue.shift();
    if (!job) return;
    this.active = job;
    if (job.gone()) return this.settle((lost) => lost.reject(new Stopped('연결이 끊겼습니다.')));
    try {
      await this.start();
    } catch (err) {
      return this.settle((lost) => lost.reject(err as Error));
    }
    if (this.active !== job) return;
    this.timer = setTimeout(() => this.halt(`하아? 요청 하나가 ${this.timeout}ms를 넘겨서 멈췄어.`), this.timeout);
    this.worker!.postMessage(job.message);
  }

  private settle(finish: (job: Job) => void): void {
    clearTimeout(this.timer);
    const job = this.active;
    this.active = null;
    if (job) finish(job);
    void this.pump();
  }

  private halt(reason: string): void {
    if (this.closed) return;
    void this.worker?.terminate();
    this.worker = null;
    this.booting = null;
    this.log(`${reason} 서버 파일을 다시 불러올게. 상태 서버라면 상태는 처음으로 돌아가!\n`);
    this.settle((job) => job.reject(new Stopped(reason)));
  }
}
