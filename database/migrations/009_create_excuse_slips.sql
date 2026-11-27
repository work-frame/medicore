-- Medical excuse slips (docs/database-design.md 6.3). Never show diagnosis or drugs.
-- reference_code is generated in the backend from an alphabet without 0, O, 1, I, L.

CREATE TABLE excuse_slips (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  consultation_id BIGINT UNSIGNED NOT NULL,
  issued_by       BIGINT UNSIGNED NOT NULL,
  reference_code  CHAR(9)         NOT NULL,
  starts_on       DATE            NOT NULL,
  ends_on         DATE            NOT NULL,
  revoked_at      DATETIME        NULL,
  revoked_by      BIGINT UNSIGNED NULL,
  revoke_reason   VARCHAR(255)    NULL,
  created_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_excuse_slips_reference (reference_code),
  KEY idx_excuse_slips_consultation (consultation_id),

  CONSTRAINT fk_excuse_slips_consultation FOREIGN KEY (consultation_id) REFERENCES consultations (id),
  CONSTRAINT fk_excuse_slips_issued_by    FOREIGN KEY (issued_by)       REFERENCES staff_users (id),
  CONSTRAINT fk_excuse_slips_revoked_by   FOREIGN KEY (revoked_by)      REFERENCES staff_users (id),

  CONSTRAINT chk_slip_dates CHECK (ends_on >= starts_on),
  CONSTRAINT chk_slip_revocation CHECK (
    (revoked_at IS NULL AND revoked_by IS NULL AND revoke_reason IS NULL)
    OR
    (revoked_at IS NOT NULL AND revoked_by IS NOT NULL
       AND revoke_reason IS NOT NULL AND CHAR_LENGTH(TRIM(revoke_reason)) > 0)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
