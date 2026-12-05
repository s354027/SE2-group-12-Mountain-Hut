import { expect, test } from 'vitest';
import { htmlToMarkdown, markdownToHtml } from '../src/components/menu/menuHtml.js';

function editorWith(html) {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
}

const md = (html) => htmlToMarkdown(editorWith(html));

test('bold and italic become Markdown markers', () => {
  expect(md('<b>Soup</b> and <i>bread</i>')).toBe('**Soup** and *bread*');
  expect(md('<strong>Soup</strong> <em>bread</em>')).toBe('**Soup** *bread*');
  expect(md('<b><i>Chef special</i></b>')).toBe('***Chef special***');
});

test('spaces stay outside the markers and empty markers are dropped', () => {
  expect(md('<b>Soup </b>today')).toBe('**Soup** today');
  expect(md('<b> </b>Soup')).toBe(' Soup');
});

test('styled spans produced by the browser are understood', () => {
  expect(md('<span style="font-weight: bold">Soup</span> <span style="font-style: italic">bread</span>'))
    .toBe('**Soup** *bread*');
});

test('adjacent bold runs are merged', () => {
  expect(md('<b>Polen</b><b>ta</b>')).toBe('**Polenta**');
});

test('lines and blank lines', () => {
  expect(md('Starter<div>Main</div><div><br></div><div>Dessert</div>')).toBe('Starter\nMain\n\nDessert');
  expect(md('<div>A<br>B</div>')).toBe('A\nB');
  expect(md('<div>Soup</div><div><br></div><div><br></div>')).toBe('Soup');
  expect(md('<div><br></div>')).toBe('');
});

test('lists and sub-items (both nesting styles)', () => {
  expect(md('<ul><li><b>Soup</b><ul><li>vegan</li></ul></li><li>Bread</li></ul>'))
    .toBe('- **Soup**\n  - vegan\n- Bread');
  // Chrome puts an indented list directly inside the parent <ul>.
  expect(md('<ul><li>Soup</li><ul><li>vegan</li><ul><li>no nuts</li></ul></ul></ul>'))
    .toBe('- Soup\n  - vegan\n    - no nuts');
  expect(md('<ul><li><br></li></ul>')).toBe('- ');
});

test('non-breaking spaces become normal spaces', () => {
  expect(md('Polenta&nbsp;and&nbsp;stew')).toBe('Polenta and stew');
});

test('markdownToHtml shows formatting and escapes text', () => {
  expect(markdownToHtml('**Soup** and *bread*')).toBe('<div><strong>Soup</strong> and <em>bread</em></div>');
  expect(markdownToHtml('<script>alert(1)</script>')).toBe('<div>&lt;script&gt;alert(1)&lt;/script&gt;</div>');
  expect(markdownToHtml('')).toBe('');
});

test('round trip keeps the saved Markdown unchanged', () => {
  const samples = [
    '**Starter**\n- Barley soup\n  - vegan option\n- Bread',
    'Lunch of the day\n\n*Dessert* included',
    'A\nB',
    '- **Polenta** with *venison* stew\n  - gluten free\n    - ask the staff',
    '***Chef special***',
  ];
  for (const sample of samples) {
    expect(htmlToMarkdown(editorWith(markdownToHtml(sample)))).toBe(sample);
  }
});

// EMPTY LIST ITEMS

test('renders empty Markdown list items using a line break', () => {
  expect(markdownToHtml('- \n- Bread'))
    .toBe('<ul><li><br></li><li>Bread</li></ul>');
});

test('preserves empty items during round-trip conversion', () => {
  const markdown = '- \n- Bread';

  expect(
    htmlToMarkdown(editorWith(markdownToHtml(markdown))),
  ).toBe(markdown);
});

// NON-ELEMENT DOM NODES

test('ignores comments inside formatted inline elements', () => {
  expect(md('<strong>Soup<!-- comment --> and bread</strong>'))
    .toBe('**Soup and bread**');
});

test('ignores non-element nodes and unsupported children inside lists', () => {
  expect(md(
    '<ul>\n' +
    '<!-- comment -->' +
    '<span>Ignored content</span>' +
    '<li>Soup</li>\n' +
    '<li>Bread</li>' +
    '</ul>',
  )).toBe('- Soup\n- Bread');
});

// BLOCK ELEMENTS INSIDE LIST ITEMS

test('converts block elements inside list items into plain lines', () => {
  expect(md(
    '<ul>' +
      '<li><div>Soup<br>Bread</div></li>' +
      '<li><p><strong>Cheese</strong></p></li>' +
    '</ul>',
  )).toBe('- Soup Bread\n- **Cheese**');
});

// EMPTY BLOCK ELEMENTS

test('preserves empty block elements between paragraphs', () => {
  expect(md(
    '<div>Starter</div>' +
    '<div></div>' +
    '<div>Main course</div>' +
    '<p></p>' +
    '<div>Dessert</div>',
  )).toBe('Starter\n\nMain course\n\nDessert');
});

test('removes trailing empty blocks', () => {
  expect(md('<div>Soup</div><div></div><p></p>'))
    .toBe('Soup');

  expect(md('<div></div><p></p>'))
    .toBe('');
});

// NESTED FORMATTING

test('avoids duplicate markers for repeated formatting', () => {
  expect(md('<strong><b>Soup</b></strong>'))
    .toBe('**Soup**');

  expect(md('<em><i>Bread</i></em>'))
    .toBe('*Bread*');

  expect(md(
    '<strong><b><em><i>Special</i></em></b></strong>',
  )).toBe('***Special***');
});

test('recognizes numeric font weights', () => {
  expect(md('<span style="font-weight: 600">Soup</span>'))
    .toBe('**Soup**');

  expect(md('<span style="font-weight: 700">Bread</span>'))
    .toBe('**Bread**');

  expect(md('<span style="font-weight: 400">Cheese</span>'))
    .toBe('Cheese');
});

// HTML ESCAPING

test('escapes all supported HTML special characters', () => {
  expect(markdownToHtml(`Soup & bread < "special" > 'today'`))
    .toBe(
      '<div>Soup &amp; bread &lt; &quot;special&quot; &gt; &#39;today&#39;</div>',
    );
});

// ORDERED LIST NORMALIZATION

test('normalizes ordered HTML lists into Markdown bullet lists', () => {
  expect(md(
    '<ol><li>Soup</li><li>Bread</li></ol>',
  )).toBe('- Soup\n- Bread');
});

test('preserves nested ordered lists as nested bullet lists', () => {
  expect(md(
    '<ol>' +
      '<li>Soup<ol><li>Vegan</li></ol></li>' +
      '<li>Bread</li>' +
    '</ol>',
  )).toBe('- Soup\n  - Vegan\n- Bread');
});

// SEPARATE LIST BLOCKS

test('preserves the separation between consecutive lists', () => {
  expect(markdownToHtml('- Soup\n\n- Bread'))
    .toBe(
      '<ul><li>Soup</li></ul>' +
      '<div><br></div>' +
      '<ul><li>Bread</li></ul>',
    );
});