import http.server
import urllib.request
import urllib.parse
import json
import re
import os
import sys

PORT = int(os.environ.get("PORT", 8000))
OLLAMA_HOST = os.environ.get("OLLAMA_HOST", "http://localhost:11434")

HTML_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Content-Type": "application/x-www-form-urlencoded",
}


def search_duckduckgo(query):
    data = urllib.parse.urlencode({"q": query}).encode()
    req = urllib.request.Request(
        "https://html.duckduckgo.com/html/",
        data=data,
        headers=HTML_HEADERS,
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        html = resp.read().decode("utf-8", errors="replace")

    results = []
    pattern = re.compile(
        r'class="result__a"[^>]*href="(.*?)"[^>]*>(.*?)</a>.*?'
        r'class="result__snippet"[^>]*>(.*?)</a>',
        re.DOTALL,
    )
    for match in pattern.finditer(html):
        url = match.group(1)
        if url.startswith("//"):
            url = "https:" + url
        if "/l/?uddg=" in url:
            try:
                from urllib.parse import unquote, urlparse, parse_qs
                parsed = urlparse(url)
                qs = parse_qs(parsed.query)
                url = unquote(qs.get("uddg", [url])[0])
            except Exception:
                pass
        title = re.sub(r"<[^>]+>", "", match.group(2)).strip()
        snippet = re.sub(r"<[^>]+>", "", match.group(3)).strip()
        if title and snippet:
            results.append({"title": title, "url": url, "snippet": snippet})

    return results


def search_duckduckgo_images(query):
    try:
        ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

        # Step 1: Get VQD token
        vqd_req = urllib.request.Request(
            f"https://duckduckgo.com/?q={urllib.parse.quote(query)}&t=h_&iax=images&ia=images",
            headers={"User-Agent": ua},
        )
        with urllib.request.urlopen(vqd_req, timeout=10) as resp:
            vqd_html = resp.read().decode("utf-8", errors="replace")

        vqd_match = re.search(r"""["']?vqd["']?\s*[=:]\s*["']([\d-]+)["']""", vqd_html)
        if not vqd_match:
            return []
        vqd = vqd_match.group(1)

        # Step 2: Fetch images
        img_req = urllib.request.Request(
            f"https://duckduckgo.com/i.js?q={urllib.parse.quote(query)}&vqd={vqd}&o=json&p=1&f=,,,",
            headers={
                "User-Agent": ua,
                "Accept": "application/json",
                "Referer": f"https://duckduckgo.com/?q={urllib.parse.quote(query)}&t=h_&iax=images&ia=images",
            },
        )
        with urllib.request.urlopen(img_req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))

        return data.get("results", [])
    except Exception:
        return []


def proxy_ollama(path, method, body=None):
    target = f"{OLLAMA_HOST}{path}"
    headers = {"Content-Type": "application/json"}
    data = body.encode() if body else None
    req = urllib.request.Request(target, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode()


class ProxyHandler(http.server.SimpleHTTPRequestHandler):
    def do_OPTIONS(self):
        self.send_cors()
        self.end_headers()

    def send_cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_GET(self):
        parsed_path = urllib.parse.urlparse(self.path).path
        if parsed_path == "/api/search":
            self.handle_search()
            return
        if parsed_path == "/api/images":
            self.handle_images()
            return
        if parsed_path.startswith("/api/ollama/"):
            self.handle_ollama()
            return
        super().do_GET()

    def do_POST(self):
        parsed_path = urllib.parse.urlparse(self.path).path
        if parsed_path.startswith("/api/ollama/"):
            self.handle_ollama()
            return
        self.send_error(404)

    def handle_search(self):
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        query = qs.get("q", [None])[0]
        if not query:
            self.send_json(400, {"error": "Missing query parameter 'q'"})
            return
        try:
            results = search_duckduckgo(query)
            self.send_json(200, {"results": results})
        except Exception as e:
            self.send_json(502, {"error": "Search upstream failed", "detail": str(e)})

    def handle_images(self):
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        query = qs.get("q", [None])[0]
        if not query:
            self.send_json(400, {"error": "Missing query parameter 'q'"})
            return
        try:
            results = search_duckduckgo_images(query)
            images = [
                {
                    "title": r.get("title", ""),
                    "image": r.get("image", ""),
                    "thumbnail": r.get("thumbnail", ""),
                    "url": r.get("url", ""),
                }
                for r in results
            ]
            self.send_json(200, {"images": images})
        except Exception as e:
            self.send_json(200, {"images": []})

    def handle_ollama(self):
        path = urllib.parse.urlparse(self.path).path.replace("/api/ollama", "")
        if urllib.parse.urlparse(self.path).query:
            path += "?" + urllib.parse.urlparse(self.path).query
        try:
            body = None
            if self.command == "POST":
                length = int(self.headers.get("Content-Length", 0))
                body = self.rfile.read(length).decode() if length else None
            result = proxy_ollama(path, self.command, body)
            self.send_json(200, result, raw=True)
        except urllib.error.HTTPError as e:
            self.send_json(e.code, {"error": e.reason})
        except Exception as e:
            self.send_json(502, {"error": "Ollama upstream failed", "detail": str(e)})

    def send_json(self, status, data, raw=False):
        self.send_response(status)
        self.send_cors()
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        payload = data if raw else json.dumps(data, ensure_ascii=False)
        self.wfile.write(payload.encode())


if __name__ == "__main__":
    server = http.server.HTTPServer(("0.0.0.0", PORT), ProxyHandler)
    print(f"\n  Server running at http://localhost:{PORT}")
    print(f"  Open http://localhost:{PORT} in your browser\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
