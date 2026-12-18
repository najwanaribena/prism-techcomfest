import type { ReactNode } from 'react';
import { BrandMark } from '../BrandLogo';

export const LEGAL_UPDATED = '18 Desember 2026';
const REPO_ISSUES = 'https://github.com/najwanaribena/prism-techcomfest/issues';

/** Where to send privacy requests: CONTACT_EMAIL if set on the server, else the repo's issue tracker. */
export function ContactLink() {
  const email = process.env.CONTACT_EMAIL?.trim();
  return email ? (
    <a href={`mailto:${email}`}>{email}</a>
  ) : (
    <a href={REPO_ISSUES} target="_blank" rel="noopener noreferrer">
      halaman Issues repositori PRISM
    </a>
  );
}

/** Plain server-rendered page for the privacy policy and terms (server-rendered, outside the client app). */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-page">
      <header className="mx-auto flex h-14 max-w-3xl items-center justify-between px-5">
        <a href="/" className="flex items-center gap-2 text-[17px] font-semibold tracking-tight">
          <BrandMark size={30} />
          <span className="translate-y-0.5">Prism</span>
        </a>
        <nav className="flex gap-4 text-sm text-muted-foreground">
          <a href="/privasi" className="hover:text-foreground">Privasi</a>
          <a href="/ketentuan" className="hover:text-foreground">Ketentuan</a>
        </nav>
      </header>
      <main className="mx-auto max-w-3xl px-5 pt-6 pb-20">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Berlaku sejak {LEGAL_UPDATED}</p>
        <div className="legal mt-8 space-y-6 text-[15px] leading-relaxed [&_a]:text-primary [&_a]:underline [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">
          {children}
        </div>
      </main>
    </div>
  );
}
