FROM python:3.11-slim

WORKDIR /app

# Install system dependencies (including WeasyPrint requirements)
RUN apt-get update && apt-get install -y \
    gcc \
    postgresql-client \
    curl \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libcairo2 \
    libgdk-pixbuf-2.0-0 \
    libffi-dev \
    libglib2.0-0 \
    fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

# Install from the fully pinned lock so every build is reproducible —
# unpinned installs let prod silently jump framework versions (fastapi
# 0.136→0.139 broke route introspection on 2026-07-02). requirements.txt
# stays as the human-edited direct-dependency list; regenerate the lock
# after changing it (instructions in requirements.lock header).
COPY requirements.lock .
RUN pip install --no-cache-dir -r requirements.lock

# Copy application code
COPY . .

# Expose port
EXPOSE 8000

# Startup script: applies migrations (lock_timeout=10s, statement_timeout=0,
# 3 attempts with backoff, 300 s overall) and EXITS NON-ZERO if they still
# fail, so the deploy fails instead of serving on an old schema. Render then
# marks the deploy failed and keeps the previous one live. Details and
# platform behaviour: scripts/start.sh. Kept at /app/start.sh because
# railway.toml's startCommand points there.
RUN chmod +x /app/scripts/start.sh && ln -sf /app/scripts/start.sh /app/start.sh

# Run application
CMD ["/app/start.sh"]
