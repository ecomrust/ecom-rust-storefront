"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button, Icon } from "./index";

/** Native modal dialog: the browser traps focus and handles Escape. */
export function Dialog({
  open,
  onClose,
  title,
  closeLabel,
  drawer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel?: string;
  drawer?: "left" | "right";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const opener = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => opener?.focus();
  }, [open]);
  if (!open) return null;
  const place = drawer
    ? `m-0 h-dvh max-h-none w-full max-w-md ${drawer === "right" ? "ml-auto" : "mr-auto max-w-xs"}`
    : "m-auto w-[calc(100%-32px)] max-w-md rounded-lg";
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={(event) => event.target === ref.current && onClose()}
      onClick={(event) => event.target === ref.current && onClose()}
      className={`${place} bg-surface text-foreground shadow-xl`}
    >
      <div className="flex min-h-full flex-col gap-4 p-4 md:p-6">
        <div className="flex items-center justify-between gap-4">
          <h2 id={titleId}>{title}</h2>
          {closeLabel && (
            <Button aria-label={closeLabel} onClick={onClose} className="px-0">
              <Icon name="close" />
            </Button>
          )}
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  keepLabel,
  pending,
  onConfirm,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  keepLabel: string;
  pending?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <p>{body}</p>
      {children}
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={onClose} disabled={pending}>
          {keepLabel}
        </Button>
        <Button variant="destructive" onClick={onConfirm} disabled={pending}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
