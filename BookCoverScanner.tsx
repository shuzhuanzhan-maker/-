import { useEffect, useRef, useState } from "react";
import { Camera, Check, RotateCcw } from "lucide-react";
import { getCoverCropRect } from "@/lib/bookCoverScan";
import { correctBookCoverPerspective } from "@/lib/bookCoverPerspective";

const MAX_OUTPUT_BYTES = 5 * 1024 * 1024;
const MAX_OUTPUT_EDGE = 2000;

type BookCoverScannerProps = {
  stream: MediaStream;
  onClose: () => void;
  onUsePhoto: (file: File) => void;
};

function encodeJpeg(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("相機照片無法處理，請重新拍攝或選擇照片。"));
    }, "image/jpeg", quality);
  });
}

export function BookCoverScanner({ stream, onClose, onUsePhoto }: BookCoverScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  const captureInProgressRef = useRef(false);
  const [videoReady, setVideoReady] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [scanError, setScanError] = useState("");
  const [scanResultMessage, setScanResultMessage] = useState("");
  const [captureStatus, setCaptureStatus] = useState("");
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    const start = async () => {
      try {
        await video.play();
        if (!cancelled) setVideoReady(true);
      } catch {
        if (!cancelled) setScanError("相機預覽無法播放。請確認瀏覽器相機權限後重試，或改用選擇照片。");
      }
    };
    void start();
    return () => {
      cancelled = true;
      video.pause();
      video.srcObject = null;
      stream.getTracks().forEach((track) => track.stop());
    };
  }, [stream]);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const captureCover = async () => {
    if (captureInProgressRef.current) return;
    const video = videoRef.current;
    const surface = surfaceRef.current;
    const guide = guideRef.current;
    if (!video || !surface || !guide || video.videoWidth === 0 || video.videoHeight === 0) {
      setScanError("相機尚未準備好，請稍候再拍。手機可保持穩定並讓封面完整落在取景框內。");
      return;
    }

    const surfaceRect = surface.getBoundingClientRect();
    const guideRect = guide.getBoundingClientRect();
    const visibleSourceCrop = getCoverCropRect(
      video.videoWidth,
      video.videoHeight,
      surfaceRect.width,
      surfaceRect.height,
      0,
      0,
      surfaceRect.width,
      surfaceRect.height,
    );
    if (!visibleSourceCrop) {
      setScanError("無法判定相機取景範圍，請重新對準封面後再拍。");
      return;
    }

    captureInProgressRef.current = true;
    setIsCapturing(true);
    setScanError("");
    setScanResultMessage("");
    setCaptureStatus("擷取相機畫面…");
    try {
      const scale = Math.min(1, MAX_OUTPUT_EDGE / Math.max(visibleSourceCrop.width, visibleSourceCrop.height));
      const sourceCanvas = document.createElement("canvas");
      sourceCanvas.width = Math.max(1, Math.round(visibleSourceCrop.width * scale));
      sourceCanvas.height = Math.max(1, Math.round(visibleSourceCrop.height * scale));
      const sourceContext = sourceCanvas.getContext("2d");
      if (!sourceContext) throw new Error("無法建立照片處理畫布，請改用選擇照片。");
      sourceContext.drawImage(video, visibleSourceCrop.x, visibleSourceCrop.y, visibleSourceCrop.width, visibleSourceCrop.height, 0, 0, sourceCanvas.width, sourceCanvas.height);

      setCaptureStatus("自動偵測書封四角並校正…");
      let outputCanvas: HTMLCanvasElement | null = null;
      let detectionUnavailable = false;
      try {
        outputCanvas = await correctBookCoverPerspective(sourceCanvas, MAX_OUTPUT_EDGE);
      } catch {
        detectionUnavailable = true;
      }

      if (outputCanvas) {
        setScanResultMessage("已自動偵測書封四角並完成透視校正。");
      } else {
        const scaleX = sourceCanvas.width / surfaceRect.width;
        const scaleY = sourceCanvas.height / surfaceRect.height;
        const frameX = Math.max(0, Math.round((guideRect.left - surfaceRect.left) * scaleX));
        const frameY = Math.max(0, Math.round((guideRect.top - surfaceRect.top) * scaleY));
        const frameRight = Math.min(sourceCanvas.width, Math.round((guideRect.right - surfaceRect.left) * scaleX));
        const frameBottom = Math.min(sourceCanvas.height, Math.round((guideRect.bottom - surfaceRect.top) * scaleY));
        const frameWidth = frameRight - frameX;
        const frameHeight = frameBottom - frameY;
        if (frameWidth <= 0 || frameHeight <= 0) throw new Error("無法判定封面取景範圍，請重新對準封面後再拍。");

        outputCanvas = document.createElement("canvas");
        outputCanvas.width = frameWidth;
        outputCanvas.height = frameHeight;
        const fallbackContext = outputCanvas.getContext("2d");
        if (!fallbackContext) throw new Error("無法建立封面裁切畫布，請改用選擇照片。");
        fallbackContext.drawImage(sourceCanvas, frameX, frameY, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
        setScanResultMessage(detectionUnavailable
          ? "自動辨識暫不可用，已依取景框裁切；可重試，或確認瀏覽器支援 WebAssembly。"
          : "未能可靠辨識四角，已依取景框裁切；請讓封面完整入框並與背景形成明顯對比後重拍。");
      }

      let blob: Blob | null = null;
      for (const quality of [0.9, 0.82, 0.74, 0.66]) {
        blob = await encodeJpeg(outputCanvas, quality);
        if (blob.size <= MAX_OUTPUT_BYTES) break;
      }
      if (!blob || blob.size > MAX_OUTPUT_BYTES) {
        throw new Error("校正後封面仍超過 5 MB，請移近拍攝或改用較小的照片。");
      }

      const file = new File([blob], "book-cover-scan.jpg", { type: "image/jpeg", lastModified: Date.now() });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setCapturedFile(file);
      setPreviewUrl(URL.createObjectURL(file));
      setScanError("");
      setCaptureStatus("");
    } catch (error) {
      setScanError(error instanceof Error ? error.message : "封面校正失敗，請重新拍攝或選擇照片。");
      setScanResultMessage("");
    } finally {
      captureInProgressRef.current = false;
      setIsCapturing(false);
      setCaptureStatus("");
    }
  };

  const retake = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
    setCapturedFile(null);
    setScanError("");
    setScanResultMessage("");
    setCaptureStatus("");
  };

  return <div className="modal-backdrop scanner-backdrop cover-scanner-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="scanner-modal cover-scanner-modal" role="dialog" aria-modal="true" aria-labelledby="cover-scanner-title">
      <button type="button" className="cover-scanner-close" onClick={onClose} aria-label="關閉封面掃描器"><span>×</span></button>
      <span className="cover-scanner-kicker">BOOK COVER SCANNER</span>
      <h2 id="cover-scanner-title">掃描書本封面</h2>
      <p className="cover-scanner-instruction">將書本平放並完整入框；拍攝後會自動偵測四角、校正透視，辨識不到時改用取景框裁切。</p>

      {capturedFile && previewUrl ? <div className="cover-scan-review">
        <img src={previewUrl} alt="校正後的書本封面預覽" />
        <span>{scanResultMessage}請確認封面完整清楚。</span>
      </div> : <div className="cover-scanner-stage">
        <div className="cover-camera-surface" ref={surfaceRef}>
          <video ref={videoRef} autoPlay muted playsInline aria-label="書本封面相機預覽" />
          <div className="cover-scan-guide" ref={guideRef} aria-hidden="true">
            <i className="cover-scan-corner corner-top-left" />
            <i className="cover-scan-corner corner-top-right" />
            <i className="cover-scan-corner corner-bottom-left" />
            <i className="cover-scan-corner corner-bottom-right" />
            <span className="cover-scan-sweep" />
          </div>
          {!videoReady && <span className="cover-camera-loading" aria-live="polite">正在啟動相機…</span>}
        </div>
      </div>}

      {scanError && <p className="cover-scanner-error" role="alert">{scanError}</p>}
      {!capturedFile && <p className="cover-scanner-tip" aria-live="polite">{isCapturing ? captureStatus : "四角對齊書本外緣；背景有對比、避免反光和手指遮擋，會較容易辨識。"}</p>}

      <div className={`cover-scanner-actions${capturedFile ? " cover-scanner-actions-review" : ""}`}>
        {capturedFile ? <>
          <button type="button" className="cover-scanner-secondary" onClick={retake}><RotateCcw size={16} />重新拍攝</button>
          <button type="button" className="cover-scanner-primary" onClick={() => onUsePhoto(capturedFile)}><Check size={16} />使用這張</button>
        </> : <>
          <button type="button" className="cover-scanner-secondary" onClick={onClose}>取消</button>
          <button type="button" className="cover-scan-shutter" onClick={() => void captureCover()} disabled={!videoReady || isCapturing} aria-label="拍攝並裁切封面"><Camera size={22} /><span>{isCapturing ? "處理中" : "拍攝"}</span></button>
          <span className="cover-scanner-action-spacer" aria-hidden="true" />
        </>}
      </div>
    </section>
  </div>;
}
