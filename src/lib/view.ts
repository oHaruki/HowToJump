/** The cookie that keeps a player's pack page view. */
export const PACK_VIEW_COOKIE = "pack_view";
export type PackView = "list" | "grid";

export const packView = (value: string | undefined): PackView => (value === "grid" ? "grid" : "list");
