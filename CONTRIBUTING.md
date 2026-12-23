# 기여 안내

[English](#contributing)

버그 신고, 기능 제안, PR 모두 환영합니다. 큰 변경은 코드를 쓰기 전에 이슈로 먼저 이야기해 주세요.

## 시작하기

1. 저장소를 포크하고 내려받습니다.
2. `chrome://extensions`에서 **개발자 모드**를 켜고 `extension` 폴더를 불러옵니다.
3. 코드를 고친 뒤 확장 프로그램을 새로고침합니다. 열려 있던 유튜브 탭의 패널도 새 코드로 바뀝니다.
4. `node --test`를 실행합니다. Node.js 22 이상이 필요하고 `npm install`은 필요 없습니다.

## 지켜 주세요

- **의존성과 빌드 단계를 늘리지 않습니다.** 브라우저가 이미 제공하는 기능을 먼저 씁니다.
- **서버를 두지 않습니다.** 데이터는 사용자의 브라우저와 사용자가 고른 LLM에만 갑니다. 사용 기록도 수집하지 않습니다.
- **LLM 답변, 자막, 웹페이지 내용을 HTML로 넣지 않습니다.** `lib/dom.js`의 `h()`로 텍스트 노드를 만듭니다.
- **권한을 새로 추가하면** PR에 이유를 적고 README의 권한 표를 고칩니다.
- **화면 문구는** `t('한국어', 'English')`로 두 언어를 함께 넣습니다.
- **화면 모양은** [docs/design.md](docs/design.md)의 규칙을 따릅니다. 색은 `extension/base.css`의 토큰만 쓰고, 밝은 테마와 어두운 테마를 모두 확인합니다.
- `lib/summary.js`의 프롬프트나 파서를 고치면 테스트도 함께 고칩니다. 가능하면 실제 모델로도 확인합니다.

유튜브 자막을 짧은 시간에 많이 요청하면 유튜브가 네트워크 전체의 자막을 잠시 막습니다. 반복 시험에는 저장해 둔 자막을 쓰세요.

## PDF.js 갱신

`pdfjs-dist` 패키지에서 `legacy/build/pdf.min.mjs`, `legacy/build/pdf.worker.min.mjs`, `cmaps/`, `LICENSE`를 `extension/vendor/pdfjs/`로 복사합니다.

## 릴리스 (관리자용)

1. `extension/manifest.json`과 `package.json`의 버전을 같게 올리고 `CHANGELOG.md`를 고칩니다.
2. 커밋한 뒤 `git tag v0.2.0`처럼 태그를 만들어 푸시합니다.
3. GitHub Actions가 테스트를 돌리고 설치용 zip이 붙은 릴리스를 만듭니다.

기여한 코드는 이 프로젝트의 [MIT 라이선스](LICENSE)로 배포됩니다. 참여할 때는 [행동 강령](CODE_OF_CONDUCT.md)을 지켜 주세요.

---

# Contributing

Bug reports, ideas and pull requests are welcome. For a large change, open an issue before you write code.

## Getting started

1. Fork and clone the repository.
2. Open `chrome://extensions`, turn on **Developer mode** and load the `extension` folder.
3. After an edit, reload the extension. Panels in open YouTube tabs switch to the new code.
4. Run `node --test`. You need Node.js 22 or later, and no `npm install`.

## Ground rules

- **No new dependencies or build steps.** Use what the browser already has first.
- **No servers.** Data goes only to the user's browser and the LLM they chose. No usage tracking.
- **Never insert LLM replies, captions or page content as HTML.** Build text nodes with `h()` from `lib/dom.js`.
- **If you add a permission,** explain why in the pull request and update the permission table in the README.
- **Interface text** goes in both languages with `t('한국어', 'English')`.
- **Looks** follow [docs/design.md](docs/design.md). Use only the color tokens in `extension/base.css`, and check both themes.
- If you change a prompt or the parser in `lib/summary.js`, update the tests, and try a real model if you can.

Many caption requests in a short time make YouTube block captions for your whole network for a while. Use saved captions for repeated tests.

## Updating PDF.js

From the `pdfjs-dist` package, copy `legacy/build/pdf.min.mjs`, `legacy/build/pdf.worker.min.mjs`, `cmaps/` and `LICENSE` to `extension/vendor/pdfjs/`.

## Releasing (maintainer)

1. Set the same new version in `extension/manifest.json` and `package.json`, and update `CHANGELOG.md`.
2. Commit, then create and push a tag such as `v0.2.0`.
3. GitHub Actions runs the tests and publishes a release with an installable zip.

Contributions are released under this project's [MIT license](LICENSE). Please follow the [code of conduct](CODE_OF_CONDUCT.md).
