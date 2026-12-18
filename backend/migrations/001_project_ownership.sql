-- Apply only when upgrading a database created before project ownership was added.
-- 1) Replace the email below with the account that should own legacy projects.
-- 2) Ensure that account has already registered through /api/auth/register.
-- 3) Back up the database before running this migration.

ALTER TABLE projects ADD COLUMN owner_id INTEGER NULL REFERENCES users(id);
UPDATE projects
SET owner_id = (SELECT id FROM users WHERE email = 'REPLACE_WITH_OWNER_EMAIL')
WHERE owner_id IS NULL;

-- Verify no rows remain unassigned before enforcing ownership:
-- SELECT COUNT(*) FROM projects WHERE owner_id IS NULL;
-- Then enforce NOT NULL (PostgreSQL):
-- ALTER TABLE projects ALTER COLUMN owner_id SET NOT NULL;
-- For SQLite, recreate the projects table with owner_id NOT NULL using a migration tool.
