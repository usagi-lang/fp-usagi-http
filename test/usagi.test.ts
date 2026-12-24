import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Session, UsagiError, check, explain } from '@usagi-lang/fp-usagi';
import { MODULES } from '../src/modules.ts';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const files = (folder: string) => readdirSync(new URL(folder, root)).filter((file) => file.endsWith('.yaha')).map((file) => `${folder}${file}`);

describe('우사기랭 테스트', () => {
  for (const path of files('test/')) {
    test(path, () => {
      const source = read(path);
      assert.ok(source.includes('\n푸루! '), '확인하는 문이 필요합니다');
      try {
        new Session({ write: () => {}, read: () => -1, hosts: MODULES }).run(source, path);
      } catch (err) {
        assert.fail(err instanceof UsagiError ? explain(err) : String(err));
      }
    });
  }
});

describe('우사기랭 파일', () => {
  const paths = ['yaha/', 'examples/', 'test/'].flatMap(files);

  test('검사에서 문제가 없다', () => {
    for (const path of paths) assert.deepEqual(check(read(path), { file: path, hosts: MODULES }), [], path);
  });

  test('정리된 모양이다', () => {
    assert.equal(execFileSync('npx', ['--no-install', 'ura', 'fmt', '--check', 'yaha', 'examples', 'test'], { cwd: root, encoding: 'utf8' }), '');
  });

  test('주석이 없다', () => {
    for (const path of paths) assert.ok(!read(path).includes('#'), path);
  });
});
