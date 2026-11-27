// The only place audit event names are defined (docs/database-design.md 8.1).
// Naming: noun_verb, past tense. Routes import these; they never type event names.
// Add new events here as features are built.

export const AuditEvent = Object.freeze({
  STAFF_ACCOUNT_CREATED: 'staff_account_created',
  PATIENT_CREATED: 'patient_created',
  PATIENT_ACCOUNT_CREATED: 'patient_account_created',
  PATIENT_SEARCHED: 'patient_searched',
  LOGIN_SUCCEEDED: 'login_succeeded',
  LOGIN_FAILED: 'login_failed',
  LOGOUT: 'logout_completed',
  PASSWORD_CHANGED: 'password_changed',
});

export const ActorType = Object.freeze({
  STAFF: 'staff',
  PATIENT: 'patient',
  SYSTEM: 'system',
  ANONYMOUS: 'anonymous',
});
