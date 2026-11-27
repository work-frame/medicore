-- Admin-editable list of clinic registration steps (docs/database-design.md 7.2).
-- Steps are deactivated, never deleted. The last active step cannot be deactivated (backend).

CREATE TABLE registration_steps (
  id          BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  name        VARCHAR(100)      NOT NULL,
  description VARCHAR(255)      NULL,
  sort_order  SMALLINT UNSIGNED NOT NULL,
  is_active   BOOLEAN           NOT NULL DEFAULT TRUE,
  created_at  DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_registration_steps_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
