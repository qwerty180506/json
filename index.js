
const OWNER = "qwerty180506";
const REPO = "json";

const PLAYLISTS = [
  {
    path: "geo.m3u",
    url: " https://premiumplugx.live/jiotv/playlist.php",
  },
  {
    path: "geostb.m3u",
    url: "https://premiumplugx.live/stb/playlist.php",
  },
  {
    path: "geohoster.m3u",
    url: "https://premiumplugx.com/notimp/hot/sutu.php?playlist=1"
  },
];

const USER_AGENT =
  "OTT Navigator/1.7.4.1 (Linux;Android 11; en; 1tas50z)";

async function fetchPlaylist(url) {
  const response = await fetch(url, {
    method: "GET",
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "*/*",
      "Cache-Control": "no-cache",
      Pragma: "no-cache",
    },
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    throw new Error(`Fetch failed: HTTP ${response.status}`);
  }

  const content = await response.text();

  if (!content.trimStart().startsWith("#EXTM3U")) {
    throw new Error("Invalid M3U playlist");
  }

  return content;
}

async function uploadToGithub(path, content) {
  const token = process.env.GITHUB_TOKEN;

  if (!token) {
    throw new Error("Missing GITHUB_TOKEN");
  }

  const api =
    `https://api.github.com/repos/${OWNER}/${REPO}/contents/${path
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "appwrite-m3u-updater",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  let sha = null;
  let existingContent = null;

  // Check whether the file already exists
  const existing = await fetch(api, { headers });

  if (existing.ok) {
    const data = await existing.json();

    sha = data.sha;

    if (data.content && data.encoding === "base64") {
      existingContent = Buffer.from(
        data.content.replace(/\s/g, ""),
        "base64"
      ).toString("utf8");
    }
  } else if (existing.status !== 404) {
    throw new Error(
      `GitHub read error: ${existing.status} ${await existing.text()}`
    );
  }

  // Skip unchanged files
  if (existingContent === content) {
    return {
      path,
      status: "skipped",
    };
  }

  // Encode content as Base64
  const encoded = Buffer.from(content, "utf8").toString("base64");

  // Create or update the file
  const upload = await fetch(api, {
    method: "PUT",
    headers: {
      ...headers,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: `Auto update ${path}`,
      content: encoded,
      ...(sha ? { sha } : {}),
    }),
  });

  const result = await upload.text();

  if (!upload.ok) {
    throw new Error(
      `GitHub upload error: ${upload.status} ${result}`
    );
  }

  return {
    path,
    status: "updated",
  };
}

export default async ({ req, res, log, error }) => {
  const results = [];

  log("Starting M3U playlist updater");

  for (const playlist of PLAYLISTS) {
    try {
      log(`Fetching: ${playlist.url}`);

      const content = await fetchPlaylist(playlist.url);

      log(`Uploading: ${playlist.path}`);

      const result = await uploadToGithub(
        playlist.path,
        content
      );

      results.push(result);

      log(`${playlist.path}: ${result.status}`);
    } catch (err) {
      error(`${playlist.path}: ${err.message}`);

      results.push({
        path: playlist.path,
        status: "error",
        error: err.message,
      });
    }
  }

  const success = results.every(
    (item) => item.status !== "error"
  );

  const response = {
    success,
    total: results.length,
    updated: results.filter(
      (item) => item.status === "updated"
    ).length,
    skipped: results.filter(
      (item) => item.status === "skipped"
    ).length,
    failed: results.filter(
      (item) => item.status === "error"
    ).length,
    results,
  };

  log(`Finished. ${response.updated} updated, ${response.skipped} skipped, ${response.failed} failed.`);

  return res.json(response, success ? 200 : 207);
};
