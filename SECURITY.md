# 보안 정책

**보안 문제를 공개 이슈로 올리지 마세요.** 이 저장소의 **Security** 탭에서 **Report a vulnerability**를 눌러 비공개로 알려 주세요. 재현 순서와 영향 범위를 함께 적어 주세요.

최신 버전만 고칩니다. 혼자 관리하는 프로젝트라 답변 기한을 약속하지는 못하지만, 고친 뒤에는 릴리스 노트에 내용을 공개합니다.

특히 알고 싶은 문제는 다음과 같습니다.

- 웹페이지나 다른 확장 프로그램이 API 키, ChatGPT 토큰, 요약, 노트를 읽을 수 있는 경우
- LLM 답변, 자막, 웹페이지, PDF, 백업 파일의 내용이 코드로 실행되는 경우
- 사용자가 고르지 않은 곳으로 데이터가 전송되는 경우
- 사용자가 누르지 않았는데 웹페이지가 LLM 요청을 시작할 수 있는 경우
- 동기화 폴더나 공유 파일의 내용이 코드로 실행되거나 다른 자료를 지우는 경우

API 키가 브라우저 프로필 안에 암호화 없이 저장되는 것은 [README](README.md#개인정보)에 밝힌 알려진 한계입니다.

---

# Security policy

**Do not open a public issue for a security problem.** Open the **Security** tab of this repository and click **Report a vulnerability** to tell us privately. Include the steps to reproduce it and what an attacker could do.

Only the latest version gets fixes. One person maintains this project, so there is no promised response time. Fixed problems are described in the release notes.

These matter most:

- A web page or another extension can read API keys, ChatGPT tokens, summaries or notes.
- Content from an LLM reply, captions, a web page, a PDF or a backup file runs as code.
- Data goes somewhere the user did not choose.
- A web page can start an LLM request that the user did not click for.
- Content of a sync folder or a shared file runs as code or deletes other items.

API keys are stored unencrypted in the browser profile. That is a known limit, described in the [README](README.en.md#privacy).
