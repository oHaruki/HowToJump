"use client";

import { useEffect, useRef } from "react";

const SEEN_KEY = "alpha-notice-seen";

/** A notice that the site is in alpha, shown once per browser. */
export function AlphaNotice() {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(SEEN_KEY)) return;
    } catch {}
    dialog.current?.showModal();
  }, []);

  const markSeen = () => {
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {}
  };

  return (
    <dialog
      ref={dialog}
      className="dialog alpha-notice"
      aria-labelledby="alpha-title"
      onClose={markSeen}
      onMouseDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h2 id="alpha-title">
            Project Aim is in alpha
          </h2>
        </div>
        <p>
          The site is still being built. Packs, maps, EXP, ranks and the shop may change from one
          day to the next, and things can break now and then.
        </p>
        <p className="small">Thanks for playing early. If something looks off, let us know on Discord.</p>
        <div className="alpha-actions">
          <button className="btn btn-primary" type="button" onClick={() => dialog.current?.close()}>
            Got it
          </button>
        </div>
      </div>
    </dialog>
  );
}
