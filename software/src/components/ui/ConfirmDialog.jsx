import React from 'react';

import Button from './Button';
import Modal from './Modal';

// Confirmation des actions sensibles (suppression, redémarrage, clé...).
export default function ConfirmDialog({
  open, onClose, onConfirm, loading = false, variant = 'danger', title = 'Confirmer cette action',
  message, confirmLabel = 'Confirmer', loadingLabel = 'Traitement…', cancelLabel = 'Annuler', children,
}) {
  return (
    <Modal
      open={open}
      onClose={loading ? undefined : onClose}
      dismissible={!loading}
      title={title}
      size="sm"
      role="alertdialog"
      footer={(
        <>
          <Button onClick={onClose} disabled={loading}>{cancelLabel}</Button>
          <Button variant={variant === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {loading ? loadingLabel : confirmLabel}
          </Button>
        </>
      )}
    >
      {message && <p className="text-body text-ink-soft">{message}</p>}
      {children}
    </Modal>
  );
}
