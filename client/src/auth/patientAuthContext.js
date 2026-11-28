// The student portal's auth context and hook, kept apart from the components in
// PatientAuth.jsx so React's hot reloading works during development.

import { createContext, useContext } from 'react';

export const PatientAuthContext = createContext(null);

export function usePatientAuth() {
  const context = useContext(PatientAuthContext);
  if (!context) throw new Error('usePatientAuth must be used inside PatientAuthProvider');
  return context;
}
