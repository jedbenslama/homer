chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "CONVERT_MP4_TO_GIF") {
    fetchAndConvert(msg.url)
      .then((gifDataUrl) => sendResponse({ gifDataUrl }))
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
});

async function fetchAndConvert(url) {
  const response = await fetch(url, { credentials: "omit", redirect: "error" });
  if (!response.ok) throw new Error("Video request failed (" + response.status + ")");
  const source = URL.createObjectURL(await response.blob());
  try {
    return await convertToGif(source, 10, 10, 0);
  } finally {
    URL.revokeObjectURL(source);
  }
}

async function convertToGif(mp4DataUrl, fps, quality, targetWidth) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;

  await new Promise((resolve, reject) => {
    video.addEventListener("canplay", resolve, { once: true });
    video.addEventListener("error", (e) => reject(new Error("Video load error")), { once: true });
    video.src = mp4DataUrl;
  });

  let w = targetWidth || video.videoWidth;
  let h = targetWidth
    ? Math.round((video.videoHeight / video.videoWidth) * targetWidth)
    : video.videoHeight;

  // cap to reasonable size for GIF
  const maxDim = 600;
  if (w > maxDim || h > maxDim) {
    const scale = maxDim / Math.max(w, h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { alpha: false });

  const encoder = new GIFEncoder();
  encoder.setRepeat(0);
  encoder.setFrameRate(fps);
  encoder.setQuality(quality);
  encoder.start();

  const duration = video.duration;
  const interval = 1 / fps;
  let currentTime = 0;

  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Invalid video duration");
  while (currentTime < duration) {
    if (currentTime > 0) {
      await new Promise((resolve, reject) => {
        const abort = new AbortController();
        const options = { once: true, signal: abort.signal };
        video.addEventListener("seeked", () => { abort.abort(); resolve(); }, options);
        video.addEventListener("error", () => { abort.abort(); reject(new Error("Seek failed")); }, options);
        video.currentTime = currentTime;
      });
    }
    ctx.drawImage(video, 0, 0, w, h);
    if (!encoder.addFrame(ctx)) throw new Error("GIF frame encoding failed");
    currentTime += interval;
  }

  if (!encoder.finish()) throw new Error("GIF encoding failed");

  const stream = encoder.stream();
  const bin = new Uint8Array(stream.bin);
  let binaryStr = "";
  for (let i = 0; i < bin.length; i++) {
    binaryStr += String.fromCharCode(bin[i]);
  }
  return "data:image/gif;base64," + btoa(binaryStr);
}
