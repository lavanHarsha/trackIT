import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} aria-labelledby={id} className="detail-modal" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="section-head"><h2 id={id}>{title}</h2><button autoFocus className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={18} /></button></header>
    {children}
  </dialog>;
}
