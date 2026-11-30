// MH-101 — Formatted menu renderer
export default function MenuContent({ text }) {
  return (
    <pre className="menu-content" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>
      {text}
    </pre>
  );
}
