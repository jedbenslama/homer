// Run with node --test download.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const source = file => fs.readFileSync(__dirname + "/" + file, "utf8");

const photo = { type: "photo", url: "https://pbs.twimg.com/media/image?format=png&name=large" };
const variant = bitrate => ({ bitrate, url: "https://video.twimg.com/vid/" + bitrate + ".mp4" });
const video = { type: "video", variants: [variant(500), variant(200), { url: "playlist.m3u8" }] };

function worker(download, runtime = {}) {
  let listener;
  const chrome = {
    downloads: { download },
    runtime: { ...runtime, onMessage: { addListener(fn) { listener = fn; } } }
  };
  vm.runInNewContext(source("background.js"), { chrome, URL });
  return media => new Promise(resolve => listener({ type: "DOWNLOAD_MEDIA", media }, {}, resolve));
}

test("mixed posts keep filenames and choose the highest bitrate MP4", async () => {
  const files = [];
  const send = worker(file => files.push(file));
  assert.ok((await send([photo, video])).ok);
  assert.deepEqual(files.map(file => file.filename), ["twittervideoswoohoo/image.png", "twittervideoswoohoo/500.mp4"]);
  assert.equal(files[1].url, variant(500).url);
});

test("a single MP4 stays a video and Chrome errors reach the button", async () => {
  const send = worker(async () => { throw new Error("Download rejected"); });
  const reply = await send([{ type: "video", variants: [variant(200)] }]);
  assert.equal(reply.error, "Download rejected");
});

test("invalid metadata cannot trigger downloads", async () => {
  let count = 0;
  const send = worker(() => count++);
  for (const media of [[], [{ ...photo, url: "https://pbs.twimg.com.example/media/x.jpg" }],
    [{ type: "video", variants: [{ url: "playlist.m3u8" }] }]]) {
    assert.equal((await send(media)).ok, false);
  }
  assert.equal(count, 0);
});

test("quoted media is read from the clicked article", () => {
  let read, data;
  const document = { addEventListener(_, fn) { read = fn; } };
  vm.runInNewContext(source("media.js"), { document });
  const tweet = { quoted_status: { extended_entities: { media: [
    { type: "video", video_info: { variants: video.variants } }
  ] } } };
  read({ target: {
    matches: () => true, querySelectorAll: () => [],
    __reactFiber$test: { memoizedProps: { tweet } },
    setAttribute(_, value) { data = JSON.parse(value); }
  } });
  assert.deepEqual(data, [video]);
});

test("animated posts use the bundled GIF encoder", async () => {
  const context = vm.createContext({
    chrome: { runtime: { onMessage: { addListener() {} } } }, btoa,
    document: { createElement(tag) {
      if (tag === "video") return {
        duration: 0.05, videoWidth: 2, videoHeight: 2,
        addEventListener(type, fn) { if (type === "canplay") fn(); }
      };
      return { getContext() { return {
        canvas: this, drawImage() {}, getImageData: () => ({ data: new Uint8Array(16) })
      }; } };
    } }
  });
  for (const file of ["gifjs/LZWEncoder.js", "gifjs/NeuQuant.js", "gifjs/GIFEncoder.js", "offscreen.js"]) {
    vm.runInContext(source(file), context);
  }
  let saved;
  const send = worker(file => { saved = file; }, {
    getContexts: async () => [{}], getURL: path => path,
    sendMessage: async msg => ({ gifDataUrl: await context.convertToGif(msg.url, 10, 10, 0) })
  });
  assert.ok((await send([{ type: "animated_gif", variants: [variant(100)] }])).ok);
  assert.equal(saved.filename, "twittervideoswoohoo/100.gif");
  const bytes = Buffer.from(saved.url.split(",")[1], "base64");
  assert.equal(bytes.subarray(0, 6).toString(), "GIF89a");
  assert.equal(bytes.at(-1), 0x3b);
});
