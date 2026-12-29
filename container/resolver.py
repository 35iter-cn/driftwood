import json
import os
import subprocess
import tempfile
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import yt_dlp

FILES: dict[str, str] = {}
LOCK = threading.Lock()
PORT = int(os.environ.get("RESOLVER_PORT", "8080"))
DEFAULT_MAX_BYTES = 64 * 1024 * 1024
TOKEN = os.environ.get("RESOLVER_TOKEN") or None


class Handler(BaseHTTPRequestHandler):
    server_version = "driftwood-resolver/0.1"

    def _json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self) -> bool:
        if not TOKEN:
            return True
        from urllib.parse import parse_qs, urlparse

        parsed = urlparse(self.path)
        return parse_qs(parsed.query).get("t", [None])[0] == TOKEN

    def do_GET(self) -> None:
        if self.path == "/health":
            self._json(200, {"ok": True})
            return
        if self.path.startswith("/file/"):
            if not self._authorized():
                self._json(403, {"error": "forbidden"})
                return
            token = self.path.split("?")[0][len("/file/") :]
            with LOCK:
                path = FILES.get(token)
            if not path or not os.path.exists(path):
                self._json(404, {"error": "expired"})
                return
            try:
                size = os.path.getsize(path)
                self.send_response(200)
                self.send_header("content-type", "video/mp4")
                self.send_header("content-length", str(size))
                self.end_headers()
                with open(path, "rb") as fh:
                    while chunk := fh.read(64 * 1024):
                        self.wfile.write(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return
        self._json(404, {"error": "not_found"})

    BOT_MARK = "Sign in to confirm"

    def _download(
        self, url: str, max_height: int, fmt: str, client: list[str] | None
    ) -> tuple[dict | None, str, str]:
        opts = {
            "quiet": True,
            "noplaylist": True,
            "format": fmt,
            "merge_output_format": "mp4",
            "outtmpl": tempfile.mkdtemp(prefix="driftwood-") + "/%(id)s.%(ext)s",
        }
        if client:
            opts["extractor_args"] = {"youtube": {"player_client": client}}
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=True)
                path = ydl.prepare_filename(info)
        except yt_dlp.utils.DownloadError as err:
            message = str(err)
            if self.BOT_MARK in message:
                return None, "", "bot_check"
            return None, "", message[:300]
        if not os.path.exists(path):
            return None, "", "missing output"
        return info, path, ""

    def do_POST(self) -> None:
        if not self._authorized():
            self._json(403, {"error": "forbidden"})
            return
        if self.path.split("?")[0] != "/resolve":
            self._json(404, {"error": "not_found"})
            return
        length = int(self.headers.get("content-length", "0"))
        try:
            request = json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            self._json(400, {"error": "bad_json"})
            return
        url = request.get("url") or ""
        max_height = int(request.get("maxHeight") or 1080)
        max_bytes = int(request.get("maxBytes") or DEFAULT_MAX_BYTES)

        # YouTube serves some videos only through throttled/protected variants;
        # walk a height ladder top-down and answer with the first variant that
        # fits the byte cap; if none fit, hand back the smallest one so the
        # worker applies its own skip-and-label rule.
        fallback: tuple[dict | None, str] = (None, "")
        last_error = ""
        chosen: tuple[dict | None, str] | None = None
        # Datacenter IPs get the YouTube bot check on the default player
        # client; alternate clients answer it without cookies.
        for client in (None, ["tv"], ["web_embedded"]):
            hit_bot = False
            for height in sorted({max_height, 720, 480, 360}, reverse=True):
                for fmt in (
                    f"bv*[height<={height}]+ba/b[height<={height}]",
                    f"b[height<={height}]",
                ):
                    info, path, error = self._download(url, height, fmt, client)
                    if info is None:
                        if error == "bot_check":
                            hit_bot = True
                            break
                        last_error = error or last_error
                        continue
                    size = os.path.getsize(path)
                    if size <= max_bytes:
                        chosen = (info, path)
                        break
                    if not fallback[1] or size < os.path.getsize(fallback[1]):
                        fallback = (info, path)
                else:
                    continue
                break
            else:
                continue
            if hit_bot and chosen is None:
                continue
            break

        if chosen is None and fallback[1]:
            chosen = fallback
        if chosen is None or not chosen[1]:
            self._json(422, {"error": "unresolvable", "detail": last_error or "missing output"})
            return
        chosen_info, chosen_path = chosen

        token = uuid.uuid4().hex
        with LOCK:
            FILES[token] = chosen_path

        streams = [{"kind": "video", "mime": "video/mp4", "url": f"/file/{token}"}]
        poster_token = self._extract_poster(chosen_path)
        if poster_token:
            streams.append({"kind": "poster", "mime": "image/jpeg", "url": f"/file/{poster_token}"})

        self._json(
            200,
            {
                "title": chosen_info.get("title"),
                "author": chosen_info.get("uploader") or chosen_info.get("channel"),
                "durationSeconds": chosen_info.get("duration"),
                "width": chosen_info.get("width"),
                "height": chosen_info.get("height"),
                "size": os.path.getsize(chosen_path),
                "streams": streams,
            },
        )

    def _extract_poster(self, video_path: str) -> str | None:
        out = os.path.join(tempfile.mkdtemp(prefix="driftwood-poster-"), "poster.jpg")
        try:
            subprocess.run(
                ["ffmpeg", "-y", "-ss", "1", "-i", video_path,
                 "-frames:v", "1", "-vf", "scale=960:-2", out],
                check=True, capture_output=True, timeout=60,
            )
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            return None
        if not os.path.exists(out) or os.path.getsize(out) == 0:
            return None
        token = uuid.uuid4().hex
        with LOCK:
            FILES[token] = out
        return token

    def log_message(self, fmt: str, *args) -> None:
        print("%s %s" % (self.address_string(), fmt % args), flush=True)


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
