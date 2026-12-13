# Multi-stage Podman Containerfile for Zoom Faust FX Studio & Pedal Server.
# Platform MUST be linux/amd64 because TI C6000 CGT 8.5.0 LTS is x86_64 Linux only.
#
# Faust version sync:
#   - Container: Debian Trixie `faust` (2.79.3)
#   - Browser serverless fallback: `@grame/faustwasm@0.10.0` in web/studio/core/serverless-faust.js
# Keep these in sync when upgrading Faust.
#
# TI C6000 CGT 8.5.0 LTS is intentionally NOT baked into this image (licensing).
# Mount a local `ti-cgt` volume at /opt/ti/c6000:ro via compose.yaml (populated on
# first run by the `ti-cgt-init` service).

# ---- Stage 1: Fetch Zig & stage stomphacks (build-only tools stay out of final image) ----
FROM --platform=linux/amd64 python:3.12-slim-trixie AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    git \
    xz-utils \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ARG ZIG_VERSION=0.14.0
RUN curl -fsSL "https://ziglang.org/download/${ZIG_VERSION}/zig-linux-x86_64-${ZIG_VERSION}.tar.xz" -o /tmp/zig.tar.xz && \
    mkdir -p /usr/local/zig && \
    tar -xJf /tmp/zig.tar.xz --strip-components=1 -C /usr/local/zig && \
    rm -rf /tmp/zig.tar.xz /usr/local/zig/doc

ARG STOMPHACKS_REPO=https://github.com/nealstewart/stomphacks.git
ARG STOMPHACKS_REF=minimal-fixes
COPY vendor /tmp/vendor
RUN if [ -d "/tmp/vendor/stomphacks/tools" ]; then \
        mkdir -p /opt/stomphacks && \
        cp -a /tmp/vendor/stomphacks/. /opt/stomphacks/; \
    else \
        git clone --depth 1 --branch "${STOMPHACKS_REF}" "${STOMPHACKS_REPO}" /opt/stomphacks; \
    fi && \
    if [ ! -f "/opt/stomphacks/zoom-zt2/zoomzt2.py" ]; then \
        git clone --depth 1 https://github.com/shooking/zoom-zt2.git /opt/stomphacks/zoom-zt2 && \
        cd /opt/stomphacks/zoom-zt2 && \
        git fetch origin pull/112/head:pr-112 && \
        git checkout pr-112 || true; \
    fi && \
    rm -rf /opt/stomphacks/.git /opt/stomphacks/zoom-zt2/.git /tmp/vendor && \
    sed -i 's/\r$//' /opt/stomphacks/tools/*.sh

# ---- Stage 2: Minimal runtime image ----
FROM --platform=linux/amd64 python:3.12-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    STOMPHACKS_DIR=/opt/stomphacks \
    ZOOM_TI_CGT=/opt/ti/c6000/ti-cgt-c6000_8.5.0.LTS \
    STOMPHACKS_PROFILE=podman

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    faust \
    libasound2t64 \
    && rm -rf \
        /var/lib/apt/lists/* \
        /usr/share/doc/* \
        /usr/share/man/* \
        /usr/share/faust/android \
        /usr/share/faust/bela \
        /usr/share/faust/csound \
        /usr/share/faust/daisy \
        /usr/share/faust/esp32 \
        /usr/share/faust/iOS \
        /usr/share/faust/juce \
        /usr/share/faust/max-msp \
        /usr/share/faust/owl \
        /usr/share/faust/pd \
        /usr/share/faust/rust \
        /usr/share/faust/sam \
        /usr/share/faust/smartKeyboard \
        /usr/share/faust/supercollider \
        /usr/share/faust/teensy \
        /usr/share/faust/unity \
        /usr/share/faust/vcvrack \
        /usr/share/faust/webaudio

COPY --from=builder /usr/local/zig /usr/local/zig
COPY --from=builder /opt/stomphacks /opt/stomphacks
RUN ln -s /usr/local/zig/zig /usr/local/bin/zig

WORKDIR /app
COPY pyproject.toml README.md /app/
COPY zoom_faust_fx/__init__.py /app/zoom_faust_fx/__init__.py
RUN pip install --no-cache-dir -e ".[server]" && \
    mkdir -p /app/session /app/backup /app/build

# Ordered application layers (least -> most frequently edited for fast rebuilds):
#   1. Python backend, CLI tools & C test harness
#   2. Faust DSP library & effects catalog
#   3. Browser Auditioner, Studio & Reference UI
COPY zoom_faust_fx /app/zoom_faust_fx
COPY tools /app/tools
COPY tests /app/tests
COPY effects /app/effects
COPY web /app/web

# Pre-build the 52-effect WebAssembly Auditioner catalog & Studio reference docs
# and ensure the entrypoint script has LF line endings + execute permission.
RUN sed -i 's/\r$//' /app/tools/container_entrypoint.sh && \
    chmod +x /app/tools/container_entrypoint.sh && \
    python web/build_wasm.py && \
    python web/build_studio_docs.py

EXPOSE 8000

ENTRYPOINT ["/app/tools/container_entrypoint.sh"]
CMD ["uvicorn", "zoom_faust_fx.server.app:app", "--host", "0.0.0.0", "--port", "8000"]
