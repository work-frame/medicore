-- Appointments assigned by staff (docs/database-design.md 7.1).
-- Blocks two scheduled appointments for one doctor at the identical time.
-- Does NOT block overlaps (10:00 and 10:05): durations are unknown clinic policy.

CREATE TABLE appointments (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  patient_id       BIGINT UNSIGNED NOT NULL,
  doctor_id        BIGINT UNSIGNED NOT NULL,
  scheduled_at     DATETIME        NOT NULL,
  purpose          VARCHAR(255)    NULL,
  status           VARCHAR(20)     NOT NULL DEFAULT 'scheduled',
  resolved_by      BIGINT UNSIGNED NULL,
  resolved_at      DATETIME        NULL,
  active_doctor_id BIGINT UNSIGNED AS (IF(status = 'scheduled', doctor_id, NULL)) STORED,
  created_by       BIGINT UNSIGNED NOT NULL,
  created_at       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_appointments_doctor_slot (active_doctor_id, scheduled_at),
  KEY idx_appointments_patient_scheduled (patient_id, scheduled_at),
  KEY idx_appointments_status_scheduled (status, scheduled_at),

  CONSTRAINT fk_appointments_patient     FOREIGN KEY (patient_id)  REFERENCES patients (id),
  CONSTRAINT fk_appointments_doctor      FOREIGN KEY (doctor_id)   REFERENCES staff_users (id),
  CONSTRAINT fk_appointments_resolved_by FOREIGN KEY (resolved_by) REFERENCES staff_users (id),
  CONSTRAINT fk_appointments_created_by  FOREIGN KEY (created_by)  REFERENCES staff_users (id),

  CONSTRAINT chk_appointments_status CHECK (status IN ('scheduled', 'attended', 'missed', 'cancelled')),
  CONSTRAINT chk_appointment_resolution CHECK (
    (status = 'scheduled' AND resolved_by IS NULL AND resolved_at IS NULL)
    OR
    (status IN ('attended', 'missed', 'cancelled') AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
