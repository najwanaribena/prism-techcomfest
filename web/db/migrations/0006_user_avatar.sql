-- Foto profil dari akun Google (klaim `picture` di ID token). Diperbarui setiap kali masuk dengan Google.
-- Akun email + kata sandi tidak punya foto: tampilannya tetap huruf depan nama.

ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
