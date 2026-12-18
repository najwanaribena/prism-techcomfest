// Transactional email sender using Resend HTTP API (free tier: 3,000 emails/month).
// Endpoint: POST https://api.resend.com/emails

export interface EmailConfig {
  apiKey: string;
  from: string;
}

export class EmailDeliveryError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'EmailDeliveryError';
    this.status = status;
    this.code = code;
  }
}

export function getEmailConfig(): EmailConfig | null {
  const apiKey = (process.env.RESEND_API_KEY ?? '').trim();
  const fromAddress = (process.env.EMAIL_FROM ?? '').trim();
  if (!apiKey || !fromAddress) return null;
  const fromName = (process.env.EMAIL_FROM_NAME ?? 'PRISM').trim();
  const from = fromAddress.includes('<') ? fromAddress : fromName ? `${fromName} <${fromAddress}>` : fromAddress;
  return { apiKey, from };
}

export function isEmailConfigured(): boolean {
  return getEmailConfig() !== null;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

async function sendViaResend(
  cfg: EmailConfig,
  payload: { to: string; subject: string; html: string; text: string }
): Promise<void> {
  const body = JSON.stringify({
    from: cfg.from,
    to: [payload.to],
    subject: payload.subject,
    html: payload.html,
    text: payload.text,
  });

  // Only retry once on 429 or 5xx; never retry 400/401/403/422.
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          'Content-Type': 'application/json',
        },
        body,
        signal: AbortSignal.timeout(12_000),
      });
    } catch (err) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      console.error('[email] Resend fetch failed:', err instanceof Error ? err.message : err);
      throw new EmailDeliveryError(502, 'email_send_failed', 'Gagal menghubungi layanan email. Coba lagi.');
    }

    const raw = (await res.json().catch(() => null)) as {
      id?: string;
      name?: string;
      message?: string;
    } | null;

    if ((res.status === 429 || res.status >= 500) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 800));
      continue;
    }

    if (!res.ok) {
      console.error('[email] Resend API error:', res.status, raw?.name ?? '', raw?.message ?? '');
      if (res.status === 422 || res.status === 400) {
        throw new EmailDeliveryError(
          400,
          'email_rejected',
          'Email tidak dapat dikirim ke alamat ini. Periksa kembali penulisan email Anda.'
        );
      }
      throw new EmailDeliveryError(
        502,
        'email_send_failed',
        'Gagal mengirim email verifikasi. Coba beberapa saat lagi.'
      );
    }

    return;
  }
}

export async function sendVerificationOtpEmail(opts: {
  to: string;
  name: string;
  code: string;
  expiresMinutes: number;
}): Promise<{ devMode: boolean }> {
  const cfg = getEmailConfig();
  const safeName = escapeHtml(opts.name);
  const spacedCode = `${opts.code.slice(0, 3)} ${opts.code.slice(3)}`;
  const subject = `Kode verifikasi PRISM: ${opts.code}`;

  const text = [
    `Halo ${opts.name},`,
    '',
    `Kode verifikasi akun PRISM Anda adalah: ${opts.code}`,
    '',
    `Kode ini berlaku selama ${opts.expiresMinutes} menit. Jangan bagikan kode ini kepada siapa pun.`,
    '',
    'Jika Anda tidak merasa mendaftar di PRISM, abaikan email ini.',
  ].join('\n');

  const html = `<!doctype html>
<html lang="id">
  <body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:460px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px;">
      <p style="margin:0 0 12px;font-size:15px;font-weight:600;color:#0f172a;">PRISM</p>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
        Halo ${safeName}, masukkan kode berikut untuk memverifikasi alamat email Anda:
      </p>
      <div style="margin:20px 0;padding:16px;background:#f1f5f9;border-radius:8px;text-align:center;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:700;letter-spacing:6px;color:#0f172a;">
        ${spacedCode}
      </div>
      <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#64748b;">
        Kode berlaku selama ${opts.expiresMinutes} menit. Jangan bagikan kode ini kepada siapa pun.
      </p>
      <p style="margin:0;font-size:12px;color:#94a3b8;">
        Abaikan email ini jika Anda tidak merasa mendaftar di PRISM.
      </p>
    </div>
  </body>
</html>`;

  if (!cfg) {
    if (process.env.NODE_ENV === 'production') {
      throw new EmailDeliveryError(
        503,
        'email_unconfigured',
        'Pengiriman email verifikasi belum dikonfigurasi di server.'
      );
    }
    console.info(`\n[PRISM email dev] Kode verifikasi untuk ${opts.to}: ${opts.code} (berlaku ${opts.expiresMinutes} menit)\n`);
    return { devMode: true };
  }

  await sendViaResend(cfg, { to: opts.to, subject, html, text });
  return { devMode: false };
}
