FROM node:20-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-venv tesseract-ocr poppler-utils libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY server/package*.json ./
RUN npm install --omit=dev

COPY server/ocr/requirements.txt ./ocr/requirements.txt
RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir -r ocr/requirements.txt

COPY server/ ./

ENV PYTHON=/opt/venv/bin/python
ENV OMP_THREAD_LIMIT=1 
CMD ["node", "index.js"] 