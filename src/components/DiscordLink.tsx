import { BRAND_PATHS } from "@/lib/brand-icons";
import { DISCORD_URL } from "@/lib/site";

/** The link to the Discord server: an icon for the nav, or with its text. */
export function DiscordLink({ label }: { label?: string }) {
  if (!DISCORD_URL) return null;
  return (
    <a
      className={label ? "discord-text" : "tool bellbtn"}
      href={DISCORD_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label ? undefined : "Join our Discord"}
      title={label ? undefined : "Join our Discord"}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={BRAND_PATHS.discord} />
      </svg>
      {label}
    </a>
  );
}
