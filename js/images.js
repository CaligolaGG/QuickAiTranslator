// Image helpers: images are stored and sent as base64 JPEG.

import { MAX_IMAGE_SIDE } from "./config.js";

export const jpegUrl = (b64) => `data:image/jpeg;base64,${b64}`;

// Re-encodes an image file to JPEG (Ollama accepts png/jpeg; this also covers webp/gif/bmp)
// and downscales it so the longest side is at most MAX_IMAGE_SIDE. Resolves with base64 (no data: prefix).
export function toJpegBase64(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; // transparent areas become white instead of black
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.92).split(",")[1]);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Unreadable image")); };
    img.src = url;
  });
}
