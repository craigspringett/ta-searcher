// "What happened last with this company" for My patch (Craig, 30 November 2026):
// one small line under the company name ("Follow-up email to Ilan Kadar, 30 Nov.
// Opened, no reply.") and, on hover, the last few things in order. Pure; the reads
// are in patch.ts. Only real contact counts: emails sent, calls logged and replies.
// The system's own notes (skipped steps, snoozes, auto-send switches) are left out.

export interface ActivityOutcome {
  kind: string;
  contact_name: string | null;
  note: string | null;
  created_at: string;
  external_refs?: Record<string, unknown> | null;
}

export interface ActivityEvent {
  event_type: string;
  recipient_email: string | null;
  occurred_at: string;
  automatic?: boolean | null;
}

export interface LastActivity {
  /** The newest thing, as a sentence. */
  line: string;
  /** The newest few, one per line, newest first. */
  details: string[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "30 Nov" in London time. */
export function shortDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "numeric" }).formatToParts(d);
  const day = parts.find((p) => p.type === "day")?.value || "";
  const month = Number(parts.find((p) => p.type === "month")?.value || 0);
  return `${day} ${MONTHS[month - 1] || ""}`.trim();
}

const refs = (o: ActivityOutcome): Record<string, unknown> => (o.external_refs && typeof o.external_refs === "object" ? o.external_refs : {});
const who = (o: ActivityOutcome): string => (o.contact_name || "").trim() || "the contact";

/** Which email outcomes are the real thing: the kinds that mean someone was contacted. */
const CONTACT_KINDS = new Set(["emailed", "replied", "spoke_to", "voicemail", "callback", "not_interested", "meeting_booked"]);

/** What one email is called: the first email, or a follow-up. */
function emailName(o: ActivityOutcome): string {
  const step = Number(refs(o).step_no);
  return Number.isFinite(step) && step > 1 ? "Follow-up email" : "First email";
}

/** How an email has gone since it was sent: replied, bounced, opened or clicked (by a person), or no reply yet. */
function emailFate(sent: ActivityOutcome, outcomes: ActivityOutcome[], events: ActivityEvent[]): string {
  const at = new Date(sent.created_at).getTime();
  const email = String(refs(sent).contact_email || "").toLowerCase();
  const name = who(sent).toLowerCase();
  const replied = outcomes.some((o) => o.kind === "replied" && new Date(o.created_at).getTime() >= at && (!o.contact_name || who(o).toLowerCase() === name || !name));
  if (replied) return "Replied";
  const mine = events.filter((e) => !e.automatic && new Date(e.occurred_at).getTime() >= at && (!email || (e.recipient_email || "").toLowerCase() === email));
  if (mine.some((e) => e.event_type === "bounced")) return "Bounced";
  if (mine.some((e) => e.event_type === "clicked")) return "Clicked a link, no reply";
  if (mine.some((e) => e.event_type === "opened")) return "Opened, no reply";
  return "No reply yet";
}

function describe(o: ActivityOutcome, outcomes: ActivityOutcome[], events: ActivityEvent[]): string {
  const day = shortDay(o.created_at);
  switch (o.kind) {
    case "emailed": return `${emailName(o)} to ${who(o)}, ${day}. ${emailFate(o, outcomes, events)}.`;
    case "replied": return `${who(o)} replied, ${day}.`;
    case "spoke_to": return `Spoke to ${who(o)}, ${day}.`;
    case "voicemail": return `Left a voicemail for ${who(o)}, ${day}.`;
    case "callback": return `Call back arranged with ${who(o)}, ${day}.`;
    case "not_interested": return `${who(o)} is not interested, ${day}.`;
    case "meeting_booked": return `Meeting booked with ${who(o)}, ${day}.`;
    default: return "";
  }
}

/**
 * The company's last activity from its logged outcomes (any order) and the email events for its contacts.
 * Null when nothing has happened with the company yet.
 */
export function lastActivity(outcomes: ActivityOutcome[], events: ActivityEvent[] = [], max = 6): LastActivity | null {
  const real = outcomes.filter((o) => CONTACT_KINDS.has(o.kind)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (!real.length) return null;
  const lines = real.slice(0, max).map((o) => describe(o, real, events)).filter(Boolean);
  if (!lines.length) return null;
  return { line: lines[0], details: lines };
}
