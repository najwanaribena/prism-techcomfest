'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../hooks/useAuth';
import { Button } from './ui';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

export function LogoutConfirmDialog({
  open,
  onOpenChange,
  onLoggedOut,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLoggedOut?: () => void;
}) {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await logout();
      onOpenChange(false);
      toast.success('Anda sudah keluar.');
      onLoggedOut?.();
    } catch {
      toast.error('Gagal keluar. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Keluar dari akun?</DialogTitle>
          <DialogDescription>Anda perlu masuk lagi untuk ikut berdiskusi di forum.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Batal
          </Button>
          <Button variant="destructive" onClick={() => void handleConfirm()} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            Keluar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
