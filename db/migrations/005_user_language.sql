-- 005_user_language.sql — remembers each user's chosen UI language, tied to
-- their account (not just the browser) so it follows them to any device.
-- NULL means "no preference saved yet" — falls back to the browser/default
-- behaviour in src/i18n.js (Thai) until they pick one.
ALTER TABLE users ADD COLUMN IF NOT EXISTS language TEXT;
