import {
  useCallback, useEffect, useLayoutEffect, useState,
} from 'react';

import { placeList } from './listNavigation';

const MAX_HEIGHT = 288;  // 18rem : au-delà, la liste défile

// Liste flottante attachée à un champ (portail, position fixe) : placée sous le
// champ ou au-dessus, elle suit le défilement et le redimensionnement, et se
// ferme au clic ou à l'appui en dehors du champ et de la liste.
export default function useFloatingList({
  open, anchorRef, listRef, onDismiss,
}) {
  const [position, setPosition] = useState(null);

  const place = useCallback(() => {
    const anchor = anchorRef.current?.getBoundingClientRect();
    const list = listRef.current;
    if (!anchor || !list) return;
    const next = placeList(anchor, Math.min(list.scrollHeight, MAX_HEIGHT), {
      width: window.innerWidth,
      height: window.innerHeight,
    });
    next.maxHeight = Math.min(next.maxHeight, MAX_HEIGHT);
    setPosition((current) => (current && current.top === next.top && current.left === next.left
      && current.width === next.width && current.maxHeight === next.maxHeight ? current : next));
  }, [anchorRef, listRef]);

  useLayoutEffect(() => {
    if (open) place();
    else setPosition(null);
  }, [open, place]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!anchorRef.current?.contains(event.target) && !listRef.current?.contains(event.target)) onDismiss();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer, { passive: true });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    if (observer && listRef.current) observer.observe(listRef.current);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      observer?.disconnect();
    };
  }, [open, place, onDismiss, anchorRef, listRef]);

  return position;
}

// Styles de la liste flottante (position calculée ci-dessus).
export function floatingStyle(position) {
  return {
    top: position?.top ?? 0,
    left: position?.left ?? 0,
    width: position?.width,
    maxHeight: position?.maxHeight ?? MAX_HEIGHT,
    visibility: position ? 'visible' : 'hidden',
  };
}
