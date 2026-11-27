-- Lets the app end every session of one staff account at once.
-- Each session stores the auth_version it was created with. Deactivating the account,
-- changing or reissuing its password increments auth_version, so every older session
-- fails the check on its next request (docs/database-design.md 4.1).

ALTER TABLE staff_users
  ADD COLUMN auth_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER is_active;
