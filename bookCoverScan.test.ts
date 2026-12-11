import { describe, expect, it } from "vitest";
import { getCoverCropRect } from "./bookCoverScan";
import { getPerspectiveOutputSize, orderCoverCorners } from "./bookCoverPerspective";

describe("book cover scanner crop mapping", () => {
  it.each([
    [1920, 1080],
    [1080, 1920],
  ])("maps a centered 2:3 guide through an object-fit cover surface for %i×%i video", (videoWidth, videoHeight) => {
    const crop = getCoverCropRect(videoWidth, videoHeight, 400, 500, 68, 52, 264, 396);
    expect(crop).not.toBeNull();
    expect(crop!.width / crop!.height).toBeCloseTo(2 / 3, 2);
    expect(crop!.x).toBeGreaterThanOrEqual(0);
    expect(crop!.y).toBeGreaterThanOrEqual(0);
    expect(crop!.x + crop!.width).toBeLessThanOrEqual(videoWidth + 0.001);
    expect(crop!.y + crop!.height).toBeLessThanOrEqual(videoHeight + 0.001);
  });

  it("returns null when the camera or guide has no usable dimensions", () => {
    expect(getCoverCropRect(0, 1080, 400, 500, 68, 52, 264, 396)).toBeNull();
    expect(getCoverCropRect(1920, 1080, 400, 500, 68, 52, 0, 396)).toBeNull();
  });
});

describe("book cover perspective geometry", () => {
  it("orders detected points clockwise from the upper-left corner", () => {
    const corners = orderCoverCorners([
      { x: 280, y: 390 },
      { x: 80, y: 70 },
      { x: 290, y: 95 },
      { x: 65, y: 365 },
    ]);

    expect(corners).toEqual([
      { x: 80, y: 70 },
      { x: 290, y: 95 },
      { x: 280, y: 390 },
      { x: 65, y: 365 },
    ]);
  });

  it("rejects degenerate corner sets", () => {
    expect(orderCoverCorners([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }])).toEqual([
      { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 },
    ]);
    expect(orderCoverCorners([{ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 4, y: 4 }, { x: 1, y: 4 }])).toBeNull();
  });

  it("preserves the detected aspect ratio and caps corrected output dimensions", () => {
    const corners = [
      { x: 100, y: 80 }, { x: 300, y: 100 }, { x: 270, y: 400 }, { x: 80, y: 370 },
    ] as const;
    const size = getPerspectiveOutputSize(corners, 200);

    expect(size).not.toBeNull();
    expect(Math.max(size!.width, size!.height)).toBe(200);
    expect(size!.width / size!.height).toBeCloseTo(0.66, 1);
    expect(getPerspectiveOutputSize(corners, 0)).toBeNull();
  });
});
