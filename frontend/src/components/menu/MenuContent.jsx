import { Fragment } from 'react';
import { parseMenuMarkdown } from './menuMarkdown.js';
import './MenuEditor.css';

function Inline({ segments }) {
  return segments.map((segment, index) => {
    if (segment.type === 'text') return <Fragment key={index}>{segment.text}</Fragment>;
    const content = <Inline segments={segment.children} />;
    if (segment.type === 'bold') return <strong key={index}>{content}</strong>;
    if (segment.type === 'italic') return <em key={index}>{content}</em>;
    return <strong key={index}><em>{content}</em></strong>;
  });
}

function MenuList({ items }) {
  return (
    <ul>
      {items.map((item, index) => (
        <li key={index}>
          <Inline segments={item.children} />
          {item.lists.map((list, listIndex) => <MenuList key={listIndex} items={list.items} />)}
        </li>
      ))}
    </ul>
  );
}

// React escapes text automatically. No HTML injection or Markdown library.
export default function MenuContent({ text }) {
  return (
    <div className="menu-content">
      {parseMenuMarkdown(text).map((block, index) => block.type === 'list'
        ? <MenuList key={index} items={block.items} />
        : <p key={index}><Inline segments={block.children} /></p>)}
    </div>
  );
}
