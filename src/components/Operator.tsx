import { DISCORD_URL } from "@/lib/site";

/** Who runs the site and how to reach them, from the OPERATOR_ settings. */
export function Operator() {
  const name = process.env.OPERATOR_NAME;
  const address = process.env.OPERATOR_ADDRESS;
  const email = process.env.OPERATOR_EMAIL;
  return (
    <address className="legal-operator">
      {name ? <b>{name}</b> : null}
      {address ? address.split("\\n").map((line) => <span key={line}>{line}</span>) : null}
      {email ? <a href={"mailto:" + email}>{email}</a> : null}
      <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">Project Aim on Discord</a>
    </address>
  );
}
