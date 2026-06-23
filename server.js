const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const PORT = 3000;
const OLLAMA_HOST = "http://localhost:11434";
const DDG_URL = "https://html.duckduckgo.com";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};

function fetchUrl(targetUrl, method, headers, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const lib = parsed.protocol === "https:" ? https : http;
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === "https:" ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method,
      headers: { ...headers, host: parsed.hostname },
      timeout: 10000,
    };
    delete options.headers["content-length"];
    const req = lib.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, data }));
    });
    req.on("error", (e) => reject(e));
    req.on("timeout", () => { req.destroy(); reject(new Error("Timeout")); });
    if (body) req.write(body);
    req.end();
  });
}

function parseDdgResults(html) {
  const results = [];
  const resultRegex = /<h2[^>]*>.*?<a[^>]*class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = resultRegex.exec(html)) !== null) {
    let url = match[1].replace(/\/\/duckduckgo\.com\/l\/\?uddg=/, "");
    try { url = decodeURIComponent(url); } catch (e) {}
    const title = match[2].replace(/<[^>]*>/g, "").trim();
    const snippet = match[3].replace(/<[^>]*>/g, "").trim();
    if (title && snippet) {
      results.push({ title, url, snippet });
    }
  }
  if (results.length === 0) {
    const altRegex = /class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
    while ((match = altRegex.exec(html)) !== null) {
      let url = match[1];
      if (url.startsWith("//")) url = "https:" + url;
      const title = match[2].replace(/<[^>]*>/g, "").trim();
      const snippet = match[3].replace(/<[^>]*>/g, "").trim();
      if (title && snippet) {
        results.push({ title, url, snippet });
      }
    }
  }
  return results;
}

function searchDdgImages(query) {
  return new Promise(async (resolve, reject) => {
    try {
      const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

      const vqdRes = await fetchUrl(
        `https://duckduckgo.com/?q=${encodeURIComponent(query)}&t=h_&iax=images&ia=images`,
        "GET",
        { "User-Agent": ua },
      );

      if (vqdRes.status !== 200) { resolve([]); return; }

      const vqdMatch = vqdRes.data.match(/["']?vqd["']?\s*[=:]\s*["']([\d-]+)["']/);
      const vqd = vqdMatch ? vqdMatch[1] : null;
      if (!vqd) { resolve([]); return; }

      const imgRes = await fetchUrl(
        `https://duckduckgo.com/i.js?q=${encodeURIComponent(query)}&vqd=${vqd}&o=json&p=1&f=,,,`,
        "GET",
        {
          "User-Agent": ua,
          Accept: "application/json",
          Referer: `https://duckduckgo.com/?q=${encodeURIComponent(query)}&t=h_&iax=images&ia=images`,
        },
      );

      if (imgRes.status !== 200) { resolve([]); return; }

      const data = JSON.parse(imgRes.data);
      resolve(data.results || []);
    } catch (e) {
      resolve([]);
    }
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;

  // Search via DuckDuckGo
  if (pathname === "/api/search") {
    const query = url.searchParams.get("q");
    if (!query) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Missing query parameter 'q'" }));
      return;
    }

    try {
      const body = new URLSearchParams({ q: query }).toString();
      const result = await fetchUrl(
        `${DDG_URL}/html/`,
        "POST",
        {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "text/html",
        },
        body,
      );

      if (result.status !== 200) {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Search upstream failed", status: result.status }));
        return;
      }

      const html = result.data;
      const results = parseDdgResults(html);

      if (html.includes("There are no results")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ results: [] }));
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ results }));
    } catch (e) {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Search upstream failed", detail: e.message }));
    }
    return;
  }

  // Image search via DuckDuckGo
  if (pathname === "/api/images") {
    const query = url.searchParams.get("q");
    if (!query) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Missing query parameter 'q'" }));
      return;
    }

    try {
      const results = await searchDdgImages(query);
      const images = results.map((r) => ({
        title: r.title || "",
        image: r.image || "",
        thumbnail: r.thumbnail || "",
        url: r.url || "",
      }));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ images }));
    } catch (e) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ images: [] }));
    }
    return;
  }

  // Proxy Ollama API requests
  if (pathname.startsWith("/api/ollama/")) {
    const ollamaPath = pathname.replace("/api/ollama", "");
    const targetUrl = `${OLLAMA_HOST}${ollamaPath}${url.search}`;
    let reqBody = null;
    if (req.method === "POST") {
      reqBody = await new Promise((resolve) => {
        let d = "";
        req.on("data", (c) => (d += c));
        req.on("end", () => resolve(d));
      });
    }
    try {
      const result = await fetchUrl(targetUrl, req.method, {
        "Content-Type": "application/json",
      }, reqBody);
      res.writeHead(result.status, { "Content-Type": "application/json" });
      res.end(result.data);
    } catch (e) {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Ollama upstream failed", detail: e.message }));
    }
    return;
  }

  // Serve static files
  let filePath = path.join(__dirname, pathname === "/" ? "index.html" : pathname);
  const ext = path.extname(filePath);
  try {
    const content = fs.readFileSync(filePath);
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(content);
  } catch {
    res.writeHead(404, { "Content-Type": "text/html" });
    res.end("<h1>404 Not Found</h1>");
  }
});

server.listen(PORT, () => {
  console.log(`\n  Server running at http://localhost:${PORT}`);
  console.log(`  Open http://localhost:${PORT} in your browser\n`);
});
