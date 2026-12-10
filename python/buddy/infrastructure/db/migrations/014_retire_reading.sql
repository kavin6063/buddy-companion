-- Retires the reading companion (shipped as 013 in 2.1.0): its tables and settings go, children before parents.
-- The Snoopy suit is retired too: a user on it falls back to the classic look. Every statement is a no-op on a fresh database.
DROP TABLE IF EXISTS vocab_reviews;
DROP TABLE IF EXISTS vocab_contexts;
DROP TABLE IF EXISTS reading_notes;
DROP TABLE IF EXISTS vocab_entries;
DROP TABLE IF EXISTS reading_sessions;
DROP TABLE IF EXISTS books;
DROP TABLE IF EXISTS integration_sync;
DELETE FROM config WHERE key LIKE 'reading_%';
UPDATE config SET value = 'classic' WHERE key = 'suit' AND value = 'snoopy';
