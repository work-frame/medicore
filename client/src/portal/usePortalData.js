// Loads one or more portal endpoints together. Returns { data, error, loading, reload }.
// `paths` is an object like { meds: '/patient/me/medications' }; data has the same keys.

import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';

export function usePortalData(paths) {
  const key = JSON.stringify(paths);
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const entries = Object.entries(JSON.parse(key));
    Promise.all(entries.map(([, path]) => api.get(path)))
      .then((results) => {
        if (!cancelled) setState({ key: `${key}|${tick}`, data: Object.fromEntries(entries.map(([k], i) => [k, results[i]])), error: null });
      })
      .catch((err) => !cancelled && setState((s) => ({ ...s, key: `${key}|${tick}`, error: err.message })));
    return () => {
      cancelled = true;
    };
  }, [key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data: state.data, error: state.error, loading: state.key !== `${key}|${tick}`, reload };
}
