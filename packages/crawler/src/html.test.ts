import { describe, expect, it } from 'vitest';
import { decodeEntities, readableText, textOf } from './html.js';

/** How `readableText` was written before: right, but slow on hostile pages. */
function readableTextBefore(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<br\b[^>]*>|<\/(?:li|tr)\s*>/gi, '\n')
      .replace(/<\/?(?:p|div|h[1-6]|ul|ol|section|table)\b[^>]*>/gi, '\n\n')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n-\s*\n+/g, '\n- ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n+(?=\n- )/g, '')
    .trim();
}

const POSTINGS = [
  `<style>p{}</style><h2>We&nbsp;are</h2><p>One<br/>two</p><!-- hi -->
   <ul><li>First</li><li><p>Second &amp; third</p></li></ul><script>x()</script><div>End</div>`,
  '<H2 class="a">About</H2><P>We build <b>tools</b> &mdash; fast.</P><UL>\n<LI>One</LI >\n<LI>Two</LI></UL>',
  '<div><section><h3>Pay</h3><table><tr><td>Base</td><td>$150,000</td></tr><tr><td>Bonus</td></tr></table></section></div>',
  '<p>Line<br>two<br />three</p><ol><li data-x="1">a<ul><li>b</li></ul></li></ol><link rel="x"><pre>kept  as  text</pre>',
  '<SCRIPT type="application/ld+json">{"a":"</p>"}</SCRIPT ><p>After</p><STYLE>\n.a>b{}\n</STYLE>Tail',
  'Plain text, 3 < 4 and 5 > 2, no tags.',
  '<!---->a<!-- one --><!-- two\n-->b<p>c</p>',
  '<p>An open <script>alert(1)<p>never closed</p> and a <style>x{} one too',
  '<p1>not a paragraph</p1><h7>nor a heading</h7><listing>nor an item</listing><br-x>odd</li x>',
  '',
];

describe('readableText', () => {
  it('reads postings as it did before', () => {
    for (const html of POSTINGS) expect(readableText(html)).toBe(readableTextBefore(html));
    expect(readableText(POSTINGS[0] ?? '')).toBe(
      'We are\n\nOne\ntwo\n- First\n- Second & third\n\nEnd',
    );
  });

  it('reads on after a comment that never ends', () => {
    expect(readableText('<p>c</p><!-- never closed <p>d</p>')).toBe('c\n\nd');
  });

  it("isn't slowed down by a page made to slow it down", () => {
    const size = 200_000;
    const hostile = ['<!--', '<script', '<style ', '<', '<li', '</script', '<!-- -', '&a', '\n'];
    for (const piece of hostile) {
      const html = piece.repeat(Math.ceil(size / piece.length));
      const started = performance.now();
      readableText(html);
      textOf(html);
      expect(performance.now() - started, piece).toBeLessThan(100);
    }
  });

  it('reads no further than a posting could be long', () => {
    const text = readableText(`${'a'.repeat(1_000_000)}<p>past the end</p>`);
    expect(text).toHaveLength(1_000_000);
  });
});

describe('textOf', () => {
  it('keeps the words and drops the tags', () => {
    expect(textOf('<h2>About</h2>\n<p>We&nbsp;build <b>tools</b>.</p>')).toBe(
      'About We build tools .',
    );
    expect(textOf('Senior PM, 3 < 4')).toBe('Senior PM, 3 < 4');
  });

  it('leaves out scripts and styles, which nobody sees', () => {
    expect(textOf('<style>.a{color:red}</style><p>Pay</p><SCRIPT>track()</SCRIPT >here')).toBe(
      'Pay here',
    );
    // Without its end it is no script: the words after it are kept.
    expect(textOf('<p>One</p><script>two')).toBe('One two');
  });
});
