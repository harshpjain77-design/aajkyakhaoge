import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { gsap, pauseScroll, reducedMotion } from './motion';

export default function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    pauseScroll(true);
    if (!reducedMotion()) gsap.from(el, { y: 50, autoAlpha: 0, duration: 0.45, clearProps: 'all' });
    return () => {
      pauseScroll(false);
      el.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="gk-dialog"
      aria-label={title}
      data-lenis-prevent
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="gk-dialog-body">
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
