-- Admin-editable settings (docs/database-design.md 8.2).
-- Allowed keys are whitelisted in the backend; every change is audited.

CREATE TABLE system_settings (
  setting_key   VARCHAR(50)     NOT NULL,
  setting_value VARCHAR(255)    NOT NULL,
  updated_by    BIGINT UNSIGNED NULL,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (setting_key),
  CONSTRAINT fk_system_settings_updated_by FOREIGN KEY (updated_by) REFERENCES staff_users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
