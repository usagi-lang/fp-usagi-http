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

## npm 배포 설정

npm의 trusted publishing(OIDC)으로 올립니다. npm이 이 저장소의 `release.yml`만 믿도록 등록하는 방식이라 토큰이나 시크릿이 필요 없고, 출처 증명(provenance)이 자동으로 붙습니다.

이미 npm에 있는 패키지에만 등록할 수 있어서 0.1.0은 `usagi-lang` 조직의 멤버가 직접 올렸습니다. 그다음에 아래 명령으로 한 번 등록합니다. npm CLI 11.15.0 이상과 2단계 인증이 필요합니다.

```bash
npm trust github @usagi-lang/fp-usagi-http --file release.yml --repo usagi-lang/fp-usagi-http --allow-publish
```

- 등록하고 2일 안에 첫 자동 배포가 성공하지 않으면 만료됩니다. 그래서 새 버전을 머지하기 직전에 등록합니다. 만료되면 `npm trust list`로 id를 찾아 `npm trust revoke`로 지우고 다시 등록합니다.
- 워크플로 파일 이름을 바꾸면 다시 등록해야 합니다.
- 첫 자동 배포가 성공하면 npmjs.com의 패키지 설정에서 **Require two-factor authentication and disallow tokens**를 고릅니다. 토큰으로는 올릴 수 없게 되고, 자동 배포는 그대로 됩니다.
