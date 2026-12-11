export interface CoverPoint {
  x: number;
  y: number;
}

export interface PerspectiveOutputSize {
  width: number;
  height: number;
}

type CvRuntime = Record<string, any>;

const DETECTION_MAX_EDGE = 720;
let openCvRuntimePromise: Promise<CvRuntime> | null = null;

/** Sort four points clockwise in screen coordinates, starting at the upper-left corner. */
export function orderCoverCorners(points: CoverPoint[]): [CoverPoint, CoverPoint, CoverPoint, CoverPoint] | null {
  if (points.length !== 4 || points.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return null;
  const center = points.reduce((sum, point) => ({ x: sum.x + point.x / 4, y: sum.y + point.y / 4 }), { x: 0, y: 0 });
  const ordered = [...points].sort((a, b) => Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x));
  const startIndex = ordered.reduce((best, point, index) =>
    point.x + point.y < ordered[best].x + ordered[best].y ? index : best, 0);
  const rotated = [...ordered.slice(startIndex), ...ordered.slice(0, startIndex)] as [CoverPoint, CoverPoint, CoverPoint, CoverPoint];
  const crosses = rotated.map((point, index) => {
    const next = rotated[(index + 1) % 4];
    const after = rotated[(index + 2) % 4];
    return (next.x - point.x) * (after.y - next.y) - (next.y - point.y) * (after.x - next.x);
  });
  if (crosses.some((cross) => Math.abs(cross) < 1) || crosses.some((cross) => Math.sign(cross) !== Math.sign(crosses[0]))) return null;
  return rotated;
}

/** Estimate a corrected portrait/landscape canvas from opposite side lengths. */
export function getPerspectiveOutputSize(
  corners: [CoverPoint, CoverPoint, CoverPoint, CoverPoint],
  maxEdge: number,
): PerspectiveOutputSize | null {
  if (!Number.isFinite(maxEdge) || maxEdge <= 0) return null;
  const distance = (a: CoverPoint, b: CoverPoint) => Math.hypot(b.x - a.x, b.y - a.y);
  const rawWidth = (distance(corners[0], corners[1]) + distance(corners[3], corners[2])) / 2;
  const rawHeight = (distance(corners[1], corners[2]) + distance(corners[0], corners[3])) / 2;
  if (!Number.isFinite(rawWidth) || !Number.isFinite(rawHeight) || rawWidth < 24 || rawHeight < 24) return null;
  const scale = Math.min(1, maxEdge / Math.max(rawWidth, rawHeight));
  return { width: Math.max(1, Math.round(rawWidth * scale)), height: Math.max(1, Math.round(rawHeight * scale)) };
}

async function loadOpenCv(): Promise<CvRuntime> {
  if (!openCvRuntimePromise) {
    openCvRuntimePromise = (async () => {
      const loadedModule = await import("@techstark/opencv-js");
      const candidate = (loadedModule as unknown as { default?: unknown }).default ?? loadedModule;
      const possiblePromise = candidate as { then?: (resolve: (value: CvRuntime) => void) => unknown };
      const cv = typeof possiblePromise.then === "function"
        ? await new Promise<CvRuntime>((resolve, reject) => {
          const timeout = window.setTimeout(() => reject(new Error("OpenCV 初始化逾時")), 30_000);
          Promise.resolve(candidate as Promise<CvRuntime>).then(
            (runtime) => {
              window.clearTimeout(timeout);
              resolve(runtime);
            },
            (error) => {
              window.clearTimeout(timeout);
              reject(error);
            },
          );
        })
        : candidate as CvRuntime;

      if (!cv || typeof cv !== "object") throw new Error("OpenCV runtime 無法初始化");
      if (cv?.Mat) return cv;
      return new Promise<CvRuntime>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("OpenCV 初始化逾時")), 30_000);
        const previousReady = cv?.onRuntimeInitialized;
        cv.onRuntimeInitialized = () => {
          window.clearTimeout(timeout);
          try {
            if (typeof previousReady === "function") previousReady();
          } finally {
            resolve(cv);
          }
        };
        if (cv?.Mat) {
          window.clearTimeout(timeout);
          resolve(cv);
        }
      });
    })().catch((error) => {
      openCvRuntimePromise = null;
      throw error;
    });
  }
  return openCvRuntimePromise;
}

/** Find the largest plausible four-sided cover and return a perspective-corrected canvas. */
export async function correctBookCoverPerspective(sourceCanvas: HTMLCanvasElement, maxEdge: number): Promise<HTMLCanvasElement | null> {
  if (!sourceCanvas.width || !sourceCanvas.height) return null;
  const cv = await loadOpenCv();
  const scale = Math.min(1, DETECTION_MAX_EDGE / Math.max(sourceCanvas.width, sourceCanvas.height));
  const detectionWidth = Math.max(1, Math.round(sourceCanvas.width * scale));
  const detectionHeight = Math.max(1, Math.round(sourceCanvas.height * scale));

  let source: any;
  let resized: any;
  let gray: any;
  let blurred: any;
  let edges: any;
  let closed: any;
  let kernel: any;
  let contours: any;
  let hierarchy: any;
  try {
    source = cv.imread(sourceCanvas);
    resized = new cv.Mat();
    gray = new cv.Mat();
    blurred = new cv.Mat();
    edges = new cv.Mat();
    closed = new cv.Mat();
    kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
    contours = new cv.MatVector();
    hierarchy = new cv.Mat();

    cv.resize(source, resized, new cv.Size(detectionWidth, detectionHeight), 0, 0, cv.INTER_AREA);
    cv.cvtColor(resized, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT);
    cv.Canny(blurred, edges, 35, 120);
    cv.morphologyEx(edges, closed, cv.MORPH_CLOSE, kernel);
    cv.findContours(closed, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

    const minArea = detectionWidth * detectionHeight * 0.12;
    const maxArea = detectionWidth * detectionHeight * 0.98;
    let best: { corners: [CoverPoint, CoverPoint, CoverPoint, CoverPoint]; score: number } | null = null;
    const scaleX = sourceCanvas.width / detectionWidth;
    const scaleY = sourceCanvas.height / detectionHeight;

    for (let index = 0; index < contours.size(); index += 1) {
      const contour = contours.get(index);
      const approximation = new cv.Mat();
      try {
        const perimeter = cv.arcLength(contour, true);
        if (perimeter <= 0) continue;
        cv.approxPolyDP(contour, approximation, perimeter * 0.02, true);
        if (approximation.rows !== 4 || !cv.isContourConvex(approximation)) continue;
        const area = Math.abs(cv.contourArea(approximation));
        if (area < minArea || area > maxArea) continue;

        const data = approximation.data32S as Int32Array;
        const points = Array.from({ length: 4 }, (_, pointIndex) => ({
          x: data[pointIndex * 2] * scaleX,
          y: data[pointIndex * 2 + 1] * scaleY,
        }));
        const corners = orderCoverCorners(points);
        if (!corners) continue;
        const size = getPerspectiveOutputSize(corners, maxEdge);
        if (!size) continue;
        const aspectRatio = size.width / size.height;
        if (aspectRatio < 0.28 || aspectRatio > 1.35) continue;

        const centerX = corners.reduce((sum, point) => sum + point.x / 4, 0) / sourceCanvas.width;
        const centerY = corners.reduce((sum, point) => sum + point.y / 4, 0) / sourceCanvas.height;
        const centerDistance = Math.hypot(centerX - 0.5, centerY - 0.5);
        const aspectPenalty = Math.abs(Math.log(aspectRatio / (2 / 3)));
        const score = area * Math.exp(-aspectPenalty * 0.65) * (1 - Math.min(centerDistance, 0.7) * 0.35);
        if (!best || score > best.score) best = { corners, score };
      } finally {
        approximation.delete();
        contour.delete();
      }
    }

    if (!best) return null;
    const outputSize = getPerspectiveOutputSize(best.corners, maxEdge);
    if (!outputSize) return null;
    const sourcePoints = cv.matFromArray(4, 1, cv.CV_32FC2, best.corners.flatMap(({ x, y }) => [x, y]));
    const destinationPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0, 0,
      outputSize.width - 1, 0,
      outputSize.width - 1, outputSize.height - 1,
      0, outputSize.height - 1,
    ]);
    const transform = cv.getPerspectiveTransform(sourcePoints, destinationPoints);
    const corrected = new cv.Mat();
    const outputCanvas = document.createElement("canvas");
    outputCanvas.width = outputSize.width;
    outputCanvas.height = outputSize.height;
    try {
      cv.warpPerspective(source, corrected, transform, new cv.Size(outputSize.width, outputSize.height), cv.INTER_CUBIC, cv.BORDER_REPLICATE);
      cv.imshow(outputCanvas, corrected);
      return outputCanvas;
    } finally {
      sourcePoints.delete();
      destinationPoints.delete();
      transform.delete();
      corrected.delete();
    }
  } finally {
    source?.delete();
    resized?.delete();
    gray?.delete();
    blurred?.delete();
    edges?.delete();
    closed?.delete();
    kernel?.delete();
    contours?.delete();
    hierarchy?.delete();
  }
}
