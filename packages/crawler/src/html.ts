const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  // Greenhouse writes pay as "$150,000 &mdash; $190,000".
  mdash: '—',
  ndash: '–',
  minus: '-',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  bull: '•',
  middot: '·',
  trade: '™',
  reg: '®',
  copy: '©',
  euro: '€',
  pound: '£',
  eacute: 'é',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] === '#') {
      const code = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED[e.toLowerCase()] ?? whole;
  });
}

/** More than any posting. Longer input is cut before it is read, so the work has a ceiling. */
const MAX_HTML_CHARS = 1_000_000;

const isWord = (code: number) =>
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  code === 95 ||
  (code >= 97 && code <= 122);
const isSpace = (code: number) => code === 32 || (code >= 9 && code <= 13);

/** The longest tag name that matters here is "section". A longer one is no tag we know. */
const MAX_NAME = 8;

interface Tag {
  /** Lower case, without the slash. Empty for `<!doctype>`, `< 3` and the like. */
  name: string;
  closing: boolean;
  /** A closing tag with nothing but spaces after its name. */
  bare: boolean;
}

function readTag(html: string, open: number, close: number): Tag {
  let at = open + 1;
  const closing = html.charCodeAt(at) === 47;
  if (closing) at++;
  let end = at;
  while (end < close && end - at <= MAX_NAME && isWord(html.charCodeAt(end))) end++;
  const name = end - at > MAX_NAME ? '' : html.slice(at, end).toLowerCase();
  let rest = end;
  while (rest < close && isSpace(html.charCodeAt(rest))) rest++;
  return { name, closing, bare: closing && rest === close };
}

interface Reading {
  /** Leave out `<!-- comments -->`. */
  comments: boolean;
  /** What stands in for a tag. */
  instead(tag: Tag): string;
}

/**
 * Replaces tags, and leaves out `<script>` and `<style>` with what is inside them. One pass
 * from left to right: the time it takes grows with the length of the text and no faster,
 * whatever the text is. (A pattern such as `<script\b[\s\S]*?</script>` starts over at every
 * `<script`, which takes seconds on a page made of them.)
 */
function withoutTags(html: string, { comments, instead }: Reading): string {
  const out: string[] = [];
  // An end that isn't there is looked for once, not again from every later start.
  const noEnd = { comment: false, script: false, style: false };
  let at = 0;
  for (;;) {
    const open = html.indexOf('<', at);
    if (open < 0) break;
    out.push(html.slice(at, open));

    if (comments && !noEnd.comment && html.startsWith('!--', open + 1)) {
      const end = html.indexOf('-->', open + 4);
      if (end >= 0) {
        out.push(' ');
        at = end + 3;
        continue;
      }
      noEnd.comment = true;
    }

    const close = html.indexOf('>', open + 1);
    // No tag ends after this, so the rest is text.
    if (close < 0) {
      at = open;
      break;
    }
    const tag = readTag(html, open, close);
    if (!tag.closing && (tag.name === 'script' || tag.name === 'style') && !noEnd[tag.name]) {
      const ending = tag.name === 'script' ? /<\/script\s*>/gi : /<\/style\s*>/gi;
      ending.lastIndex = open + 1 + tag.name.length;
      if (ending.test(html)) {
        out.push(' ');
        at = ending.lastIndex;
        continue;
      }
      noEnd[tag.name] = true;
    }
    out.push(instead(tag));
    at = close + 1;
  }
  out.push(html.slice(at));
  return out.join('');
}

const BLOCKS = new Set('p div h1 h2 h3 h4 h5 h6 ul ol section table'.split(' '));

function lineBreaks({ name, closing, bare }: Tag): string {
  if (name === 'li' && !closing) return '\n- ';
  if (name === 'br' && !closing) return '\n';
  if ((name === 'li' || name === 'tr') && bare) return '\n';
  return BLOCKS.has(name) ? '\n\n' : ' ';
}

/** Visible text of an HTML fragment with its paragraphs and lists kept, for reading in full. */
export function readableText(html: string): string {
  return decodeEntities(
    withoutTags(html.slice(0, MAX_HTML_CHARS), { comments: true, instead: lineBreaks }),
  )
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n-\s*\n+/g, '\n- ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n+(?=\n- )/g, '')
    .trim();
}

/**
 * Visible text of an HTML fragment, whitespace collapsed. What is inside `<script>` and
 * `<style>` is not visible, so it is left out.
 */
export function textOf(html: string): string {
  return decodeEntities(withoutTags(html, { comments: false, instead: () => ' ' }))
    .replace(/\s+/g, ' ')
    .trim();
}
