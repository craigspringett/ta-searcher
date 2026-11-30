import { describe, expect, it } from "vitest";
import { lastActivity, shortDay, type ActivityEvent, type ActivityOutcome } from "@/lib/lastActivity";

const out = (kind: string, at: string, o: Partial<ActivityOutcome> = {}): ActivityOutcome => ({ kind, contact_name: "Ilan Kadar", note: null, created_at: at, external_refs: null, ...o });
const sent = (at: string, step: number) => out("emailed", at, { external_refs: { step_no: step, contact_email: "ilan@plurai.ai" } });

describe("last activity on My patch", () => {
  it("says nothing when nobody has been contacted", () => {
    expect(lastActivity([])).toBeNull();
    expect(lastActivity([out("note", "2026-11-29T10:00:00Z")])).toBeNull();
  });
  it("names a follow-up email, the person, the day and that there is no reply", () => {
    const a = lastActivity([sent("2026-11-29T14:00:00Z", 3)])!;
    expect(a.line).toBe("Follow-up email to Ilan Kadar, 29 Nov. No reply yet.");
  });
  it("calls the first one the first email", () => {
    expect(lastActivity([sent("2026-11-18T14:00:00Z", 1)])!.line).toBe("First email to Ilan Kadar, 18 Nov. No reply yet.");
  });
  it("counts an open by a person, not by a mail scanner", () => {
    const events: ActivityEvent[] = [{ event_type: "opened", recipient_email: "ilan@plurai.ai", occurred_at: "2026-11-29T15:00:00Z", automatic: true }];
    expect(lastActivity([sent("2026-11-29T14:00:00Z", 3)], events)!.line).toContain("No reply yet");
    events.push({ event_type: "opened", recipient_email: "ilan@plurai.ai", occurred_at: "2026-11-29T16:00:00Z", automatic: false });
    expect(lastActivity([sent("2026-11-29T14:00:00Z", 3)], events)!.line).toContain("Opened, no reply");
    events.push({ event_type: "clicked", recipient_email: "ilan@plurai.ai", occurred_at: "2026-11-29T16:05:00Z", automatic: false });
    expect(lastActivity([sent("2026-11-29T14:00:00Z", 3)], events)!.line).toContain("Clicked a link, no reply");
  });
  it("ignores events for another address and events from before the email", () => {
    const events: ActivityEvent[] = [
      { event_type: "opened", recipient_email: "other@plurai.ai", occurred_at: "2026-11-29T16:00:00Z", automatic: false },
      { event_type: "opened", recipient_email: "ilan@plurai.ai", occurred_at: "2026-11-28T16:00:00Z", automatic: false },
    ];
    expect(lastActivity([sent("2026-11-29T14:00:00Z", 3)], events)!.line).toContain("No reply yet");
  });
  it("shows a reply, a bounce and a call", () => {
    const e = sent("2026-11-20T14:00:00Z", 1);
    expect(lastActivity([e, out("replied", "2026-11-21T09:00:00Z")])!.line).toBe("Ilan Kadar replied, 21 Nov.");
    expect(lastActivity([e], [{ event_type: "bounced", recipient_email: "ilan@plurai.ai", occurred_at: "2026-11-20T14:01:00Z" }])!.line).toContain("Bounced");
    expect(lastActivity([e, out("voicemail", "2026-11-22T10:00:00Z")])!.line).toBe("Left a voicemail for Ilan Kadar, 22 Nov.");
    expect(lastActivity([out("meeting_booked", "2026-11-22T10:00:00Z")])!.line).toBe("Meeting booked with Ilan Kadar, 22 Nov.");
  });
  it("an email followed by a reply reads as replied", () => {
    const a = lastActivity([sent("2026-11-20T14:00:00Z", 1), out("replied", "2026-11-21T09:00:00Z"), sent("2026-11-25T14:00:00Z", 3)])!;
    expect(a.details[0]).toBe("Follow-up email to Ilan Kadar, 25 Nov. No reply yet.");
    expect(a.details[2]).toBe("First email to Ilan Kadar, 20 Nov. Replied.");
  });
  it("lists the newest first and at most six", () => {
    const many = Array.from({ length: 9 }, (_, i) => sent(`2026-11-${10 + i}T14:00:00Z`, 3));
    const a = lastActivity(many)!;
    expect(a.details).toHaveLength(6);
    expect(a.details[0]).toContain("18 Nov");
  });
  it("writes the day in London time", () => {
    expect(shortDay("2026-11-29T23:30:00Z")).toBe("29 Nov");
    expect(shortDay("2026-06-29T23:30:00Z")).toBe("30 Jun");
  });
});
