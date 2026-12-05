import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MenuEditor from '../src/components/menu/MenuEditor.jsx';

function Harness({ initial = '', onChange = () => {}, disabled = false }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <span id="menu-label">Menu</span>
      <MenuEditor
        id="menu"
        labelledBy="menu-label"
        value={value}
        disabled={disabled}
        onChange={(text) => { setValue(text); onChange(text); }}
      />
      <button type="button" onClick={() => setValue('Replaced *menu*')}>Replace</button>
    </>
  );
}

const editor = () => screen.getByRole('textbox', { name: 'Menu' });

afterEach(() => {
  delete document.execCommand;
  vi.restoreAllMocks();
});

test('shows the saved Markdown formatted, without asterisks', () => {
  render(<Harness initial={'**Starter**\n- Soup\n  - *vegan*'} />);

  expect(editor().querySelector('strong')).toHaveTextContent('Starter');
  expect(editor().querySelector('ul ul em')).toHaveTextContent('vegan');
  expect(editor()).not.toHaveTextContent('*');
});

test('typing emits Markdown', () => {
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);

  editor().innerHTML = '<b>Soup</b><div>Bread</div>';
  fireEvent.input(editor());

  expect(onChange).toHaveBeenLastCalledWith('**Soup**\nBread');
});

test('a value changed from outside replaces the content', () => {
  render(<Harness initial="Soup" />);

  fireEvent.click(screen.getByRole('button', { name: 'Replace' }));

  expect(editor()).toHaveTextContent('Replaced menu');
  expect(editor().querySelector('em')).toHaveTextContent('menu');
});

test('toolbar buttons run the matching formatting command', () => {
  document.execCommand = vi.fn(() => true);
  render(<Harness initial="Soup" />);

  fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
  fireEvent.click(screen.getByRole('button', { name: 'Italic' }));
  fireEvent.click(screen.getByRole('button', { name: 'Bullet list' }));

  expect(document.execCommand.mock.calls.map(([command]) => command))
    .toEqual(['bold', 'italic', 'insertUnorderedList']);
});

test('indent works only inside a list item', () => {
  document.execCommand = vi.fn(() => true);
  render(<Harness initial={'Soup\n- Bread'} />);

  const text = editor().querySelector('div').firstChild;
  document.getSelection().collapse(text, 1);
  fireEvent.click(screen.getByRole('button', { name: 'Indent' }));
  expect(document.execCommand).not.toHaveBeenCalled();

  document.getSelection().collapse(editor().querySelector('li').firstChild, 1);
  fireEvent.click(screen.getByRole('button', { name: 'Indent' }));
  expect(document.execCommand).toHaveBeenCalledWith('indent', false, undefined);
});

test('pasting keeps only plain text', () => {
  document.execCommand = vi.fn(() => true);
  render(<Harness />);

  fireEvent.paste(editor(), { clipboardData: { getData: (type) => (type === 'text/plain' ? 'Soup' : '<b>x</b>') } });

  expect(document.execCommand).toHaveBeenCalledWith('insertText', false, 'Soup');
});

test('disabled editor cannot be edited and has no preview toggle', () => {
  render(<Harness initial="Soup" disabled />);

  expect(editor()).toHaveAttribute('contenteditable', 'false');
  expect(screen.getByRole('button', { name: 'Bold' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: /preview/i })).not.toBeInTheDocument();
});
