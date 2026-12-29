FROM python:3.12-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg curl unzip ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir yt-dlp
ENV DENO_INSTALL=/usr/local
RUN curl -fsSL https://deno.land/install.sh | sh \
 && ln -s /usr/local/bin/deno /usr/bin/deno
COPY resolver.py /app/resolver.py
CMD ["python", "/app/resolver.py"]
