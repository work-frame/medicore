// The staff auth context and its hook, kept apart from the components in StaffAuth.jsx
// so React's hot reloading works during development.

import { createContext, useContext } from 'react';

export const StaffAuthContext = createContext(null);

export function useStaffAuth() {
  const context = useContext(StaffAuthContext);
  if (!context) throw new Error('useStaffAuth must be used inside StaffAuthProvider');
  return context;
}
