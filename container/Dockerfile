FROM python:3.12-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg curl unzip ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir yt-dlp
ENV DENO_INSTALL=/usr/local
RUN curl -fsSL https://deno.land/install.sh | sh \
 && ln -s /usr/local/bin/deno /usr/bin/deno
# Bake the remote JS challenge solver once at build time; fetching it at
# container start delays the first listen and burns queue retries.
RUN yt-dlp --remote-components ejs:github --simulate "https://www.youtube.com/watch?v=jNQXAC9IVRw" >/dev/null 2>&1 || true
COPY resolver.py /app/resolver.py
CMD ["python", "/app/resolver.py"]
