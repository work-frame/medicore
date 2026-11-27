-- One row per measurement set; a re-measurement adds a row (docs/database-design.md 5.2).
-- Ranges catch typing errors (375 for 37.5). They are not clinical reference ranges.

CREATE TABLE vital_signs (
  id            BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  visit_id      BIGINT UNSIGNED   NOT NULL,
  recorded_by   BIGINT UNSIGNED   NOT NULL,
  recorded_at   DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  temperature_c DECIMAL(4,1)      NULL,
  systolic_bp   SMALLINT UNSIGNED NULL,
  diastolic_bp  SMALLINT UNSIGNED NULL,
  pulse_bpm     SMALLINT UNSIGNED NULL,
  weight_kg     DECIMAL(5,1)      NULL,
  created_at    DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  KEY idx_vital_signs_visit_recorded (visit_id, recorded_at),

  CONSTRAINT fk_vital_signs_visit       FOREIGN KEY (visit_id)    REFERENCES visits (id),
  CONSTRAINT fk_vital_signs_recorded_by FOREIGN KEY (recorded_by) REFERENCES staff_users (id),

  CONSTRAINT chk_vitals_not_empty CHECK (
    temperature_c IS NOT NULL OR systolic_bp IS NOT NULL OR diastolic_bp IS NOT NULL
    OR pulse_bpm IS NOT NULL OR weight_kg IS NOT NULL
  ),
  CONSTRAINT chk_vitals_bp_pair CHECK (
    (systolic_bp IS NULL AND diastolic_bp IS NULL)
    OR
    (systolic_bp IS NOT NULL AND diastolic_bp IS NOT NULL AND systolic_bp > diastolic_bp)
  ),
  CONSTRAINT chk_vitals_temperature CHECK (temperature_c IS NULL OR temperature_c BETWEEN 30.0 AND 45.0),
  CONSTRAINT chk_vitals_systolic    CHECK (systolic_bp   IS NULL OR systolic_bp   BETWEEN 50 AND 260),
  CONSTRAINT chk_vitals_diastolic   CHECK (diastolic_bp  IS NULL OR diastolic_bp  BETWEEN 30 AND 160),
  CONSTRAINT chk_vitals_pulse       CHECK (pulse_bpm     IS NULL OR pulse_bpm     BETWEEN 20 AND 250),
  CONSTRAINT chk_vitals_weight      CHECK (weight_kg     IS NULL OR weight_kg     BETWEEN 1.0 AND 300.0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
