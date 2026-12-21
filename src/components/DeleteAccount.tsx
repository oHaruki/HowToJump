"use client";

import { useState, useTransition } from "react";
import { deleteAccount } from "@/lib/account-actions";

/** Deletes the player's account once they type their username. */
export function DeleteAccount({ username }: { username: string }) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const matches = typed.trim().toLowerCase() === username.toLowerCase();

  return (
    <form
      className="account-delete"
      onSubmit={(e) => {
        e.preventDefault();
        if (!matches) return;
        start(async () => {
          setError(null);
          const r = await deleteAccount(typed);
          if (r?.error) setError(r.error);
        });
      }}
    >
      <label htmlFor="delete-name">
        Type <b>{username}</b> to confirm
      </label>
      <input
        id="delete-name"
        type="text"
        value={typed}
        autoComplete="off"
        spellCheck={false}
        disabled={pending}
        onChange={(e) => setTyped(e.target.value)}
      />
      <button className="btn account-delete-btn" type="submit" disabled={!matches || pending}>
        {pending ? "Deleting…" : "Delete my account"}
      </button>
      {error ? <p className="account-error" role="alert">{error}</p> : null}
    </form>
  );
}
