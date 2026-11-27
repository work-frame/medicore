-- Login session store for express-mysql-session (schema from the package's own
-- schema.sql, version 3.0.3). Created here so the app user never needs CREATE.
-- The app must configure the store with createDatabaseTable: false.

CREATE TABLE sessions (
  session_id VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  expires    INT UNSIGNED NOT NULL,
  data       MEDIUMTEXT   COLLATE utf8mb4_bin,
  PRIMARY KEY (session_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
