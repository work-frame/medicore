-- The doctor's record for a visit; at most one per visit (docs/database-design.md 5.3).
-- That doctor_id belongs to an active doctor is enforced in the backend.

CREATE TABLE consultations (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  visit_id             BIGINT UNSIGNED NOT NULL,
  doctor_id            BIGINT UNSIGNED NOT NULL,
  presenting_complaint TEXT            NOT NULL,
  findings             TEXT            NULL,
  diagnosis            TEXT            NULL,
  treatment_plan       TEXT            NULL,
  created_at           DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_consultations_visit (visit_id),
  KEY idx_consultations_doctor_created (doctor_id, created_at),

  CONSTRAINT fk_consultations_visit  FOREIGN KEY (visit_id)  REFERENCES visits (id),
  CONSTRAINT fk_consultations_doctor FOREIGN KEY (doctor_id) REFERENCES staff_users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
