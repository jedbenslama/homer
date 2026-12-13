let creating;

async function convertGif(url) {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL("offscreen.html")]
  });
  if (!contexts.length) {
    creating ??= chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["BLOBS"],
      justification: "Convert animated MP4 clips to GIFs using a canvas and blob URLs"
    }).finally(() => { creating = undefined; });
    await creating;
  }
  const result = await chrome.runtime.sendMessage({ type: "CONVERT_MP4_TO_GIF", url });
  if (!result?.gifDataUrl) throw new Error(result?.error || "GIF conversion failed");
  return result.gifDataUrl;
}

// The page controls the metadata. Only accept known media origins and safe basenames.
function selectFile(item) {
  const photo = item.type === "photo";
  const gif = item.type === "animated_gif";
  if (!photo && !gif && item.type !== "video") throw new Error("Unsupported media type");

  const best = photo ? item : item.variants?.filter(v =>
    (v.content_type ?? v.contentType) === "video/mp4" || /\.mp4(?:\?|$)/i.test(v.url)
  ).sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];
  if (!best?.url) throw new Error("No downloadable media variant found");

  const url = new URL(best.url);
  const host = photo ? "https://pbs.twimg.com" : "https://video.twimg.com";
  if (url.origin !== host || url.protocol !== "https:" || url.username || url.password ||
      (photo && !url.pathname.startsWith("/media/"))) throw new Error("Invalid media URL");

  const name = url.pathname.split("/").pop();
  if (!/^[\w-]+(?:\.(?:mp4|jpe?g|png|webp|gif))?$/i.test(name)) {
    throw new Error("Invalid media filename");
  }
  const format = name.split(".")[1] || url.searchParams.get("format") || "jpg";
  if (photo && !/^(jpe?g|png|webp|gif)$/i.test(format)) throw new Error("Invalid photo format");
  const extension = photo ? format : gif ? "gif" : "mp4";
  return { url: url.href, gif, filename: "twittervideoswoohoo/" + name.split(".")[0] + "." + extension };
}

async function downloadMedia(media) {
  if (!Array.isArray(media) || !media.length || media.length > 4) {
    throw new Error("No downloadable media found on this post");
  }
  const files = media.map(selectFile);
  for (const file of files) {
    const url = file.gif ? await convertGif(file.url) : file.url;
    await chrome.downloads.download({ url, filename: file.filename });
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type !== "DOWNLOAD_MEDIA") return;
  downloadMedia(message.media).then(
    () => reply({ ok: true }),
    error => reply({ ok: false, error: error.message })
  );
  return true;
});
