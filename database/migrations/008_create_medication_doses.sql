-- One row per scheduled dose (docs/database-design.md 6.2).
-- scheduled_at = when the dose is due. cancelled = no longer expected; never counted as missed.

CREATE TABLE medication_doses (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  prescription_id BIGINT UNSIGNED NOT NULL,
  scheduled_at    DATETIME        NOT NULL,
  scheduled_by    BIGINT UNSIGNED NOT NULL,
  status          VARCHAR(20)     NOT NULL DEFAULT 'scheduled',
  resolved_by     BIGINT UNSIGNED NULL,
  resolved_at     DATETIME        NULL,
  created_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_doses_prescription_time (prescription_id, scheduled_at),
  -- Pharmacist's "doses due today": equality on status first, then the date range.
  KEY idx_doses_status_scheduled (status, scheduled_at),

  CONSTRAINT fk_doses_prescription FOREIGN KEY (prescription_id) REFERENCES prescriptions (id),
  CONSTRAINT fk_doses_scheduled_by FOREIGN KEY (scheduled_by)    REFERENCES staff_users (id),
  CONSTRAINT fk_doses_resolved_by  FOREIGN KEY (resolved_by)     REFERENCES staff_users (id),

  CONSTRAINT chk_doses_status CHECK (status IN ('scheduled', 'given', 'missed', 'cancelled')),
  CONSTRAINT chk_dose_resolution CHECK (
    (status = 'scheduled' AND resolved_by IS NULL AND resolved_at IS NULL)
    OR
    (status IN ('given', 'missed', 'cancelled') AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
