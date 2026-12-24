import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Session, fromValue, textOf, toValue } from '@usagi-lang/fp-usagi';
import type { Func, Value } from '@usagi-lang/fp-usagi';
import { MODULES } from '../src/modules.ts';

const session = new Session({ write: () => {}, read: () => -1, hosts: MODULES });
const load = (number: number) => fromValue(session.run(`푸루야 야푸푸푸푸푸 이야하${'!'.repeat(number)}\n`)) as Func[];
const [decode, encode] = load(4);
const [target] = load(5);
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const CHARS = ['a', ' ', '\n', 'é', 'ß', '우', '사', '기', '€', '😀', '𝄞', '\u07ff', '\u0800', '\uffff', '\ud7ff', '\ue000'];

function random(seed: number): (n: number) => number {
  let s = seed;
  return (n) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

function node(bytes: number[]): string | null {
  try {
    return strict.decode(Uint8Array.from(bytes));
  } catch {
    return null;
  }
}

const usagi = (bytes: number[]) => {
  const [text] = fromValue(session.invoke(decode, [toValue(bytes)])) as bigint[][];
  return text === undefined ? null : textOf(toValue(text));
};

describe('Node와 같은 결과', () => {
  test('UTF-8 디코딩: 무작위로 망가뜨린 바이트도 똑같이 거절한다', () => {
    const pick = random(7);
    let rejected = 0;
    for (let k = 0; k < 4000; k++) {
      const bytes = [...Buffer.from(Array.from({ length: pick(12) }, () => CHARS[pick(CHARS.length)]).join(''))];
      if (bytes.length && k % 3 === 1) bytes[pick(bytes.length)] = pick(256);
      if (bytes.length && k % 3 === 2) bytes.splice(pick(bytes.length), 1 + pick(2));
      const expected = node(bytes);
      if (expected === null) rejected++;
      assert.equal(usagi(bytes), expected, JSON.stringify(bytes));
    }
    assert.ok(rejected > 1000);
  });

  test('UTF-8 인코딩', () => {
    const pick = random(11);
    for (let k = 0; k < 1500; k++) {
      const text = Array.from({ length: 6 }, () => String.fromCodePoint([pick(0x80), pick(0x800), 0xe000 + pick(0x2000), 0xac00 + pick(11172), 0x10000 + pick(0x100000)][pick(5)])).join('');
      assert.deepEqual((fromValue(session.invoke(encode, [toValue(text)])) as bigint[]).map(Number), [...Buffer.from(text)]);
    }
  });

  test('URL의 경로와 쿼리', () => {
    const pick = random(13);
    const word = () => Array.from({ length: 1 + pick(4) }, () => [...CHARS, '/', '&', '=', '+', '%', '?', '#'][pick(CHARS.length + 7)]).join('');
    for (let k = 0; k < 600; k++) {
      const segments = Array.from({ length: pick(4) }, word);
      const query = new Map(Array.from({ length: pick(4) }, () => [word(), word()]));
      const address = `/${segments.map(encodeURIComponent).join('/')}?${new URLSearchParams([...query])}`;
      const [found] = fromValue(session.invoke(target, [toValue([...Buffer.from(address)])])) as [bigint[][], Map<Value, bigint[]>][];
      assert.deepEqual(found[0].map((part) => textOf(toValue(part))), segments, address);
      const pairs = [...found[1]].map(([key, value]) => [textOf(toValue(key as never)), textOf(toValue(value))]);
      assert.deepEqual(new Map(pairs as [string, string][]), query, address);
    }
  });
});
