# 새 버전 내기

## 1. 버전 올리기

1. [package.json](package.json)의 `version`을 고칩니다.
2. CHANGELOG의 `## 다음 버전` 아래 내용을 `## [0.2.0] - 2027-01-01`처럼 새 제목 아래로 옮기고, 파일 맨 아래에 링크를 더합니다.
3. 검사를 돌립니다.

```bash
pnpm test && pnpm typecheck && pnpm pack:check
```

모듈의 함수를 더하거나 순서를 바꾸면 README의 표도 고칩니다. 순서를 바꾸면 전에 쓴 서버가 깨지므로, 새 함수는 되도록 맨 뒤에 더하고 CHANGELOG의 **변경**에 적습니다.

## 2. 내보내기

버전을 올린 PR을 `main`에 머지하면 [release.yml](.github/workflows/release.yml)이 나머지를 합니다. **머지하는 순간 공개 배포로 이어지고, 한 번 npm에 올라간 버전 번호는 다시 쓸 수 없습니다.**

- `package.json`의 버전에 맞는 태그가 없을 때만 움직입니다.
- 테스트, 타입 검사, `pnpm pack:check`가 모두 통과하면 태그와 GitHub 릴리스를 만들고, 이어서 npm에 올립니다.
- `npm` job만 실패했다면 GitHub Actions에서 그 실행의 **Re-run failed jobs**를 누릅니다.

## 3. npm 첫 배포와 등록

npm은 이미 있는 패키지에만 자동 배포를 등록할 수 있습니다. 그래서 첫 버전은 `usagi-lang` 조직의 멤버가 직접 올립니다. 패키지가 아직 없으면 `npm` job은 배포를 건너뜁니다.

1. 올릴 버전의 태그를 새로 클론하고 `pnpm install --frozen-lockfile`을 실행합니다.
2. 그 폴더에서 `npm login`과 `npm publish`를 실행합니다.
3. 다음 버전을 머지하기 직전에 아래 명령으로 등록합니다. 한 번만 하면 됩니다. 등록하고 2일 안에 첫 자동 배포가 성공하지 않으면 만료됩니다.

```bash
npm trust github @usagi-lang/fp-usagi-http --file release.yml --repo usagi-lang/fp-usagi-http --allow-publish
```
