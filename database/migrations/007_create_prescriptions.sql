-- One row per prescribed drug (docs/database-design.md 6.1).
-- Pharmacist marks completed; doctor marks discontinued (enforced in the backend).

CREATE TABLE prescriptions (
  id              BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  consultation_id BIGINT UNSIGNED   NOT NULL,
  drug_name       VARCHAR(150)      NOT NULL,
  dose            VARCHAR(50)       NOT NULL,
  frequency_type  VARCHAR(20)       NOT NULL,
  times_per_day   TINYINT UNSIGNED  NULL,
  duration_days   SMALLINT UNSIGNED NOT NULL,
  instructions    VARCHAR(255)      NULL,
  status          VARCHAR(20)       NOT NULL DEFAULT 'active',
  ended_at        DATETIME          NULL,
  ended_by        BIGINT UNSIGNED   NULL,
  end_reason      VARCHAR(255)      NULL,
  created_at      DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  KEY idx_prescriptions_consultation (consultation_id),
  KEY idx_prescriptions_status (status),

  CONSTRAINT fk_prescriptions_consultation FOREIGN KEY (consultation_id) REFERENCES consultations (id),
  CONSTRAINT fk_prescriptions_ended_by     FOREIGN KEY (ended_by)        REFERENCES staff_users (id),

  CONSTRAINT chk_prescriptions_frequency_type CHECK (frequency_type IN ('scheduled', 'as_needed')),
  CONSTRAINT chk_prescriptions_status CHECK (status IN ('active', 'completed', 'discontinued')),
  CONSTRAINT chk_prescriptions_duration CHECK (duration_days BETWEEN 1 AND 90),
  CONSTRAINT chk_prescription_frequency CHECK (
    (frequency_type = 'scheduled' AND times_per_day BETWEEN 1 AND 6)
    OR
    (frequency_type = 'as_needed' AND times_per_day IS NULL)
  ),
  CONSTRAINT chk_prescription_end CHECK (
    (status = 'active' AND ended_at IS NULL AND ended_by IS NULL AND end_reason IS NULL)
    OR
    (status = 'completed' AND ended_at IS NOT NULL AND ended_by IS NOT NULL)
    OR
    (status = 'discontinued' AND ended_at IS NOT NULL AND ended_by IS NOT NULL
       AND end_reason IS NOT NULL AND CHAR_LENGTH(TRIM(end_reason)) > 0)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
