// X keeps the original MP4 variants in React props even when <video> uses a blob URL.
// Read only the clicked article, in the page's JavaScript world.
(() => {
  function attachments(post) {
    const data = post?.legacy ?? post;
    return data?.extended_entities?.media ?? data?.extendedEntities?.media ??
      data?.entities?.media ?? data?.mediaDetails ?? data?.media;
  }

  function readMedia(article) {
    let quoted = [];
    const individual = new Map();
    for (const node of [article, ...article.querySelectorAll('[data-testid="tweetPhoto"], video, img[src*="pbs.twimg.com/media/"]')]) {
      const key = Object.keys(node).find(k => k.startsWith("__reactFiber$"));
      for (let fiber = node[key]; fiber; fiber = fiber.return) {
        const props = fiber.memoizedProps;
        const post = props?.tweet ?? props?.content?.tweet ?? props?.item?.tweet;
        const direct = props?.media;
        if (Array.isArray(direct) && direct.length && direct.every(item => item?.type)) return direct;
        if (direct?.video_info || direct?.videoInfo || direct?.type === "photo") {
          const id = direct.media_key ?? direct.id_str ?? direct.media_url_https ?? direct;
          individual.set(id, direct);
        }
        const media = attachments(post);
        if (Array.isArray(media) && media.length) return media;
        const quote = attachments(post?.quoted_status ?? post?.quotedStatus ??
          post?.quoted_tweet_results?.result);
        if (Array.isArray(quote) && quote.length) quoted = quote;
        if (fiber.stateNode === article && node !== article) break;
      }
      if (quoted.length) return quoted;
    }
    if (individual.size) return [...individual.values()];
    return [...article.querySelectorAll('img[src*="pbs.twimg.com/media/"]')]
      .map(img => ({ type: "photo", url: img.src }));
  }

  document.addEventListener("homer:read", event => {
    const article = event.target;
    if (!article.matches("article")) return;
    const media = readMedia(article).slice(0, 4).map(item => ({
      type: item.type,
      url: item.media_url_https ?? item.mediaUrlHttps ?? item.url,
      variants: (item.video_info ?? item.videoInfo)?.variants
    }));
    article.setAttribute("data-homer-media", JSON.stringify(media));
  }, true);
})();
