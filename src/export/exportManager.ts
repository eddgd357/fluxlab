import type { SimulationConfig } from '@/core/types';
import { serializeConfig } from '@/core/serialization';

const VIDEO_MIME_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

/**
 * Normalizes a preset or document name into a safe cross-platform filename slug.
 */
export function sanitizeFilename(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
    .slice(0, 64);

  return cleaned.length > 0 ? cleaned : 'fluxlab-export';
}

function pickSupportedVideoMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') {
    return null;
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm';
  }
  for (const mime of VIDEO_MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return null;
}

/**
 * Returns true when the current browser supports recording a canvas into WebM video.
 */
export function isVideoRecordingSupported(): boolean {
  if (
    typeof window === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined'
  ) {
    return false;
  }
  if (typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
    return false;
  }
  return pickSupportedVideoMimeType() !== null;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const header = parts[0] ?? '';
  const body = parts[1] ?? '';
  const mimeMatch = header.match(/data:([^;]+);base64/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Captures the current WebGL2 canvas framebuffer as a lossless PNG download.
 */
export async function exportCanvasPng(
  canvas: HTMLCanvasElement,
  name: string,
): Promise<void> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((result) => {
        if (result) {
          resolve(result);
          return;
        }
        try {
          resolve(dataUrlToBlob(canvas.toDataURL('image/png')));
        } catch (fallbackErr) {
          reject(
            fallbackErr instanceof Error
              ? fallbackErr
              : new Error('Failed to encode PNG snapshot from canvas.'),
          );
        }
      }, 'image/png');
    } catch (err) {
      reject(
        err instanceof Error
          ? err
          : new Error('Failed to capture PNG snapshot from canvas.'),
      );
    }
  });

  triggerBlobDownload(blob, `${sanitizeFilename(name)}.png`);
}

/**
 * Records a live WebM video clip directly from the simulation canvas.
 */
export async function exportCanvasVideo(
  canvas: HTMLCanvasElement,
  name: string,
  durationSeconds: number,
  onProgress?: (pct: number) => void,
): Promise<void> {
  if (!isVideoRecordingSupported()) {
    throw new Error('WebM video recording is not supported in this browser.');
  }

  const clampedSeconds = Math.max(0.5, Math.min(60, durationSeconds));
  const durationMs = Math.round(clampedSeconds * 1000);
  const mimeType = pickSupportedVideoMimeType() ?? 'video/webm';
  const stream = canvas.captureStream(60);

  const options: MediaRecorderOptions = {
    videoBitsPerSecond: 8_000_000,
  };
  if (mimeType) {
    options.mimeType = mimeType;
  }

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, options);
  } catch {
    recorder = new MediaRecorder(stream);
  }

  const chunks: BlobPart[] = [];
  onProgress?.(0);

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const startTime = performance.now();

    const cleanup = (): void => {
      window.clearInterval(progressTimer);
      window.clearTimeout(stopTimer);
      for (const track of stream.getTracks()) {
        track.stop();
      }
    };

    const progressTimer = window.setInterval(() => {
      const elapsed = performance.now() - startTime;
      const pct = Math.min(99, Math.round((elapsed / durationMs) * 100));
      onProgress?.(pct);
    }, 60);

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('MediaRecorder encountered an error while recording video.'));
    };

    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (chunks.length === 0) {
        reject(new Error('No video frames were recorded from the canvas.'));
        return;
      }
      const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
      triggerBlobDownload(blob, `${sanitizeFilename(name)}.webm`);
      onProgress?.(100);
      resolve();
    };

    const stopTimer = window.setTimeout(() => {
      if (recorder.state === 'recording') {
        recorder.stop();
      }
    }, durationMs);

    recorder.start(100);
  });
}

/**
 * Serializes and downloads the active simulation configuration as a JSON file.
 */
export function exportConfigJson(config: SimulationConfig): void {
  const json = serializeConfig(config);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const baseName = config.name || config.id || 'fluxlab-config';
  triggerBlobDownload(blob, `${sanitizeFilename(baseName)}.json`);
}
