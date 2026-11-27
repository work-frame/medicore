-- Last clinic number serial issued per academic session (docs/database-design.md 8.3).
-- Incremented with an upsert, then read back with SELECT ... FOR UPDATE, inside the
-- same transaction that inserts the patient.

CREATE TABLE clinic_number_sequences (
  academic_session CHAR(9)      NOT NULL,
  last_serial      INT UNSIGNED NOT NULL DEFAULT 0,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (academic_session),
  CONSTRAINT chk_sequences_session_format CHECK (academic_session REGEXP '^[0-9]{4}/[0-9]{4}$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
