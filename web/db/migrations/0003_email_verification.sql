-- Kode OTP verifikasi email untuk pendaftaran non-Google.
-- Akun lama yang dibuat sebelum migrasi ini dianggap sudah terverifikasi agar tidak terkunci.

UPDATE users
SET email_verified_at = COALESCE(email_verified_at, created_at)
WHERE email_verified_at IS NULL;

CREATE TABLE IF NOT EXISTS email_verification_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_evc_user_created
  ON email_verification_codes (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_evc_email_active
  ON email_verification_codes (email)
  WHERE used_at IS NULL;
