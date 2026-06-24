# PGS Agent — Ollama Chat Interface

A single-page chat application that connects to a local [Ollama](https://ollama.ai) instance with web search, file ingestion, and a polished dark/light UI.

## Features

- **Chat with any Ollama model** — Dropdown model selector auto-detects installed models from your local daemon.
- **Web Search** — Toggle on to fetch real-time results from DuckDuckGo and inject them as context into the model's prompt.
- **Image Search** — When web search is active, the app also fetches related images and displays them as a gallery below the assistant's response.
- **File Upload** — Ingest `.pdf`, `.txt`, `.md`, `.json`, `.csv`, `.xml`, `.yaml`, `.yml`, or `.log` files. Content is sent as context to the model.
- **Dark / Light mode** — Toggle via the sidebar button. Preference is saved to `localStorage`. The theme also respects your system `prefers-color-scheme` on first visit.
- **Syntax highlighting** — Code blocks are highlighted with Highlight.js (Tokyo Night Dark in dark mode, GitHub in light mode).
- **LaTeX rendering** — Math expressions rendered via KaTeX.
- **Persian / Arabic support** — Bidirectional text detection with Vazir font.
- **Copy buttons** — Per-message copy and a "Copy All" button for the full conversation history.
- **Streaming responses** — Model output streams in real-time with a typing indicator.

## Prerequisites

- [Ollama](https://ollama.ai) installed and running locally (defaults to `http://localhost:11434`).
- At least one model pulled (e.g. `ollama pull llama3`).

## Setup

No dependencies to install — everything is loaded from CDNs. Clone or download the repository, then start one of the proxy servers:

### Option 1 — Node.js

```bash
node server.js
```

Opens at **http://localhost:3000**

### Option 2 — Python

```bash
python server.py
```

Opens at **http://localhost:8000**

The proxy server serves the frontend and provides three API endpoints:

| Endpoint | Purpose |
|---|---|
| `GET /api/search?q=...` | DuckDuckGo web search |
| `GET /api/images?q=...` | DuckDuckGo image search |
| `/api/ollama/*` | Proxies requests to your local Ollama daemon |

## Usage

1. Open the app in your browser.
2. Select a model from the dropdown in the sidebar.
3. Type a message in the input area and press **Enter** (or click the send button).
4. Optionally toggle **Web Search** (globe icon) before sending to pull in live web results.
5. Optionally upload files via the paperclip button — content is extracted and sent as context.

### Theme Toggle

Click the **sun/moon** button at the bottom of the sidebar to switch between dark and light mode. Your choice persists across sessions.

### Keyboard shortcuts

| Key | Action |
|---|---|
| `Enter` | Send message |
| `Shift` + `Enter` | New line in input |

## Project structure

```
├── index.html    # Complete frontend (HTML + CSS + JavaScript)
├── server.js     # Node.js proxy server (port 3000)
├── server.py     # Python proxy server (port 8000)
└── README.md     # This file
```

All frontend logic, styling, and theming live in a single `index.html` file.

## Notes

- The app communicates directly with the Ollama API (`http://localhost:11434/api/chat`). Make sure the daemon is running before sending messages.
- Web search and image search require the proxy server to be running (Node.js or Python). Without it, the model will still work but web features will be unavailable.


![image 1](Images/1.jpg)
![image 2](Images/2.jpg)
![image 3](Images/3.png)
![image 4](Images/4.png)
![image 5](Images/5.png)
