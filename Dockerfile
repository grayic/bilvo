# Bilvo Self-Hosted — one container: the visual builder, its site engine and your own AI tools.
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl unzip zip git tmux procps less python3 python3-pil python3-bs4 python3-aiohttp locales \
      poppler-utils chromium fonts-liberation fonts-noto-color-emoji xz-utils \
    && sed -i 's/# en_US.UTF-8/en_US.UTF-8/' /etc/locale.gen && locale-gen \
    && rm -rf /var/lib/apt/lists/*
ARG TTYD=1.7.7
RUN arch=$(uname -m) && curl -fsSL -o /usr/local/bin/ttyd https://github.com/tsl0922/ttyd/releases/download/${TTYD}/ttyd.${arch} && chmod +x /usr/local/bin/ttyd
RUN useradd -m -s /bin/bash gs
# AI tools are installed from their makers' own official installers. Sign in with your own account or API key.
USER gs
ENV LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 TERM=xterm-256color PATH=/home/gs/.local/bin:/usr/local/bin:$PATH
RUN curl -fsSL https://claude.ai/install.sh | bash
USER root
RUN cp -L /home/gs/.local/bin/claude /usr/local/bin/claude && rm -rf /home/gs/.local/bin/claude /home/gs/.local/share/claude && claude --version
RUN mkdir -p /opt/codex && chown gs:gs /opt/codex
USER gs
RUN curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_HOME=/opt/codex CODEX_INSTALL_DIR=/opt/codex/bin CODEX_NON_INTERACTIVE=true sh \
    && /opt/codex/bin/codex --version && rm -rf /home/gs/.codex
ENV PATH=/opt/codex/bin:$PATH
USER root
# Node.js: the builder's form, block and slider makers run with it (node /opt/gsws/gsform.js …); GitHub Copilot CLI with it
ARG NODE=22.11.0
RUN arch=$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/') \
    && curl -fsSL https://nodejs.org/dist/v${NODE}/node-v${NODE}-linux-${arch}.tar.xz | tar -xJ -C /opt && mv /opt/node-v${NODE}-linux-${arch} /opt/node \
    && PATH=/opt/node/bin:$PATH npm install -g --no-fund --no-audit @github/copilot \
    && ln -sf /opt/node/bin/node /opt/node/bin/npm /opt/node/bin/copilot /usr/local/bin/ && node --version
# Cursor's command-line agent, from Cursor's own installer
RUN su gs -c 'curl -fsS https://cursor.com/install | bash' \
    && cp -r "$(dirname "$(readlink -f /home/gs/.local/bin/cursor-agent)")" /opt/cursor \
    && rm -rf /home/gs/.local/bin/agent /home/gs/.local/bin/cursor-agent /home/gs/.local/share/cursor-agent \
    && ln -sf /opt/cursor/cursor-agent /usr/local/bin/cursor-agent && cursor-agent --version
COPY --chown=gs:gs engine/ /opt/gsws/
COPY --chown=gs:gs builder/ /opt/bilvo/builder/
COPY --chown=gs:gs server/ /opt/bilvo/server/
COPY --chown=gs:gs templates/ /opt/bilvo/templates/
COPY --chown=gs:gs docker/start.sh /opt/bilvo/start.sh
USER gs
WORKDIR /home/gs
ENV BILVO_PORT=3000 BILVO_STATIC=/opt/bilvo/builder
EXPOSE 3000
VOLUME ["/home/gs"]
CMD ["/bin/bash", "/opt/bilvo/start.sh"]
