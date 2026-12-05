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
