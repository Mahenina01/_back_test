import React, { useEffect, useState } from 'react';

import { Check, Copy } from 'lucide-react';

import Button from './Button';

// Copie une valeur (numéro de couveuse…) dans le presse-papiers. Repli sur
// execCommand quand l'API Clipboard n'est pas disponible (WebView, http).
async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand?.('copy') ?? false;
    area.remove();
    return done;
  }
}

export default function CopyButton({ value, label = 'Copier', size, variant }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { setCopied(false); }, [value]);
  return (
    <Button type="button" size={size} variant={variant} icon={copied ? Check : Copy} disabled={!value}
      onClick={async () => setCopied(await copyText(value))}>
      {copied ? 'Copié' : label}
    </Button>
  );
}
