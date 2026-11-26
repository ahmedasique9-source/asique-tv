const PLAYLIST_URL = "https://iptv-org.github.io/iptv/index.m3u";
const HLS_LIBRARY_URL = "https://cdn.jsdelivr.net/npm/hls.js@latest";
const AUTHORISED_TEST_HLS_URL =
  "https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8";
const PAGE_SIZE = 60;

const state = {
  channels: [],
  filteredChannels: [],
  currentPage: 1,
  hlsInstance: null,
  hlsLoadPromise: null,
  selectedChannel: null
};

const dom = {
  searchInput: null,
  categorySelect: null,
  countrySelect: null,
  channelsGrid: null,
  paginationContainer: null,
  playerSection: null,
  nowPlayingTitle: null,
  nowPlayingMeta: null,
  streamUrlInput: null,
  playButton: null,
  stopButton: null,
  testHlsButton: null,
  statusBox: null,
  videoElement: null
};

function injectDirectoryLinks() {
  if (document.getElementById("agz-directory-links")) {
    return;
  }

  const bar = document.createElement("div");
  bar.id = "agz-directory-links";
  bar.style.display = "flex";
  bar.style.flexWrap = "wrap";
  bar.style.justifyContent = "flex-end";
  bar.style.alignItems = "center";
  bar.style.gap = "8px";
  bar.style.padding = "10px 16px";

  const makeLink = (href, label, primary = false) => {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = label;
    a.style.textDecoration = "none";
    a.style.padding = "8px 14px";
    a.style.borderRadius = "6px";
    a.style.fontWeight = "700";
    a.style.fontSize = "0.9rem";
    if (primary) {
      a.style.background = "#14b8a6";
      a.style.color = "#042f2e";
    } else {
      a.style.background = "#1e293b";
      a.style.color = "#5eead4";
      a.style.border = "1px solid #14b8a6";
    }
    return a;
  };

  bar.appendChild(makeLink("espn.html", "ESPN Page", false));
  bar.appendChild(makeLink("beinsports.html", "beIN Sports Page", false));
  bar.appendChild(makeLink("tnt.html", "TNT Page", false));
  bar.appendChild(makeLink("canalplus.html", "Canal+ Sport Page", false));
  bar.appendChild(makeLink("dazn.html", "DAZN Page", false));
  bar.appendChild(makeLink("eurosport.html", "Eurosport Page", false));
  bar.appendChild(makeLink("fifa.html", "FIFA+ Page", true));

  const header = document.querySelector("header, nav");
  if (header) {
    header.style.display = "flex";
    header.style.flexWrap = "wrap";
    header.style.justifyContent = "space-between";
    header.style.alignItems = "center";
    header.appendChild(bar);
  } else {
    document.body.insertBefore(bar, document.body.firstChild);
  }
}

function findExtinfComma(line) {
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      return i;
    }
  }
  return line.lastIndexOf(",");
}

function getAttribute(extinfLine, attrName) {
  const regex = new RegExp(`${attrName}\\s*=\\s*"([^"]*)"`, "i");
  const match = extinfLine.match(regex);
  return match ? match[1].trim() : "";
}

function parsePlaylist(m3uText) {
  const lines = m3uText.split(/\r?\n/);
  const parsed = [];
  let pendingExtinf = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) {
      continue;
    }

    if (line.startsWith("#EXTINF")) {
      pendingExtinf = line;
      continue;
    }

    if (line.startsWith("#")) {
      continue;
    }

    const isHttpUrl = /^https?:\/\/\S+/i.test(line);
    if (pendingExtinf && isHttpUrl) {
      const commaIndex = findExtinfComma(pendingExtinf);
      const rawName =
        commaIndex >= 0
          ? pendingExtinf.slice(commaIndex + 1).trim()
          : "Unnamed Channel";
      const name = rawName || "Unnamed Channel";
      const logo = getAttribute(pendingExtinf, "tvg-logo");
      const category = getAttribute(pendingExtinf, "group-title") || "General";
      const country = getAttribute(pendingExtinf, "tvg-country") || "Unknown";

      parsed.push({
        id: `${parsed.length + 1}`,
        name,
        logo,
        category,
        country,
        url: line
      });

      pendingExtinf = null;
    }
  }

  return parsed;
}

function setPlayerStatus(message, type = "info") {
  if (!dom.statusBox) {
    return;
  }
  dom.statusBox.textContent = message;
  dom.statusBox.dataset.statusType = type;
}

function createPlayer() {
  const anchor = dom.channelsGrid || document.body;
  const existing = document.getElementById("asique-player-section");
  if (existing) {
    existing.remove();
  }

  const section = document.createElement("section");
  section.id = "asique-player-section";
  section.className = "player-section";
  section.style.margin = "20px 0";
  section.style.padding = "16px";
  section.style.borderRadius = "10px";
  section.style.background = "#111827";
  section.style.color = "#f9fafb";
  section.style.border = "1px solid #1f2937";

  section.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;">
      <div>
        <h2 id="player-channel-title" style="margin:0 0 4px 0;font-size:1.25rem;">Select a channel to watch</h2>
        <div id="player-channel-meta" style="font-size:0.9rem;color:#9ca3af;">No channel selected</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button id="player-play-btn" type="button" style="padding:8px 14px;border:none;border-radius:6px;background:#14b8a6;color:#042f2e;font-weight:700;cursor:pointer;">Play</button>
        <button id="player-stop-btn" type="button" style="padding:8px 14px;border:none;border-radius:6px;background:#374151;color:#f9fafb;font-weight:600;cursor:pointer;">Stop</button>
        <button id="player-test-hls-btn" type="button" style="padding:8px 14px;border:1px solid #14b8a6;border-radius:6px;background:transparent;color:#5eead4;font-weight:600;cursor:pointer;">Test Sample HLS Stream</button>
      </div>
    </div>

    <div style="margin-bottom:12px;">
      <label for="player-stream-url" style="display:block;font-size:0.85rem;color:#cbd5e1;margin-bottom:4px;">Stream URL</label>
      <input id="player-stream-url" type="text" placeholder="Stream URL will appear here when you select a channel" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:6px;border:1px solid #374151;background:#0b1120;color:#e5e7eb;" />
    </div>

    <video id="asique-video-player" controls playsinline style="width:100%;max-height:480px;background:#000000;border-radius:8px;display:block;"></video>

    <div id="player-status-box" role="status" aria-live="polite" style="margin-top:10px;padding:10px 12px;border-radius:6px;background:#1f2937;color:#e5e7eb;font-size:0.9rem;">
      Ready. Pick a channel below or click "Test Sample HLS Stream".
    </div>
  `;

  if (anchor.parentNode) {
    anchor.parentNode.insertBefore(section, anchor);
  } else {
    document.body.appendChild(section);
  }

  dom.playerSection = section;
  dom.nowPlayingTitle = document.getElementById("player-channel-title");
  dom.nowPlayingMeta = document.getElementById("player-channel-meta");
  dom.streamUrlInput = document.getElementById("player-stream-url");
  dom.playButton = document.getElementById("player-play-btn");
  dom.stopButton = document.getElementById("player-stop-btn");
  dom.testHlsButton = document.getElementById("player-test-hls-btn");
  dom.statusBox = document.getElementById("player-status-box");
  dom.videoElement = document.getElementById("asique-video-player");

  dom.playButton.addEventListener("click", () => {
    const url = dom.streamUrlInput.value.trim();
    playStream(url, state.selectedChannel);
  });

  dom.stopButton.addEventListener("click", () => {
    stopStream("Playback stopped.");
  });

  dom.testHlsButton.addEventListener("click", () => {
    const sampleChannel = {
      name: "Sample HLS Test Stream (Apple BipBop)",
      category: "Test Stream",
      country: "Demo",
      url: AUTHORISED_TEST_HLS_URL
    };
    state.selectedChannel = sampleChannel;
    dom.nowPlayingTitle.textContent = sampleChannel.name;
    dom.nowPlayingMeta.textContent = "Category: Test Stream | Country: Demo";
    dom.streamUrlInput.value = AUTHORISED_TEST_HLS_URL;
    playStream(AUTHORISED_TEST_HLS_URL, sampleChannel);
  });

  dom.videoElement.addEventListener("error", () => {
    const mediaError = dom.videoElement && dom.videoElement.error;
    if (!mediaError) {
      return;
    }
    let detail = "Unknown media error.";
    if (mediaError.code === MediaError.MEDIA_ERR_ABORTED) {
      detail = "Playback was aborted.";
    } else if (mediaError.code === MediaError.MEDIA_ERR_NETWORK) {
      detail =
        "A network error stopped the stream (server unreachable, timed out, or blocked by browser/CORS rules).";
    } else if (mediaError.code === MediaError.MEDIA_ERR_DECODE) {
      detail =
        "The browser could not decode the video or audio stream (unsupported codec or corrupted stream).";
    } else if (mediaError.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
      detail =
        "The browser does not support this stream format or the URL did not return a playable media stream.";
    }
    console.error("Video element error:", mediaError.code, detail);
    setPlayerStatus(`Playback error: ${detail}`, "error");
  });
}

function loadHlsLibrary() {
  if (window.Hls) {
    return Promise.resolve(window.Hls);
  }
  if (state.hlsLoadPromise) {
    return state.hlsLoadPromise;
  }

  state.hlsLoadPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector(
      `script[src="${HLS_LIBRARY_URL}"]`
    );
    if (existingScript) {
      existingScript.addEventListener("load", () => {
        if (window.Hls) {
          resolve(window.Hls);
        } else {
          reject(new Error("HLS.js script loaded, but window.Hls is unavailable."));
        }
      });
      existingScript.addEventListener("error", () => {
        reject(new Error("Failed to load HLS.js library from CDN."));
      });
      return;
    }

    const script = document.createElement("script");
    script.src = HLS_LIBRARY_URL;
    script.async = true;
    script.onload = () => {
      if (window.Hls) {
        resolve(window.Hls);
      } else {
        reject(new Error("HLS.js script loaded, but window.Hls is unavailable."));
      }
    };
    script.onerror = () => {
      reject(new Error("Failed to load HLS.js library from CDN."));
    };
    document.head.appendChild(script);
  });

  return state.hlsLoadPromise;
}

function destroyHlsInstance() {
  if (state.hlsInstance) {
    try {
      state.hlsInstance.destroy();
    } catch (err) {
      console.warn("Error while destroying HLS instance:", err);
    }
    state.hlsInstance = null;
  }
}

function stopStream(message = "Stopped.") {
  destroyHlsInstance();
  if (dom.videoElement) {
    dom.videoElement.pause();
    dom.videoElement.removeAttribute("src");
    dom.videoElement.load();
  }
  setPlayerStatus(message, "info");
}

function looksLikeMp4(url) {
  return /\.mp4(\?|#|$)/i.test(url);
}

function looksLikeHls(url) {
  return /\.m3u8(\?|#|$)/i.test(url);
}

async function startPlaybackElement() {
  try {
    await dom.videoElement.play();
    setPlayerStatus("Playing stream.", "playing");
  } catch (playErr) {
    console.warn("Video play() promise rejected:", playErr);
    setPlayerStatus(
      `Playback could not start automatically or was rejected by the browser (${playErr.message || playErr.name || "check stream access and format"}).`,
      "error"
    );
  }
}

async function playDirectVideo(url) {
  destroyHlsInstance();
  dom.videoElement.src = url;
  dom.videoElement.load();
  setPlayerStatus("Loading direct video stream...", "loading");
  await startPlaybackElement();
}

async function playHlsStream(url) {
  destroyHlsInstance();
  setPlayerStatus("Loading HLS support and manifest...", "loading");

  let Hls;
  try {
    Hls = await loadHlsLibrary();
  } catch (err) {
    console.error("HLS library load error:", err);
    setPlayerStatus(
      `Could not load HLS player library: ${err.message}`,
      "error"
    );
    return;
  }

  if (Hls.isSupported()) {
    const hls = new Hls({
      enableWorker: true
    });
    state.hlsInstance = hls;

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      setPlayerStatus("HLS manifest loaded. Starting playback...", "loading");
      startPlaybackElement();
    });

    hls.on(Hls.Events.ERROR, (_event, data) => {
      console.error("HLS.js event error:", {
        type: data.type,
        details: data.details,
        fatal: data.fatal,
        response: data.response
      });

      if (!data.fatal) {
        return;
      }

      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
        setPlayerStatus(
          `HLS network error (${data.details}): Stream could not be reached or was blocked by the server/CORS/access rules.`,
          "error"
        );
        destroyHlsInstance();
      } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
        setPlayerStatus(
          `HLS media error (${data.details}): Trying recovery...`,
          "error"
        );
        try {
          hls.recoverMediaError();
        } catch (recoverErr) {
          console.error("HLS media recovery failed:", recoverErr);
          setPlayerStatus(
            `HLS media error (${data.details}): Browser could not decode this stream.`,
            "error"
          );
          destroyHlsInstance();
        }
      } else {
        setPlayerStatus(
          `HLS playback error (${data.details}): Stream is not playable in this browser.`,
          "error"
        );
        destroyHlsInstance();
      }
    });

    hls.loadSource(url);
    hls.attachMedia(dom.videoElement);
    return;
  }

  if (dom.videoElement.canPlayType("application/vnd.apple.mpegurl")) {
    dom.videoElement.src = url;
    dom.videoElement.load();
    setPlayerStatus("Loading native HLS stream...", "loading");
    await startPlaybackElement();
    return;
  }

  setPlayerStatus(
    "HLS playback is not supported in this browser.",
    "error"
  );
}

async function playStream(url, channel = null) {
  if (!url || !/^https?:\/\//i.test(url)) {
    setPlayerStatus(
      "Please enter or select a valid HTTP or HTTPS stream URL.",
      "error"
    );
    return;
  }

  if (channel) {
    state.selectedChannel = channel;
  }

  if (looksLikeMp4(url)) {
    await playDirectVideo(url);
    return;
  }

  await playHlsStream(url);
  if (!state.hlsInstance && !looksLikeHls(url) && dom.videoElement && !dom.videoElement.src) {
    console.info("Trying direct video playback fallback for non-.m3u8 URL:", url);
    await playDirectVideo(url);
  }
}

function makeLogoFallback(channelName) {
  const safeName = (channelName || "TV").slice(0, 2).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80" rx="10" fill="#1e293b"/><text x="40" y="47" font-family="Arial,sans-serif" font-size="24" font-weight="bold" fill="#5eead4" text-anchor="middle">${safeName}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function selectChannel(channel) {
  state.selectedChannel = channel;
  if (dom.nowPlayingTitle) {
    dom.nowPlayingTitle.textContent = channel.name;
  }
  if (dom.nowPlayingMeta) {
    dom.nowPlayingMeta.textContent = `Category: ${channel.category || "General"} | Country: ${channel.country || "Unknown"}`;
  }
  if (dom.streamUrlInput) {
    dom.streamUrlInput.value = channel.url || "";
  }
  if (dom.playerSection) {
    dom.playerSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  playStream(channel.url, channel);
}

function renderChannels() {
  if (!dom.channelsGrid) {
    return;
  }

  const start = (state.currentPage - 1) * PAGE_SIZE;
  const pageItems = state.filteredChannels.slice(start, start + PAGE_SIZE);

  dom.channelsGrid.innerHTML = "";

  if (pageItems.length === 0) {
    dom.channelsGrid.innerHTML =
      "<p>No channels match your current search or filter.</p>";
    return;
  }

  const fragment = document.createDocumentFragment();

  pageItems.forEach((channel) => {
    const card = document.createElement("div");
    card.className = "channel-card";
    card.style.cursor = "pointer";

    const img = document.createElement("img");
    img.className = "channel-logo";
    img.alt = `${channel.name} logo`;
    img.loading = "lazy";
    const fallbackSrc = makeLogoFallback(channel.name);
    img.src = channel.logo || fallbackSrc;
    img.addEventListener(
      "error",
      () => {
        if (img.src !== fallbackSrc) {
          img.src = fallbackSrc;
        }
      },
      { once: true }
    );

    const title = document.createElement("h3");
    title.className = "channel-name";
    title.textContent = channel.name;

    const meta = document.createElement("p");
    meta.className = "channel-meta";
    meta.textContent = `${channel.category} • ${channel.country}`;

    const watchBtn = document.createElement("button");
    watchBtn.type = "button";
    watchBtn.className = "watch-btn";
    watchBtn.textContent = "Watch";
    watchBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      selectChannel(channel);
    });

    card.addEventListener("click", () => selectChannel(channel));

    card.appendChild(img);
    card.appendChild(title);
    card.appendChild(meta);
    card.appendChild(watchBtn);
    fragment.appendChild(card);
  });

  dom.channelsGrid.appendChild(fragment);
}

function renderPagination() {
  if (!dom.paginationContainer) {
    return;
  }

  const totalPages = Math.max(
    1,
    Math.ceil(state.filteredChannels.length / PAGE_SIZE)
  );
  if (state.currentPage > totalPages) {
    state.currentPage = totalPages;
  }

  dom.paginationContainer.innerHTML = "";

  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.textContent = "Previous";
  prevBtn.disabled = state.currentPage <= 1;
  prevBtn.addEventListener("click", () => {
    if (state.currentPage > 1) {
      state.currentPage -= 1;
      renderChannels();
      renderPagination();
    }
  });

  const info = document.createElement("span");
  info.style.margin = "0 10px";
  info.textContent = `Page ${state.currentPage} of ${totalPages} (${state.filteredChannels.length} channels)`;

  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.textContent = "Next";
  nextBtn.disabled = state.currentPage >= totalPages;
  nextBtn.addEventListener("click", () => {
    if (state.currentPage < totalPages) {
      state.currentPage += 1;
      renderChannels();
      renderPagination();
    }
  });

  dom.paginationContainer.appendChild(prevBtn);
  dom.paginationContainer.appendChild(info);
  dom.paginationContainer.appendChild(nextBtn);
}

function applyFilters() {
  const query = dom.searchInput
    ? dom.searchInput.value.trim().toLowerCase()
    : "";
  const selectedCategory = dom.categorySelect ? dom.categorySelect.value : "ALL";
  const selectedCountry = dom.countrySelect ? dom.countrySelect.value : "ALL";

  state.filteredChannels = state.channels.filter((ch) => {
    const matchesCategory =
      selectedCategory === "ALL" || ch.category === selectedCategory;
    const matchesCountry =
      selectedCountry === "ALL" || ch.country === selectedCountry;
    const matchesQuery =
      !query ||
      ch.name.toLowerCase().includes(query) ||
      ch.category.toLowerCase().includes(query) ||
      ch.country.toLowerCase().includes(query);

    return matchesCategory && matchesCountry && matchesQuery;
  });

  state.currentPage = 1;
  renderChannels();
  renderPagination();
}

function populateFilters(channels) {
  if (dom.categorySelect) {
    const categories = Array.from(
      new Set(channels.map((c) => c.category).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    dom.categorySelect.innerHTML = `<option value="ALL">All Categories</option>`;
    categories.forEach((cat) => {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      dom.categorySelect.appendChild(opt);
    });
  }

  if (dom.countrySelect) {
    const countries = Array.from(
      new Set(channels.map((c) => c.country).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    dom.countrySelect.innerHTML = `<option value="ALL">All Countries</option>`;
    countries.forEach((country) => {
      const opt = document.createElement("option");
      opt.value = country;
      opt.textContent = country;
      dom.countrySelect.appendChild(opt);
    });
  }
}

async function loadPlaylist() {
  if (dom.channelsGrid) {
    dom.channelsGrid.innerHTML = "<p>Loading channels...</p>";
  }

  try {
    const response = await fetch(PLAYLIST_URL);
    if (!response.ok) {
      throw new Error(`Playlist request failed with status ${response.status}`);
    }
    const text = await response.text();
    const channels = parsePlaylist(text);

    state.channels = channels;
    state.filteredChannels = channels;

    const logoCount = channels.filter((c) => Boolean(c.logo)).length;
    const urlCount = channels.filter((c) => Boolean(c.url)).length;
    console.log(`Playlist loaded: ${channels.length} channels`);
    console.log(`Channels with logos: ${logoCount}`);
    console.log(`Channels with stream URLs: ${urlCount}`);

    populateFilters(channels);
    applyFilters();
  } catch (err) {
    console.error("Failed to load playlist:", err);
    if (dom.channelsGrid) {
      dom.channelsGrid.innerHTML = `<p>Could not load playlist: ${err.message}</p>`;
    }
  }
}

function bindEvents() {
  if (dom.searchInput) {
    dom.searchInput.addEventListener("input", applyFilters);
  }
  if (dom.categorySelect) {
    dom.categorySelect.addEventListener("change", applyFilters);
  }
  if (dom.countrySelect) {
    dom.countrySelect.addEventListener("change", applyFilters);
  }
}

function initApp() {
  dom.searchInput = document.getElementById("search");
  dom.categorySelect = document.getElementById("category-filter");
  dom.countrySelect = document.getElementById("country-filter");
  dom.channelsGrid = document.getElementById("channels");
  dom.paginationContainer = document.getElementById("pagination");

  injectDirectoryLinks();
  createPlayer();
  bindEvents();
  loadPlaylist();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}