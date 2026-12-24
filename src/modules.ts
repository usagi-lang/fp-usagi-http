import { readFileSync } from 'node:fs';
import type { HostModule } from '@usagi-lang/fp-usagi';

const FILES = [
  ['http', 'http'],
  ['응답', 'response'],
  ['요청', 'request'],
  ['UTF-8', 'utf8'],
  ['주소 해석', 'target'],
  ['머리 해석', 'head'],
  ['요청 받기', 'receive'],
  ['응답 보내기', 'send'],
  ['서버', 'server'],
];

export const RECEIVE = 7;
export const SEND = 8;
export const SERVER = 9;

export const MODULES: HostModule[] = FILES.map(([name, file]) => ({
  name,
  file: `${name} 모듈`,
  source: readFileSync(new URL(`../yaha/${file}.yaha`, import.meta.url), 'utf8'),
}));
