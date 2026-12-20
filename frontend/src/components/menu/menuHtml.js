import { parseMenuMarkdown } from './menuMarkdown.js';

// MH-101 — conversions used by the visual MenuEditor.
// Menus are still stored as the small Markdown subset of menuMarkdown.js;
// the editor only shows them as formatted HTML while typing.

const BLOCK_TAGS = new Set(['DIV', 'P', 'BLOCKQUOTE', 'SECTION', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI']);
const LIST_TAGS = new Set(['UL', 'OL']);
const DEFAULT_STYLE = Object.freeze({ bold: false, italic: false });

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function segmentsToHtml(segments) {
  return segments.map((segment) => {
    if (segment.type === 'text') return escapeHtml(segment.text).replaceAll('\n', '<br>');
    const content = segmentsToHtml(segment.children);
    if (segment.type === 'bold') return `<strong>${content}</strong>`;
    if (segment.type === 'italic') return `<em>${content}</em>`;
    return `<strong><em>${content}</em></strong>`;
  }).join('');
}

function listToHtml(items) {
  const html = items.map((item) => {
    const content = segmentsToHtml(item.children) || '<br>';
    return `<li>${content}${item.lists.map((list) => listToHtml(list.items)).join('')}</li>`;
  }).join('');
  return `<ul>${html}</ul>`;
}

// Markdown → HTML shown inside the editor. All text is escaped.
export function markdownToHtml(text) {
  const blocks = parseMenuMarkdown(text);
  return blocks.map((block, index) => {
    const html = block.type === 'list'
      ? listToHtml(block.items)
      : `<div>${segmentsToHtml(block.children)}</div>`;
    // Two blocks of the same kind were separated by a blank line.
    const separator = index > 0 && blocks[index - 1].type === block.type ? '<div><br></div>' : '';
    return separator + html;
  }).join('');
}

function isBold(element) {
  if (element.tagName === 'B' || element.tagName === 'STRONG') return true;
  const weight = element.style?.fontWeight;
  return weight === 'bold' || Number(weight) >= 600;
}

function isItalic(element) {
  return element.tagName === 'I' || element.tagName === 'EM' || element.style?.fontStyle === 'italic';
}

// Keeps spaces outside the markers: "** soup **" would not be read back as bold.
function wrap(marker, content) {
  const trimmedStart = content.trimStart();
  const core = trimmedStart.trimEnd();
  if (!core) return content;
  const lead = content.slice(0, content.length - trimmedStart.length);
  const trail = trimmedStart.slice(core.length);
  return `${lead}${marker}${core}${marker}${trail}`;
}

function inlineToMarkdown(node, style = DEFAULT_STYLE) {
  if (node.nodeType === 3) return node.nodeValue.replaceAll(' ', ' ');
  if (node.nodeType !== 1) return '';
  if (node.tagName === 'BR') return '\n';

  const bold = !style.bold && isBold(node);
  const italic = !style.italic && isItalic(node);
  const inner = { bold: style.bold || bold, italic: style.italic || italic };
  let content = Array.from(node.childNodes).map((child) => inlineToMarkdown(child, inner)).join('');
  if (italic) content = wrap('*', content);
  if (bold) content = wrap('**', content);
  return content;
}

function isInline(node) {
  if (node.nodeType === 3) return true;
  if (node.nodeType !== 1) return false;
  return node.tagName !== 'BR' && !BLOCK_TAGS.has(node.tagName) && !LIST_TAGS.has(node.tagName);
}

function listToLines(list, depth) {
  const lines = [];
  for (const child of list.childNodes) {
    if (child.nodeType !== 1) continue;
    if (LIST_TAGS.has(child.tagName)) {
      // Chrome nests an indented list directly inside the parent <ul>.
      lines.push(...listToLines(child, depth + 1));
    } else if (child.tagName === 'LI') {
      const text = Array.from(child.childNodes)
        .filter((node) => !(node.nodeType === 1 && LIST_TAGS.has(node.tagName)))
        .map((node) => (isInline(node) || node.tagName === 'BR'
          ? inlineToMarkdown(node)
          : blockToLines(node).join(' ')))
        .join('')
        .replace(/\s+/g, (whitespace) => (whitespace.includes('\n') ? ' ' : whitespace))
        .trim();
      lines.push(`${'  '.repeat(depth)}- ${text}`);
      for (const nested of child.childNodes) {
        if (nested.nodeType === 1 && LIST_TAGS.has(nested.tagName)) lines.push(...listToLines(nested, depth + 1));
      }
    }
  }
  return lines;
}

function blockToLines(element) {
  const lines = [];
  let current = null;

  function flush() {
    if (current !== null) lines.push(...current.split('\n'));
    current = null;
  }

  for (const child of element.childNodes) {
    if (isInline(child)) {
      current = (current ?? '') + inlineToMarkdown(child);
    } else if (child.tagName === 'BR') {
      lines.push(...(current ?? '').split('\n'));
      current = null;
    } else if (LIST_TAGS.has(child.tagName)) {
      flush();
      lines.push(...listToLines(child, 0));
    } else {
      flush();
      const inner = blockToLines(child);
      lines.push(...(inner.length ? inner : ['']));
    }
  }
  flush();
  return lines;
}

// Editor DOM → Markdown that is saved and sent to the backend.
export function htmlToMarkdown(root) {
  const lines = blockToLines(root).map((line) => (line.trim() ? line : ''));
  while (lines.length && !lines.at(-1)) lines.pop();
  // Two adjacent bold runs ("**a****b**") are one bold run.
  return lines.join('\n').replaceAll('****', '');
}
