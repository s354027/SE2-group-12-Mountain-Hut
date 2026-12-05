import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import MenuEditor from '../../components/menu/MenuEditor.jsx';
import MenuContent from '../../components/menu/MenuContent.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import {
  formatTimeRange, hasStarted, mealIcon, mealLabel, priceFormatter, readableDateKey, shortTime,
} from './menuSlots.js';

// MH-101 — dialog to view and define the menus of one slot (MH-10).
// Mounted only while open, so its state resets every time it is closed.

const EMPTY_FORM = { description: '', price: '' };

function preview(text, length = 40) {
  const singleLine = String(text ?? '').replace(/\s+/g, ' ').trim();
  return singleLine.length > length ? `${singleLine.slice(0, length)}…` : singleLine;
}

// Previous menus from the oldest to the most recent slot (the API returns them newest first).
// Menus without a slot go last.
function sortHistory(menus) {
  return [...menus].sort((a, b) =>
    String(a.slot?.date ?? '9999').localeCompare(String(b.slot?.date ?? '9999'))
    || String(a.slot?.startTime ?? '').localeCompare(String(b.slot?.startTime ?? ''))
    || a.id - b.id);
}

function priceToInput(price) {
  return price === null || price === undefined ? '' : String(Number(price));
}

// Empty price → null; otherwise a finite number >= 0 (undefined when invalid).
function parsePrice(value) {
  const trimmed = String(value ?? '').trim();
  if (trimmed === '') return null;
  const price = Number(trimmed);
  return Number.isFinite(price) && price >= 0 ? price : undefined;
}

export default function MenuSlotModal({ slot, onClose, onSlotStarted }) {
  const started = hasStarted(slot);

  const [menus, setMenus] = useState([]);
  const [menusLoading, setMenusLoading] = useState(true);
  const [menusError, setMenusError] = useState('');

  const [form, setForm] = useState(EMPTY_FORM);
  const [editingMenuId, setEditingMenuId] = useState(null);
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState('');
  const [reuseId, setReuseId] = useState('');

  const [menuToDelete, setMenuToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const closeRef = useRef(null);
  const busy = saving || deleting;

  async function loadMenus() {
    setMenusLoading(true);
    setMenusError('');
    try {
      setMenus(await api.get(`/menus?slotId=${slot.id}`));
    } catch (err) {
      setMenus([]);
      setMenusError(err.message || 'Could not load the menus of this slot.');
    } finally {
      setMenusLoading(false);
    }
  }

  async function loadHistory() {
    setHistoryError('');
    try {
      setHistory(sortHistory(await api.get('/menus/history')));
    } catch (err) {
      setHistory([]);
      setHistoryError(err.message || 'Could not load previous menus.');
    }
  }

  useEffect(() => {
    void loadMenus();
    if (!started) void loadHistory();
    closeRef.current?.focus();
  }, [slot.id]);

  // Lock the page scroll behind the dialog.
  useEffect(() => {
    document.body.classList.add('modal-open');
    return () => document.body.classList.remove('modal-open');
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !menuToDelete && !busy) onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [menuToDelete, busy, onClose]);

  function requestClose() {
    if (!busy) onClose();
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingMenuId(null);
    setFormError('');
    setReuseId('');
  }

  function startEdit(menu) {
    setEditingMenuId(menu.id);
    setForm({ description: menu.description ?? '', price: priceToInput(menu.price) });
    setFormError('');
    setMessage('');
    setReuseId('');
  }

  function reuseSelectedMenu() {
    const source = history.find((menu) => String(menu.id) === reuseId);
    if (!source) return;
    setForm({ description: source.description ?? '', price: priceToInput(source.price) });
    setFormError('');
    setMessage('Previous menu copied: you can change it before saving.');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage('');

    if (!form.description.trim()) {
      setFormError('Menu description is required.');
      return;
    }
    const price = parsePrice(form.price);
    if (price === undefined) {
      setFormError('Price must be a number greater than or equal to 0.');
      return;
    }
    setFormError('');

    setSaving(true);
    try {
      if (editingMenuId === null) {
        await api.post('/menus', { slotId: slot.id, description: form.description, price });
      } else {
        await api.put(`/menus/${editingMenuId}`, { description: form.description, price });
      }
      resetForm();
      setMessage('Menu saved.');
      await loadMenus();
    } catch (err) {
      setFormError(err.message || 'Could not save the menu.');
      if (err.status === 409) onSlotStarted?.();
    } finally {
      setSaving(false);
    }
  }

  function askDelete(menu) {
    setDeleteError('');
    setMessage('');
    setMenuToDelete(menu);
  }

  function cancelDelete() {
    if (deleting) return;
    setMenuToDelete(null);
    setDeleteError('');
  }

  async function confirmDelete() {
    const menu = menuToDelete;
    setDeleting(true);
    setDeleteError('');
    try {
      await api.del(`/menus/${menu.id}`);
      if (editingMenuId === menu.id) resetForm();
      setMenuToDelete(null);
      setMessage('Menu deleted.');
      await loadMenus();
    } catch (err) {
      setDeleteError(err.message || 'Could not delete the menu.');
      if (err.status === 409) onSlotStarted?.();
    } finally {
      setDeleting(false);
    }
  }

  const reuseSource = history.find((menu) => String(menu.id) === reuseId) ?? null;
  const titleId = `menus-slot-title-${slot.id}`;

  return (
    <>
      <div className="modal-backdrop fade show" />
      <div
        className="modal fade show d-block menus-slot-modal"
        tabIndex="-1"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => { if (event.target === event.currentTarget) requestClose(); }}
      >
        <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
          <div className="modal-content">
            <div className="modal-header">
              <span className={`menus-meal-icon menus-meal-icon--${String(slot.meal).toLowerCase()}`} aria-hidden="true">
                <i className={`bi ${mealIcon(slot.meal)}`} />
              </span>
              <div className="menus-modal-heading">
                <h2 className="modal-title" id={titleId}>{mealLabel(slot.meal)} menu</h2>
                <p className="menus-modal-subtitle">
                  {readableDateKey(slot.date)} · <i className="bi bi-clock" aria-hidden="true" /> {formatTimeRange(slot.startTime, slot.duration)}
                  {started && <span className="menus-chip menus-chip--past">Past</span>}
                </p>
              </div>
              <button ref={closeRef} type="button" className="btn-close" aria-label="Close" onClick={requestClose} disabled={busy} />
            </div>

            <div className="modal-body">
              {started && (
                <p className="menus-note">
                  <i className="bi bi-lock" aria-hidden="true" /> This slot has started: its menus can no longer be changed.
                </p>
              )}

              <h3 className="menus-section-title">Current menus</h3>
              {menusLoading && <p className="menus-muted">Loading menus...</p>}
              {menusError && <p role="alert" className="form-error">{menusError}</p>}
              {!menusLoading && !menusError && menus.length === 0 && (
                <p className="menus-empty">No menu defined for this slot yet.</p>
              )}

              {menus.length > 0 && (
                <ul className="menus-list">
                  {menus.map((menu, index) => (
                    <li
                      key={menu.id}
                      className={`menus-card${editingMenuId === menu.id ? ' menus-card--editing' : ''}`}
                      aria-label={`Menu ${index + 1}`}
                    >
                      <div className="menus-card-heading">
                        <h4>{menus.length > 1 ? `Menu ${index + 1}` : 'Menu'}</h4>
                        {menu.price !== null && menu.price !== undefined && (
                          <span className="menus-price">{priceFormatter.format(Number(menu.price))}</span>
                        )}
                      </div>
                      <div className="menus-card-body">
                        <MenuContent text={menu.description} />
                      </div>
                      {!started && (
                        <div className="menus-card-actions">
                          <button type="button" className="menus-btn menus-btn-outline menus-btn-sm" onClick={() => startEdit(menu)} disabled={busy}>
                            <i className="bi bi-pencil" aria-hidden="true" /> Edit
                          </button>
                          <button type="button" className="menus-btn menus-btn-outline-danger menus-btn-sm" onClick={() => askDelete(menu)} disabled={busy}>
                            <i className="bi bi-trash3" aria-hidden="true" /> Delete
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {!started && (
                <>
                  <h3 className="menus-section-title">{editingMenuId === null ? 'Add a menu' : 'Edit the menu'}</h3>

                  {editingMenuId === null && (
                    <div className="menus-reuse">
                      <label htmlFor="menu-reuse">
                        <i className="bi bi-arrow-repeat" aria-hidden="true" /> Reuse a previous menu
                      </label>
                      {historyError && <p role="alert" className="form-error">{historyError}</p>}
                      <div className="menus-reuse-controls">
                        <select
                          id="menu-reuse"
                          className="form-select"
                          value={reuseId}
                          onChange={(event) => setReuseId(event.target.value)}
                          disabled={history.length === 0 || busy}
                        >
                          <option value="">{history.length === 0 ? 'No previous menus' : 'Select a menu…'}</option>
                          {history.map((menu) => (
                            <option key={menu.id} value={menu.id}>
                              {menu.slot ? `${menu.slot.date} · ${shortTime(menu.slot.startTime)} · ${mealLabel(menu.slot.meal)} — ` : ''}
                              {preview(menu.description)}
                            </option>
                          ))}
                        </select>
                        <button type="button" className="menus-btn menus-btn-outline" onClick={reuseSelectedMenu} disabled={!reuseSource || busy}>
                          Use this menu
                        </button>
                      </div>
                      {reuseSource && (
                        <div className="menus-reuse-preview" aria-label="Selected menu preview">
                          <MenuContent text={reuseSource.description} />
                        </div>
                      )}
                    </div>
                  )}

                  <form id="menu-form" onSubmit={handleSubmit} noValidate className="menus-form">
                    <div className="menus-field">
                      {/* The editor is an editable <div>, linked to its label with aria-labelledby. */}
                      <span id="menu-description-label" className="menus-field-label">Menu</span>
                      <MenuEditor
                        id="menu-description"
                        labelledBy="menu-description-label"
                        value={form.description}
                        onChange={(description) => setForm((current) => ({ ...current, description }))}
                        disabled={saving}
                      />
                    </div>
                    <div className="menus-field menus-price-field">
                      <label htmlFor="menu-price">Price (€, optional)</label>
                      <div className="input-group">
                        <span className="input-group-text" aria-hidden="true">€</span>
                        <input
                          id="menu-price"
                          className="form-control"
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          value={form.price}
                          onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))}
                          disabled={saving}
                        />
                      </div>
                    </div>
                  </form>
                </>
              )}

              {formError && <p role="alert" className="form-error">{formError}</p>}
              {message && <p role="status" className="menus-success">{message}</p>}
            </div>

            <div className="modal-footer">
              {started ? (
                <button type="button" className="menus-btn menus-btn-outline" onClick={requestClose}>Close</button>
              ) : (
                <>
                  {editingMenuId !== null && (
                    <button type="button" className="menus-btn menus-btn-outline" onClick={resetForm} disabled={saving}>
                      Cancel edit
                    </button>
                  )}
                  <button type="submit" form="menu-form" className="menus-btn menus-btn-primary" disabled={busy}>
                    {saving ? 'Saving...' : editingMenuId === null ? 'Add menu' : 'Save changes'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {menuToDelete && (
        <ConfirmDialog
          title="Delete this menu?"
          message="The menu will be removed from this slot. This cannot be undone."
          confirmLabel="Delete menu"
          cancelLabel="Keep menu"
          busyLabel="Deleting..."
          busy={deleting}
          error={deleteError}
          onConfirm={confirmDelete}
          onCancel={cancelDelete}
        />
      )}
    </>
  );
}
