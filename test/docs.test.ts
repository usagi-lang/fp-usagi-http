import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Session, arity, fromValue } from '@usagi-lang/fp-usagi';
import type { Func } from '@usagi-lang/fp-usagi';
import { MODULES } from '../src/modules.ts';
import { LIMITS } from '../src/server.ts';
import { notes } from '../scripts/release-notes.ts';
import pkg from '../package.json' with { type: 'json' };

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const readme = read('README.md');

describe('문서', () => {
  test('README의 우사기랭 코드는 예제 파일 그대로다', () => {
    const examples = readdirSync(new URL('../examples/', import.meta.url)).map((file) => read(`examples/${file}`));
    const blocks = [...readme.matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)].filter(([, language]) => !language).map(([, , code]) => code);
    assert.equal(blocks.length, 3);
    for (const block of blocks) assert.ok(examples.includes(block), block.slice(0, 80));
  });

  test('README의 모듈 표가 실제 함수와 맞다', () => {
    const session = new Session({ write: () => {}, read: () => -1, hosts: MODULES });
    const tables = [...readme.matchAll(/^\*\*.+\*\* · `야푸푸푸푸푸 이야하(!+)`\n\n\| 순서 \| 함수 \|\n\|---\|---\|\n((?:\|.*\n)+)/gm)];
    assert.equal(tables.length, 3);
    for (const [, marks, rows] of tables) {
      const functions = fromValue(session.run(`푸루야 야푸푸푸푸푸 이야하${marks}\n`)) as Func[];
      const params = [...rows.matchAll(/^\| \d+ \| [^`]+`([^`]+)`/gm)].map((match) => match[1].split(' ').length);
      assert.deepEqual(params, functions.map(arity), `-${marks.length}번 모듈`);
    }
  });

  test('README의 제한이 실제 값과 맞다', () => {
    for (const row of [`| 요청 머리 | ${LIMITS.head / 1024}KB |`, `| 요청 본문 | ${LIMITS.body / 1024}KB |`, `| 요청을 다 받는 시간 | ${LIMITS.receive / 1000}초 |`, `| 기다리는 요청 | ${LIMITS.queue}개 |`]) assert.ok(readme.includes(row), row);
  });

  test('README가 가리키는 파일이 있다', () => {
    for (const [, path] of readme.matchAll(/\]\((?!https?:|#)([^)#]+)\)/g)) assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
    for (const [, path] of readme.matchAll(/^[├└]── (\S+\.(?:yaha|ts))/gm)) assert.ok(existsSync(new URL(`../${path.endsWith('.ts') ? 'src' : 'yaha'}/${path}`, import.meta.url)), path);
  });
});

describe('배포', () => {
  test('package.json 버전의 내용과 링크가 CHANGELOG에 있다', () => {
    assert.ok(notes(read('CHANGELOG.md'), pkg.version));
    assert.ok(read('CHANGELOG.md').includes(`[${pkg.version}]: https://github.com/usagi-lang/fp-usagi-http/releases/tag/v${pkg.version}`));
  });

  test('검사를 모두 통과한 새 버전만 이 패키지 이름으로 배포한다', () => {
    const workflow = read('.github/workflows/release.yml');
    assert.match(workflow, /^on:\n  push:\n    branches: \[main\]\n/m);
    const [before, after] = workflow.split('gh release create');
    for (const step of ['pnpm test', 'pnpm typecheck', 'pnpm pack:check', "outputs.state == 'new'"]) assert.ok(before.includes(step), step);
    assert.ok(after.includes(`name="${pkg.name}"`) && after.includes('npm publish'));
    assert.ok(read('RELEASING.md').includes(`npm trust github ${pkg.name} --file release.yml --repo usagi-lang/fp-usagi-http --allow-publish`));
    assert.equal(pkg.publishConfig.access, 'public');
  });
});
