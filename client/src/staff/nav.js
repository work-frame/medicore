// Staff navigation. Each item lists the roles that may use it, matching the backend's
// permissions (docs/API_SPECIFICATION.md). A link appears only when its page is BUILT:
// no buttons that lead nowhere (brief, Rule 6). Add items here as screens are finished.

import { ClipboardText, IdentificationBadge, Pill, SquaresFour, UsersThree } from '@phosphor-icons/react';

export const ALL_STAFF = ['admin', 'receptionist', 'nurse', 'doctor', 'pharmacist'];

export const NAV_ITEMS = [
  { to: '/staff', label: 'Dashboard', icon: SquaresFour, roles: ALL_STAFF, end: true },
  { to: '/staff/visits', label: 'Visits', icon: ClipboardText, roles: ALL_STAFF },
  { to: '/staff/pharmacy', label: 'Pharmacy', icon: Pill, roles: ['pharmacist'] },
  { to: '/staff/patients', label: 'Patients', icon: UsersThree, roles: ALL_STAFF },
  { to: '/staff/accounts', label: 'Staff accounts', icon: IdentificationBadge, roles: ['admin'] },
];

export function navFor(role) {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}
