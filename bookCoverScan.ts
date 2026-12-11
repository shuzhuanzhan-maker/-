export interface CoverCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Map a screen-space guide rectangle into the source pixels of an object-fit: cover video. */
export function getCoverCropRect(
  videoWidth: number,
  videoHeight: number,
  surfaceWidth: number,
  surfaceHeight: number,
  frameX: number,
  frameY: number,
  frameWidth: number,
  frameHeight: number,
): CoverCropRect | null {
  const values = [videoWidth, videoHeight, surfaceWidth, surfaceHeight, frameX, frameY, frameWidth, frameHeight];
  if (values.some((value) => !Number.isFinite(value)) ||
      videoWidth <= 0 || videoHeight <= 0 || surfaceWidth <= 0 || surfaceHeight <= 0 ||
      frameWidth <= 0 || frameHeight <= 0) return null;

  const scale = Math.max(surfaceWidth / videoWidth, surfaceHeight / videoHeight);
  const renderedWidth = videoWidth * scale;
  const renderedHeight = videoHeight * scale;
  const offsetX = (surfaceWidth - renderedWidth) / 2;
  const offsetY = (surfaceHeight - renderedHeight) / 2;

  const x = Math.max(0, (frameX - offsetX) / scale);
  const y = Math.max(0, (frameY - offsetY) / scale);
  const right = Math.min(videoWidth, (frameX + frameWidth - offsetX) / scale);
  const bottom = Math.min(videoHeight, (frameY + frameHeight - offsetY) / scale);
  if (right <= x || bottom <= y) return null;

  return { x, y, width: right - x, height: bottom - y };
}
