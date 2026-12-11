const MAX_BYTES = 400 * 1024;
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("無法解碼封面照片，請重新選擇圖片。")); };
    image.src = url;
  });
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("瀏覽器無法壓縮這張照片，請重新拍攝或選擇圖片。"));
    }, "image/jpeg", quality);
  });
}

/** Convert JPEG/PNG/WebP to a white-backed JPEG no larger than Supabase's 400 KiB limit. */
export async function compressImageTo400KB(file: File): Promise<File> {
  if (!ACCEPTED_TYPES.has(file.type)) throw new Error("請選擇 JPEG、PNG 或 WebP 圖片。");
  if (!file.size) throw new Error("封面圖片是空檔案，請重新選擇。");

  const image = await loadImage(file);
  if (!image.naturalWidth || !image.naturalHeight) throw new Error("圖片尺寸無效，請重新選擇。");

  let scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("瀏覽器無法建立圖片處理畫布。");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.9, 0.84, 0.78, 0.72, 0.66, 0.6, 0.54, 0.48]) {
      const blob = await canvasBlob(canvas, quality);
      if (blob.size <= MAX_BYTES) {
        const base = file.name.replace(/\.[^.]+$/, "") || "book-cover";
        return new File([blob], `${base}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
      }
    }
    if (Math.max(canvas.width, canvas.height) <= 900) break;
    scale *= 0.82;
  }
  throw new Error("封面照片無法壓縮至 400 KB 以下，請改用較小的照片或重新拍攝。");
}
