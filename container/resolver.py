import json
import os
import tempfile
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import yt_dlp

FILES: dict[str, str] = {}
LOCK = threading.Lock()
PORT = int(os.environ.get("RESOLVER_PORT", "8080"))


class Handler(BaseHTTPRequestHandler):
    server_version = "driftwood-resolver/0.1"

    def _json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._json(200, {"ok": True})
            return
        if self.path.startswith("/file/"):
            token = self.path[len("/file/") :]
            with LOCK:
                path = FILES.get(token)
            if not path or not os.path.exists(path):
                self._json(404, {"error": "expired"})
                return
            self.send_response(200)
            self.send_header("content-type", "video/mp4")
            self.send_header("content-length", str(os.path.getsize(path)))
            self.end_headers()
            with open(path, "rb") as fh:
                while chunk := fh.read(64 * 1024):
                    self.wfile.write(chunk)
            return
        self._json(404, {"error": "not_found"})

    def do_POST(self) -> None:
        if self.path != "/resolve":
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
        opts = {
            "quiet": True,
            "noplaylist": True,
            "format": f"bv*[height<={max_height}]+ba/b[height<={max_height}]",
            "merge_output_format": "mp4",
            "outtmpl": tempfile.mkdtemp(prefix="driftwood-") + "/%(id)s.%(ext)s",
        }
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=True)
                path = ydl.prepare_filename(info)
        except yt_dlp.utils.DownloadError as err:
            self._json(422, {"error": "unresolvable", "detail": str(err)[:300]})
            return
        if not os.path.exists(path):
            self._json(422, {"error": "unresolvable", "detail": "missing output"})
            return
        token = uuid.uuid4().hex
        with LOCK:
            FILES[token] = path
        self._json(
            200,
            {
                "title": info.get("title"),
                "author": info.get("uploader") or info.get("channel"),
                "durationSeconds": info.get("duration"),
                "streams": [
                    {"kind": "video", "mime": "video/mp4", "url": f"/file/{token}"},
                ],
            },
        )

    def log_message(self, fmt: str, *args) -> None:
        print("%s %s" % (self.address_string(), fmt % args), flush=True)


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
