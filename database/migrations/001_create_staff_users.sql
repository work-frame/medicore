-- Staff identity, login and role in one table (docs/database-design.md 4.1).
-- Staff are deactivated (is_active = FALSE), never deleted.

CREATE TABLE staff_users (
  id                            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  staff_number                  VARCHAR(30)     NOT NULL,
  surname                       VARCHAR(100)    NOT NULL,
  first_name                    VARCHAR(100)    NOT NULL,
  role                          VARCHAR(20)     NOT NULL,
  password_hash                 VARCHAR(255)    NOT NULL,
  must_change_password          BOOLEAN         NOT NULL DEFAULT TRUE,
  temporary_password_expires_at DATETIME        NULL,
  is_active                     BOOLEAN         NOT NULL DEFAULT TRUE,
  created_at                    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_staff_users_staff_number (staff_number),

  CONSTRAINT chk_staff_users_role
    CHECK (role IN ('admin', 'receptionist', 'nurse', 'doctor', 'pharmacist')),

  -- New or reissued account: must change password, and the temporary one expires.
  -- After the user sets their own password: no forced change, no expiry.
  CONSTRAINT chk_staff_temp_password CHECK (
    (must_change_password = TRUE  AND temporary_password_expires_at IS NOT NULL)
    OR
    (must_change_password = FALSE AND temporary_password_expires_at IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
