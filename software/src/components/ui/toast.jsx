import React from 'react';

import { toast as sonner, Toaster as SonnerToaster } from 'sonner';

// Notifications éphémères (succès, erreurs) homogènes dans toute l'application.
export function Toaster() {
  return (
    <SonnerToaster
      position="top-right"
      closeButton
      toastOptions={{
        classNames: {
          toast: 'rounded-card border border-line bg-surface text-ink shadow-pop font-sans',
          description: 'text-ink-soft',
          success: '[&_[data-icon]]:text-ok',
          error: '[&_[data-icon]]:text-crit',
          warning: '[&_[data-icon]]:text-warn',
        },
      }}
    />
  );
}

export const notify = {
  success: (message, description) => sonner.success(message, { description }),
  error: (message, description) => sonner.error(message, { description, duration: 8000 }),
  warning: (message, description) => sonner.warning(message, { description }),
  info: (message, description) => sonner(message, { description }),
};
