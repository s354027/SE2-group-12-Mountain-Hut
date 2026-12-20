// A deliberately small Markdown subset for menus. All content stays plain text
// until MenuContent renders it as React elements.
export function parseInline(text, nested = true) {
  const segments = [];
  const markers = /\*+/g;
  let cursor = 0;
  let match;

  function appendText(value) {
    if (!value) return;
    const last = segments[segments.length - 1];
    if (last?.type === "text") last.text += value;
    else segments.push({ type: "text", text: value });
  }

  while ((match = markers.exec(text)) !== null) {
    const marker = match[0];
    appendText(text.slice(cursor, match.index));
    cursor = markers.lastIndex;
    if (marker.length > 3) {
      appendText(marker);
      continue;
    }

    // Match whole asterisk runs rather than treating half of ** as italic.
    const closing = /\*+/g;
    closing.lastIndex = cursor;
    let end;
    while ((end = closing.exec(text)) !== null) {
      if (end[0] === marker) break;
    }
    if (!end || end.index === cursor || !text.slice(cursor, end.index).trim()) {
      appendText(marker);
      continue;
    }

    const content = text.slice(cursor, end.index);
    segments.push({
      type:
        marker.length === 1
          ? "italic"
          : marker.length === 2
            ? "bold"
            : "boldItalic",
      children: nested
        ? parseInline(content, false)
        : [{ type: "text", text: content }],
    });
    cursor = closing.lastIndex;
    markers.lastIndex = cursor;
  }
  appendText(text.slice(cursor));
  return segments;
}

export function parseMenuMarkdown(text) {
  const blocks = [];
  let paragraph = [];
  let lists = [];

  function flushParagraph() {
    if (paragraph.length) {
      blocks.push({
        type: "paragraph",
        children: parseInline(paragraph.join("\n")),
      });
      paragraph = [];
    }
  }

  for (const line of String(text ?? "").split(/\r\n?|\n/)) {
    if (!line.trim()) {
      flushParagraph();
      lists = [];
      continue;
    }

    const item = /^( *)[-*][ \t]+/.exec(line);
    const content = item ? line.slice(item[0].length) : "";
    if (!item || /[\u2028\u2029]/.test(content)) {
      lists = [];
      paragraph.push(line);
      continue;
    }

    flushParagraph();
    const depth = Math.floor(item[1].length / 2);
    // Dedenting goes back to an existing list. A deeper item belongs to
    // the immediately preceding item, never directly to a <ul>.
    while (lists.length > 1 && depth < lists.at(-1).depth) lists.pop();
    if (!lists.length) {
      const list = { type: "list", items: [] };
      blocks.push(list);
      lists.push({ depth, list });
    } else if (depth > lists.at(-1).depth) {
      const parent = lists.at(-1).list.items.at(-1);
      const list = { type: "list", items: [] };
      parent.lists.push(list);
      lists.push({ depth, list });
    }
    lists.at(-1).list.items.push({ children: parseInline(content), lists: [] });
  }
  flushParagraph();
  return blocks;
}
