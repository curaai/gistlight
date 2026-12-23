<div align="center">

<img src="docs/icon.svg" width="88" alt="LiveWiki Alter 아이콘">

# LiveWiki Alter

**유튜브 영상, PDF, 웹페이지를 내 LLM으로 요약하고 정리하는 크롬 확장 프로그램**

[![License: MIT](https://img.shields.io/badge/license-MIT-18181b)](LICENSE)
![Manifest V3](https://img.shields.io/badge/manifest-V3-18181b)
![Chrome 133+](https://img.shields.io/badge/chrome-133%2B-18181b)
![No build step](https://img.shields.io/badge/build-none-18181b)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy_Me_a_Coffee-ffc53d?logo=buymeacoffee&logoColor=000)](https://buymeacoffee.com/curaai)
[![GitHub Sponsors](https://img.shields.io/badge/GitHub_Sponsors-18181b?logo=githubsponsors)](https://github.com/sponsors/curaai)

한국어 · [English](README.en.md)

<img src="docs/images/youtube.jpg" width="860" alt="유튜브 영상 옆에 열린 요약 패널">

</div>

LiveWiki에서 쓰던 기능을 서버 없이 브라우저 안에서 씁니다. 계정도, 요약 횟수 제한도 없습니다.
쓰고 있는 **ChatGPT 구독**이나 Claude, OpenAI, Gemini, OpenRouter, Ollama의 API를 연결하면 됩니다.

> [!IMPORTANT]
> LiveWiki는 **2026년 12월 24일**에 서비스를 종료합니다([공지](https://livewiki.com/ko/about)).
> LiveWiki에 남긴 요약과 노트는 이 확장 프로그램으로 자동으로 옮겨지지 않으니 그 전에 따로 백업하세요.

## 기능

| | |
| --- | --- |
| **핵심 요약과 타임라인** | 영상을 세 줄로 요약하고 주제별로 나눕니다. 시각을 누르면 그 장면으로 이동합니다. |
| **아티클** | 영상을 읽는 글로 바꿉니다. 중요한 부분은 강조 표시하고 근거가 된 시각을 붙입니다. |
| **썸네일 미리보기** | 유튜브 목록의 썸네일에 마우스를 올리고 **요약**을 누르면, 영상을 열지 않고 팝업에서 핵심 요약과 아티클을 읽습니다. |
| **시간 띠** | 영상 전체를 주제 길이대로 나눈 막대입니다. 지금 보는 주제가 표시되고, 누르면 그 주제로 이동합니다. |
| **스크립트** | 재생 위치를 따라 스크롤합니다. 번역, 복사, `.srt` 다운로드를 할 수 있습니다. |
| **구조도** | 내용을 한 장의 그림으로 정리합니다. 확대하거나 PNG로 저장할 수 있습니다. |
| **AI 채팅** | 추천 질문을 고르거나 직접 물어봅니다. 답에는 시각이나 쪽 번호가 붙습니다. |
| **위키챗** | 저장한 자료 전체에 질문합니다. 답마다 참고한 자료의 번호가 붙습니다. |
| **위키 문서** | 요약과 노트를 섹션으로 묶어 한 편의 문서로 정리합니다. |
| **채널** | 채널의 최신 영상과 내가 저장한 요약을 한 화면에서 봅니다. |
| **공유와 동기화** | 글이나 HTML 파일로 공유합니다. 클라우드 드라이브의 폴더를 고르면 다른 컴퓨터와 자료가 같아집니다. |
| **AGENTS.md** | 말투, 분량, 강조할 내용을 적어 두면 요약, 채팅, 번역에 모두 적용됩니다. |
| **PDF와 웹페이지** | PDF를 쪽별로 요약합니다. 지금 보는 글도 사이드 패널에서 바로 요약합니다. |
| **노트** | 요약과 링크를 연결한 노트를 씁니다. 자동으로 저장됩니다. |
| **워크스페이스** | 폴더, 보관함, 유형 필터, 정렬, 여러 항목 이동과 실행 취소를 지원합니다. |
| **검색** | 제목, 요약, 스크립트, 노트를 한 번에 찾습니다. |

요약 언어는 한국어, 영어, 일본어, 중국어, 스페인어, 프랑스어, 독일어입니다. 화면은 한국어와 영어, 라이트와 다크를 지원합니다.

<table>
  <tr>
    <td><img src="docs/images/thumb.jpg" alt="썸네일 위의 요약 버튼"></td>
    <td><img src="docs/images/popup.jpg" alt="팝업에 열린 아티클"></td>
  </tr>
  <tr>
    <td align="center">썸네일의 요약 버튼</td>
    <td align="center">아티클 팝업</td>
  </tr>
  <tr>
    <td><img src="docs/images/timeline.jpg" alt="타임라인 화면"></td>
    <td><img src="docs/images/article-dark.jpg" alt="다크 테마의 아티클 화면"></td>
  </tr>
  <tr>
    <td align="center">타임라인</td>
    <td align="center">아티클 (다크)</td>
  </tr>
</table>

<details>
<summary>구조도 화면 보기</summary>
<br>
<img src="docs/images/map.jpg" alt="구조도 화면">
</details>

## 설치

크롬 웹 스토어에는 아직 없습니다. 빌드 없이 폴더를 바로 불러옵니다.

1. 이 저장소를 `git clone` 하거나 **Code → Download ZIP**으로 받아 압축을 풉니다.
2. 크롬에서 `chrome://extensions`를 열고 오른쪽 위 **개발자 모드**를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다**를 누르고 `extension` 폴더를 고릅니다.

이미 열려 있던 유튜브 탭은 새로고침해야 패널이 나타납니다.

## LLM 연결

툴바의 LiveWiki Alter 아이콘을 눌러 사이드 패널을 열고 **설정**에서 서비스를 고릅니다.

| 갖고 있는 것 | 고를 서비스 |
| --- | --- |
| ChatGPT Go, Plus, Pro, Business 구독 | **ChatGPT 구독** |
| Claude Max, Ultra, Team 구독 | **Anthropic (Claude)**. 구독에 든 [월간 API 크레딧](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers)을 받아 API 키로 씁니다. |
| Claude Pro, Gemini 구독이나 무료 계정 | **웹 채팅** |
| API 키나 로컬 LLM | 아래 [API](#api) 표의 서비스 |

### ChatGPT 구독

**Continue with ChatGPT**를 누르고 새 탭에서 로그인한 뒤 구독 사용을 허용하면 끝납니다. API 키는 필요 없고, 사용량은 구독 한도에서 빠집니다. [ChatGPT 설정](https://chatgpt.com/settings/usage)에서 이 앱의 주간 한도를 정할 수 있습니다.

OpenAI가 오픈소스 앱에 공식으로 제공하는 [연결 방식](https://developers.openai.com/siwc/token-sharing-open-source)입니다. 아직 미리보기 단계라 바뀔 수 있습니다. 토큰을 디스크에 저장하지 않으므로 브라우저를 다시 켜면 한 번 더 로그인합니다.

### 웹 채팅

1. **요약하기**를 누른 뒤 **프롬프트 복사하고 열기**를 누릅니다.
2. 열린 Claude, Gemini, ChatGPT에 붙여 넣고 보냅니다.
3. 답을 복사해 확장 프로그램에 붙여 넣으면 타임라인, 아티클, 구조도로 정리됩니다.

보내기와 답 읽기는 자동으로 하지 않습니다. OpenAI와 Anthropic의 약관이 채팅 사이트를 프로그램으로 조작하는 것을 금지하기 때문입니다. 스크립트 번역은 이 방식으로 쓸 수 없습니다.

### API

1. 서비스를 고르고 API 키를 넣은 뒤 **모델 목록 불러오기**를 누릅니다.
2. 모델을 고르고 **저장**을 누릅니다.

| 서비스 | 필요한 것 |
| --- | --- |
| Anthropic (Claude) | [API 키](https://platform.claude.com/settings/keys) |
| OpenAI | [API 키](https://platform.openai.com/api-keys) |
| Google Gemini | [API 키](https://aistudio.google.com/apikey) |
| OpenRouter | [API 키](https://openrouter.ai/keys) |
| Ollama | 내 컴퓨터에서 실행 중인 Ollama. 키는 필요 없습니다. |
| OpenAI 호환 서버 | LM Studio, vLLM처럼 `/chat/completions`를 지원하는 서버의 주소 |

API 사용료는 고른 서비스에서 청구합니다.

> [!TIP]
> Ollama는 VRAM이 24GiB보다 적으면 컨텍스트를 4k 토큰으로 잡습니다. 긴 영상은 앞부분만 읽힐 수 있습니다.
> Ollama 앱 설정에서 컨텍스트 길이를 늘리거나 `OLLAMA_CONTEXT_LENGTH=64000`으로 서버를 시작하세요.

## 내 지침 (AGENTS.md)

**설정 → 내 지침 (AGENTS.md)** 에 원하는 방식을 적으면 LLM에 보내는 모든 요청에 함께 들어갑니다.

```markdown
# 공통
- 존댓말로 쓴다.

# 요약
- 핵심 요약은 5개로 쓴다.
- 광고와 구독 요청은 뺀다.

# 채팅
- 결론부터 세 문장 안에 답한다.
```

- **예시 넣기**로 시작해 고쳐 쓰거나, 가지고 있는 `.md` 파일을 가져올 수 있습니다.
- `# 요약`, `# 채팅`, `# 번역`처럼 제목을 달면 그 작업에만 적용됩니다.
- 제목과 시각 표시 같은 화면 형식은 지침으로 바뀌지 않습니다. 지침을 얼마나 잘 따르는지는 모델마다 다릅니다.
- 이미 만든 요약은 **다시 요약하기**를 눌러야 바뀝니다.

<details>
<summary>편집 화면 보기</summary>
<br>
<img src="docs/images/agents.jpg" alt="AGENTS.md 편집 화면">
</details>

## 사용법

- **유튜브**: 영상을 열면 오른쪽에 패널이 나타납니다. **영상 요약하기**를 누릅니다.
- **유튜브 목록**: 썸네일에 마우스를 올리고 **요약**을 누릅니다. 요약이 없는 영상은 이때 연결한 LLM으로 새로 요약합니다. **설정 → 버튼 표시**에서 끌 수 있습니다.
- **웹페이지와 온라인 PDF**: 페이지에서 툴바 아이콘을 누르고 **이 페이지 요약**을 고릅니다.
- **퀵메뉴**: 설정에서 켜면 모든 웹페이지 옆에 작은 메뉴가 나타나 노트를 쓰거나 그 페이지를 저장합니다.
- **내 컴퓨터의 PDF**: 사이드 패널이나 탭 화면에 끌어다 놓습니다.

| 단축키 | 동작 |
| --- | --- |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>J</kbd> | 새 요약 |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> | 검색 |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>I</kbd> | 새 노트 |

단축키는 LiveWiki Alter 화면이 선택된 상태에서 동작합니다.

## 개인정보

- 이 프로젝트에는 서버가 없고, 사용 기록을 수집하지 않습니다.
- 요약, 채팅, 번역을 실행하면 원문이 **내가 고른 LLM 서비스**로 바로 전송됩니다.
- 요약, 노트, PDF는 이 브라우저에만 저장됩니다. 확장 프로그램을 지우면 함께 사라지니 **설정 → 백업**에서 내보내 두세요. 백업에 API 키, ChatGPT 계정 정보, PDF 원본은 들어가지 않습니다.
- 동기화를 켜면 자료가 내가 고른 폴더에도 저장됩니다. 그 폴더를 클라우드에 올리는 것은 드라이브 앱입니다. API 키, 설정, ChatGPT 계정, AGENTS.md는 폴더에 넣지 않습니다.
- API 키는 이 브라우저의 확장 프로그램 저장소에 암호화 없이 저장됩니다. 웹페이지에서는 읽을 수 없지만, 공용 컴퓨터에는 저장하지 마세요.
- ChatGPT 구독의 토큰은 메모리에만 둡니다. 다음 로그인에 쓸 이메일과 앱 등록 번호만 저장합니다.

| 권한 | 쓰는 곳 |
| --- | --- |
| `youtube.com` 접근 | 요약 패널과 썸네일 버튼 표시, 자막과 채널 영상 목록 읽기 |
| `storage`, `unlimitedStorage` | 요약, 노트, PDF 저장 |
| `sidePanel` | 사이드 패널 |
| `activeTab`, `scripting` | 툴바 아이콘을 눌렀을 때만 현재 페이지 읽기 |
| `declarativeNetRequestWithHostAccess` | 유튜브와 로컬 LLM이 확장 프로그램의 요청을 받도록 헤더 조정 |
| 다른 사이트 접근 (선택) | LLM 주소나 PDF 주소를 쓸 때 그 주소만 따로 허용 요청. ChatGPT 구독은 `auth.openai.com`, `api.openai.com`과 로그인 결과가 돌아오는 `127.0.0.1`. 퀵메뉴를 켤 때만 모든 사이트의 허용을 묻고, 끄면 돌려줍니다. |

## LiveWiki와 다른 점

서버가 있어야 하는 기능은 다르게 풀거나 뺐습니다. 전체 목록은 [기능 대조표](docs/livewiki-parity.md)에 있습니다.

- **공유 링크**: 글로 복사하거나 HTML 파일로 저장해 보냅니다.
- **기기 간 동기화**: 계정 대신 내가 고른 동기화 폴더를 씁니다.
- **위키 문서**: 혼자 씁니다. 여러 사람이 함께 고칠 수는 없습니다.
- **실시간 인기와 추천 채널**: 없습니다. 여러 이용자의 기록이 있어야 만들 수 있습니다.

## 알려진 한계

- 자막이 없는 영상, 비공개·멤버십·라이브 영상, 글자 정보가 없는 스캔 PDF는 요약할 수 없습니다.
- 원문을 나누지 않고 한 번에 보냅니다. 아주 긴 영상과 문서에는 컨텍스트가 큰 모델이 필요합니다.
- 자막은 유튜브의 비공식 경로로 읽습니다. 유튜브가 바꾸면 고칠 때까지 멈출 수 있고, 짧은 시간에 많이 요청하면 유튜브가 잠시 막을 수 있습니다.
- 초기 버전입니다. ChatGPT 로그인을 포함한 LLM 연결은 모의 서버로 시험했습니다. 실제 서비스에서 문제가 생기면 서비스와 모델 이름을 적어 이슈로 알려 주세요.

## 기여와 개발

이슈와 PR을 환영합니다. 시작하기 전에 [기여 안내](CONTRIBUTING.md)와 [행동 강령](CODE_OF_CONDUCT.md)을 읽어 주세요. 보안 문제는 [보안 정책](SECURITY.md)에 따라 비공개로 알려 주세요. 바뀐 내용은 [CHANGELOG](CHANGELOG.md)에 있습니다.

의존성 설치도 빌드도 없습니다. 코드를 고친 뒤 `chrome://extensions`에서 새로고침 버튼을 누릅니다.

```bash
node --test   # Node.js 22 이상
```

```
extension/
├─ app.html, app.js      홈, 워크스페이스, 노트, 검색, 설정
├─ item.js, chat.js      요약 화면, 요약 실행, 채팅
├─ wikichat.js, doc.js, channel.js   위키챗, 위키 문서, 채널
├─ youtube-panel.js      유튜브 페이지에 패널 넣기
├─ youtube-thumbs.js, peek.html      썸네일 버튼과 아티클 팝업
├─ quick-menu.js         웹페이지의 퀵메뉴
├─ background.js         툴바 아이콘, 요청 헤더 규칙, 퀵메뉴의 저장
├─ base.css              디자인 토큰과 공통 부품 (규칙은 docs/design.md)
├─ lib/                  llm, chatgpt, summary, youtube, find, sync, store, dom 등
├─ fonts/                Pretendard
└─ vendor/pdfjs/         PDF.js
```

같은 `app.html`을 유튜브 패널, 사이드 패널, 탭에서 함께 씁니다. 새 LLM 서비스가 OpenAI 호환 API를 지원하면 [`lib/llm.js`](extension/lib/llm.js)의 `PROVIDERS`에 한 줄을 더하면 됩니다.

## 후원

이 프로젝트가 도움이 됐다면 [커피 한 잔](https://buymeacoffee.com/curaai)이나 [GitHub Sponsors](https://github.com/sponsors/curaai)로 응원해 주세요. 모든 기능은 후원과 관계없이 무료입니다.

## 라이선스

[MIT](LICENSE)

함께 들어 있는 글꼴 [Pretendard](https://github.com/orioncactus/pretendard)는 [SIL Open Font License 1.1](extension/fonts/LICENSE)을 따릅니다. [PDF.js](https://github.com/mozilla/pdf.js)는 [Apache License 2.0](extension/vendor/pdfjs/LICENSE)을, 그 안의 문자표(cmaps)는 [Adobe의 라이선스](extension/vendor/pdfjs/cmaps/LICENSE)를 따릅니다.

LiveWiki, SNOW, YouTube, Google과 관계없는 독립 프로젝트입니다. 화면 예시의 영상은 NASA Goddard의 [Everything You Need To Know About NASA's Roman Space Telescope](https://www.youtube.com/watch?v=CDwemQH2zDU)이고, 요약 내용은 Claude Haiku가 만들었습니다.
