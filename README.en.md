<div align="center">

<img src="docs/icon.svg" width="88" alt="LiveWiki Alter icon">

# LiveWiki Alter

**A Chrome extension that summarizes and organizes YouTube videos, PDFs and web pages with your own LLM**

[![License: MIT](https://img.shields.io/badge/license-MIT-0b6b57)](LICENSE)
![Manifest V3](https://img.shields.io/badge/manifest-V3-0b6b57)
![Chrome 133+](https://img.shields.io/badge/chrome-133%2B-0b6b57)
![No build step](https://img.shields.io/badge/build-none-0b6b57)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy_Me_a_Coffee-ffdd00?logo=buymeacoffee&logoColor=000)](https://buymeacoffee.com/curaai)

[한국어](README.md) · English

<img src="docs/images/youtube.jpg" width="860" alt="Summary panel next to a YouTube video">

</div>

What LiveWiki did, inside your browser and without a server. No account, no quota.
Connect the **ChatGPT plan** you already have, or an API from Claude, OpenAI, Gemini, OpenRouter or Ollama.

> [!IMPORTANT]
> LiveWiki shuts down on **December 24, 2026** ([notice, in Korean](https://livewiki.com/ko/about)).
> This extension does not import your LiveWiki data, so back it up before then.

## Features

| | |
| --- | --- |
| **Key points and timeline** | Three key points, then the video by topic. Click a time to jump there. |
| **Article** | The video as something to read, with highlights and the times they come from. |
| **Script** | Scrolls with playback. Translate it, copy it, or download it as `.srt`. |
| **Map** | The content as one diagram. Zoom, or save it as a PNG. |
| **AI chat** | Pick a suggested question or ask your own. Answers cite times or pages. |
| **AGENTS.md** | Describe the tone, length and focus you want. It applies to every summary, chat and translation. |
| **PDFs and web pages** | Page-by-page PDF summaries, and the page you are reading from the side panel. |
| **Notes** | Autosaved notes linked to summaries and URLs. |
| **Workspace** | Folders, archive, type filter, sorting, bulk move and undo. |
| **Search** | Titles, summaries, scripts and notes at once. |

Summaries in Korean, English, Japanese, Chinese, Spanish, French and German. Interface in Korean and English, light and dark.

<table>
  <tr>
    <td><img src="docs/images/timeline.jpg" alt="Timeline"></td>
    <td><img src="docs/images/article-dark.jpg" alt="Article in the dark theme"></td>
  </tr>
  <tr>
    <td align="center">Timeline</td>
    <td align="center">Article (dark)</td>
  </tr>
</table>

## Install

Not on the Chrome Web Store yet. There is nothing to build; load the folder.

1. `git clone` this repository, or use **Code → Download ZIP** and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.

Reload any YouTube tab that was already open.

## Connect an LLM

Click the LiveWiki Alter toolbar icon to open the side panel, then choose a service in **Settings**.

| What you have | Service to choose |
| --- | --- |
| ChatGPT Go, Plus, Pro or Business | **ChatGPT plan** |
| Claude Max, Ultra or Team | **Anthropic (Claude)**. Claim the [monthly API credits](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers) in your plan and use an API key. |
| Claude Pro, a Gemini plan or a free account | **Web chat** |
| An API key or a local LLM | A service from the [API](#api) table below |

### ChatGPT plan

Click **Continue with ChatGPT**, sign in on the new tab and allow the app to use your plan. You need no API key, and usage counts toward your plan. You can set a weekly limit for this app in [ChatGPT settings](https://chatgpt.com/settings/usage).

This is the [connection OpenAI offers](https://developers.openai.com/siwc/token-sharing-open-source) to open-source apps. It is a preview and may change. Tokens are never written to disk, so you sign in again after restarting the browser.

### Web chat

1. Click **Summarize**, then **Copy the prompt and open**.
2. Paste it into Claude, Gemini or ChatGPT and send it.
3. Copy the reply and paste it into the extension, which turns it into the timeline, article and map.

The extension does not send the prompt or read the reply for you, because the terms of OpenAI and Anthropic forbid operating their chat sites with a program. Transcript translation is not available this way.

### API

1. Choose a service, enter your API key and click **Load models**.
2. Pick a model and click **Save**.

| Service | What you need |
| --- | --- |
| Anthropic (Claude) | [API key](https://platform.claude.com/settings/keys) |
| OpenAI | [API key](https://platform.openai.com/api-keys) |
| Google Gemini | [API key](https://aistudio.google.com/apikey) |
| OpenRouter | [API key](https://openrouter.ai/keys) |
| Ollama | Ollama running on your computer. No key. |
| OpenAI-compatible server | The address of any server with `/chat/completions`, such as LM Studio or vLLM |

The service you choose bills you for API use.

> [!TIP]
> With less than 24 GiB of VRAM, Ollama defaults to a 4k-token context, so it may read only part of a long video.
> Raise the context length in the Ollama app's settings, or start the server with `OLLAMA_CONTEXT_LENGTH=64000`.

## Your instructions (AGENTS.md)

Whatever you write in **Settings → Instructions (AGENTS.md)** goes along with every request to the LLM.

```markdown
# General
- Explain technical terms in plain words.

# Summaries
- Write 5 key points.
- Leave out ads and requests to subscribe.

# Chat
- Start with the answer and stay within three sentences.
```

- Start from **Use the example**, or import a `.md` file you already have.
- Rules under a heading such as `# Summaries`, `# Chat` or `# Translation` apply only to that task.
- Instructions do not change the screen format, such as headings and time markers. How closely they are followed depends on the model.
- To update an existing summary, click **Summarize again**.

## Use

- **YouTube**: open a video and click **Summarize** in the panel on the right.
- **Web pages and online PDFs**: click the toolbar icon on the page, then **Summarize page**.
- **Local PDFs**: drop the file onto the side panel or the tab view.

| Shortcut | Action |
| --- | --- |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>J</kbd> | New summary |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> | Search |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>I</kbd> | New note |

Shortcuts work while the LiveWiki Alter view has focus.

## Privacy

- There is no server behind this project and no usage tracking.
- When you summarize, chat or translate, the source text goes straight to **the LLM service you chose**.
- Summaries, notes and PDFs stay in this browser. Removing the extension removes them, so export a backup from **Settings → Backup**. Backups leave out API keys, your ChatGPT account and PDF files.
- Your API key is stored unencrypted in the extension's storage. Web pages cannot read it, but do not save one on a shared computer.
- Tokens for a ChatGPT plan stay in memory. Only your email address and the app's registration ID are saved, for the next sign-in.

| Permission | Used for |
| --- | --- |
| Access to `youtube.com` | Showing the panel and reading captions |
| `storage`, `unlimitedStorage` | Saving summaries, notes and PDFs |
| `sidePanel` | The side panel |
| `activeTab`, `scripting` | Reading the current page, only after you click the toolbar icon |
| `declarativeNetRequestWithHostAccess` | Adjusting headers so YouTube and local LLMs accept requests from the extension |
| Other sites (optional) | Asked per address, when you use an LLM or PDF at that address. A ChatGPT plan needs `auth.openai.com`, `api.openai.com` and `127.0.0.1`, where the sign-in result arrives |

## Differences from LiveWiki

Features that need a server are replaced or left out.

- **Share links**: copy, or export as `.md`.
- **Recommended videos and channel pages**: none. You can search your own items by channel name.
- **Sync between devices**: none. Export and import a backup file.
- **Floating quick menu**: replaced by the toolbar icon and side panel.

## Known limits

- Videos without captions, private, members-only and live videos, and scanned PDFs without text cannot be summarized.
- The source is sent in one request, not in chunks. Very long videos and documents need a model with a large context.
- Captions come from an unofficial YouTube endpoint. A change on YouTube's side can break it until it is fixed, and many requests in a short time can get you limited for a while.
- This is an early version. LLM connections, including the ChatGPT sign-in, were tested against a mock server. If a real service fails, please open an issue with the service and model name.

## Contribute and develop

Issues and pull requests are welcome. Please read the [contributing guide](CONTRIBUTING.md#contributing) and the [code of conduct](CODE_OF_CONDUCT.md) first. Report security problems privately, as described in the [security policy](SECURITY.md). Changes are listed in the [changelog](CHANGELOG.md).

No dependencies and no build. Edit the code, then click the reload button in `chrome://extensions`.

```bash
node --test   # Node.js 22 or later
```

The YouTube panel, the side panel and the tab view all run the same `app.html`. If a new LLM service has an OpenAI-compatible API, add one line to `PROVIDERS` in [`lib/llm.js`](extension/lib/llm.js).

## Support

If this project helps you, you can [buy me a coffee](https://buymeacoffee.com/curaai). Every feature is free either way.

## License

[MIT](LICENSE)

The bundled [PDF.js](https://github.com/mozilla/pdf.js) is under the [Apache License 2.0](extension/vendor/pdfjs/LICENSE), and its character maps (cmaps) are under [Adobe's license](extension/vendor/pdfjs/cmaps/LICENSE).

An independent project, not affiliated with LiveWiki, SNOW, YouTube or Google. The video in the screenshots is NASA Goddard's [Everything You Need To Know About NASA's Roman Space Telescope](https://www.youtube.com/watch?v=CDwemQH2zDU); the summary was written by Claude Haiku.
