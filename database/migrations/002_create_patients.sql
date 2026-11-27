-- Clinic identity for students and staff patients (docs/database-design.md 4.2).
-- Foreign keys have no ON DELETE clause because InnoDB's default is already RESTRICT:
-- a staff user who registered patients can never be deleted.

CREATE TABLE patients (
  id                      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  patient_type            VARCHAR(10)     NOT NULL,
  clinic_number           VARCHAR(30)     NOT NULL,
  matric_number           VARCHAR(30)     NULL,
  staff_number            VARCHAR(30)     NULL,
  surname                 VARCHAR(100)    NOT NULL,
  first_name              VARCHAR(100)    NOT NULL,
  other_names             VARCHAR(100)    NULL,
  sex                     VARCHAR(10)     NOT NULL,
  date_of_birth           DATE            NOT NULL,
  phone                   VARCHAR(20)     NULL,
  photo_path              VARCHAR(255)    NULL,
  digitization_status     VARCHAR(20)     NOT NULL DEFAULT 'not_digitized',
  digitization_updated_by BIGINT UNSIGNED NULL,
  digitization_updated_at DATETIME        NULL,
  registered_by           BIGINT UNSIGNED NOT NULL,
  created_at              DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_patients_clinic_number (clinic_number),
  UNIQUE KEY uq_patients_matric_number (matric_number),
  UNIQUE KEY uq_patients_staff_number (staff_number),
  -- Name search by surname, then first name (FR-PAT-03, NFR-PERF-01).
  KEY idx_patients_name (surname, first_name),

  CONSTRAINT fk_patients_registered_by
    FOREIGN KEY (registered_by) REFERENCES staff_users (id),
  CONSTRAINT fk_patients_digitization_updated_by
    FOREIGN KEY (digitization_updated_by) REFERENCES staff_users (id),

  CONSTRAINT chk_patients_type   CHECK (patient_type IN ('student', 'staff')),
  CONSTRAINT chk_patients_sex    CHECK (sex IN ('male', 'female')),
  CONSTRAINT chk_patients_digitization_status
    CHECK (digitization_status IN ('not_digitized', 'partial', 'complete')),

  -- A student never has a staff number (matric may be NULL for new freshers).
  -- A staff patient always has a staff number and never a matric number.
  CONSTRAINT chk_patient_identifiers CHECK (
    (patient_type = 'student' AND staff_number IS NULL)
    OR
    (patient_type = 'staff' AND staff_number IS NOT NULL AND matric_number IS NULL)
  ),

  -- Whoever sets the digitization status is always recorded, with the time.
  CONSTRAINT chk_patient_digitization_actor CHECK (
    (digitization_updated_by IS NULL AND digitization_updated_at IS NULL
       AND digitization_status = 'not_digitized')
    OR
    (digitization_updated_by IS NOT NULL AND digitization_updated_at IS NOT NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
