-- Same mechanism as 019, for patient portal accounts.

ALTER TABLE patient_accounts
  ADD COLUMN auth_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER is_active;
