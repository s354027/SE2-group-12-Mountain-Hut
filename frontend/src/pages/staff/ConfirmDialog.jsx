import { useEffect, useRef } from 'react';

// MH-101 — in-app confirmation dialog (replaces window.confirm).
// Rendered above other modals; Esc cancels it without closing what is below.
export default function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  busyLabel = 'Working...',
  busy = false,
  error = '',
  onConfirm,
  onCancel,
}) {
  const cancelRef = useRef(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !busy) {
        event.stopImmediatePropagation();
        onCancel();
      }
    }
    // Capture phase: runs before the listener of the dialog underneath.
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [busy, onCancel]);

  return (
    <>
      <div className="modal-backdrop fade show menus-confirm-backdrop" />
      <div
        className="modal fade show d-block menus-confirm-modal"
        tabIndex="-1"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="menus-confirm-title"
        aria-describedby="menus-confirm-message"
      >
        <div className="modal-dialog modal-dialog-centered">
          <div className="modal-content">
            <div className="modal-body">
              <span className="menus-confirm-icon" aria-hidden="true">
                <i className="bi bi-trash3" />
              </span>
              <h2 className="menus-confirm-title" id="menus-confirm-title">{title}</h2>
              <p id="menus-confirm-message" className="menus-confirm-message">{message}</p>
              {error && <p role="alert" className="form-error mb-0">{error}</p>}
            </div>
            <div className="modal-footer">
              <button ref={cancelRef} type="button" className="menus-btn menus-btn-outline" onClick={onCancel} disabled={busy}>
                {cancelLabel}
              </button>
              <button type="button" className="menus-btn menus-btn-danger" onClick={onConfirm} disabled={busy}>
                {busy ? busyLabel : confirmLabel}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
