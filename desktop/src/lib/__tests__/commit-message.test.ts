import { describe, expect, it } from "vitest";
import { formatCommitMessage } from "../settings";

describe("formatCommitMessage", () => {
  it("uses the local date, the day the clock shows, late in the evening too", () => {
    // 23:30 local time on 17 December: in UTC it may already be the 18th.
    const late = new Date(2026, 11, 17, 23, 30, 0);
    expect(formatCommitMessage("Sync {date}", 0, late)).toBe("Sync 2026-12-17");
  });

  it("pads the month and the day", () => {
    expect(formatCommitMessage("{date}", 0, new Date(2027, 0, 5, 9, 0, 0))).toBe("2027-01-05");
  });

  it("fills in the number of changes", () => {
    expect(formatCommitMessage("{count} changes", 3)).toBe("3 changes");
  });
});
