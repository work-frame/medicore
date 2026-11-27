-- A row exists only for a completed step; no row means pending (docs/database-design.md 7.3).
-- Undoing a tick deletes the row, with a reason and an audit entry in one transaction.

CREATE TABLE patient_registration_progress (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  patient_id   BIGINT UNSIGNED NOT NULL,
  step_id      BIGINT UNSIGNED NOT NULL,
  completed_by BIGINT UNSIGNED NOT NULL,
  completed_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_progress_patient_step (patient_id, step_id),

  CONSTRAINT fk_progress_patient      FOREIGN KEY (patient_id)   REFERENCES patients (id),
  CONSTRAINT fk_progress_step         FOREIGN KEY (step_id)      REFERENCES registration_steps (id),
  CONSTRAINT fk_progress_completed_by FOREIGN KEY (completed_by) REFERENCES staff_users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
