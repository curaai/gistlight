// Picks what answers a question from the saved material, without an index or a service.

// Runs of one script: "AI가" is "ai" and "가", so a particle does not hide a Latin word.
const TOKEN = /\p{sc=Hangul}+|[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー]+|(?:(?![\p{sc=Hangul}\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}])[\p{L}\p{N}])+/gu;
const HANGUL = /^\p{sc=Hangul}+$/u;
const CJK = /^[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー]+$/u;
// Words that ask rather than name something.
const STOP =
  /^(a|an|and|any|are|as|at|be|by|can|did|do|does|for|from|how|i|in|is|it|me|my|of|on|or|say|so|tell|than|that|the|their|them|there|these|they|this|to|was|what|when|where|which|who|why|will|with|would|you|your|about|more|please|explain)$|^(뭐|무엇|무슨|어떻|어떤|어디|언제|누가|누구|왜|얼마|알려|설명|대해|대한|관해|관한|있|없|해줘|주세요|인가|그리고|그럼|더|좀|것|거|수|내|나|그|이|저|은|는|가|을|를|의|에|도|로|와|과|만)(줘|요|게|는|은|을|를|야|지|니|나요|가요|까|습니다|입니다|인지|해|해줘|주세요|려줘|드려요|자세히)?$|^(자세히|계속)$/;
const PARTICLE = /(에서는|에서|에게|으로|부터|까지|처럼|보다|이란|란|은|는|이|가|을|를|의|에|도|로|와|과|만)$/;

const tokens = (text) => String(text ?? '').toLowerCase().match(TOKEN) ?? [];
const flat = (text) => ' ' + tokens(text).join(' ') + ' ';
const pairs = (word) => Array.from({ length: word.length - 1 }, (_, i) => word.slice(i, i + 2));

/** The words of a question that are worth looking for. */
export function words(question) {
  const found = tokens(question)
    .filter((word) => !STOP.test(word))
    // Chinese and Japanese put no spaces between words, so each pair of characters stands for one.
    .flatMap((word) => (CJK.test(word) && word.length > 2 ? pairs(word) : [word]))
    .filter((word) => word.length > 1 || !/^[a-z]$/.test(word));
  return [...new Set(found)];
}

/** How well `text` (made by flat) holds `word`: 0 to 1. */
function match(word, text) {
  if (!HANGUL.test(word)) {
    if (CJK.test(word)) return text.includes(word) ? 1 : 0;
    // Latin words and numbers match at the start of a word, so "telescopes" finds "telescope".
    return text.includes(' ' + (word.length > 3 ? word.replace(/s$/, '') : word)) ? 1 : 0;
  }
  const stem = word.replace(PARTICLE, '');
  if (text.includes(word) || (stem.length > 1 && text.includes(stem))) return 1;
  const all = pairs(stem.length > 1 ? stem : word);
  const share = all.filter((pair) => text.includes(pair)).length / (all.length || 1);
  return share >= 0.5 ? share : 0; // one stray pair, such as an ending, is not a match
}

/** Rare words count more. `texts` are the things the words are looked for in. */
function weigh(terms, texts) {
  return terms.map((word) => {
    const found = texts.filter((text) => match(word, text)).length;
    return [word, found ? Math.log(1 + texts.length / found) : 0];
  });
}

/**
 * The rows that fit the question best. A row has {title, summary, body}; a title counts most.
 * Rows that share no word with the question are left out.
 */
export function find(question, rows, limit = 6) {
  // ponytail: scans every text for every question; add an index if libraries reach thousands of items.
  const fields = rows.map((row) => [flat(row.title), flat(row.summary), flat(row.body)]);
  const weights = weigh(words(question), fields.map((field) => field.join('')));
  return rows
    .map((row, i) => ({
      row,
      score: weights.reduce((sum, [word, weight]) => sum + weight * (4 * match(word, fields[i][0]) + 2 * match(word, fields[i][1]) + match(word, fields[i][2])), 0),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.row);
}

/**
 * The script lines that match the question, in their order, at most `budget` characters in all.
 * A line longer than that (a PDF page) is cut around its first match.
 */
export function passages(question, lines, budget) {
  const texts = lines.map((line) => flat(line.x));
  const weights = weigh(words(question), texts);
  const scored = lines
    .map((line, i) => ({ i, score: weights.reduce((sum, [word, weight]) => sum + weight * match(word, texts[i]), 0) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  const picked = new Map();
  let left = budget;
  for (const { i } of scored) {
    if (left < 100) break;
    let x = lines[i].x;
    const most = Math.min(left, 2000);
    if (x.length > most) {
      const lower = x.toLowerCase();
      const at = Math.max(0, Math.min(...weights.map(([word]) => lower.indexOf(word.slice(0, 2))).filter((n) => n >= 0), x.length));
      const from = Math.max(0, Math.min(at - 200, x.length - most));
      x = x.slice(from, from + most);
    }
    picked.set(i, { ...lines[i], x });
    left -= x.length + 1;
  }
  return [...picked.keys()].sort((a, b) => a - b).map((i) => picked.get(i));
}
