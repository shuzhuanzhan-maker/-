import { describe, expect, it } from "vitest";
import { isValidBookTitle, prepareBookEdit, toggleHiddenBook } from "./bookShelfAdmin";

describe("book shelf administration", () => {
  it("toggles a listing between visible and hidden without changing other IDs", () => {
    expect(toggleHiddenBook([], "sample-1")).toEqual(["sample-1"]);
    expect(toggleHiddenBook(["sample-1", "received-1"], "sample-1")).toEqual(["received-1"]);
  });

  it("recalculates redemption points from the updated condition", () => {
    expect(prepareBookEdit({ title: "  範例書  ", author: " 作者 ", category: "文學小說", condition: "近全新" })).toEqual({
      title: "範例書",
      author: "作者",
      category: "文學小說",
      condition: "近全新",
      points: 15,
    });
    expect(prepareBookEdit({ title: "書", author: "", category: "文學小說", condition: "輕微閱讀痕跡" }).points).toBe(5);
    expect(prepareBookEdit({ title: "書", author: "", category: "文學小說", condition: "保存良好" }).points).toBe(10);
  });

  it("rejects titles that become empty after trimming", () => {
    expect(isValidBookTitle("  好書  ")).toBe(true);
    expect(isValidBookTitle(" \t ")).toBe(false);
  });
});
