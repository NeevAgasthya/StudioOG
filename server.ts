import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Express } from 'express';
import http, { type IncomingMessage } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  DEFAULT_MAX_PLAYERS_PER_ROOM,
  DEFAULT_MAX_ROOMS,
  DEFAULT_MAX_SOCKETS_PER_IP,
  DEFAULT_MAX_TOTAL_SOCKETS,
  DEFAULT_WS_MAX_PAYLOAD,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  PROTOCOL_VERSION,
  RATE_LIMITS,
  WS_CLOSE_CODES,
} from './src/shared/constants.ts';
import {
  parseInboundClientJson,
  type ServerMessage,
} from './src/shared/protocol.ts';
import {
  getClientIpFromRequest,
  SlidingWindowLimiter,
} from './server/rateLimit.ts';
import {
  type ConnectedClientSession,
  DEFAULT_SERVER_AVATAR,
  type RoomAdapter,
  RoomRegistry,
} from './server/rooms.ts';

dotenv.config();

export interface StudioServerConfig {
  readonly port?: number;
  readonly wsMaxPayload?: number;
  readonly maxRooms?: number;
  readonly maxPlayersPerRoom?: number;
  readonly maxSocketsPerIp?: number;
  readonly maxTotalSockets?: number;
  readonly trustProxyHops?: number;
  readonly allowedOrigins?: readonly string[];
  readonly seatGracePeriodMs?: number;
  readonly emptyRoomTtlMs?: number;
  readonly countdownDurationMs?: number;
  readonly votekickWindowMs?: number;
  readonly heartbeatIntervalMs?: number;
  readonly heartbeatTimeoutMs?: number;
  readonly createAdapter?: (roomCode: string) => RoomAdapter;
  readonly attachViteOrStatic?: boolean;
  readonly silentLogs?: boolean;
}

export interface StudioServerInstance {
  readonly app: Express;
  readonly httpServer: http.Server;
  readonly wss: WebSocketServer;
  readonly roomRegistry: RoomRegistry;
  readonly getPort: () => number;
  readonly close: () => Promise<void>;
}

function logStructured(
  silent: boolean,
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown> = {}
): void {
  if (silent) return;
  const entry = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...meta,
  });
  if (level === 'error') {
    console.error(entry);
  } else {
    console.log(entry);
  }
}

export function isOriginPermitted(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  allowedOrigins: readonly string[]
): boolean {
  if (!originHeader) {
    return true;
  }

  try {
    const parsedOrigin = new URL(originHeader);
    if (hostHeader && parsedOrigin.host === hostHeader) {
      return true;
    }
    if (
      parsedOrigin.hostname === 'localhost' ||
      parsedOrigin.hostname === '127.0.0.1' ||
      parsedOrigin.hostname.endsWith('.run.app')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return allowedOrigins.includes(originHeader);
}

export async function createStudioServer(
  config: StudioServerConfig = {}
): Promise<StudioServerInstance> {
  const wsMaxPayload =
    config.wsMaxPayload ??
    Number(process.env.WS_MAX_PAYLOAD || DEFAULT_WS_MAX_PAYLOAD);
  const maxRooms =
    config.maxRooms ?? Number(process.env.MAX_ROOMS || DEFAULT_MAX_ROOMS);
  const maxPlayersPerRoom =
    config.maxPlayersPerRoom ??
    Number(process.env.MAX_PLAYERS_PER_ROOM || DEFAULT_MAX_PLAYERS_PER_ROOM);
  const maxSocketsPerIp =
    config.maxSocketsPerIp ??
    Number(process.env.MAX_SOCKETS_PER_IP || DEFAULT_MAX_SOCKETS_PER_IP);
  const maxTotalSockets =
    config.maxTotalSockets ??
    Number(process.env.MAX_TOTAL_SOCKETS || DEFAULT_MAX_TOTAL_SOCKETS);
  const trustProxyHops =
    config.trustProxyHops ?? Number(process.env.TRUST_PROXY_HOPS || 0);
  const heartbeatIntervalMs =
    config.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS;
  const heartbeatTimeoutMs = config.heartbeatTimeoutMs ?? HEARTBEAT_TIMEOUT_MS;
  const silentLogs = config.silentLogs ?? false;

  const envOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (process.env.APP_URL) {
    envOrigins.push(process.env.APP_URL.trim());
  }
  const allowedOrigins = config.allowedOrigins ?? envOrigins;

  const app = express();
  const httpServer = http.createServer(app);
  const startedAtMs = Date.now();

  let hasLoggedDeploymentXff = false;
  let nextConnectionGeneration = 1;

  const activeSessions = new Map<string, ConnectedClientSession>();
  const socketsByIp = new Map<string, Set<string>>();
  const sessionByPlayerId = new Map<string, ConnectedClientSession>();
  const tokenByPlayerId = new Map<string, string>();

  const violationLimiter = new SlidingWindowLimiter(
    RATE_LIMITS.violationsPerConnection.limit,
    RATE_LIMITS.violationsPerConnection.windowMs
  );

  function sendJson(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  function recordViolation(session: ConnectedClientSession, reason: string): void {
    const withinLimit = violationLimiter.tryConsume(session.connId);
    const count = violationLimiter.countInWindow(session.connId);
    logStructured(silentLogs, 'warn', 'ws_protocol_violation', {
      connId: session.connId,
      ip: session.ip,
      playerId: session.playerId,
      count,
      reason,
    });
    if (
      !withinLimit ||
      count >= RATE_LIMITS.violationsPerConnection.limit
    ) {
      session.ws.close(WS_CLOSE_CODES.VIOLATION_CUTOFF, 'violation_cutoff');
    }
  }

  const roomRegistry = new RoomRegistry({
    maxRooms,
    maxPlayersPerRoom,
    seatGracePeriodMs: config.seatGracePeriodMs,
    emptyRoomTtlMs: config.emptyRoomTtlMs,
    countdownDurationMs: config.countdownDurationMs,
    votekickWindowMs: config.votekickWindowMs,
    createAdapter: config.createAdapter,
    onViolation: recordViolation,
    sendJson,
  });

  app.get('/healthz', (_req, res) => {
    const mem = process.memoryUsage();
    res.status(200).json({
      status: 'ok',
      uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
      roomCount: roomRegistry.getRoomCount(),
      connectedSockets: activeSessions.size,
      memory: {
        rssBytes: mem.rss,
        heapUsedBytes: mem.heapUsed,
        heapTotalBytes: mem.heapTotal,
      },
    });
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: wsMaxPayload,
  });

  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    if (
      !hasLoggedDeploymentXff &&
      process.env.NODE_ENV === 'production' &&
      req.headers['x-forwarded-for']
    ) {
      hasLoggedDeploymentXff = true;
      logStructured(silentLogs, 'info', 'deployment_xff_header_observed', {
        rawXForwardedFor: req.headers['x-forwarded-for'],
        trustProxyHops,
      });
    }

    const originHeader = req.headers.origin;
    const hostHeader = req.headers.host;
    if (!isOriginPermitted(originHeader, hostHeader, allowedOrigins)) {
      logStructured(silentLogs, 'warn', 'ws_upgrade_origin_rejected', {
        origin: originHeader,
        host: hostHeader,
      });
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const clientIp = getClientIpFromRequest(req, trustProxyHops);

    if (activeSessions.size >= maxTotalSockets) {
      sendJson(ws, {
        v: PROTOCOL_VERSION,
        t: 'sys:error',
        code: 'server_busy',
        message: 'Server connection capacity reached. Try again shortly.',
      });
      ws.close(1013, 'server_busy');
      return;
    }

    let ipSet = socketsByIp.get(clientIp);
    if (!ipSet) {
      ipSet = new Set<string>();
      socketsByIp.set(clientIp, ipSet);
    }
    if (ipSet.size >= maxSocketsPerIp) {
      sendJson(ws, {
        v: PROTOCOL_VERSION,
        t: 'sys:error',
        code: 'too_many_connections',
        message: 'Too many active connections from this address.',
      });
      ws.close(1008, 'too_many_connections');
      return;
    }

    const connId = crypto.randomUUID();
    const generation = nextConnectionGeneration++;
    const session: ConnectedClientSession = {
      connId,
      generation,
      ws,
      ip: clientIp,
      playerId: null,
      sessionToken: null,
      displayName: 'Player',
      avatar: { ...DEFAULT_SERVER_AVATAR },
      roomCode: null,
      lastPongMs: Date.now(),
      lastLeftTrackAtMs: null,
    };

    activeSessions.set(connId, session);
    ipSet.add(connId);

    ws.on('pong', () => {
      session.lastPongMs = Date.now();
    });

    ws.on('message', (rawData: WebSocket.RawData, isBinary: boolean) => {
      session.lastPongMs = Date.now();

      if (isBinary) {
        const bytes =
          rawData instanceof Buffer
            ? new Uint8Array(rawData.buffer, rawData.byteOffset, rawData.byteLength)
            : rawData instanceof ArrayBuffer
              ? new Uint8Array(rawData)
              : Array.isArray(rawData)
                ? new Uint8Array(Buffer.concat(rawData))
                : new Uint8Array(0);
        roomRegistry.handleBinaryFrame(session, bytes);
        return;
      }

      const rawText =
        typeof rawData === 'string'
          ? rawData
          : rawData instanceof Buffer
            ? rawData.toString('utf8')
            : Array.isArray(rawData)
              ? Buffer.concat(rawData).toString('utf8')
              : Buffer.from(new Uint8Array(rawData)).toString('utf8');

      const parsed = parseInboundClientJson(rawText, wsMaxPayload);
      if (!parsed.ok) {
        recordViolation(session, parsed.reason);
        roomRegistry.sendError(
          session,
          parsed.code,
          parsed.reason,
          parsed.refType
        );
        if (parsed.closeCode) {
          ws.close(parsed.closeCode, parsed.code);
        }
        return;
      }

      const msg = parsed.message;

      if (msg.t === 'sys:ping') {
        sendJson(ws, {
          v: PROTOCOL_VERSION,
          t: 'sys:pong',
          clientTimeMs: msg.clientTimeMs,
          serverTimeMs: Date.now(),
          seq: msg.seq,
        });
        return;
      }

      if (msg.t === 'session:hello') {
        const existingToken = tokenByPlayerId.get(msg.playerId);
        let issuedToken: string;

        if (existingToken) {
          if (msg.sessionToken && msg.sessionToken === existingToken) {
            issuedToken = existingToken;
          } else if (!msg.sessionToken) {
            const existingSession = sessionByPlayerId.get(msg.playerId);
            if (existingSession && existingSession.connId !== session.connId) {
              roomRegistry.sendError(
                session,
                'unauthorized',
                'Player identity is already active with a different session token.',
                'session:hello'
              );
              return;
            }
            issuedToken = crypto.randomBytes(16).toString('hex');
            tokenByPlayerId.set(msg.playerId, issuedToken);
          } else {
            recordViolation(session, 'Mismatched sessionToken in session:hello');
            roomRegistry.sendError(
              session,
              'unauthorized',
              'Invalid session token for this player identity.',
              'session:hello'
            );
            return;
          }
        } else {
          issuedToken = crypto.randomBytes(16).toString('hex');
          tokenByPlayerId.set(msg.playerId, issuedToken);
        }

        const previousSession = sessionByPlayerId.get(msg.playerId);
        if (
          previousSession &&
          previousSession.connId !== session.connId &&
          previousSession.ws.readyState === WebSocket.OPEN
        ) {
          previousSession.ws.close(
            WS_CLOSE_CODES.SESSION_SUPERSEDED,
            'session_superseded'
          );
        }

        session.playerId = msg.playerId;
        session.sessionToken = issuedToken;
        session.displayName = msg.displayName;
        if (msg.avatar) {
          session.avatar = msg.avatar;
        }
        sessionByPlayerId.set(msg.playerId, session);

        sendJson(ws, {
          v: PROTOCOL_VERSION,
          t: 'session:welcome',
          playerId: msg.playerId,
          sessionToken: issuedToken,
          displayName: msg.displayName,
          avatar: session.avatar,
          serverTimeMs: Date.now(),
          wsMaxPayload,
        });
        return;
      }

      if (msg.t === 'profile:update') {
        roomRegistry.updateProfile(session, msg.displayName, msg.avatar);
        return;
      }

      if (msg.t === 'room:create') {
        roomRegistry.createRoom(
          session,
          msg.displayName,
          msg.avatar,
          msg.game ?? 'sketch'
        );
        return;
      }

      if (msg.t === 'room:quickplay') {
        roomRegistry.quickPlayRoom(
          session,
          msg.displayName,
          msg.avatar,
          msg.game
        );
        return;
      }

      if (msg.t === 'room:join') {
        roomRegistry.joinRoom(
          session,
          msg.roomCode,
          msg.displayName,
          msg.sessionToken,
          msg.avatar
        );
        return;
      }

      if (msg.t === 'room:leave') {
        roomRegistry.leaveRoom(session);
        return;
      }

      if (msg.t === 'lobby:ready') {
        roomRegistry.handleLobbyReady(session, msg.ready);
        return;
      }

      if (msg.t === 'lobby:game') {
        roomRegistry.handleLobbyGame(session, msg.game);
        return;
      }

      if (msg.t === 'lobby:rules') {
        roomRegistry.handleLobbyRules(session, msg);
        return;
      }

      if (msg.t === 'lobby:start') {
        roomRegistry.handleLobbyStart(session, msg.action);
        return;
      }

      if (msg.t === 'lobby:moderate') {
        roomRegistry.handleLobbyModerate(session, msg);
        return;
      }

      if (msg.t === 'voice:signal') {
        roomRegistry.handleVoiceSignal(session, msg);
        return;
      }

      if (msg.t === 'chat:send') {
        roomRegistry.handleChatSend(session, msg.text);
        return;
      }

      if (msg.t === 'sketch:ops') {
        roomRegistry.handleSketchOps(session, msg.ops);
        return;
      }

      if (msg.t === 'track:event') {
        roomRegistry.handleTrackEvent(session, msg);
        return;
      }

      if (
        msg.t === 'bureau:role_select' ||
        msg.t === 'bureau:avatar_update' ||
        msg.t === 'bureau:travel' ||
        msg.t === 'bureau:interact' ||
        msg.t === 'bureau:corkboard_pin' ||
        msg.t === 'bureau:corkboard_link' ||
        msg.t === 'bureau:phone_call' ||
        msg.t === 'bureau:final_accuse' ||
        msg.t === 'bureau:transform'
      ) {
        roomRegistry.handleBureauMessage(session, msg);
        return;
      }
    });

    const cleanupConnection = () => {
      if (!activeSessions.has(connId)) return;
      activeSessions.delete(connId);
      violationLimiter.deleteKey(connId);

      const currentIpSet = socketsByIp.get(clientIp);
      if (currentIpSet) {
        currentIpSet.delete(connId);
        if (currentIpSet.size === 0) {
          socketsByIp.delete(clientIp);
        }
      }

      if (session.playerId) {
        const registered = sessionByPlayerId.get(session.playerId);
        if (registered && registered.generation === session.generation) {
          sessionByPlayerId.delete(session.playerId);
        }
      }

      roomRegistry.handleSocketDisconnect(session);
    };

    ws.on('close', cleanupConnection);
    ws.on('error', (err: Error & { code?: string }) => {
      if (err.code === 'WS_ERR_UNEXPECTED_RSV_1' || err.code === 'WS_ERR_INVALID_UTF8') {
        recordViolation(session, `WebSocket framing error: ${err.code}`);
      }
      cleanupConnection();
    });
  });

  const heartbeatTimer = setInterval(() => {
    const nowMs = Date.now();
    for (const session of activeSessions.values()) {
      if (nowMs - session.lastPongMs > heartbeatTimeoutMs) {
        session.ws.terminate();
        continue;
      }
      if (session.ws.readyState === WebSocket.OPEN) {
        session.ws.ping();
      }
    }
  }, heartbeatIntervalMs);

  if (config.attachViteOrStatic ?? true) {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const __dirname = path.dirname(fileURLToPath(import.meta.url));
      const distPath = path.resolve(__dirname, 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const listenPort = config.port ?? Number(process.env.PORT || 3000);
  await new Promise<void>((resolve) => {
    httpServer.listen(listenPort, '0.0.0.0', () => resolve());
  });

  const actualPort = () => {
    const addr = httpServer.address();
    return typeof addr === 'object' && addr ? addr.port : listenPort;
  };

  logStructured(silentLogs, 'info', 'studio_server_started', {
    port: actualPort(),
    wsMaxPayload,
    maxRooms,
    maxPlayersPerRoom,
    maxSocketsPerIp,
    maxTotalSockets,
    trustProxyHops,
  });

  const close = async (): Promise<void> => {
    clearInterval(heartbeatTimer);
    roomRegistry.disposeAll();

    for (const session of activeSessions.values()) {
      try {
        session.ws.close(WS_CLOSE_CODES.SERVER_SHUTDOWN, 'server_shutdown');
      } catch {
        // Ignore
      }
    }
    activeSessions.clear();

    await new Promise<void>((resolve) => {
      wss.close(() => {
        httpServer.close(() => resolve());
      });
    });
  };

  return {
    app,
    httpServer,
    wss,
    roomRegistry,
    getPort: actualPort,
    close,
  };
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  createStudioServer().then((server) => {
    const shutdown = () => {
      server.close().then(() => process.exit(0));
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  });
}
