'use client';

import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

const OTP_LENGTH = 6;

/** Extract a 6-digit OTP even if the user copied a snippet like "Kode verifikasi PRISM: 123 456". */
function extractOtpDigits(raw: string): string {
  const exact6 = raw.match(/\b(\d{6})\b/);
  if (exact6) return exact6[1]!;
  const split33 = raw.match(/\b(\d{3})[\s-](\d{3})\b/);
  if (split33) return `${split33[1]}${split33[2]}`;
  return raw.replace(/\D/g, '');
}

export function OtpInput({
  value,
  onChange,
  onComplete,
  disabled = false,
  autoFocus = true,
  hasError = false,
}: {
  value: string;
  onChange: (next: string) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  hasError?: boolean;
}) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const digits = Array.from({ length: OTP_LENGTH }, (_, i) => value[i] ?? '');

  const focusBox = (index: number) => {
    const clamped = Math.max(0, Math.min(OTP_LENGTH - 1, index));
    const el = inputsRef.current[clamped];
    if (el) {
      el.focus();
      el.select();
    }
  };

  useEffect(() => {
    if (autoFocus && !disabled) {
      inputsRef.current[0]?.focus();
    }
  }, [autoFocus, disabled]);

  // Re-focus the next empty box when switching back from Gmail, and accept Ctrl+V anywhere on the page.
  useEffect(() => {
    if (disabled) return;
    const onWindowFocus = () => {
      const idx = Math.min(valueRef.current.length, OTP_LENGTH - 1);
      inputsRef.current[idx]?.focus();
    };
    const onWindowPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Already handled by the input's own onPaste
      if (target && inputsRef.current.includes(target as HTMLInputElement)) return;
      const text = e.clipboardData?.getData('text') ?? '';
      const cleaned = extractOtpDigits(text);
      if (!cleaned) return;
      e.preventDefault();
      const next = cleaned.slice(0, OTP_LENGTH);
      onChangeRef.current(next);
      focusBox(Math.min(next.length, OTP_LENGTH - 1));
      if (next.length === OTP_LENGTH) {
        onCompleteRef.current?.(next);
      }
    };
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('paste', onWindowPaste);
    return () => {
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('paste', onWindowPaste);
    };
  }, [disabled]);

  const applyDigits = (raw: string, startIndex: number) => {
    const cleaned = extractOtpDigits(raw);
    if (!cleaned) return;

    if (cleaned.length >= OTP_LENGTH) {
      const full = cleaned.slice(0, OTP_LENGTH);
      onChange(full);
      focusBox(OTP_LENGTH - 1);
      onComplete?.(full);
      return;
    }

    const next = [...digits];
    let pos = startIndex;
    for (const ch of cleaned) {
      if (pos >= OTP_LENGTH) break;
      next[pos] = ch;
      pos++;
    }
    const joined = next.join('');
    onChange(joined);

    if (joined.length === OTP_LENGTH && next.every(Boolean)) {
      focusBox(OTP_LENGTH - 1);
      onComplete?.(joined);
    } else {
      focusBox(Math.min(pos, OTP_LENGTH - 1));
    }
  };

  const handleChange = (index: number, raw: string) => {
    const cleaned = extractOtpDigits(raw);
    if (!cleaned) {
      const next = [...digits];
      next[index] = '';
      onChange(next.join(''));
      return;
    }
    if (cleaned.length === 2 && digits[index]) {
      const incoming = cleaned[0] === digits[index] ? cleaned[1]! : cleaned[0]!;
      applyDigits(incoming, index);
      return;
    }
    applyDigits(cleaned, index);
  };

  const handlePaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    applyDigits(pasted, index);
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (digits[index]) {
        const next = [...digits];
        next[index] = '';
        onChange(next.join(''));
      } else if (index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        onChange(next.join(''));
        focusBox(index - 1);
      }
      return;
    }
    if (e.key === 'Delete') {
      e.preventDefault();
      const next = [...digits];
      next[index] = '';
      onChange(next.join(''));
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusBox(index - 1);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusBox(index + 1);
    }
  };

  return (
    <div className="flex items-center justify-between gap-2" role="group" aria-label="Kode verifikasi 6 digit">
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            inputsRef.current[i] = el;
          }}
          id={i === 0 ? 'auth-otp' : undefined}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          disabled={disabled}
          value={digit}
          onChange={(e) => handleChange(i, e.target.value)}
          onPaste={(e) => handlePaste(i, e)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onFocus={(e) => e.currentTarget.select()}
          aria-label={`Digit ${i + 1}`}
          className={cn(
            'h-12 w-full min-w-0 rounded-lg border bg-background text-center font-mono text-xl font-semibold shadow-xs transition outline-none',
            'focus:border-primary focus:ring-[3px] focus:ring-ring/40',
            'disabled:cursor-not-allowed disabled:opacity-50',
            digit ? 'border-primary/50 text-foreground' : 'border-input text-foreground',
            hasError && 'border-destructive focus:border-destructive focus:ring-destructive/20'
          )}
        />
      ))}
    </div>
  );
}
