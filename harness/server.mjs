#!/usr/bin/env node
// ============================================================================
// LocalForm AI — Web-First Sidepanel Harness HTTP Server (zero dependencies)
// Serves extension/sidepanel.html next to tests/fixtures/greenhouse-form.html
// with the harness-only chrome.* shim injected at serve time.
// ============================================================================

import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const EXT_DIR = path.join(ROOT_DIR, "extension");
const HARNESS_DIR = path.join(ROOT_DIR, "harness");
const FIXTURES_DIR = path.join(ROOT_DIR, "tests", "fixtures");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};

const FIXTURE_FOOTER_SCRIPT = `
<script>
(() => {
  const form = document.querySelector("form");
  if (!form) return;
  if (!form.querySelector('button[type="submit"], input[type="submit"]')) {
    const row = document.createElement("div");
    row.style.marginTop = "16px";
    const btn = document.createElement("button");
    btn.type = "submit";
    btn.id = "harness-submit-btn";
    btn.textContent = "Submit Application";
    const status = document.createElement("span");
    status.id = "harness-submit-status";
    status.setAttribute("role", "status");
    status.style.marginLeft = "12px";
    row.append(btn, status);
    form.appendChild(row);
  }
  // Bubble-phase listener runs after content-script.js capture-phase submit observer.
  document.addEventListener("submit", (event) => {
    event.preventDefault();
    const status = document.getElementById("harness-submit-status");
    if (status) status.textContent = "Submitted";
  }, false);
})();
</script>
`;

function injectAfterHead(html, snippet) {
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (m) => `${m}\n${snippet}`);
  }
  return `${snippet}\n${html}`;
}

function injectBeforeBodyClose(html, snippet) {
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${snippet}\n</body>`);
  }
  return `${html}\n${snippet}`;
}

function safeResolve(baseDir, relPath) {
  const cleaned = decodeURIComponent(relPath).replace(/^\/+/, "");
  const resolved = path.resolve(baseDir, cleaned);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function sendFile(res, filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "content-type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
}

export function createHarnessServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = url.pathname;

    if (pathname === "/" || pathname === "/harness" || pathname === "/harness/") {
      sendFile(res, path.join(HARNESS_DIR, "index.html"));
      return;
    }

    if (pathname === "/favicon.ico") {
      sendFile(res, path.join(EXT_DIR, "icons", "icon16.png"));
      return;
    }

    if (pathname === "/harness/chrome-shim.js") {
      sendFile(res, path.join(HARNESS_DIR, "chrome-shim.js"));
      return;
    }

    if (pathname === "/harness/sidepanel") {
      const raw = fs.readFileSync(path.join(EXT_DIR, "sidepanel.html"), "utf8");
      const injected = injectAfterHead(
        raw,
        `  <base href="/extension/" />\n  <script src="/harness/chrome-shim.js" data-role="sidepanel"></script>`
      );
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(injected);
      return;
    }

    if (pathname === "/harness/fixture") {
      const raw = fs.readFileSync(path.join(FIXTURES_DIR, "greenhouse-form.html"), "utf8");
      const withShim = injectAfterHead(
        raw,
        `  <script src="/harness/chrome-shim.js" data-role="content"></script>\n  <script src="/extension/lib/matcher.legacy.js"></script>`
      );
      const withContent = injectBeforeBodyClose(
        withShim,
        `<script src="/extension/content-script.js"></script>${FIXTURE_FOOTER_SCRIPT}`
      );
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(withContent);
      return;
    }

    if (pathname.startsWith("/extension/")) {
      const rel = pathname.slice("/extension/".length);
      let filePath = safeResolve(EXT_DIR, rel);
      if (!filePath) {
        res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
        res.end("Forbidden");
        return;
      }
      // Match scripts/build.mjs fallback so optional local firebase-config.js does not 404.
      if (rel === "lib/firebase-config.js" && !fs.existsSync(filePath)) {
        filePath = path.join(EXT_DIR, "lib", "firebase-config.example.js");
      }
      sendFile(res, filePath);
      return;
    }

    if (pathname.startsWith("/tests/fixtures/")) {
      const rel = pathname.slice("/tests/fixtures/".length);
      const filePath = safeResolve(FIXTURES_DIR, rel);
      if (!filePath) {
        res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
        res.end("Forbidden");
        return;
      }
      sendFile(res, filePath);
      return;
    }

    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const portFlagIndex = process.argv.indexOf("--port");
  const rawPort = portFlagIndex >= 0 ? process.argv[portFlagIndex + 1] : process.env.PORT;
  const port = rawPort !== undefined ? Number(rawPort) : 4173;
  const host = process.env.HOST || "127.0.0.1";
  const server = createHarnessServer();
  server.listen(port, host, () => {
    const addr = server.address();
    console.log(`LocalForm AI web harness running at http://${host}:${addr.port}/`);
  });
}
