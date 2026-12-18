-- Masuk dengan Google + status verifikasi email.
-- Akun Google tidak punya kata sandi; email dari Google sudah terverifikasi oleh Google.

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT UNIQUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD CONSTRAINT users_has_login_method
  CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL);
