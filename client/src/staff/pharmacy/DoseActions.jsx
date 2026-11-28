// Buttons for one scheduled dose (FR-RX-03, FR-RX-04): Given, Missed, and optionally Move.
// Used on the day's dose list and on the prescription page. Pharmacist only.

import { useState } from 'react';
import { Check, Clock, X } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { toLagosLocal } from '../../lib/clinicTime.js';
import { formatDateTime } from '../../lib/format.js';
import { Button } from '../../components/ui.jsx';

export default function DoseActions({ dose, label, onDone, allowMove = false }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [moving, setMoving] = useState(false);
  const [when, setWhen] = useState(() => toLagosLocal(dose.scheduledAt));

  async function run(kind) {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'move') {
        await api.put(`/doses/${dose.id}`, { scheduledAt: when });
        await onDone(`${label} moved to ${formatDateTime(`${when}:00+01:00`)}.`);
      } else {
        await api.post(`/doses/${dose.id}/${kind}`);
        await onDone(`${label}: marked ${kind}.`);
      }
    } catch (err) {
      setError(err.fieldErrors().scheduledAt ?? err.message);
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2">
      {!moving ? (
        <div className="flex flex-wrap gap-2">
          <Button className="min-h-10 px-3" onClick={() => run('given')} loading={busy === 'given'} disabled={Boolean(busy)}>
            {busy !== 'given' && <Check size={16} weight="bold" aria-hidden="true" />}
            Given
          </Button>
          <Button variant="secondary" className="min-h-10 px-3" onClick={() => run('missed')} loading={busy === 'missed'} disabled={Boolean(busy)}>
            {busy !== 'missed' && <X size={16} aria-hidden="true" />}
            Missed
          </Button>
          {allowMove && (
            <Button variant="ghost" className="min-h-10 px-3" onClick={() => setMoving(true)} disabled={Boolean(busy)}>
              <Clock size={16} aria-hidden="true" />
              Move
            </Button>
          )}
        </div>
      ) : (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            run('move');
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <div className="space-y-1">
            <label htmlFor={`move-${dose.id}`} className="block text-sm font-medium text-slate-800">
              New time (Lagos)
            </label>
            <input
              id={`move-${dose.id}`}
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-2 text-base text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-600/20"
            />
          </div>
          <Button type="submit" className="min-h-10 px-3" loading={busy === 'move'}>
            Save
          </Button>
          <Button variant="ghost" className="min-h-10 px-3" onClick={() => setMoving(false)} disabled={busy === 'move'}>
            Cancel
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
