-- Patient portal login (docs/design 4.3). At most one account per patient.
-- No login identifier column: patients log in with patients.matric_number or
-- patients.clinic_number. "Only students get accounts" is enforced in the backend,
-- because a CHECK constraint cannot read the patients table.

CREATE TABLE patient_accounts (
  id                            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  patient_id                    BIGINT UNSIGNED NOT NULL,
  password_hash                 VARCHAR(255)    NOT NULL,
  must_change_password          BOOLEAN         NOT NULL DEFAULT TRUE,
  temporary_password_expires_at DATETIME        NULL,
  is_active                     BOOLEAN         NOT NULL DEFAULT TRUE,
  created_by                    BIGINT UNSIGNED NOT NULL,
  created_at                    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_patient_accounts_patient (patient_id),

  CONSTRAINT fk_patient_accounts_patient
    FOREIGN KEY (patient_id) REFERENCES patients (id),
  CONSTRAINT fk_patient_accounts_created_by
    FOREIGN KEY (created_by) REFERENCES staff_users (id),

  CONSTRAINT chk_patient_temp_password CHECK (
    (must_change_password = TRUE  AND temporary_password_expires_at IS NOT NULL)
    OR
    (must_change_password = FALSE AND temporary_password_expires_at IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
