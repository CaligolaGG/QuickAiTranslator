// Image helpers: images are stored and sent as base64 JPEG.

import { MAX_IMAGE_SIDE } from "./config.js";

export const jpegUrl = (b64) => `data:image/jpeg;base64,${b64}`;

// Draws any canvas image source (image, canvas, ImageBitmap) onto a white canvas, downscaled so the longest
// side is at most maxSide, and returns it as base64 JPEG (no data: prefix). Transparent areas become white.
export function canvasToJpegBase64(source, width, height, maxSide = MAX_IMAGE_SIDE) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
}

// Re-encodes an image file to JPEG (Ollama accepts png/jpeg; this also covers webp/gif/bmp), downscaled to MAX_IMAGE_SIDE.
export function toJpegBase64(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(canvasToJpegBase64(img, img.width, img.height));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Unreadable image")); };
    img.src = url;
  });
}
