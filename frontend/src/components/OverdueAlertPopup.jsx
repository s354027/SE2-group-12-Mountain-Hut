import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import './OverdueAlertPopup.css';

function formatExpectedReturn(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return 'Not available';
  return date.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function formatOverdue(value, level, now) {
  const expected = value ? new Date(value).getTime() : Number.NaN;
  if (!Number.isFinite(expected)) {
    return Number.isFinite(level) ? `${level} hours` : 'Not available';
  }
  const minutes = Math.max(0, Math.floor((now - expected) / 60000));
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}

export default function OverdueAlertPopup({ alert, acknowledge }) {
  const [now, setNow] = useState(Date.now);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState('');
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const returned = alert.type === 'RETURNED';
  const hikerName = [alert.hiker?.firstName, alert.hiker?.lastName]
    .filter(Boolean).join(' ') || 'Unknown hiker';
  const title = returned ? 'Hiker returned' : 'Overdue hiker';

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (returned) return;
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [returned]);

  async function handleAcknowledge() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFeedback('');
    try {
      await acknowledge();
    
      if (mounted.current) setFeedback('If this alert remains open, acknowledgement was not confirmed. Please retry.');
    } catch {
      if (mounted.current) setFeedback('Could not acknowledge this alert. Please retry.');
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  }

  return (
    <aside className={`staff-alert-popup${returned ? ' staff-alert-popup--returned' : ''}`}
      aria-labelledby="staff-alert-title">
      <div className="staff-alert-heading" role={returned ? 'status' : 'alert'}>
        <span className="staff-alert-icon" aria-hidden="true">
          <i className={`bi ${returned ? 'bi-check-circle-fill' : 'bi-exclamation-triangle-fill'}`} />
        </span>
        <div>
          <p className="staff-alert-eyebrow">Hike monitoring · Staff notification</p>
          <h2 id="staff-alert-title">{title}</h2>
          <p className="staff-alert-intro">
            {returned ? 'The hike is marked as returned.' : 'The expected return time has passed.'}
          </p>
        </div>
      </div>
      <div className="staff-alert-body">
        {!returned && (
          <div className="staff-alert-overdue">
            <span>Time overdue</span>
            <strong>{formatOverdue(alert.expectedReturnTime, alert.level, now)}</strong>
            {Number.isFinite(alert.level) && <small>{alert.level}-hour alert threshold</small>}
          </div>
        )}
        <dl className="staff-alert-details">
          <div><dt>Hiker</dt><dd>{hikerName}</dd></div>
          <div><dt>Destination</dt><dd>{alert.destination || 'Not provided'}</dd></div>
          <div><dt>Expected return</dt><dd>{formatExpectedReturn(alert.expectedReturnTime)}</dd></div>
        </dl>
        <p className="staff-alert-hint">Acknowledging dismisses this notification for your session; it does not change the hike status.</p>
        {feedback && <p className="staff-alert-feedback" role="status">{feedback}</p>}
      </div>
      <div className="staff-alert-actions">
        <Link className="staff-alert-link" to="/staff/hikes/active">
          Active hikes <i className="bi bi-arrow-right" aria-hidden="true" />
        </Link>
        <button className="staff-alert-ack" type="button" disabled={pending} onClick={handleAcknowledge}>
          {pending ? 'Acknowledging…' : 'Acknowledge'}
        </button>
      </div>
    </aside>
  );
}
