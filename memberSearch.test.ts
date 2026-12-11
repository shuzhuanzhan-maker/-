import { describe, expect, it } from "vitest";
import { filterMembersByQuery } from "./memberSearch";

const members = [
  { id: "member-a1", name: "林小書", email: "book@example.com", balance: 10 },
  { id: "member-b2", name: "陳同學", email: "reader@example.com", balance: 25 },
];

describe("filterMembersByQuery", () => {
  it("returns all members for an empty or whitespace-only search", () => {
    expect(filterMembersByQuery(members, "")).toEqual(members);
    expect(filterMembersByQuery(members, "   ")).toEqual(members);
  });

  it("finds members by name, email, or ID without matching unrelated records", () => {
    expect(filterMembersByQuery(members, "林小書").map((member) => member.id)).toEqual(["member-a1"]);
    expect(filterMembersByQuery(members, "reader@example.com").map((member) => member.id)).toEqual(["member-b2"]);
    expect(filterMembersByQuery(members, "MEMBER-A1").map((member) => member.id)).toEqual(["member-a1"]);
  });

  it("ignores surrounding whitespace and letter case", () => {
    expect(filterMembersByQuery(members, "  BOOK@EXAMPLE.COM  ").map((member) => member.id)).toEqual(["member-a1"]);
  });

  it("keeps the selected member visible while searching", () => {
    expect(filterMembersByQuery(members, "reader", "member-a1").map((member) => member.id)).toEqual(["member-a1", "member-b2"]);
  });
});
