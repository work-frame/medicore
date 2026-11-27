-- One row per clinic visit (docs/database-design.md 5.1).
-- Status moves only open -> completed or open -> cancelled (enforced in the backend).

CREATE TABLE visits (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  patient_id      BIGINT UNSIGNED NOT NULL,
  checked_in_by   BIGINT UNSIGNED NOT NULL,
  checked_in_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status          VARCHAR(20)     NOT NULL DEFAULT 'open',
  closed_at       DATETIME        NULL,
  closed_by       BIGINT UNSIGNED NULL,
  close_reason    VARCHAR(255)    NULL,
  -- Equals patient_id while the visit is open, NULL once closed. Its unique index
  -- allows one open visit per patient while closed visits repeat freely.
  open_patient_id BIGINT UNSIGNED AS (IF(status = 'open', patient_id, NULL)) STORED,
  created_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_visits_open_patient (open_patient_id),
  KEY idx_visits_checked_in_at (checked_in_at),
  KEY idx_visits_patient_checked_in (patient_id, checked_in_at),
  KEY idx_visits_status (status),

  CONSTRAINT fk_visits_patient       FOREIGN KEY (patient_id)    REFERENCES patients (id),
  CONSTRAINT fk_visits_checked_in_by FOREIGN KEY (checked_in_by) REFERENCES staff_users (id),
  CONSTRAINT fk_visits_closed_by     FOREIGN KEY (closed_by)     REFERENCES staff_users (id),

  CONSTRAINT chk_visits_status CHECK (status IN ('open', 'completed', 'cancelled')),
  CONSTRAINT chk_visit_closure CHECK (
    (status = 'open' AND closed_at IS NULL AND closed_by IS NULL AND close_reason IS NULL)
    OR
    (status = 'completed' AND closed_at IS NOT NULL AND closed_by IS NOT NULL)
    OR
    (status = 'cancelled' AND closed_at IS NOT NULL AND closed_by IS NOT NULL
       AND close_reason IS NOT NULL AND CHAR_LENGTH(TRIM(close_reason)) > 0)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
