USE taskflow;

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  display_name VARCHAR(60) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  color CHAR(7) NOT NULL DEFAULT '#4F46E5',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL PRIMARY KEY,
  expires INT UNSIGNED NOT NULL,
  data MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  INDEX idx_sessions_expires (expires)
);

-- Run this migration once on an existing TaskFlow database.
-- Old tasks are assigned to the first account created after this migration.
ALTER TABLE tasks
  ADD COLUMN owner_id INT UNSIGNED NULL AFTER id,
  ADD INDEX idx_tasks_owner_created (owner_id, created_at),
  ADD CONSTRAINT fk_tasks_owner FOREIGN KEY (owner_id)
    REFERENCES users(id) ON DELETE CASCADE;
