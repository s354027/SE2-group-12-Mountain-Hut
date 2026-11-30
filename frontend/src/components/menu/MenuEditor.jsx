// MH-101 — Menu editor
// The props below are the agreed contract with
// the staff menus page:
//   id       string   – id of the textarea, linked to the page <label>
//   value    string   – current menu text
//   onChange (text) => void – receives the new text
//   disabled boolean  – read-only mode (e.g. while saving or slot started)
export default function MenuEditor({ id, value, onChange, disabled = false }) {
  return (
    <textarea
      id={id}
      className="menu-editor-textarea"
      rows={8}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
