// src/avatars.ts
var PALETTES = [
  ["#10B981", "#0A0A0A", "#ECFDF5", "#34D399"],
  ["#0051C3", "#101828", "#E6F0FF", "#38BDF8"],
  ["#10B981", "#0F172A", "#ECFDF5", "#6EE7B7"],
  ["#EC4899", "#18181B", "#FDF2F8", "#F9A8D4"],
  ["#8B5CF6", "#13111C", "#F5F3FF", "#C4B5FD"],
  ["#EAB308", "#1C1917", "#FEFCE8", "#FDE047"],
  ["#EF4444", "#18181B", "#FEF2F2", "#FCA5A5"],
  ["#06B6D4", "#0C1821", "#ECFEFF", "#67E8F9"]
];
var AVATAR_STYLES = ["pixel", "bot", "geometric", "cyber"];
var ALL_AVATAR_STYLES = [...AVATAR_STYLES, "custom"];
function isBuiltInAvatarStyle(style) {
  return typeof style === "string" && AVATAR_STYLES.includes(style);
}
var AVATAR_PRESET_SEEDS = [
  "nova-fox",
  "pixel-cat",
  "turbo-duck",
  "cyber-frog",
  "astro-bear",
  "neon-owl",
  "hyper-shiba",
  "glitched-slime"
];
function hashSeed(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function nextBit(state) {
  state.v = Math.imul(state.v, 1664525) + 1013904223 >>> 0;
  return state.v;
}
function generateAvatarSvg(seed, style = "pixel") {
  const resolvedStyle = isBuiltInAvatarStyle(style) ? style : "pixel";
  const cleanSeed = (seed || "player").slice(0, 64);
  const hash = hashSeed(`${resolvedStyle}:${cleanSeed}`);
  const palette = PALETTES[hash % PALETTES.length];
  const [primary, bg, light, accent] = palette;
  const rng = { v: hash || 1337 };
  if (resolvedStyle === "pixel") {
    const rects = [];
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 3; x++) {
        const roll = nextBit(rng) % 10;
        if (roll > 3) {
          const fill = roll > 7 ? accent : primary;
          const px = 12 + x * 11;
          const py = 12 + y * 11;
          const mirrorX = 12 + (4 - x) * 11;
          rects.push(`<rect x="${px}" y="${py}" width="10" height="10" rx="2" fill="${fill}"/>`);
          if (x !== 2) {
            rects.push(`<rect x="${mirrorX}" y="${py}" width="10" height="10" rx="2" fill="${fill}"/>`);
          }
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="80" height="80"><rect width="80" height="80" rx="16" fill="${bg}"/>${rects.join("")}</svg>`;
  }
  if (resolvedStyle === "bot") {
    const eyeY = 30 + nextBit(rng) % 6;
    const mouthW = 18 + nextBit(rng) % 14;
    const mouthX = 40 - mouthW / 2;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="80" height="80">
      <rect width="80" height="80" rx="16" fill="${bg}"/>
      <line x1="40" y1="8" x2="40" y2="18" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>
      <circle cx="40" cy="8" r="4" fill="${primary}"/>
      <rect x="16" y="18" width="48" height="44" rx="12" fill="${primary}"/>
      <rect x="22" y="${eyeY - 4}" width="36" height="14" rx="7" fill="${bg}"/>
      <circle cx="32" cy="${eyeY + 3}" r="4" fill="${light}"/>
      <circle cx="48" cy="${eyeY + 3}" r="4" fill="${light}"/>
      <rect x="${mouthX}" y="50" width="${mouthW}" height="5" rx="2.5" fill="${light}"/>
    </svg>`;
  }
  if (resolvedStyle === "cyber") {
    const angle = nextBit(rng) % 360;
    const r1 = 14 + nextBit(rng) % 10;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="80" height="80">
      <rect width="80" height="80" rx="16" fill="${bg}"/>
      <polygon points="40,10 68,26 68,54 40,70 12,54 12,26" fill="none" stroke="${primary}" stroke-width="4"/>
      <circle cx="40" cy="40" r="${r1}" fill="${accent}" opacity="0.9"/>
      <line x1="16" y1="40" x2="64" y2="40" stroke="${light}" stroke-width="3" transform="rotate(${angle} 40 40)"/>
      <circle cx="40" cy="40" r="6" fill="${bg}"/>
    </svg>`;
  }
  const c1 = 22 + nextBit(rng) % 24;
  const c2 = 22 + nextBit(rng) % 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="80" height="80">
    <rect width="80" height="80" rx="16" fill="${bg}"/>
    <circle cx="${c1}" cy="${c2}" r="22" fill="${primary}" opacity="0.9"/>
    <circle cx="${80 - c1}" cy="${80 - c2}" r="18" fill="${accent}" opacity="0.85"/>
    <rect x="26" y="26" width="28" height="28" rx="6" fill="${light}" opacity="0.8" transform="rotate(20 40 40)"/>
  </svg>`;
}
function generateAvatarDataUrl(seed, style = "pixel") {
  const svg = generateAvatarSvg(seed, style);
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
function resolveAvatarUrl(source, fallbackSeed = "player", fallbackStyle = "pixel") {
  const explicit = typeof source?.avatarUrl === "string" ? source.avatarUrl.trim() : "";
  if (explicit) return explicit;
  const seed = typeof source?.avatarSeed === "string" && source.avatarSeed.trim() ? source.avatarSeed.trim() : fallbackSeed;
  const style = isBuiltInAvatarStyle(source?.avatarStyle) ? source.avatarStyle : fallbackStyle;
  return generateAvatarDataUrl(seed, style);
}
function readAvatarData(source) {
  const raw = source?.avatarData;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  return raw;
}

// src/room.ts
var DEFAULT_MAX_PLAYERS = 10;
var MIN_MAX_PLAYERS = 2;
var MAX_MAX_PLAYERS = 64;
function clampMaxPlayers(value, fallback = DEFAULT_MAX_PLAYERS) {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.max(MIN_MAX_PLAYERS, Math.min(MAX_MAX_PLAYERS, n));
}
function defaultAiFillConfig(maxPlayers = DEFAULT_MAX_PLAYERS) {
  const cap = clampMaxPlayers(maxPlayers);
  return {
    enabled: false,
    targetPlayers: cap,
    maxBots: Math.max(0, cap - 1),
    replaceOnJoin: true,
    backfillOnLeave: true,
    fillDelayMs: 0
  };
}
function normalizeAiFillConfig(input, maxPlayers, existing) {
  const cap = clampMaxPlayers(maxPlayers);
  const maxPossibleBots = Math.max(0, cap - 1);
  const base = existing ?? defaultAiFillConfig(cap);
  const enabled = typeof input?.enabled === "boolean" ? input.enabled : base.enabled;
  const rawTarget = typeof input?.targetPlayers === "number" && Number.isFinite(input.targetPlayers) ? Math.floor(input.targetPlayers) : base.targetPlayers;
  const targetPlayers = Math.max(1, Math.min(cap, rawTarget));
  const rawMaxBots = typeof input?.maxBots === "number" && Number.isFinite(input.maxBots) ? Math.floor(input.maxBots) : base.maxBots;
  const maxBots = Math.max(0, Math.min(maxPossibleBots, rawMaxBots));
  const replaceOnJoin = typeof input?.replaceOnJoin === "boolean" ? input.replaceOnJoin : base.replaceOnJoin;
  const backfillOnLeave = typeof input?.backfillOnLeave === "boolean" ? input.backfillOnLeave : base.backfillOnLeave;
  const rawDelay = typeof input?.fillDelayMs === "number" && Number.isFinite(input.fillDelayMs) ? Math.floor(input.fillDelayMs) : base.fillDelayMs;
  const fillDelayMs = Math.max(0, Math.min(6e4, rawDelay));
  return {
    enabled,
    targetPlayers,
    maxBots,
    replaceOnJoin,
    backfillOnLeave,
    fillDelayMs
  };
}
function sanitizeClientBotId(raw, seq) {
  const cleaned = (raw ?? "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 44);
  if (cleaned) {
    return cleaned.startsWith("bot_") ? cleaned : `bot_${cleaned}`;
  }
  const rand = Math.random().toString(36).slice(2, 8);
  return `bot_${seq}_${rand}`;
}
var GameRoomClient = class {
  roomCode;
  ctx;
  options;
  ws = null;
  closedByUser = false;
  reconnectAttempts = 0;
  reconnectTimer = null;
  heartbeatTimer = null;
  throttleTimer = null;
  pendingStatePatch = {};
  lastStateSentAt = 0;
  // Batched bot state sync (1 WS frame per tick for all bots)
  pendingBotPatches = /* @__PURE__ */ new Map();
  botBatchTimer = null;
  lastBotBatchSentAt = 0;
  botSeq = 0;
  botFactorySeq = 0;
  activeAiControllerCleanup = null;
  playersMap = /* @__PURE__ */ new Map();
  roomStateValue = {};
  maxPlayersValue = DEFAULT_MAX_PLAYERS;
  aiFillValue = defaultAiFillConfig(DEFAULT_MAX_PLAYERS);
  hostPlayerIdValue = null;
  latencyMsValue = 0;
  connectedValue = false;
  playersListeners = /* @__PURE__ */ new Set();
  roomStateListeners = /* @__PURE__ */ new Set();
  hostListeners = /* @__PURE__ */ new Set();
  aiFillListeners = /* @__PURE__ */ new Set();
  statusListeners = /* @__PURE__ */ new Set();
  eventListeners = /* @__PURE__ */ new Map();
  botSpawnListeners = /* @__PURE__ */ new Set();
  botRemoveListeners = /* @__PURE__ */ new Set();
  humanLeaveListeners = /* @__PURE__ */ new Set();
  trafficListeners = /* @__PURE__ */ new Set();
  // Optional network fault-injection & Dual-Screen Debugger bridge
  netSim = {
    latencyMs: 0,
    jitterMs: 0,
    dropRate: 0,
    offline: false
  };
  simTimers = /* @__PURE__ */ new Set();
  debugBridgeCleanup = null;
  lastStatusValue = "disconnected";
  // Voice state & optional WebRTC peer connections
  voiceState = {
    joined: false,
    muted: true,
    mode: null,
    micAvailable: typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia),
    sessionId: null,
    peers: {},
    error: null
  };
  voiceListeners = /* @__PURE__ */ new Set();
  localStream = null;
  peerConnections = /* @__PURE__ */ new Map();
  iceServers = [
    { urls: "stun:stun.l.google.com:19302" }
  ];
  voice = {
    getState: () => ({
      ...this.voiceState,
      peers: { ...this.voiceState.peers }
    }),
    onChange: (cb) => {
      this.voiceListeners.add(cb);
      cb(this.voice.getState());
      return () => this.voiceListeners.delete(cb);
    },
    join: async (opts = {}) => {
      const tokenInfo = await this.ctx.requestVoiceToken(this.roomCode);
      if (tokenInfo.iceServers?.length) {
        this.iceServers = tokenInfo.iceServers;
      }
      const startMuted = opts.startMuted ?? tokenInfo.pushToTalkDefault;
      let micAvailable = false;
      if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
        try {
          this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          for (const track of this.localStream.getAudioTracks()) {
            track.enabled = !startMuted;
          }
          micAvailable = true;
        } catch (err) {
          this.voiceState.error = err instanceof Error ? err.message : "Microphone permission unavailable";
        }
      }
      this.voiceState = {
        ...this.voiceState,
        joined: true,
        muted: startMuted,
        mode: tokenInfo.mode,
        micAvailable,
        sessionId: tokenInfo.sessionId
      };
      this.sendRaw({ type: "voice_state", joined: true, muted: startMuted });
      this.notifyVoice();
      if (tokenInfo.mode === "webrtc-p2p" && typeof RTCPeerConnection !== "undefined") {
        const myId = this.ctx.getPlayerId();
        for (const peer of this.playersMap.values()) {
          if (!peer.isBot && peer.playerId !== myId && peer.voiceJoined && myId < peer.playerId) {
            void this.initiateRtcOffer(peer.playerId);
          }
        }
      }
      return this.voice.getState();
    },
    setMuted: (muted) => {
      this.voiceState.muted = muted;
      if (this.localStream) {
        for (const track of this.localStream.getAudioTracks()) {
          track.enabled = !muted;
        }
      }
      if (this.voiceState.joined) {
        this.sendRaw({ type: "voice_state", joined: true, muted });
      }
      this.notifyVoice();
      return this.voice.getState();
    },
    leave: () => {
      if (this.localStream) {
        for (const track of this.localStream.getTracks()) track.stop();
        this.localStream = null;
      }
      for (const pc of this.peerConnections.values()) {
        pc.close();
      }
      this.peerConnections.clear();
      this.voiceState = {
        ...this.voiceState,
        joined: false,
        muted: true,
        sessionId: null,
        error: null
      };
      this.sendRaw({ type: "voice_state", joined: false, muted: true });
      this.notifyVoice();
    }
  };
  /**
   * Host-authoritative AI Fill & Game-Driven Bot API.
   * The platform manages bot slots, human hot-swap eviction, host-only authority,
   * host migration handoff, and batched 20Hz state sync — while the game provides its own AI logic.
   */
  ai = {
    getConfig: () => ({ ...this.aiFillValue }),
    onConfigChange: (cb) => {
      return this.onAiFillChange(cb);
    },
    /** Update room AI-fill policy (host only). */
    configure: (config) => {
      if (!this.isHost) {
        return { ...this.aiFillValue };
      }
      this.aiFillValue = normalizeAiFillConfig(config, this.maxPlayersValue, this.aiFillValue);
      this.sendRaw({ type: "ai_fill_config", aiFill: config });
      this.notifyAiFill();
      return { ...this.aiFillValue };
    },
    /** Spawn (or update) a game-driven AI bot in this room (host only). */
    spawnBot: (input = {}) => {
      if (!this.isHost) return null;
      this.botSeq += 1;
      const botId = sanitizeClientBotId(input.botId, this.botSeq);
      const existing = this.playersMap.get(botId);
      if (!existing) {
        const humanCount = this.humans.length;
        const botCount = this.bots.length;
        const allowed = this.computeAllowedBots(humanCount);
        if (botCount >= allowed) {
          return null;
        }
      }
      const displayName = (input.displayName ?? "").trim().slice(0, 32) || existing?.displayName || `Bot #${this.bots.length + 1}`;
      const avatarUrl = input.avatarUrl || existing?.avatarUrl || generateAvatarDataUrl(input.avatarSeed ?? `${displayName}-${botId}`, input.avatarStyle ?? "bot");
      const avatarData = input.avatarData !== void 0 ? input.avatarData : existing?.avatarData ?? null;
      const meta = input.meta ?? existing?.botMeta ?? {};
      const state = {
        ...existing?.state ?? {},
        ...input.initialState ?? {}
      };
      const botPlayer = {
        playerId: botId,
        displayName,
        avatarUrl,
        ...avatarData ? { avatarStyle: "custom", avatarData } : { avatarData: null },
        isHost: false,
        isBot: true,
        botMeta: meta,
        connected: true,
        voiceJoined: false,
        voiceMuted: true,
        joinedAt: existing?.joinedAt ?? Date.now(),
        state
      };
      this.playersMap.set(botId, botPlayer);
      this.sendRaw({
        type: "bot_spawn",
        botId,
        displayName,
        avatarUrl,
        ...avatarData !== null ? { avatarData } : {},
        meta,
        initialState: state
      });
      this.notifyPlayers();
      if (!existing) {
        this.notifyBotSpawned(botPlayer);
      }
      return botPlayer;
    },
    /** Remove an AI bot from this room (host only). */
    removeBot: (botId, reason = "removed_by_host") => {
      if (!this.isHost) return;
      const existing = this.playersMap.get(botId);
      if (existing && existing.isBot) {
        this.playersMap.delete(botId);
        this.pendingBotPatches.delete(botId);
        this.notifyPlayers();
        this.notifyBotRemoved(botId, reason);
      }
      this.sendRaw({ type: "bot_remove", botId, reason });
    },
    /** Remove all AI bots currently in this room (host only). */
    clearBots: (reason = "cleared_by_host") => {
      if (!this.isHost) return;
      for (const bot of this.bots) {
        this.ai.removeBot(bot.playerId, reason);
      }
    },
    /**
     * Reconcile the current room bot count to match `targetPlayers` / `maxBots` (host only).
     * Ideal for imperative game loops (Canvas / Phaser / Three.js / Godot / Unity).
     * Returns any newly spawned bots.
     */
    syncFill: (options = {}) => {
      if (!this.isHost) return [];
      const humans = this.humans;
      if (humans.length === 0) return [];
      const target = Math.max(
        1,
        Math.min(
          this.maxPlayersValue,
          Math.floor(options.targetPlayers ?? this.aiFillValue.targetPlayers)
        )
      );
      const maxBots = Math.max(
        0,
        Math.min(
          Math.max(0, this.maxPlayersValue - 1),
          Math.floor(options.maxBots ?? this.aiFillValue.maxBots)
        )
      );
      const desiredBots = Math.max(
        0,
        Math.min(
          Math.max(0, target - humans.length),
          maxBots,
          Math.max(0, this.maxPlayersValue - humans.length)
        )
      );
      const currentBots = this.bots;
      if (currentBots.length > desiredBots) {
        const excess = currentBots.length - desiredBots;
        const newestFirst = [...currentBots].sort(
          (a, b) => b.joinedAt - a.joinedAt || b.playerId.localeCompare(a.playerId)
        );
        for (const bot of newestFirst.slice(0, excess)) {
          this.ai.removeBot(bot.playerId, "ai_fill_trimmed");
        }
        return [];
      }
      const spawned = [];
      const toSpawn = desiredBots - currentBots.length;
      for (let i = 0; i < toSpawn; i++) {
        const liveHumans = this.humans;
        const liveBots = this.bots;
        const livePlayers = this.players;
        const slot = livePlayers.length + 1;
        const factoryIndex = this.botFactorySeq;
        this.botFactorySeq += 1;
        const spec = options.createBot ? options.createBot({
          index: factoryIndex,
          slot,
          humans: liveHumans,
          bots: liveBots,
          players: livePlayers,
          roomState: this.roomStateValue,
          maxPlayers: this.maxPlayersValue
        }) : {};
        const created = this.ai.spawnBot(spec);
        if (!created) break;
        spawned.push(created);
      }
      return spawned;
    },
    /**
     * Patch a single bot's synced state (host only).
     * Automatically coalesced across ALL bots into one batched WebSocket frame at 20Hz.
     */
    setBotState: (botId, patch, options = {}) => {
      if (!this.isHost) return;
      const bot = this.playersMap.get(botId);
      if (!bot || !bot.isBot) return;
      if (!patch || Object.keys(patch).length === 0) return;
      bot.state = { ...bot.state, ...patch };
      const prev = this.pendingBotPatches.get(botId) ?? {};
      this.pendingBotPatches.set(botId, { ...prev, ...patch });
      this.notifyPlayers();
      if (options.immediate) {
        if (this.botBatchTimer) {
          clearTimeout(this.botBatchTimer);
          this.botBatchTimer = null;
        }
        this.flushPendingBotPatches();
        return;
      }
      const elapsed = Date.now() - this.lastBotBatchSentAt;
      if (elapsed >= this.options.stateThrottleMs) {
        this.flushPendingBotPatches();
      } else if (!this.botBatchTimer) {
        this.botBatchTimer = setTimeout(() => {
          this.botBatchTimer = null;
          this.flushPendingBotPatches();
        }, this.options.stateThrottleMs - elapsed);
      }
    },
    /** Emit a custom real-time gameplay event as an AI bot (host only). */
    emitAsBot: (botId, event, payload, targetPlayerId) => {
      if (!this.isHost) return;
      const bot = this.playersMap.get(botId);
      if (!bot || !bot.isBot) return;
      this.sendRaw({ type: "bot_event", botId, event, payload, targetPlayerId });
    },
    /**
     * Register the game's own AI controller for this room.
     * - Runs ONLY on whichever client is currently Host (standby on peers).
     * - Automatically hands off simulation seamlessly when Host migrates.
     * - Auto-fills missing slots per `room.aiFill` (respecting `fillDelayMs` & `backfillOnLeave`).
     * - Flushes all bot state updates in one single WS batch frame per tick.
     */
    registerController: (options) => {
      if (this.activeAiControllerCleanup) {
        this.activeAiControllerCleanup();
        this.activeAiControllerCleanup = null;
      }
      const tickMs = Math.max(16, Math.floor(options.tickMs ?? this.options.stateThrottleMs));
      let tickTimer = null;
      let fillTimer = null;
      let lastTickAt = Date.now();
      let initialFillCompleted = false;
      let disposed = false;
      const clearTimers = () => {
        if (tickTimer) {
          clearInterval(tickTimer);
          tickTimer = null;
        }
        if (fillTimer) {
          clearTimeout(fillTimer);
          fillTimer = null;
        }
      };
      const runFill = () => {
        if (disposed || !this.isHost || !this.connectedValue) return;
        if (!this.aiFillValue.enabled) return;
        this.ai.syncFill({ createBot: options.createBot });
        initialFillCompleted = true;
      };
      const scheduleFill = (isLeaveBackfill) => {
        if (disposed || !this.isHost || !this.connectedValue) return;
        if (!this.aiFillValue.enabled) return;
        if (isLeaveBackfill && initialFillCompleted && !this.aiFillValue.backfillOnLeave) {
          return;
        }
        const delay = this.aiFillValue.fillDelayMs;
        if (delay <= 0) {
          runFill();
          return;
        }
        if (fillTimer) return;
        fillTimer = setTimeout(() => {
          fillTimer = null;
          runFill();
        }, delay);
      };
      const stepBots = () => {
        if (disposed || !this.isHost || !this.connectedValue) return;
        const now = Date.now();
        const dtMs = Math.max(1, now - lastTickAt);
        lastTickAt = now;
        const botsSnapshot = this.bots;
        if (botsSnapshot.length === 0) return;
        const batchUpdates = [];
        let mutated = false;
        for (const bot of botsSnapshot) {
          if (!this.playersMap.has(bot.playerId)) continue;
          const patch = options.tick({
            bot,
            dtMs,
            players: this.players,
            humans: this.humans,
            bots: this.bots,
            roomState: this.roomStateValue,
            emit: (event, payload, targetPlayerId) => this.ai.emitAsBot(bot.playerId, event, payload, targetPlayerId),
            setRoomState: (statePatch) => this.setRoomState(statePatch),
            removeSelf: (reason) => this.ai.removeBot(bot.playerId, reason ?? "ai_self_removed")
          });
          if (patch && typeof patch === "object" && Object.keys(patch).length > 0) {
            const liveBot = this.playersMap.get(bot.playerId);
            if (liveBot && liveBot.isBot) {
              liveBot.state = { ...liveBot.state, ...patch };
              batchUpdates.push({
                botId: bot.playerId,
                patch
              });
              mutated = true;
            }
          }
        }
        if (mutated) {
          this.notifyPlayers();
        }
        if (batchUpdates.length > 0) {
          this.lastBotBatchSentAt = Date.now();
          this.sendRaw({ type: "bot_state_batch", updates: batchUpdates });
        }
      };
      const syncHostRole = () => {
        if (disposed) return;
        if (this.isHost && this.connectedValue) {
          if (options.aiFill) {
            this.ai.configure(options.aiFill);
          }
          if (!tickTimer) {
            lastTickAt = Date.now();
            tickTimer = setInterval(stepBots, tickMs);
          }
          scheduleFill(false);
        } else {
          clearTimers();
        }
      };
      const onHumanLeft = () => {
        if (disposed || !this.isHost || !this.connectedValue) return;
        if (this.humans.length > 0) {
          scheduleFill(true);
        }
      };
      this.humanLeaveListeners.add(onHumanLeft);
      const onBotSpawned = (bot) => {
        options.onBotSpawned?.(bot);
      };
      if (options.onBotSpawned) {
        this.botSpawnListeners.add(onBotSpawned);
      }
      const onBotRemoved = (botId, reason, replacedByPlayerId) => {
        options.onBotRemoved?.(botId, reason, replacedByPlayerId);
      };
      if (options.onBotRemoved) {
        this.botRemoveListeners.add(onBotRemoved);
      }
      const unsubHost = this.onHostChange(() => {
        syncHostRole();
      });
      const unsubStatus = this.onStatusChange((status) => {
        if (status === "connected") {
          syncHostRole();
        } else if (status === "disconnected" || status === "reconnecting") {
          clearTimers();
        }
      });
      const unsubAiFill = this.onAiFillChange((cfg) => {
        if (disposed || !this.isHost || !this.connectedValue) return;
        if (cfg.enabled) {
          scheduleFill(false);
        } else if (fillTimer) {
          clearTimeout(fillTimer);
          fillTimer = null;
        }
      });
      const cleanup = () => {
        if (disposed) return;
        disposed = true;
        clearTimers();
        unsubHost();
        unsubStatus();
        unsubAiFill();
        this.humanLeaveListeners.delete(onHumanLeft);
        if (options.onBotSpawned) this.botSpawnListeners.delete(onBotSpawned);
        if (options.onBotRemoved) this.botRemoveListeners.delete(onBotRemoved);
        if (this.activeAiControllerCleanup === cleanup) {
          this.activeAiControllerCleanup = null;
        }
      };
      this.activeAiControllerCleanup = cleanup;
      return cleanup;
    }
  };
  constructor(roomCode, ctx, options = {}) {
    this.roomCode = roomCode.toUpperCase();
    this.ctx = ctx;
    this.options = {
      stateThrottleMs: options.stateThrottleMs ?? 50,
      autoReconnect: options.autoReconnect ?? true,
      initialPlayerState: options.initialPlayerState
    };
  }
  get maxPlayers() {
    return this.maxPlayersValue;
  }
  get aiFill() {
    return { ...this.aiFillValue };
  }
  get players() {
    return Array.from(this.playersMap.values());
  }
  get humans() {
    return Array.from(this.playersMap.values()).filter((p) => !p.isBot);
  }
  get bots() {
    return Array.from(this.playersMap.values()).filter((p) => Boolean(p.isBot));
  }
  get state() {
    return this.roomStateValue;
  }
  get hostPlayerId() {
    return this.hostPlayerIdValue;
  }
  get isHost() {
    return this.hostPlayerIdValue !== null && this.hostPlayerIdValue === this.ctx.getPlayerId();
  }
  get connected() {
    return this.connectedValue;
  }
  get latencyMs() {
    return this.latencyMsValue;
  }
  get myPlayerId() {
    return this.ctx.getPlayerId();
  }
  async connect() {
    this.closedByUser = false;
    this.attachDebugBridge();
    await this.openSocket();
    return this;
  }
  /** Configure client-side network fault simulation (latency, jitter, packet loss, offline blackhole). */
  setNetworkSimulation(sim) {
    const clampNum = (v, min, max, fallback) => typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
    this.netSim = {
      latencyMs: clampNum(sim.latencyMs, 0, 4e3, this.netSim.latencyMs),
      jitterMs: clampNum(sim.jitterMs, 0, 1e3, this.netSim.jitterMs),
      dropRate: clampNum(sim.dropRate, 0, 1, this.netSim.dropRate),
      offline: typeof sim.offline === "boolean" ? sim.offline : this.netSim.offline
    };
    return { ...this.netSim };
  }
  getNetworkSimulation() {
    return { ...this.netSim };
  }
  /** Simulate an unexpected WebSocket drop to exercise auto-reconnect & host migration. */
  simulateDrop() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      this.ws.close(4001, "debug_drop");
    }
  }
  /** Subscribe to room WebSocket TX/RX traffic events for developer diagnostics. */
  onTraffic(cb) {
    this.trafficListeners.add(cb);
    return () => this.trafficListeners.delete(cb);
  }
  hasExternalWsDebugShim() {
    return typeof window !== "undefined" && Boolean(window.__IUIU_DEBUG_WS_SHIM__);
  }
  isDebugIframe() {
    if (typeof window === "undefined" || !window.parent || window.parent === window) return false;
    try {
      return new URLSearchParams(window.location.search).get("iuiu_debug") === "1";
    } catch {
      return false;
    }
  }
  postDebugMeta() {
    if (!this.isDebugIframe()) return;
    try {
      window.parent.postMessage(
        {
          type: "iuiu:debug_room_meta",
          roomCode: this.roomCode,
          myPlayerId: this.myPlayerId,
          hostPlayerId: this.hostPlayerIdValue,
          isHost: this.isHost,
          status: this.lastStatusValue,
          latencyMs: this.latencyMsValue,
          playerCount: this.humans.length,
          botCount: this.bots.length
        },
        "*"
      );
    } catch {
    }
  }
  attachDebugBridge() {
    if (this.debugBridgeCleanup || !this.isDebugIframe()) return;
    const onMessage = (event) => {
      if (event.source !== window.parent) return;
      const msg = event.data;
      if (!msg || typeof msg !== "object" || msg.type !== "iuiu:debug_net") return;
      if (msg.action === "force_leave") {
        this.leave();
        return;
      }
      if (msg.action === "force_drop") {
        if (!this.hasExternalWsDebugShim()) {
          this.simulateDrop();
        }
        return;
      }
      if (msg.action === "set_network" && !this.hasExternalWsDebugShim()) {
        this.setNetworkSimulation({
          latencyMs: typeof msg.latencyMs === "number" ? msg.latencyMs : void 0,
          jitterMs: typeof msg.jitterMs === "number" ? msg.jitterMs : void 0,
          dropRate: typeof msg.dropRate === "number" ? msg.dropRate : void 0,
          offline: typeof msg.offline === "boolean" ? msg.offline : void 0
        });
      }
    };
    window.addEventListener("message", onMessage);
    this.debugBridgeCleanup = () => {
      window.removeEventListener("message", onMessage);
    };
  }
  clearSimTimers() {
    for (const timer of this.simTimers) {
      clearTimeout(timer);
    }
    this.simTimers.clear();
  }
  computeSimDelayMs() {
    const base = this.netSim.latencyMs / 2;
    const jitter = this.netSim.jitterMs > 0 ? (Math.random() * 2 - 1) * this.netSim.jitterMs : 0;
    return Math.max(0, Math.round(base + jitter));
  }
  shouldDropMessage(msgType) {
    if (this.netSim.offline) return true;
    if (this.netSim.dropRate <= 0) return false;
    if (msgType === "snapshot" || msgType === "host_changed" || msgType === "player_joined" || msgType === "player_updated" || msgType === "player_left" || msgType === "error") {
      return false;
    }
    return Math.random() < this.netSim.dropRate;
  }
  emitTraffic(ev) {
    for (const cb of this.trafficListeners) cb(ev);
    if (this.isDebugIframe() && !this.hasExternalWsDebugShim()) {
      try {
        window.parent.postMessage({ type: "iuiu:debug_ws", ...ev }, "*");
      } catch {
      }
    }
  }
  computeAllowedBots(humanCount) {
    if (humanCount <= 0) return 0;
    const remainingHard = Math.max(0, this.maxPlayersValue - humanCount);
    if (this.aiFillValue.enabled) {
      const botCap = Math.min(remainingHard, this.aiFillValue.maxBots);
      if (this.aiFillValue.replaceOnJoin) {
        const targetRemaining = Math.max(
          0,
          Math.min(this.maxPlayersValue, this.aiFillValue.targetPlayers) - humanCount
        );
        return Math.min(botCap, targetRemaining);
      }
      return botCap;
    }
    return Math.min(remainingHard, Math.max(0, this.maxPlayersValue - 1));
  }
  flushPendingBotPatches() {
    if (this.pendingBotPatches.size === 0) return;
    const updates = [];
    for (const [botId, patch] of this.pendingBotPatches.entries()) {
      if (Object.keys(patch).length > 0 && this.playersMap.has(botId)) {
        updates.push({ botId, patch });
      }
    }
    this.pendingBotPatches.clear();
    if (updates.length > 0) {
      this.lastBotBatchSentAt = Date.now();
      this.sendRaw({ type: "bot_state_batch", updates });
    }
  }
  async openSocket() {
    const token = await this.ctx.getToken();
    const base = this.ctx.endpoint.replace(/^http/, "ws").replace(/\/$/, "");
    const params = new URLSearchParams({
      token,
      projectId: this.ctx.projectId,
      publishableKey: this.ctx.publishableKey
    });
    const url = `${base}/api/v1/rooms/${encodeURIComponent(this.roomCode)}/ws?${params.toString()}`;
    this.notifyStatus(this.reconnectAttempts > 0 ? "reconnecting" : "connecting");
    await new Promise((resolve, reject) => {
      let settled = false;
      const socket = new WebSocket(url);
      this.ws = socket;
      socket.addEventListener("open", () => {
        this.connectedValue = true;
        this.reconnectAttempts = 0;
        this.notifyStatus("connected");
        if (this.options.initialPlayerState && Object.keys(this.options.initialPlayerState).length > 0) {
          this.sendRaw({ type: "player_state", patch: this.options.initialPlayerState });
        }
        this.startHeartbeat();
      });
      socket.addEventListener("message", (event) => {
        try {
          const raw = String(event.data);
          const msg = JSON.parse(raw);
          const deliver = () => {
            if (this.ws !== socket && this.closedByUser) return;
            this.handleMessage(msg);
            if (msg.type === "snapshot" && !settled) {
              settled = true;
              resolve();
            }
          };
          const shouldSimulate = !this.hasExternalWsDebugShim() && (this.netSim.offline || this.netSim.latencyMs > 0 || this.netSim.jitterMs > 0 || this.netSim.dropRate > 0);
          const dropped = shouldSimulate && this.shouldDropMessage(msg.type);
          const delayMs = shouldSimulate && !dropped ? this.computeSimDelayMs() : 0;
          this.emitTraffic({
            direction: "rx",
            roomCode: this.roomCode,
            msgType: msg.type,
            bytes: raw.length,
            dropped,
            delayMs,
            ts: Date.now(),
            preview: raw.slice(0, 260)
          });
          if (dropped) return;
          if (delayMs > 0) {
            const timer = setTimeout(() => {
              this.simTimers.delete(timer);
              deliver();
            }, delayMs);
            this.simTimers.add(timer);
          } else {
            deliver();
          }
        } catch {
        }
      });
      socket.addEventListener("error", () => {
        if (!settled) {
          settled = true;
          reject(new Error(`Failed to connect to room ${this.roomCode}`));
        }
      });
      socket.addEventListener("close", (ev) => {
        if (this.ws !== socket) return;
        this.connectedValue = false;
        this.stopHeartbeat();
        if (!settled) {
          settled = true;
          reject(
            new Error(
              `Room ${this.roomCode} closed before handshake (code=${ev.code}${ev.reason ? `: ${ev.reason}` : ""})`
            )
          );
          if (this.closedByUser || !this.options.autoReconnect) {
            this.notifyStatus("disconnected");
          }
          return;
        }
        if (this.closedByUser || !this.options.autoReconnect) {
          this.notifyStatus("disconnected");
          return;
        }
        this.scheduleReconnect();
      });
    });
  }
  scheduleReconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectAttempts += 1;
    const delay = Math.min(1e3 * 2 ** (this.reconnectAttempts - 1), 15e3);
    this.notifyStatus("reconnecting");
    this.reconnectTimer = setTimeout(() => {
      void this.openSocket().catch(() => {
        if (!this.closedByUser) this.scheduleReconnect();
      });
    }, delay);
  }
  startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.sendRaw({ type: "ping", ts: Date.now() });
    }, 1e4);
  }
  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
  sendRaw(msg) {
    const socket = this.ws;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    const raw = JSON.stringify(msg);
    const shouldSimulate = !this.hasExternalWsDebugShim() && (this.netSim.offline || this.netSim.latencyMs > 0 || this.netSim.jitterMs > 0 || this.netSim.dropRate > 0);
    const dropped = shouldSimulate && this.shouldDropMessage(msg.type);
    const delayMs = shouldSimulate && !dropped ? this.computeSimDelayMs() : 0;
    this.emitTraffic({
      direction: "tx",
      roomCode: this.roomCode,
      msgType: msg.type,
      bytes: raw.length,
      dropped,
      delayMs,
      ts: Date.now(),
      preview: raw.slice(0, 260)
    });
    if (dropped) return;
    if (delayMs > 0) {
      const timer = setTimeout(() => {
        this.simTimers.delete(timer);
        if (this.ws === socket && socket.readyState === WebSocket.OPEN) {
          socket.send(raw);
        }
      }, delayMs);
      this.simTimers.add(timer);
      return;
    }
    socket.send(raw);
  }
  /**
   * Patch the current player's synced state (e.g. { x, y, hp }).
   * Automatically coalesced & throttled to prevent network flooding in 60fps loops.
   */
  setMyState(patch, options = {}) {
    const me = this.playersMap.get(this.ctx.getPlayerId());
    if (me) {
      me.state = { ...me.state, ...patch };
    }
    this.pendingStatePatch = { ...this.pendingStatePatch, ...patch };
    const flush = () => {
      if (Object.keys(this.pendingStatePatch).length === 0) return;
      const toSend = this.pendingStatePatch;
      this.pendingStatePatch = {};
      this.lastStateSentAt = Date.now();
      this.sendRaw({ type: "player_state", patch: toSend });
    };
    if (options.immediate) {
      if (this.throttleTimer) {
        clearTimeout(this.throttleTimer);
        this.throttleTimer = null;
      }
      flush();
      return;
    }
    const elapsed = Date.now() - this.lastStateSentAt;
    if (elapsed >= this.options.stateThrottleMs) {
      flush();
    } else if (!this.throttleTimer) {
      this.throttleTimer = setTimeout(() => {
        this.throttleTimer = null;
        flush();
      }, this.options.stateThrottleMs - elapsed);
    }
  }
  /** Patch shared room state (e.g. phase, round, obstacles, coins). Persisted across room reconnects. */
  setRoomState(patch) {
    this.roomStateValue = { ...this.roomStateValue, ...patch };
    this.sendRaw({ type: "room_state", patch });
  }
  /** Emit a custom real-time gameplay event to everyone in the room (or a single player). */
  emit(event, payload, targetPlayerId) {
    this.sendRaw({ type: "event", event, payload, targetPlayerId });
  }
  on(event, handler) {
    let set = this.eventListeners.get(event);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.eventListeners.set(event, set);
    }
    const wrapped = handler;
    set.add(wrapped);
    return () => set?.delete(wrapped);
  }
  onPlayersChange(cb) {
    this.playersListeners.add(cb);
    cb(this.players);
    return () => this.playersListeners.delete(cb);
  }
  onStateChange(cb) {
    this.roomStateListeners.add(cb);
    cb(this.roomStateValue, this.roomStateValue);
    return () => this.roomStateListeners.delete(cb);
  }
  onHostChange(cb) {
    this.hostListeners.add(cb);
    cb(this.hostPlayerIdValue, this.isHost);
    return () => this.hostListeners.delete(cb);
  }
  onAiFillChange(cb) {
    this.aiFillListeners.add(cb);
    cb(this.aiFill);
    return () => this.aiFillListeners.delete(cb);
  }
  onStatusChange(cb) {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }
  leave() {
    this.closedByUser = true;
    this.clearSimTimers();
    if (this.debugBridgeCleanup) {
      this.debugBridgeCleanup();
      this.debugBridgeCleanup = null;
    }
    if (this.activeAiControllerCleanup) {
      this.activeAiControllerCleanup();
      this.activeAiControllerCleanup = null;
    }
    this.voice.leave();
    this.stopHeartbeat();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.throttleTimer) clearTimeout(this.throttleTimer);
    if (this.botBatchTimer) clearTimeout(this.botBatchTimer);
    this.pendingBotPatches.clear();
    if (this.ws) {
      this.ws.close(1e3, "client_leave");
      this.ws = null;
    }
    this.connectedValue = false;
    this.notifyStatus("disconnected");
  }
  handleMessage(msg) {
    switch (msg.type) {
      case "snapshot": {
        this.playersMap.clear();
        const peers = {};
        for (const p of msg.players) {
          this.playersMap.set(p.playerId, { ...p, isBot: Boolean(p.isBot) });
          if (p.voiceJoined) {
            peers[p.playerId] = { joined: true, muted: p.voiceMuted };
          }
        }
        if (typeof msg.maxPlayers === "number") {
          this.maxPlayersValue = clampMaxPlayers(msg.maxPlayers, this.maxPlayersValue);
        }
        this.aiFillValue = msg.aiFill ? normalizeAiFillConfig(msg.aiFill, this.maxPlayersValue) : normalizeAiFillConfig(null, this.maxPlayersValue, this.aiFillValue);
        this.hostPlayerIdValue = msg.hostPlayerId;
        this.roomStateValue = msg.roomState;
        this.voiceState.peers = peers;
        this.notifyPlayers();
        this.notifyRoomState(msg.roomState);
        this.notifyAiFill();
        this.notifyHost();
        this.notifyVoice();
        break;
      }
      case "player_joined": {
        const wasPresent = this.playersMap.has(msg.player.playerId);
        const normalized = {
          ...msg.player,
          isBot: Boolean(msg.player.isBot)
        };
        this.playersMap.set(normalized.playerId, normalized);
        this.notifyPlayers();
        if (!wasPresent && normalized.isBot) {
          this.notifyBotSpawned(normalized);
        }
        break;
      }
      case "player_updated": {
        const existing = this.playersMap.get(msg.playerId);
        if (existing) {
          this.playersMap.set(msg.playerId, {
            ...existing,
            displayName: msg.displayName,
            avatarUrl: msg.avatarUrl,
            ...msg.avatarStyle !== void 0 ? { avatarStyle: msg.avatarStyle } : {},
            ...msg.avatarData !== void 0 ? { avatarData: msg.avatarData } : {}
          });
          this.notifyPlayers();
        }
        break;
      }
      case "player_left": {
        const existing = this.playersMap.get(msg.playerId);
        const wasBot = Boolean(msg.isBot ?? existing?.isBot);
        this.playersMap.delete(msg.playerId);
        this.pendingBotPatches.delete(msg.playerId);
        delete this.voiceState.peers[msg.playerId];
        const pc = this.peerConnections.get(msg.playerId);
        if (pc) {
          pc.close();
          this.peerConnections.delete(msg.playerId);
        }
        this.notifyPlayers();
        this.notifyVoice();
        if (wasBot) {
          if (existing) {
            this.notifyBotRemoved(msg.playerId, msg.reason, msg.replacedByPlayerId);
          }
        } else {
          this.notifyHumanLeft(msg.playerId);
        }
        break;
      }
      case "player_state": {
        const player = this.playersMap.get(msg.playerId);
        if (player) {
          player.state = { ...player.state, ...msg.patch };
          this.notifyPlayers();
        }
        break;
      }
      case "bot_state_batch": {
        let changed = false;
        for (const item of msg.updates) {
          const bot = this.playersMap.get(item.botId);
          if (bot && bot.isBot) {
            bot.state = { ...bot.state, ...item.patch };
            changed = true;
          }
        }
        if (changed) {
          this.notifyPlayers();
        }
        break;
      }
      case "ai_fill_updated": {
        this.aiFillValue = normalizeAiFillConfig(msg.aiFill, this.maxPlayersValue);
        this.notifyAiFill();
        break;
      }
      case "room_state": {
        this.roomStateValue = { ...this.roomStateValue, ...msg.patch };
        this.notifyRoomState(msg.patch);
        break;
      }
      case "host_changed": {
        this.hostPlayerIdValue = msg.hostPlayerId;
        for (const p of this.playersMap.values()) {
          p.isHost = !p.isBot && p.playerId === msg.hostPlayerId;
        }
        this.notifyPlayers();
        this.notifyHost();
        break;
      }
      case "event": {
        const handlers = this.eventListeners.get(msg.event);
        if (handlers) {
          for (const h of handlers) h(msg.payload, msg.fromPlayerId);
        }
        break;
      }
      case "voice_state": {
        const player = this.playersMap.get(msg.playerId);
        if (player) {
          player.voiceJoined = msg.joined;
          player.voiceMuted = msg.muted;
        }
        if (msg.joined) {
          const alreadyPeer = this.peerConnections.has(msg.playerId);
          this.voiceState.peers[msg.playerId] = { joined: true, muted: msg.muted };
          if (!alreadyPeer && this.voiceState.joined && this.voiceState.mode === "webrtc-p2p" && msg.playerId !== this.ctx.getPlayerId() && this.ctx.getPlayerId() < msg.playerId) {
            void this.initiateRtcOffer(msg.playerId);
          }
        } else {
          delete this.voiceState.peers[msg.playerId];
          const pc = this.peerConnections.get(msg.playerId);
          if (pc) {
            pc.close();
            this.peerConnections.delete(msg.playerId);
          }
        }
        this.notifyPlayers();
        this.notifyVoice();
        break;
      }
      case "rtc_signal": {
        void this.handleRtcSignal(msg.fromPlayerId, msg.signal);
        break;
      }
      case "pong": {
        this.latencyMsValue = Math.max(0, Date.now() - msg.ts);
        this.postDebugMeta();
        break;
      }
      case "error": {
        if (msg.botId && (msg.code === "room_full" || msg.code === "not_host")) {
          const rolledBack = this.playersMap.get(msg.botId);
          if (rolledBack && rolledBack.isBot) {
            this.playersMap.delete(msg.botId);
            this.pendingBotPatches.delete(msg.botId);
            this.notifyPlayers();
            this.notifyBotRemoved(msg.botId, msg.code);
          }
        }
        this.voiceState.error = msg.message;
        break;
      }
    }
  }
  getOrCreatePeerConnection(peerId) {
    let pc = this.peerConnections.get(peerId);
    if (pc) return pc;
    pc = new RTCPeerConnection({ iceServers: this.iceServers });
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }
    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.sendRaw({
          type: "rtc_signal",
          targetPlayerId: peerId,
          signal: { candidate: e.candidate }
        });
      }
    };
    pc.ontrack = (e) => {
      if (typeof Audio !== "undefined" && e.streams[0]) {
        const audio = new Audio();
        audio.srcObject = e.streams[0];
        audio.autoplay = true;
        void audio.play().catch(() => {
        });
      }
    };
    this.peerConnections.set(peerId, pc);
    return pc;
  }
  async initiateRtcOffer(peerId) {
    if (typeof RTCPeerConnection === "undefined") return;
    const pc = this.getOrCreatePeerConnection(peerId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.sendRaw({ type: "rtc_signal", targetPlayerId: peerId, signal: { sdp: offer } });
  }
  async handleRtcSignal(fromPeerId, raw) {
    if (typeof RTCPeerConnection === "undefined" || !this.voiceState.joined) return;
    const signal = raw;
    const pc = this.getOrCreatePeerConnection(fromPeerId);
    if (signal.sdp) {
      await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      if (signal.sdp.type === "offer") {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.sendRaw({ type: "rtc_signal", targetPlayerId: fromPeerId, signal: { sdp: answer } });
      }
    } else if (signal.candidate) {
      await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
    }
  }
  notifyPlayers() {
    const snapshot = this.players;
    for (const cb of this.playersListeners) cb(snapshot);
    this.postDebugMeta();
  }
  notifyRoomState(patch) {
    for (const cb of this.roomStateListeners) cb(this.roomStateValue, patch);
  }
  notifyHost() {
    for (const cb of this.hostListeners) cb(this.hostPlayerIdValue, this.isHost);
    this.postDebugMeta();
  }
  notifyAiFill() {
    const cfg = this.aiFill;
    for (const cb of this.aiFillListeners) cb(cfg);
  }
  notifyStatus(status) {
    this.lastStatusValue = status;
    for (const cb of this.statusListeners) cb(status);
    this.postDebugMeta();
  }
  notifyVoice() {
    const snap = this.voice.getState();
    for (const cb of this.voiceListeners) cb(snap);
  }
  notifyBotSpawned(bot) {
    for (const cb of this.botSpawnListeners) cb(bot);
  }
  notifyBotRemoved(botId, reason, replacedByPlayerId) {
    for (const cb of this.botRemoveListeners) cb(botId, reason, replacedByPlayerId);
  }
  notifyHumanLeft(playerId) {
    for (const cb of this.humanLeaveListeners) cb(playerId);
  }
};

// src/client.ts
function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const buf = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}
function detectPwaPlatform() {
  if (typeof window !== "undefined") {
    const win = window;
    const injectedCfg = win.IUIU_CONFIG;
    if (injectedCfg?.platformTag) return injectedCfg.platformTag;
    if (typeof window.location?.hostname === "string" && /\.discordsays\.com$/i.test(window.location.hostname)) {
      return "discord-activity";
    }
    if (win.Telegram?.WebApp?.initData) {
      return "telegram-miniapp";
    }
    if (win.liff) return "line-liff";
    if (win.FBInstant) return "meta-instant";
    if (win.PokiSDK) return "poki";
    if (win.CrazyGames) return "crazygames";
    if (win.ytgame) return "youtube-playables";
    if (win.YaGames) return "yandex-games";
    if (win.tap) return "taptap-h5";
    if (win.xdPlay) return "taptap-play";
    if (win.toy || win.ToySDK) return "bilibili-toy";
    if (win.xhs?.miniTool) return "xiaohongshu-tool";
  }
  if (typeof navigator === "undefined") return "server";
  const ua = navigator.userAgent.toLowerCase();
  const standalone = typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)")?.matches || navigator.standalone === true);
  if (/iphone|ipad|ipod/.test(ua)) return standalone ? "ios-pwa" : "ios-web";
  if (/android/.test(ua)) return standalone ? "android-pwa" : "android-web";
  return standalone ? "desktop-pwa" : "desktop-web";
}
function detectLocale() {
  if (typeof navigator === "undefined") return "en";
  return (navigator.language || "en").slice(0, 12);
}
function detectReferrer() {
  if (typeof document === "undefined" || !document.referrer) return "";
  return document.referrer.slice(0, 200);
}
function createShortId(prefix) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}
var memoryStorage = /* @__PURE__ */ new Map();
function sanitizeDebugToken(raw, maxLen) {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._-]/g, "").slice(0, maxLen);
  return cleaned || null;
}
function readUrlDebugContext() {
  if (typeof window === "undefined" || typeof window.location?.search !== "string") {
    return { active: false, slot: null, storageNamespace: null, roomCode: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const active = params.get("iuiu_debug") === "1";
    const slot = sanitizeDebugToken(params.get("iuiu_slot"), 32);
    const explicitNs = sanitizeDebugToken(params.get("iuiu_ns"), 64);
    const storageNamespace = explicitNs || (slot ? `slot_${slot}` : null);
    const rawRoom = params.get("iuiu_room") || (active ? params.get("room") : null);
    const roomCode = rawRoom ? rawRoom.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12) || null : null;
    return { active, slot, storageNamespace, roomCode };
  } catch {
    return { active: false, slot: null, storageNamespace: null, roomCode: null };
  }
}
function readStore(key) {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
  }
  return memoryStorage.get(key) ?? null;
}
function writeStore(key, value) {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
      return;
    }
  } catch {
  }
  if (value === null) memoryStorage.delete(key);
  else memoryStorage.set(key, value);
}
function getChannelInfraDriver() {
  if (typeof window === "undefined") return null;
  const win = window;
  const driver = win.iuiu?.channel?.infra;
  return driver && typeof driver === "object" ? driver : null;
}
var IuiuGameClient = class {
  projectId;
  publishableKey;
  endpoint;
  storageNamespace;
  debug;
  autoGuest;
  sessionStorageKey;
  anonStorageKey;
  debugContextValue;
  analyticsAutoFlushMs;
  analyticsMaxBatchSize;
  analyticsAppVersion;
  session = null;
  sessionPromise = null;
  authListeners = /* @__PURE__ */ new Set();
  analyticsSessionId;
  analyticsSessionStartMs = null;
  analyticsQueue = [];
  analyticsFlushTimer = null;
  analyticsLifecycleBound = false;
  analyticsLevelTimers = /* @__PURE__ */ new Map();
  analyticsSuperProps = {};
  constructor(config) {
    relayOAuthPopupResultIfPresent();
    this.projectId = config.projectId;
    this.publishableKey = config.publishableKey;
    const isDiscordActivityProxy = typeof window !== "undefined" && typeof window.location?.hostname === "string" && /\.discordsays\.com$/i.test(window.location.hostname);
    const defaultOrigin = typeof window !== "undefined" && window.location?.origin ? isDiscordActivityProxy ? `${window.location.origin}/.proxy` : window.location.origin : "https://11i.xyz";
    const resolvedEndpoint = isDiscordActivityProxy ? `${window.location.origin}/.proxy` : config.endpoint || defaultOrigin;
    this.endpoint = resolvedEndpoint.replace(/\/$/, "");
    this.autoGuest = config.autoGuest ?? true;
    const urlDebug = readUrlDebugContext();
    const effectiveNamespace = config.storageNamespace || urlDebug.storageNamespace || "";
    this.storageNamespace = effectiveNamespace;
    this.debugContextValue = {
      ...urlDebug,
      storageNamespace: effectiveNamespace || null
    };
    const debugCtx = this.debugContextValue;
    this.debug = {
      getContext: () => ({ ...debugCtx }),
      get active() {
        return debugCtx.active;
      },
      get slot() {
        return debugCtx.slot;
      },
      get roomCode() {
        return debugCtx.roomCode;
      },
      onRoomSync: (cb) => {
        if (typeof window === "undefined") return () => {
        };
        const handler = (event) => {
          if (!debugCtx.active || event.source !== window.parent) return;
          const msg = event.data;
          if (msg && msg.type === "iuiu:debug_room_sync" && typeof msg.roomCode === "string") {
            const code = msg.roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
            if (code) {
              debugCtx.roomCode = code;
              cb(code);
            }
          }
        };
        window.addEventListener("message", handler);
        return () => window.removeEventListener("message", handler);
      }
    };
    const ns = effectiveNamespace ? `:${effectiveNamespace}` : "";
    this.sessionStorageKey = `iuiu:session:${this.projectId}${ns}`;
    this.anonStorageKey = `iuiu:anon:${this.projectId}${ns}`;
    this.analyticsAutoFlushMs = config.analytics?.autoFlushMs ?? 5e3;
    this.analyticsMaxBatchSize = Math.max(1, Math.min(50, config.analytics?.maxBatchSize ?? 10));
    this.analyticsAppVersion = config.analytics?.appVersion ?? "";
    this.analyticsSessionId = createShortId("ses");
    if (config.initialSession?.token && config.initialSession?.player) {
      this.session = config.initialSession;
      writeStore(this.sessionStorageKey, JSON.stringify(config.initialSession));
    } else {
      const cached = readStore(this.sessionStorageKey);
      if (cached) {
        try {
          this.session = JSON.parse(cached);
        } catch {
          writeStore(this.sessionStorageKey, null);
        }
      }
    }
  }
  setSession(next) {
    this.session = next;
    writeStore(this.sessionStorageKey, next ? JSON.stringify(next) : null);
    for (const cb of this.authListeners) cb(next?.player ?? null);
  }
  async request(path, init = {}) {
    const requireAuth = init.requireAuth ?? true;
    let token = this.session?.token;
    if (requireAuth && !token && this.autoGuest) {
      const s = await this.auth.ensureSession();
      token = s.token;
    }
    const headers = new Headers(init.headers);
    const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
    if (!isFormData && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    headers.set("x-iuiu-project", this.projectId);
    headers.set("x-iuiu-key", this.publishableKey);
    if (token) {
      headers.set("authorization", `Bearer ${token}`);
    }
    const response = await fetch(`${this.endpoint}${path}`, {
      ...init,
      headers
    });
    if (response.status === 401 && requireAuth && this.autoGuest) {
      this.setSession(null);
      const fresh = await this.auth.ensureSession();
      headers.set("authorization", `Bearer ${fresh.token}`);
      const retry = await fetch(`${this.endpoint}${path}`, { ...init, headers });
      if (!retry.ok) {
        const body = await retry.text();
        throw new Error(`iuiu API ${retry.status}: ${body}`);
      }
      return await retry.json();
    }
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`iuiu API ${response.status}: ${body}`);
    }
    return await response.json();
  }
  auth = {
    /** Automatically restores or creates an anonymous guest session with zero friction. */
    ensureSession: async (opts) => {
      if (this.session) return this.session;
      if (this.sessionPromise) return this.sessionPromise;
      const infra = getChannelInfraDriver();
      if (infra?.ensureSession) {
        this.sessionPromise = (async () => {
          const res = await infra.ensureSession();
          this.setSession(res);
          return res;
        })().finally(() => {
          this.sessionPromise = null;
        });
        return this.sessionPromise;
      }
      this.sessionPromise = (async () => {
        const res = await this.request("/api/v1/auth/guest", {
          method: "POST",
          requireAuth: false,
          body: JSON.stringify({ displayName: opts?.displayName })
        });
        this.setSession(res);
        return res;
      })().finally(() => {
        this.sessionPromise = null;
      });
      return this.sessionPromise;
    },
    getMe: async () => {
      const data = await this.request("/api/v1/auth/me", {
        method: "GET"
      });
      if (this.session) {
        this.setSession({ ...this.session, player: data.player });
      }
      return data.player;
    },
    getCachedPlayer: () => this.session?.player ?? null,
    /** Return the current cached session (token + player) if signed in. */
    getSession: () => this.session ? { ...this.session } : null,
    /** Hydrate an existing session (e.g. bridged from a host frame) without re-minting a guest. */
    hydrateSession: (session) => {
      this.setSession(session);
      return session.player;
    },
    updateProfile: async (patch) => {
      const data = await this.request("/api/v1/auth/me", {
        method: "PATCH",
        body: JSON.stringify(patch)
      });
      if (this.session) {
        this.setSession({ ...this.session, player: data.player });
      }
      return data.player;
    },
    upgradeAccount: async (input) => {
      const data = await this.request("/api/v1/auth/upgrade", {
        method: "POST",
        body: JSON.stringify(input)
      });
      if (this.session) {
        this.setSession({ ...this.session, player: data.player });
      }
      return data.player;
    },
    /** Lists built-in zero-config third-party login providers (Google, GitHub, Discord, Apple) enabled for this game. */
    getProviders: async () => {
      return this.request("/api/v1/auth/providers", {
        method: "GET",
        requireAuth: false
      });
    },
    /** Lists third-party identities currently linked to the signed-in player. */
    getIdentities: async () => {
      const data = await this.request("/api/v1/auth/identities", {
        method: "GET"
      });
      return data.identities;
    },
    /** Unlinks a third-party identity from the current player (requires at least one remaining identity). */
    unlinkProvider: async (provider) => {
      const data = await this.request(
        `/api/v1/auth/identities/${encodeURIComponent(provider)}`,
        { method: "DELETE" }
      );
      return data.identities;
    },
    /** Starts a zero-config built-in OAuth transaction (advanced/low-level helper). */
    startOAuth: async (provider, options = {}) => {
      const intent = options.intent ?? "signin";
      if (intent === "link" && !this.session) {
        await this.auth.ensureSession();
      }
      const clientOrigin = typeof window !== "undefined" && window.location?.origin ? window.location.origin : this.endpoint;
      const mode = options.mode ?? "popup";
      const returnUrl = mode === "redirect" ? options.returnUrl || (typeof window !== "undefined" ? window.location.href : `${clientOrigin}/`) : void 0;
      return this.request("/api/v1/auth/oauth/start", {
        method: "POST",
        requireAuth: intent === "link",
        body: JSON.stringify({
          provider,
          mode,
          intent,
          linkGuest: options.linkGuest ?? true,
          clientOrigin,
          returnUrl
        })
      });
    },
    /** Exchanges a one-time OAuth code or pollToken for a verified player session. */
    exchangeOAuth: async (input) => {
      const data = await this.request("/api/v1/auth/oauth/exchange", {
        method: "POST",
        requireAuth: false,
        body: JSON.stringify(input)
      });
      if (data.status === "pending") {
        return { status: "pending" };
      }
      this.setSession({ token: data.token, player: data.player });
      return data;
    },
    /**
     * Completes a redirect-mode OAuth login if `?iuiu_auth_code=...&iuiu_auth_state=...` is present in the URL.
     * Automatically cleans the query parameters via `history.replaceState`.
     */
    completeRedirectSignIn: async () => {
      if (typeof window === "undefined" || !window.location?.search) return null;
      const url = new URL(window.location.href);
      if (url.searchParams.get("iuiu_auth_popup") === "1") return null;
      const code = url.searchParams.get("iuiu_auth_code");
      const state = url.searchParams.get("iuiu_auth_state");
      const authError = url.searchParams.get("iuiu_auth_error");
      if (!code && !authError) return null;
      url.searchParams.delete("iuiu_auth_code");
      url.searchParams.delete("iuiu_auth_state");
      url.searchParams.delete("iuiu_auth_provider");
      url.searchParams.delete("iuiu_auth_error");
      try {
        window.history.replaceState({}, "", url.toString());
      } catch {
      }
      if (authError) {
        throw new Error(authError);
      }
      if (!code || !state) return null;
      const exchanged = await this.auth.exchangeOAuth({ state, code });
      if ("status" in exchanged && exchanged.status === "pending") {
        return null;
      }
      return exchanged;
    },
    /**
     * One-line built-in third-party login (Google, GitHub, Discord, Apple) with zero developer OAuth config.
     * Automatically upgrades an active guest session in-place so cloud saves, scores, friends & IAP stay intact.
     */
    signInWithProvider: async (provider, options = {}) => {
      const mode = options.mode ?? "popup";
      const timeoutMs = Math.max(1e4, options.timeoutMs ?? 18e4);
      let popup = null;
      if (mode === "popup" && typeof window !== "undefined") {
        const w = 460;
        const h = 660;
        const left = Math.max(0, Math.round((window.screenX || 0) + ((window.outerWidth || 1024) - w) / 2));
        const top = Math.max(0, Math.round((window.screenY || 0) + ((window.outerHeight || 768) - h) / 2));
        popup = window.open(
          "about:blank",
          `iuiu_oauth_${provider}`,
          `width=${w},height=${h},left=${left},top=${top},popup=yes,resizable=yes,scrollbars=yes`
        );
      }
      let start;
      try {
        start = await this.auth.startOAuth(provider, {
          ...options,
          mode: mode === "popup" && !popup && options.fallbackToRedirect ? "redirect" : mode
        });
      } catch (err) {
        if (popup && !popup.closed) {
          try {
            popup.close();
          } catch {
          }
        }
        throw err;
      }
      if (start.mode === "redirect") {
        if (typeof window !== "undefined") {
          window.location.assign(start.authorizeUrl);
        }
        return new Promise(() => {
        });
      }
      if (!popup) {
        throw new Error(
          "Sign-in popup was blocked by the browser. Allow popups or pass { mode: 'redirect' }."
        );
      }
      try {
        popup.location.href = start.authorizeUrl;
      } catch {
        const reopened = window.open(start.authorizeUrl, `iuiu_oauth_${provider}`, "width=460,height=660");
        if (reopened) popup = reopened;
      }
      const expectedOrigin = new URL(this.endpoint).origin;
      return await new Promise((resolve, reject) => {
        let settled = false;
        let pollInFlight = false;
        let closedGraceChecks = 0;
        let pollTimer = null;
        let timeoutTimer = null;
        let channel = null;
        const cleanup = () => {
          if (pollTimer) clearInterval(pollTimer);
          if (timeoutTimer) clearTimeout(timeoutTimer);
          if (typeof window !== "undefined") {
            window.removeEventListener("message", onMessage);
          }
          if (channel) {
            try {
              channel.close();
            } catch {
            }
          }
        };
        const finishResolve = (res) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(res);
        };
        const finishReject = (err) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        };
        const handleCallbackPayload = async (msg) => {
          if (settled || !msg || msg.type !== "iuiu:oauth_result" || msg.state !== start.state) {
            return;
          }
          if (msg.error) {
            finishReject(new Error(msg.error));
            return;
          }
          if (!msg.code) return;
          try {
            const exchanged = await this.auth.exchangeOAuth({ state: start.state, code: msg.code });
            if (!("status" in exchanged && exchanged.status === "pending")) {
              finishResolve(exchanged);
            }
          } catch (err) {
            finishReject(err instanceof Error ? err : new Error("OAuth code exchange failed"));
          }
        };
        const onMessage = (event) => {
          if (event.origin !== expectedOrigin) return;
          void handleCallbackPayload(
            event.data
          );
        };
        if (typeof window !== "undefined") {
          window.addEventListener("message", onMessage);
          if (typeof BroadcastChannel !== "undefined") {
            try {
              channel = new BroadcastChannel(`iuiu_oauth_${start.state}`);
              channel.onmessage = (ev) => {
                void handleCallbackPayload(ev.data);
              };
            } catch {
              channel = null;
            }
          }
        }
        const pollOnce = async () => {
          if (settled || pollInFlight) return;
          pollInFlight = true;
          try {
            const exchanged = await this.auth.exchangeOAuth({
              state: start.state,
              pollToken: start.pollToken
            });
            if (!("status" in exchanged && exchanged.status === "pending")) {
              finishResolve(exchanged);
              return;
            }
            if (popup && popup.closed) {
              closedGraceChecks += 1;
              if (closedGraceChecks >= 4) {
                finishReject(new Error("Sign-in window was closed before completing."));
              }
            }
          } catch (err) {
            finishReject(err instanceof Error ? err : new Error("Sign-in failed"));
          } finally {
            pollInFlight = false;
          }
        };
        pollTimer = setInterval(() => {
          void pollOnce();
        }, 1200);
        timeoutTimer = setTimeout(() => {
          if (popup && !popup.closed) {
            try {
              popup.close();
            } catch {
            }
          }
          finishReject(new Error("Sign-in timed out. Please try again."));
        }, timeoutMs);
      });
    },
    /** Links an additional third-party provider (Google, GitHub, Discord, Apple) to the active player account. */
    linkProvider: async (provider, options = {}) => {
      return this.auth.signInWithProvider(provider, { ...options, intent: "link" });
    },
    onAuthChange: (cb) => {
      this.authListeners.add(cb);
      cb(this.session?.player ?? null);
      return () => {
        this.authListeners.delete(cb);
      };
    },
    signOut: () => {
      this.setSession(null);
    }
  };
  avatars = {
    styles: AVATAR_STYLES,
    allStyles: ALL_AVATAR_STYLES,
    presets: AVATAR_PRESET_SEEDS,
    getUrl: (seed, style = "pixel") => generateAvatarDataUrl(seed, style),
    resolveUrl: (source, fallbackSeed = "player", fallbackStyle = "pixel") => resolveAvatarUrl(source, fallbackSeed, fallbackStyle),
    /**
     * Read game-defined custom avatar JSON for a given player/entry/friend/message,
     * or for the currently signed-in player when called with no arguments.
     */
    getData: (source) => readAvatarData(source === void 0 ? this.session?.player : source),
    /**
     * Switch the current player to a built-in deterministic SVG avatar.
     * Clears any previously stored custom preview URL and custom avatar JSON unless style is "custom".
     */
    setMine: async (seed, style = "pixel") => {
      const patch = {
        avatarSeed: seed,
        avatarStyle: style
      };
      if (isBuiltInAvatarStyle(style)) {
        patch.avatarUrl = null;
        patch.avatarData = null;
      }
      return this.auth.updateProfile(patch);
    },
    /**
     * Persist a game-level custom avatar JSON payload (and optional preview image URL)
     * for the current player. Automatically propagates to leaderboards, friends, chat, and live rooms.
     */
    setCustom: async (input) => {
      const patch = {
        avatarStyle: input.style ?? "custom",
        avatarData: input.data
      };
      if (input.previewUrl !== void 0) {
        patch.avatarUrl = input.previewUrl;
      }
      return this.auth.updateProfile(patch);
    },
    /**
     * Shallow-merge a partial JSON patch into the current player's custom avatarData
     * (e.g. equipping a new hat or changing tint color without rewriting the full schema).
     */
    patchData: async (patch, options = {}) => {
      const currentPlayer = this.session?.player ?? (await this.auth.ensureSession()).player;
      const existing = readAvatarData(currentPlayer) ?? {};
      const merged = { ...existing, ...patch };
      return this.avatars.setCustom({
        data: merged,
        ...options.previewUrl !== void 0 ? { previewUrl: options.previewUrl } : {}
      });
    },
    /**
     * Upload a custom rendered avatar preview image (Blob, File, or data:image/* string)
     * to Global Edge Storage and optionally apply it (with optional avatarData JSON) in one step.
     */
    uploadImage: async (input, options = {}) => {
      const apply = options.apply ?? true;
      let res;
      if (typeof input === "string") {
        res = await this.request("/api/v1/avatars/upload", {
          method: "POST",
          body: JSON.stringify({
            dataUrl: input,
            mimeType: options.mimeType,
            apply,
            ...options.avatarData !== void 0 ? { avatarData: options.avatarData } : {}
          })
        });
      } else {
        const form = new FormData();
        const filename = options.filename || (typeof File !== "undefined" && input instanceof File && input.name ? input.name : "avatar.png");
        form.append("file", input, filename);
        form.append("apply", apply ? "true" : "false");
        if (options.avatarData !== void 0) {
          form.append("avatarData", JSON.stringify(options.avatarData));
        }
        res = await this.request("/api/v1/avatars/upload", {
          method: "POST",
          body: form
        });
      }
      if (res.player && this.session) {
        this.setSession({ ...this.session, player: res.player });
      }
      return res;
    },
    /** Clear custom avatar JSON and preview image, restoring a built-in deterministic SVG style. */
    clearCustom: async (fallback) => {
      const current = this.session?.player;
      const fallbackStyle = fallback?.style ?? (isBuiltInAvatarStyle(current?.avatarStyle) ? current.avatarStyle : "pixel");
      return this.auth.updateProfile({
        ...fallback?.seed ? { avatarSeed: fallback.seed } : {},
        avatarStyle: fallbackStyle,
        avatarUrl: null,
        avatarData: null
      });
    }
  };
  leaderboards = {
    /** Issue a short-lived signed run token before a match starts (anti-cheat duration verification). */
    startRun: async (board = "global") => {
      const infra = getChannelInfraDriver();
      if (infra && infra.canCallIuiuBackend === false) {
        const now = Date.now();
        const runId = `native_${infra.provider}_${now}`;
        return {
          runId,
          token: runId,
          board,
          startedAt: now,
          expiresAt: now + 36e5
        };
      }
      return this.request(
        `/api/v1/leaderboards/${encodeURIComponent(board)}/runs`,
        { method: "POST", body: JSON.stringify({}) }
      );
    },
    submit: async (board = "global", score, options = {}) => {
      const infra = getChannelInfraDriver();
      if (infra?.submitScore) {
        return infra.submitScore(score, board, options);
      }
      return this.request(
        `/api/v1/leaderboards/${encodeURIComponent(board)}/scores`,
        {
          method: "POST",
          body: JSON.stringify({
            score,
            runToken: options.runToken,
            metadata: options.metadata ?? {}
          })
        }
      );
    },
    getTop: async (board = "global", options = {}) => {
      const infra = getChannelInfraDriver();
      if (infra?.getLeaderboard) {
        return infra.getLeaderboard(board, options);
      }
      const params = new URLSearchParams({
        scope: options.scope ?? "all",
        limit: String(options.limit ?? 20)
      });
      return this.request(
        `/api/v1/leaderboards/${encodeURIComponent(board)}?${params.toString()}`,
        { method: "GET" }
      );
    }
  };
  friends = {
    createInvite: async () => {
      return this.request("/api/v1/friends/invites", {
        method: "POST",
        body: JSON.stringify({})
      });
    },
    acceptInvite: async (code) => {
      return this.request("/api/v1/friends/accept", {
        method: "POST",
        body: JSON.stringify({ code })
      });
    },
    list: async () => {
      const data = await this.request("/api/v1/friends", {
        method: "GET"
      });
      return data.friends;
    }
  };
  rooms = {
    listPublic: async () => {
      const data = await this.request("/api/v1/rooms", {
        method: "GET"
      });
      return data.rooms;
    },
    create: async (options = {}, joinOptions = {}) => {
      await this.auth.ensureSession();
      const created = await this.request("/api/v1/rooms", {
        method: "POST",
        body: JSON.stringify(options)
      });
      return this.rooms.join(created.room.roomCode, joinOptions);
    },
    join: async (roomCode, options = {}) => {
      const session = await this.auth.ensureSession();
      const room = new GameRoomClient(
        roomCode,
        {
          endpoint: this.endpoint,
          projectId: this.projectId,
          publishableKey: this.publishableKey,
          getToken: async () => (await this.auth.ensureSession()).token,
          getPlayerId: () => this.session?.player.id ?? session.player.id,
          requestVoiceToken: (code) => this.request(
            `/api/v1/rooms/${encodeURIComponent(code)}/voice/token`,
            { method: "POST", body: JSON.stringify({}) }
          )
        },
        options
      );
      await room.connect();
      return room;
    },
    quickMatch: async (options = {}) => {
      const rooms = await this.rooms.listPublic();
      const open = rooms.find((r) => r.playerCount < r.maxPlayers);
      const joinOpts = {
        initialPlayerState: options.initialPlayerState,
        stateThrottleMs: options.stateThrottleMs,
        autoReconnect: options.autoReconnect
      };
      if (open) {
        return this.rooms.join(open.roomCode, joinOpts);
      }
      const createOpts = {
        name: options.name,
        maxPlayers: options.maxPlayers,
        isPublic: true,
        roomCode: options.roomCode,
        aiFill: options.aiFill,
        metadata: options.metadata,
        initialState: options.initialState
      };
      return this.rooms.create(createOpts, joinOpts);
    }
  };
  storage = {
    /** List all Cloud Save slots belonging to the signed-in player. */
    list: async () => {
      const infra = getChannelInfraDriver();
      if (infra?.listProgress) return infra.listProgress();
      const res = await this.request("/api/v1/storage", { method: "GET" });
      return res.slots;
    },
    /** Read a Cloud Save JSON slot (e.g. "progress", "inventory"). */
    get: async (slot = "default") => {
      const infra = getChannelInfraDriver();
      if (infra?.loadProgress) return infra.loadProgress(slot);
      return this.request(`/api/v1/storage/${encodeURIComponent(slot)}`, {
        method: "GET"
      });
    },
    /** Overwrite a Cloud Save slot with optional optimistic version check. */
    set: async (slot, data, options) => {
      const infra = getChannelInfraDriver();
      if (infra?.saveProgress) {
        return infra.saveProgress(slot, data, { expectedVersion: options?.expectedVersion, merge: false });
      }
      return this.request(`/api/v1/storage/${encodeURIComponent(slot)}`, {
        method: "PUT",
        body: JSON.stringify({ data, expectedVersion: options?.expectedVersion, merge: false })
      });
    },
    /** Merge partial keys into an existing Cloud Save slot server-side. */
    patch: async (slot, partial, options) => {
      const infra = getChannelInfraDriver();
      if (infra?.saveProgress) {
        return infra.saveProgress(slot, partial, { expectedVersion: options?.expectedVersion, merge: true });
      }
      return this.request(`/api/v1/storage/${encodeURIComponent(slot)}`, {
        method: "PUT",
        body: JSON.stringify({ data: partial, expectedVersion: options?.expectedVersion, merge: true })
      });
    },
    delete: async (slot) => {
      const infra = getChannelInfraDriver();
      if (infra?.deleteProgress) {
        await infra.deleteProgress(slot);
        return;
      }
      await this.request(`/api/v1/storage/${encodeURIComponent(slot)}`, {
        method: "DELETE"
      });
    }
  };
  config = {
    /** Fetch all live Remote Config tuning flags for this project. */
    getAll: async () => {
      const infra = getChannelInfraDriver();
      if (infra?.getConfig) {
        const values = await infra.getConfig() ?? {};
        return { values, count: Object.keys(values).length };
      }
      return this.request("/api/v1/config", { method: "GET", requireAuth: false });
    },
    /** Fetch a single Remote Config value with a typed fallback. */
    get: async (key, fallback) => {
      const infra = getChannelInfraDriver();
      if (infra?.getConfig) {
        return await infra.getConfig(key, fallback);
      }
      const res = await this.config.getAll();
      return key in res.values ? res.values[key] : fallback;
    }
  };
  push = {
    isSupported: () => {
      return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    },
    getConfig: async () => {
      return this.request("/api/v1/push/vapid-key", {
        method: "GET",
        requireAuth: false
      });
    },
    /** Register a browser PWA PushSubscription using the project's VAPID public key. */
    subscribe: async (options) => {
      if (!this.push.isSupported()) {
        throw new Error("Web Push is not supported in this browser context (HTTPS or localhost PWA required).");
      }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        throw new Error(`Notification permission was ${perm}`);
      }
      const cfg = await this.push.getConfig();
      if (!cfg.enabled || !cfg.vapidPublicKey) {
        throw new Error("Web Push is disabled for this project.");
      }
      const swUrl = options?.serviceWorkerUrl || cfg.serviceWorkerUrl;
      const registration = await navigator.serviceWorker.register(swUrl, { scope: "/" });
      await navigator.serviceWorker.ready;
      let sub = await registration.pushManager.getSubscription();
      if (!sub) {
        sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(cfg.vapidPublicKey)
        });
      }
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Browser returned an incomplete PushSubscription");
      }
      await this.push.registerSubscription({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        platform: detectPwaPlatform(),
        tags: options?.tags ?? []
      });
      return { subscribed: true, endpoint: json.endpoint };
    },
    /** Directly register a PushSubscription payload (also useful for custom SW or headless verification). */
    registerSubscription: async (input) => {
      return this.request("/api/v1/push/subscribe", {
        method: "POST",
        body: JSON.stringify(input)
      });
    },
    unsubscribe: async (endpoint) => {
      await this.request("/api/v1/push/subscribe", {
        method: "DELETE",
        body: JSON.stringify({ endpoint })
      });
    },
    /** Send an instant PWA push invite to a friend's subscribed device(s). */
    notifyFriend: async (targetPlayerId, options) => {
      return this.request("/api/v1/push/notify-friend", {
        method: "POST",
        body: JSON.stringify({ targetPlayerId, ...options })
      });
    }
  };
  chat = {
    getHistory: async (channel = "world", options) => {
      const limit = options?.limit ?? 40;
      const res = await this.request(
        `/api/v1/chat/${encodeURIComponent(channel)}/messages?limit=${limit}`,
        { method: "GET" }
      );
      return res.messages;
    },
    send: async (channel = "world", content) => {
      const res = await this.request(
        `/api/v1/chat/${encodeURIComponent(channel)}/messages`,
        { method: "POST", body: JSON.stringify({ content }) }
      );
      return res.message;
    }
  };
  getAnalyticsDistinctId() {
    if (this.session?.player?.id) return this.session.player.id;
    let anon = readStore(this.anonStorageKey);
    if (!anon) {
      anon = createShortId("anon");
      writeStore(this.anonStorageKey, anon);
    }
    return anon;
  }
  scheduleAnalyticsFlush() {
    if (this.analyticsAutoFlushMs <= 0 || this.analyticsFlushTimer) return;
    this.analyticsFlushTimer = setTimeout(() => {
      this.analyticsFlushTimer = null;
      void this.analytics.flush().catch(() => {
      });
    }, this.analyticsAutoFlushMs);
  }
  bindAnalyticsLifecycle() {
    if (this.analyticsLifecycleBound || typeof window === "undefined") return;
    this.analyticsLifecycleBound = true;
    const flushKeepalive = () => {
      void this.analytics.flush({ keepalive: true }).catch(() => {
      });
    };
    if (typeof window.addEventListener === "function") {
      window.addEventListener("pagehide", flushKeepalive);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flushKeepalive();
      });
    }
  }
  analytics = {
    /** Current gameplay session identifier (`ses_...`). */
    getSessionId: () => this.analyticsSessionId,
    /** Number of queued events waiting for the next batch flush. */
    getQueueLength: () => this.analyticsQueue.length,
    /** Register super properties merged into every subsequent tracked event (PostHog style). */
    register: (properties) => {
      Object.assign(this.analyticsSuperProps, properties);
    },
    /** Non-blocking event capture queued into edge batches (flushes automatically). */
    track: (event, properties, opts) => {
      const name = String(event || "").trim();
      if (!name) return;
      this.bindAnalyticsLifecycle();
      const item = {
        event: name,
        distinctId: this.getAnalyticsDistinctId(),
        sessionId: this.analyticsSessionId,
        properties: { ...this.analyticsSuperProps, ...properties ?? {} },
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        platform: detectPwaPlatform(),
        locale: detectLocale(),
        referrer: detectReferrer(),
        appVersion: this.analyticsAppVersion
      };
      if (this.analyticsQueue.length >= 200) {
        this.analyticsQueue.shift();
      }
      this.analyticsQueue.push(item);
      if (opts?.immediate || this.analyticsQueue.length >= this.analyticsMaxBatchSize) {
        void this.analytics.flush().catch(() => {
        });
      } else {
        this.scheduleAnalyticsFlush();
      }
    },
    /** Attach or update persistent player profile attributes (`$set`). */
    identify: async (properties) => {
      return this.request("/api/v1/analytics/identify", {
        method: "POST",
        requireAuth: false,
        body: JSON.stringify({
          distinctId: this.getAnalyticsDistinctId(),
          properties: properties ?? {}
        })
      });
    },
    /** Start a new gameplay session, emit `$session_start`, and bind pagehide flush listeners. */
    startSession: (properties) => {
      if (this.analyticsSessionStartMs !== null) {
        this.analyticsSessionId = createShortId("ses");
      }
      this.analyticsSessionStartMs = Date.now();
      this.bindAnalyticsLifecycle();
      this.analytics.track("$session_start", properties);
      return this.analyticsSessionId;
    },
    /** End the current gameplay session, emit `$session_end` with `duration_sec`, and flush immediately. */
    endSession: async (properties) => {
      const durationSec = this.analyticsSessionStartMs ? Math.max(0, Math.round((Date.now() - this.analyticsSessionStartMs) / 1e3)) : 0;
      this.analyticsSessionStartMs = null;
      this.analytics.track("$session_end", { duration_sec: durationSec, ...properties ?? {} });
      await this.analytics.flush({ keepalive: true }).catch(() => {
      });
    },
    /** Helper: emit `level_start` and begin local duration tracking for this level. */
    levelStart: (level, properties) => {
      this.analyticsLevelTimers.set(String(level), Date.now());
      this.analytics.track("level_start", { level, ...properties ?? {} });
    },
    /** Helper: emit `level_complete` with automatic `duration_ms` if `levelStart` was called. */
    levelComplete: (level, properties) => {
      const key = String(level);
      const started = this.analyticsLevelTimers.get(key);
      this.analyticsLevelTimers.delete(key);
      const durationProps = started ? { duration_ms: Math.max(0, Date.now() - started) } : {};
      this.analytics.track("level_complete", { level, ...durationProps, ...properties ?? {} });
    },
    /** Helper: emit `level_fail` with optional `reason` and automatic `duration_ms`. */
    levelFail: (level, reason, properties) => {
      const key = String(level);
      const started = this.analyticsLevelTimers.get(key);
      this.analyticsLevelTimers.delete(key);
      const durationProps = started ? { duration_ms: Math.max(0, Date.now() - started) } : {};
      const reasonProps = reason ? { reason } : {};
      this.analytics.track("level_fail", { level, ...reasonProps, ...durationProps, ...properties ?? {} });
    },
    /** Flush queued telemetry events to the edge capture endpoint immediately. */
    flush: async (opts) => {
      if (this.analyticsFlushTimer) {
        clearTimeout(this.analyticsFlushTimer);
        this.analyticsFlushTimer = null;
      }
      if (this.analyticsQueue.length === 0) {
        return { accepted: 0, rejected: 0 };
      }
      const batch = this.analyticsQueue.splice(0, 50);
      const infra = getChannelInfraDriver();
      if (infra?.captureEvents) {
        return infra.captureEvents(batch);
      }
      try {
        return await this.request("/api/v1/analytics/capture", {
          method: "POST",
          requireAuth: false,
          keepalive: opts?.keepalive,
          body: JSON.stringify({ events: batch })
        });
      } catch (err) {
        if (!opts?.keepalive) {
          this.analyticsQueue.unshift(...batch);
          if (this.analyticsQueue.length > 200) {
            this.analyticsQueue.length = 200;
          }
        }
        throw err;
      }
    }
  };
  // ============================================================================
  // Unified In-App Purchases (Web Stripe/PayPal/USDC/Sandbox + TG Stars + Discord + iOS StoreKit 2)
  // ============================================================================
  detectPreferredIapChannel() {
    if (typeof window !== "undefined") {
      const win = window;
      if (win.IUIU_NATIVE_IOS && win.iuiuNative?.iap) {
        return "apple_iap";
      }
      if (win.Telegram?.WebApp?.initData) {
        return "telegram_stars";
      }
      if (typeof window.location?.hostname === "string" && /\.discordsays\.com$/i.test(window.location.hostname)) {
        return "discord_iap";
      }
    }
    return "stripe";
  }
  async completeCheckoutOrder(created, channel, skuFallback, options = {}) {
    const order = created.order;
    if (order.status === "fulfilled") {
      return { ok: true, order, checkoutUrl: order.checkoutUrl };
    }
    const win = typeof window !== "undefined" ? window : null;
    if (channel === "apple_iap" && win) {
      const nativeIap = win.iuiuNative?.iap;
      if (nativeIap?.purchase) {
        const nativeRes = await nativeIap.purchase(created.appleProductId || skuFallback);
        if (nativeRes?.signedTransactionInfo) {
          const verified = await this.iap.verifyOrder(order.id, {
            signedTransactionInfo: nativeRes.signedTransactionInfo
          });
          return { ok: verified.ok, order: verified.order };
        }
        return { ok: false, order };
      }
    }
    if (channel === "telegram_stars" && created.telegramInvoiceUrl && win) {
      const tgWebApp = win.Telegram?.WebApp;
      if (tgWebApp?.openInvoice) {
        const invoiceStatus = await new Promise((resolve) => {
          tgWebApp.openInvoice(created.telegramInvoiceUrl, (status) => resolve(status));
        });
        if (invoiceStatus === "paid") {
          const polled = await this.iap.getOrder(order.id);
          return {
            ok: polled.order.status === "fulfilled" || polled.order.status === "paid",
            order: polled.order
          };
        }
        return { ok: false, order };
      }
    }
    if (options.openCheckout === false || !order.checkoutUrl || typeof window === "undefined") {
      return { ok: false, order, checkoutUrl: order.checkoutUrl };
    }
    const popup = window.open(order.checkoutUrl, "iuiu_checkout", "width=480,height=720,noopener=no");
    if (options.waitForCompletion === false) {
      return { ok: false, order, checkoutUrl: order.checkoutUrl };
    }
    const timeoutMs = Math.max(5e3, options.timeoutMs ?? 18e4);
    const finalOrder = await new Promise((resolve) => {
      let settled = false;
      let pollTimer = null;
      let timeoutTimer = null;
      const finish = (ord) => {
        if (settled) return;
        settled = true;
        if (pollTimer) clearInterval(pollTimer);
        if (timeoutTimer) clearTimeout(timeoutTimer);
        window.removeEventListener("message", onMsg);
        resolve(ord);
      };
      let expectedOrigin = null;
      try {
        expectedOrigin = new URL(this.endpoint).origin;
      } catch {
        expectedOrigin = null;
      }
      const onMsg = (ev) => {
        if (!expectedOrigin || ev.origin !== expectedOrigin) return;
        if (popup && ev.source && ev.source !== popup) return;
        const data = ev.data;
        if (data?.type === "iuiu:iap_checkout_result" && data.orderId === order.id) {
          void this.iap.getOrder(order.id).then((res) => finish(res.order)).catch(() => {
          });
        }
      };
      window.addEventListener("message", onMsg);
      pollTimer = setInterval(() => {
        void this.iap.getOrder(order.id).then((res) => {
          if (res.order.status !== "pending") {
            finish(res.order);
          } else if (popup && popup.closed) {
            finish(res.order);
          }
        }).catch(() => {
        });
      }, 1500);
      timeoutTimer = setTimeout(() => {
        finish(order);
      }, timeoutMs);
    });
    return {
      ok: finalOrder.status === "fulfilled" || finalOrder.status === "paid",
      order: finalOrder,
      checkoutUrl: order.checkoutUrl
    };
  }
  iap = {
    /** List active IAP products and enabled acquiring channels for this game. */
    listProducts: async () => {
      return this.request("/api/v1/iap/catalog", {
        method: "GET",
        requireAuth: false
      });
    },
    /** Create a checkout order without opening UI (for custom store checkouts). */
    createCheckout: async (sku, options = {}) => {
      const channel = options.channel ?? this.detectPreferredIapChannel();
      return this.request("/api/v1/iap/checkout", {
        method: "POST",
        headers: options.idempotencyKey ? { "idempotency-key": options.idempotencyKey } : void 0,
        body: JSON.stringify({
          sku,
          channel,
          quantity: options.quantity ?? 1,
          returnUrl: options.returnUrl,
          cancelUrl: options.cancelUrl,
          cryptoNetwork: options.cryptoNetwork,
          idempotencyKey: options.idempotencyKey
        })
      });
    },
    /** Fetch the authoritative server status of an IAP order. */
    getOrder: async (orderId) => {
      return this.request(`/api/v1/iap/orders/${encodeURIComponent(orderId)}`, {
        method: "GET"
      });
    },
    /** Submit provider proof (StoreKit 2 JWS, USDC txHash, PayPal order ID, Discord entitlement, or Sandbox) for server verification. */
    verifyOrder: async (orderId, proof) => {
      return this.request(
        `/api/v1/iap/orders/${encodeURIComponent(orderId)}/verify`,
        {
          method: "POST",
          body: JSON.stringify(proof)
        }
      );
    },
    /**
     * Unified one-call purchase flow across all 7 channels:
     * - Native iOS (Hayabuild): invokes StoreKit 2 via `window.iuiuNative.iap.purchase(...)` and verifies JWS on the edge.
     * - Telegram Mini App: opens native Telegram Stars invoice via `Telegram.WebApp.openInvoice(...)`.
     * - Web / PWA (Stripe, PayPal, USDC, Sandbox): opens hosted checkout popup and resolves once confirmed.
     */
    purchase: async (sku, options = {}) => {
      const channel = options.channel ?? this.detectPreferredIapChannel();
      const created = await this.iap.createCheckout(sku, {
        channel,
        quantity: options.quantity,
        returnUrl: options.returnUrl,
        cancelUrl: options.cancelUrl,
        cryptoNetwork: options.cryptoNetwork,
        idempotencyKey: options.idempotencyKey
      });
      return this.completeCheckoutOrder(created, channel, sku, {
        openCheckout: options.openCheckout,
        waitForCompletion: options.waitForCompletion,
        timeoutMs: options.timeoutMs
      });
    },
    /** List all server-authoritative entitlements & consumable balances for the signed-in player. */
    getEntitlements: async () => {
      return this.request("/api/v1/iap/entitlements", {
        method: "GET"
      });
    },
    /** Idempotently consume a quantity of a consumable SKU (atomic server-side balance debit). */
    consume: async (sku, quantity = 1, options = {}) => {
      return this.request("/api/v1/iap/consume", {
        method: "POST",
        headers: options.idempotencyKey ? { "idempotency-key": options.idempotencyKey } : void 0,
        body: JSON.stringify({
          sku,
          quantity,
          idempotencyKey: options.idempotencyKey,
          reason: options.reason
        })
      });
    },
    /** Restore active non-consumable & subscription entitlements for the current player. */
    restorePurchases: async () => {
      if (typeof window !== "undefined") {
        const win = window;
        if (win.iuiuNative?.iap?.restore) {
          await win.iuiuNative.iap.restore().catch(() => {
          });
        }
      }
      return this.request("/api/v1/iap/restore", {
        method: "POST",
        body: JSON.stringify({})
      });
    }
  };
  // ============================================================================
  // Unified Free-Game Ads (Google H5 Games Ads, Portals, Adsgram & BYO iOS)
  // ============================================================================
  cachedAdConfig = null;
  lastInterstitialAt = 0;
  lastRewardedAt = 0;
  adInFlight = false;
  ads = {
    /** Fetch project ad configuration & current player's ad-free entitlement status. */
    getConfig: async (forceRefresh = false) => {
      if (!forceRefresh && this.cachedAdConfig && Date.now() - this.cachedAdConfig.fetchedAt < 3e4) {
        return this.cachedAdConfig.value;
      }
      const res = await this.request("/api/v1/ads/config", {
        method: "GET"
      });
      this.cachedAdConfig = { value: res, fetchedAt: Date.now() };
      return res;
    },
    /** Returns true when the signed-in player holds the project's active Remove-Ads SKU. */
    isAdFree: async () => {
      const cfg = await this.ads.getConfig();
      return Boolean(cfg.adFree);
    },
    /** Report an ad lifecycle event & receive a signed rewardToken for completed rewarded ads. */
    reportEvent: async (input) => {
      return this.request("/api/v1/ads/events", {
        method: "POST",
        body: JSON.stringify({
          placement: input.placement || "default",
          adFormat: input.adFormat,
          provider: input.provider,
          channel: input.channel || detectPwaPlatform(),
          status: input.status,
          isTest: input.isTest,
          metadata: input.metadata ?? {}
        })
      });
    },
    /** Redeem and verify a one-time signed ad rewardToken server-side. */
    verifyReward: async (rewardToken) => {
      return this.request("/api/v1/ads/verify-reward", {
        method: "POST",
        body: JSON.stringify({ rewardToken })
      });
    },
    /**
     * Show an interstitial ad between rounds or levels.
     * Automatically skips for Remove-Ads owners, enforces cooldown guardrails, and routes
     * across Hosted Play (Google H5 Games Ads), Poki, CrazyGames, Yandex, Meta, Adsgram, and iOS AdMob.
     */
    showInterstitial: async (placement = "round_end", options = {}) => {
      if (this.adInFlight) {
        return { shown: false, provider: "none", skippedReason: "in_flight" };
      }
      const win = typeof window !== "undefined" ? window : null;
      const hostedBridge = win?.iuiu;
      if (win && win.parent && win.parent !== win && typeof hostedBridge?.ads?.showInterstitial === "function") {
        this.adInFlight = true;
        options.beforeAd?.();
        try {
          return await hostedBridge.ads.showInterstitial(placement);
        } finally {
          this.adInFlight = false;
          options.afterAd?.();
        }
      }
      const detectedInterPlatform = detectPwaPlatform();
      if (detectedInterPlatform === "taptap-h5" || detectedInterPlatform === "taptap-play" || detectedInterPlatform === "bilibili-toy" || detectedInterPlatform === "xiaohongshu-tool" || detectedInterPlatform === "douyin-space") {
        return {
          shown: false,
          provider: "none",
          skippedReason: detectedInterPlatform === "taptap-play" ? "no_ads_on_taptap_play" : "unsupported_channel"
        };
      }
      const cfg = await this.ads.getConfig().catch(() => null);
      if (cfg && (!cfg.enabled || !cfg.interstitialEnabled || cfg.eligibilityStatus === "suspended")) {
        return { shown: false, provider: "none", skippedReason: "disabled" };
      }
      if (cfg?.adFree) {
        void this.ads.reportEvent({
          placement,
          adFormat: "interstitial",
          provider: "google_h5",
          status: "blocked_adfree",
          isTest: cfg.testMode
        }).catch(() => {
        });
        return { shown: false, provider: "none", skippedReason: "ad_free" };
      }
      const minCooldownMs = Math.max(60, cfg?.minInterstitialIntervalSec ?? 60) * 1e3;
      if (this.lastInterstitialAt > 0 && Date.now() - this.lastInterstitialAt < minCooldownMs) {
        return { shown: false, provider: "none", skippedReason: "cooldown" };
      }
      const platform = detectPwaPlatform();
      if (platform === "discord-activity" || platform === "youtube-playables") {
        return { shown: false, provider: "none", skippedReason: "unsupported_channel" };
      }
      this.adInFlight = true;
      options.beforeAd?.();
      try {
        let provider = "none";
        let shown = false;
        const poki = win?.PokiSDK;
        const cg = win?.CrazyGames?.SDK?.ad;
        const yandex = win?.__iuiuYandexSdk?.adv;
        const nativeAds = win?.iuiuNative?.ads;
        const adBreak = win?.adBreak;
        if (poki?.commercialBreak) {
          provider = "poki";
          await poki.commercialBreak();
          shown = true;
        } else if (cg?.requestAd) {
          provider = "crazygames";
          shown = await new Promise((resolve) => {
            cg.requestAd("midgame", {
              adFinished: () => resolve(true),
              adError: () => resolve(false)
            });
          });
        } else if (yandex?.showFullscreenAdv) {
          provider = "yandex";
          shown = await new Promise((resolve) => {
            yandex.showFullscreenAdv({
              callbacks: {
                onClose: () => resolve(true),
                onError: () => resolve(false)
              }
            });
          });
        } else if (nativeAds?.showInterstitial) {
          provider = "admob";
          const res = await nativeAds.showInterstitial(cfg?.admobIosInterstitialUnitId || void 0);
          shown = Boolean(res?.shown);
        } else if (typeof adBreak === "function") {
          provider = "google_h5";
          shown = await new Promise((resolve) => {
            const timer = setTimeout(() => resolve(false), 8e3);
            adBreak({
              type: "next",
              name: placement,
              adBreakDone: (info) => {
                clearTimeout(timer);
                resolve(info?.breakStatus === "viewed" || info?.breakStatus === "dismissed");
              }
            });
          });
        }
        if (shown && provider !== "none") {
          this.lastInterstitialAt = Date.now();
          const reported = await this.ads.reportEvent({
            placement,
            adFormat: "interstitial",
            provider,
            status: "impression",
            isTest: cfg?.testMode ?? false,
            metadata: options.metadata
          }).catch(() => null);
          return {
            shown: true,
            provider,
            eventId: reported?.eventId,
            isTest: reported?.isTest ?? cfg?.testMode
          };
        }
        return { shown: false, provider, skippedReason: provider === "none" ? "no_provider" : "no_fill" };
      } finally {
        this.adInFlight = false;
        options.afterAd?.();
      }
    },
    /**
     * Show an opt-in rewarded ad (e.g. revive, 2x score, bonus coins).
     * Returns `{ rewarded: true, rewardToken }` when completed so rewards can be verified server-side.
     */
    showRewarded: async (placement = "revive", options = {}) => {
      if (this.adInFlight) {
        return { rewarded: false, provider: "none", skippedReason: "in_flight" };
      }
      const win = typeof window !== "undefined" ? window : null;
      const hostedBridge = win?.iuiu;
      if (win && win.parent && win.parent !== win && typeof hostedBridge?.ads?.showRewarded === "function") {
        this.adInFlight = true;
        options.beforeAd?.();
        try {
          return await hostedBridge.ads.showRewarded(placement);
        } finally {
          this.adInFlight = false;
          options.afterAd?.();
        }
      }
      const detectedRewPlatform = detectPwaPlatform();
      if (detectedRewPlatform === "taptap-play" || detectedRewPlatform === "bilibili-toy" || detectedRewPlatform === "xiaohongshu-tool" || detectedRewPlatform === "douyin-space") {
        return {
          rewarded: false,
          provider: "none",
          skippedReason: detectedRewPlatform === "taptap-play" ? "no_ads_on_taptap_play" : "unsupported_channel"
        };
      }
      if (detectedRewPlatform === "taptap-h5" && typeof hostedBridge?.ads?.showRewarded === "function") {
        this.adInFlight = true;
        options.beforeAd?.();
        try {
          const tapRes = await hostedBridge.ads.showRewarded(placement);
          if (tapRes.rewarded) this.lastRewardedAt = Date.now();
          return tapRes;
        } finally {
          this.adInFlight = false;
          options.afterAd?.();
        }
      }
      const cfg = await this.ads.getConfig().catch(() => null);
      if (cfg && (!cfg.enabled || !cfg.rewardedEnabled || cfg.eligibilityStatus === "suspended")) {
        return { rewarded: false, provider: "none", skippedReason: "disabled" };
      }
      const minRewMs = Math.max(15, cfg?.minRewardedIntervalSec ?? 15) * 1e3;
      if (this.lastRewardedAt > 0 && Date.now() - this.lastRewardedAt < minRewMs) {
        return { rewarded: false, provider: "none", skippedReason: "cooldown" };
      }
      const platform = detectPwaPlatform();
      if (platform === "discord-activity" || platform === "youtube-playables") {
        return { rewarded: false, provider: "none", skippedReason: "unsupported_channel" };
      }
      this.adInFlight = true;
      options.beforeAd?.();
      try {
        let provider = "none";
        let rewarded = false;
        const poki = win?.PokiSDK;
        const cg = win?.CrazyGames?.SDK?.ad;
        const yandex = win?.__iuiuYandexSdk?.adv;
        const adsgram = win?.Adsgram;
        const nativeAds = win?.iuiuNative?.ads;
        const adBreak = win?.adBreak;
        if (poki?.rewardedBreak) {
          provider = "poki";
          rewarded = Boolean(await poki.rewardedBreak());
        } else if (cg?.requestAd) {
          provider = "crazygames";
          rewarded = await new Promise((resolve) => {
            cg.requestAd("rewarded", {
              adFinished: () => resolve(true),
              adError: () => resolve(false)
            });
          });
        } else if (yandex?.showRewardedVideo) {
          provider = "yandex";
          rewarded = await new Promise((resolve) => {
            let earned = false;
            yandex.showRewardedVideo({
              callbacks: {
                onRewarded: () => {
                  earned = true;
                },
                onClose: () => resolve(earned),
                onError: () => resolve(false)
              }
            });
          });
        } else if (adsgram?.init && cfg?.adsgramBlockId) {
          provider = "adsgram";
          try {
            const res = await adsgram.init({ blockId: cfg.adsgramBlockId }).show();
            rewarded = Boolean(res?.done);
          } catch {
            rewarded = false;
          }
        } else if (nativeAds?.showRewarded) {
          provider = "admob";
          const res = await nativeAds.showRewarded(cfg?.admobIosRewardedUnitId || void 0);
          rewarded = Boolean(res?.rewarded);
        } else if (typeof adBreak === "function") {
          provider = "google_h5";
          rewarded = await new Promise((resolve) => {
            let earned = false;
            const timer = setTimeout(() => resolve(earned), 12e3);
            adBreak({
              type: "reward",
              name: placement,
              beforeReward: (showAdFn) => {
                clearTimeout(timer);
                showAdFn();
              },
              adViewed: () => {
                earned = true;
              },
              adDismissed: () => {
                resolve(false);
              },
              adBreakDone: (info) => {
                clearTimeout(timer);
                resolve(earned || info?.breakStatus === "viewed");
              }
            });
          });
        }
        if (provider !== "none") {
          if (rewarded) {
            this.lastRewardedAt = Date.now();
          }
          const reported = await this.ads.reportEvent({
            placement,
            adFormat: "rewarded",
            provider,
            status: rewarded ? "rewarded" : "skipped",
            isTest: cfg?.testMode ?? false,
            metadata: options.metadata
          }).catch(() => null);
          return {
            rewarded,
            provider,
            rewardToken: rewarded ? reported?.rewardToken ?? null : null,
            skippedReason: rewarded ? void 0 : "dismissed",
            eventId: reported?.eventId,
            isTest: reported?.isTest ?? cfg?.testMode
          };
        }
        return { rewarded: false, provider: "none", skippedReason: "no_provider" };
      } finally {
        this.adInFlight = false;
        options.afterAd?.();
      }
    }
  };
  // ==========================================================================
  // Creator Monetization: Tip Jar, Pay-What-You-Want (PWYW) & Paywall
  // ==========================================================================
  tipJar = {
    /** Fetch Tip Jar configuration, Supporter Hall of Fame, and whether the current player is a supporter. */
    getConfig: async () => {
      return this.request("/api/v1/creator-monetization/config", {
        method: "GET",
        requireAuth: false
      });
    },
    /** Send a Pay-What-You-Want or preset creator tip with an optional supporter note. */
    sendTip: async (options) => {
      const channel = options.channel ?? this.detectPreferredIapChannel();
      const created = await this.request("/api/v1/creator-monetization/tip", {
        method: "POST",
        headers: options.idempotencyKey ? { "idempotency-key": options.idempotencyKey } : void 0,
        body: JSON.stringify({
          amountCents: options.amountCents,
          message: options.message,
          supporterName: options.supporterName,
          channel,
          returnUrl: options.returnUrl,
          cancelUrl: options.cancelUrl,
          cryptoNetwork: options.cryptoNetwork,
          idempotencyKey: options.idempotencyKey
        })
      });
      return this.completeCheckoutOrder(created, channel, "creator_tip", {
        openCheckout: options.openCheckout,
        waitForCompletion: options.waitForCompletion,
        timeoutMs: options.timeoutMs
      });
    }
  };
  paywall = {
    /** Fetch paywall config and authoritative unlock status for the current player. */
    getStatus: async () => {
      return this.request("/api/v1/creator-monetization/config", {
        method: "GET",
        requireAuth: false
      });
    },
    /** Quick boolean check for whether this player has unlocked the paywall (or if paywall is off). */
    isUnlocked: async () => {
      const status = await this.paywall.getStatus().catch(() => null);
      return status ? status.paywallUnlocked : true;
    },
    /** Trigger paywall unlock checkout (supports fixed price, PWYW amount, and optional $0 free pass). */
    unlock: async (options = {}) => {
      const channel = options.channel ?? this.detectPreferredIapChannel();
      const res = await this.request("/api/v1/creator-monetization/paywall/checkout", {
        method: "POST",
        headers: options.idempotencyKey ? { "idempotency-key": options.idempotencyKey } : void 0,
        body: JSON.stringify({
          amountCents: options.amountCents,
          message: options.message,
          supporterName: options.supporterName,
          channel,
          returnUrl: options.returnUrl,
          cancelUrl: options.cancelUrl,
          cryptoNetwork: options.cryptoNetwork,
          idempotencyKey: options.idempotencyKey
        })
      });
      if ("unlocked" in res && res.unlocked) {
        return {
          ok: true,
          unlocked: true,
          freePass: Boolean(res.freePass),
          alreadyUnlocked: Boolean(res.alreadyUnlocked)
        };
      }
      const checkoutRes = res;
      const done = await this.completeCheckoutOrder(checkoutRes, channel, checkoutRes.order.sku, {
        openCheckout: options.openCheckout,
        waitForCompletion: options.waitForCompletion,
        timeoutMs: options.timeoutMs
      });
      return {
        ok: done.ok,
        unlocked: done.ok,
        order: done.order,
        checkoutUrl: done.checkoutUrl
      };
    },
    /**
     * Convenience gate for in-game level/chapter paywalls:
     * returns `{ unlocked: true }` immediately if already unlocked, otherwise runs checkout.
     */
    requireUnlock: async (options = {}) => {
      const status = await this.paywall.getStatus().catch(() => null);
      if (!status || !status.paywall.enabled || status.paywallUnlocked) {
        return { ok: true, unlocked: true, alreadyUnlocked: true };
      }
      return this.paywall.unlock(options);
    }
  };
};
function relayOAuthPopupResultIfPresent() {
  if (typeof window === "undefined" || !window.location?.search) return;
  let url;
  try {
    url = new URL(window.location.href);
  } catch {
    return;
  }
  if (url.searchParams.get("iuiu_auth_popup") !== "1") return;
  const state = url.searchParams.get("iuiu_auth_state");
  const code = url.searchParams.get("iuiu_auth_code");
  if (!state || !code) return;
  const payload = {
    type: "iuiu:oauth_result",
    state,
    provider: url.searchParams.get("iuiu_auth_provider"),
    code,
    error: null
  };
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(`iuiu_oauth_${state}`);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
  }
  for (const key of ["iuiu_auth_popup", "iuiu_auth_code", "iuiu_auth_state", "iuiu_auth_provider"]) {
    url.searchParams.delete(key);
  }
  try {
    window.history.replaceState({}, "", url.toString());
  } catch {
  }
  setTimeout(() => {
    try {
      window.close();
    } catch {
    }
  }, 150);
}
function createGameClient(config) {
  return new IuiuGameClient(config);
}

// src/interpolator.ts
function createInterpolator(initial, options = {}) {
  const smoothSpeed = options.smoothSpeed ?? 14;
  const snapDistance = options.snapDistance ?? Number.POSITIVE_INFINITY;
  const current = { ...initial };
  const target = { ...initial };
  return {
    push(next) {
      for (const [key, value] of Object.entries(next)) {
        if (typeof value !== "number" || Number.isNaN(value)) continue;
        if (typeof current[key] !== "number") {
          current[key] = value;
        }
        if (Math.abs(value - current[key]) > snapDistance) {
          current[key] = value;
        }
        target[key] = value;
      }
    },
    /** Advance interpolation by delta seconds (e.g. dt = 1/60) and return current values */
    sample(dtSeconds) {
      const alpha = 1 - Math.exp(-smoothSpeed * Math.max(0, dtSeconds));
      for (const key of Object.keys(target)) {
        const cur = current[key] ?? target[key];
        current[key] = cur + (target[key] - cur) * alpha;
      }
      return { ...current };
    },
    getTarget() {
      return { ...target };
    },
    getCurrent() {
      return { ...current };
    }
  };
}
export {
  ALL_AVATAR_STYLES,
  AVATAR_PRESET_SEEDS,
  AVATAR_STYLES,
  GameRoomClient,
  IuiuGameClient,
  createGameClient,
  createInterpolator,
  generateAvatarDataUrl,
  generateAvatarSvg,
  isBuiltInAvatarStyle,
  readAvatarData,
  resolveAvatarUrl
};
//# sourceMappingURL=index.js.map