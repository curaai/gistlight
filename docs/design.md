# Design

The rules every screen of LiveWiki Alter follows. Change this file first, then the code.

## Idea

Someone studies a video with a pen and a highlighter. **Ink** is the pen: text and everything you can press, near-black on white and near-white on black. **Amber** is the highlighter: the moment that is playing now, and text you marked. There is no other brand color, so the one amber spot on a screen always means "here".

The product is a tool that sits beside a video, so the ordinary controls stay quiet and the picture and the words carry the page. The quality has to come from type, spacing, alignment, fine lines and soft depth, not from color. The one memorable element is the **time strip**.

## Color

Defined once, in `extension/base.css`, with `light-dark()`. No other file contains a hex value, except scripts that run inside other people's pages and exported pages, which repeat the same values.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--page` | `#ffffff` | `#111113` | Reading surface |
| `--rail` | `#f7f7f8` | `#0b0b0d` | Sidebar, and the ground behind a panel |
| `--raised` | `#ffffff` | `#1b1b1e` | Menus, dialogs, floating buttons |
| `--soft` | `#f4f4f5` | `#1d1d21` | Quiet fill: buttons, user messages, code |
| `--hover` | `#eaeaec` | `#2a2a2f` | Hover and pressed fill |
| `--line` | `#e9e9ec` | `#27272c` | Dividers and hairline borders |
| `--edge` | `#8e8e96` | `#6e6e77` | Border of form inputs and checkboxes (3:1 against `--page`) |
| `--ink` | `#18181b` | `#f1f1f3` | Text |
| `--muted` | `#62626b` | `#a1a1aa` | Secondary text, time stamps (never below 4.5:1) |
| `--accent` | `#18181b` | `#f1f1f3` | Links (underlined), selected icon, focus ring |
| `--fill` | `#18181b` | `#f4f4f5` | Primary button |
| `--on-fill` | `#ffffff` | `#111113` | Text on it |
| `--tint` | `#efeff1` | `#27272c` | Selected row, drop target |
| `--now` | `#ffc53d` | `#ffc53d` | The moment playing now |
| `--on-now` | `#1c1400` | `#1c1400` | Text on it |
| `--now-soft` | `#fff6dc` | `#262117` | Background of the section playing now, `<mark>` |
| `--danger` | `#c02a1d` | `#ff9d92` | Errors, delete |
| `--ok` | `#13734a` | `#6fd6a2` | Saved, connected: a small icon, never an area |

Amber is never a button, a link or a decoration.

## Depth

- Floating panels, menus and dialogs in light: a `--line` hairline and two shadows, `0 1px 2px` at 4% and `0 12px 32px` at 8% black. In dark: a 1px ring of white at 8% and `0 12px 32px` at 50% black, because a shadow alone does not show there.
- The large field on the home page is the only thing in the flow of a page that is raised: radius 16, hairline, a very soft shadow, and in dark a 4% white line along the inner top edge.
- Thumbnails have a 1px inner ring (black at 6% in light, white at 8% in dark), so that a white picture does not run into the page.

## Type

Pretendard Variable (SIL OFL), shipped with the extension in `extension/fonts/`. Nothing is loaded from the network. The fallback is `system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`.

| Role | Size / line | Weight |
|---|---|---|
| Page title | 26 / 34 | 700, tracking -0.02em |
| Section title | 18 / 26 | 700, tracking -0.01em |
| Topic title | 16 / 24 | 650 |
| Reading text | 16 / 28 | 400 |
| Interface text | 14 / 20 | 500 |
| Secondary | 13 / 18 | 450 |

In the YouTube panel, reading text is 14 / 23 and topic titles are 14.5 / 22. Nothing is smaller than 12. Times and counts use tabular numerals. Headings balance, paragraphs use `text-wrap: pretty`, Korean keeps words whole (`word-break: keep-all`). Reading text is at most 68 characters wide.

## Shape and space

- Spacing steps: 4, 8, 12, 16, 24, 32, 48. Space separates groups. More space above a heading than below it.
- Radius says what a thing is: 6 for chips and time stamps, 10 for controls, 14 for containers that float (menu, dialog, panel).
- Do not put content in a box to group it. A border or fill is for something that is a separate object: an input, a message, a floating panel. No box inside a box.
- Shadows only as described under Depth. No colored bar down one side of a box, no gradient, no glass.
- Controls are 36 high, 32 in the YouTube panel, 44 for the main action of a screen.

## Time strip

One thin bar that is the whole video. Each topic is a segment as wide as it is long, with a 2px gap. Played segments are `--ink` at 75%, the segment playing now is `--now`, the rest `--hover`. The bar is 6 high, inside a 24 high hit area. The segment playing now, and any segment under the pointer, is 10 high, so that the position does not depend on color alone. Hovering a segment shows its time and title. Clicking it seeks. While a summary is being written, segments appear as topics arrive.

The timeline below it lists the same topics as real buttons, so the strip is hidden from assistive technology and skipped by the keyboard.

## Parts

- **Primary button**: `--fill`. One per view.
- **Other buttons**: no border, `--soft` fill, `--hover` on hover. On a dialog, menu, notice or pill the fill is one step stronger, because `--soft` would not show there. Icon buttons have no fill until hover.
- **Input**: `--page` background, 1px `--edge` border, `--accent` ring on focus.
- **Tabs**: text only. The selected tab is `--ink` with a 2px `--ink` underline.
- **Time stamp**: tabular, `--muted` text, no fill; `--ink` on `--hover` under the pointer. Only on the title of the topic playing now it is a `--now` chip with `--on-now` text. One amber chip per screen.
- **Key points**: plain numbered reading text, numbers in `--muted`. Not in a box.
- **Lists of items**: a row with a thumbnail (16:9, radius 8) or a type icon, a title and one line of detail. No card border.
- **Empty and error states**: say what happened and offer the one action that helps.
- **Loading**: a skeleton in the shape of the content. A spinner only inside a button or a status line.

## Motion

Motion answers an action and stays under 200 ms, with `cubic-bezier(0.23, 1, 0.32, 1)`. Buttons press to 0.98. Menus and dialogs grow from 0.97 with opacity, menus from the corner of their button. Tabs, keyboard shortcuts and streamed text do not animate. Only named properties are transitioned, never `all`. With `prefers-reduced-motion`, nothing moves.

## Always

Visible focus (2px `--accent`, offset 2). Light and dark are both designed. No horizontal scrolling at 320px. Long titles, empty titles and English text all fit. Icon buttons have a label. State is never shown by color alone.
