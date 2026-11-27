-- Append-only audit trail (docs/database-design.md 8.1).
-- No foreign keys: actors may be staff or patients, and deleting a user must never
-- touch the audit trail. No updated_at: rows never change. The app's MySQL user
-- gets SELECT and INSERT only (npm run db:grant).

CREATE TABLE audit_logs (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  occurred_at DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actor_type  VARCHAR(10)     NOT NULL,
  actor_id    BIGINT UNSIGNED NULL,
  event_type  VARCHAR(50)     NOT NULL,
  entity_type VARCHAR(50)     NULL,
  entity_id   BIGINT UNSIGNED NULL,
  old_values  JSON            NULL,
  new_values  JSON            NULL,
  reason      VARCHAR(500)    NULL,
  ip_address  VARCHAR(45)     NULL,

  PRIMARY KEY (id),
  KEY idx_audit_entity (entity_type, entity_id, occurred_at),
  KEY idx_audit_actor (actor_type, actor_id, occurred_at),
  KEY idx_audit_event (event_type, occurred_at),

  CONSTRAINT chk_audit_actor_type CHECK (actor_type IN ('staff', 'patient', 'system', 'anonymous')),
  -- Logged-in actors are always identified; system and anonymous actors never are.
  CONSTRAINT chk_audit_actor_id CHECK (
    (actor_type IN ('staff', 'patient') AND actor_id IS NOT NULL)
    OR
    (actor_type IN ('system', 'anonymous') AND actor_id IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
