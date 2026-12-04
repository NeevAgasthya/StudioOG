import { PROTOCOL_VERSION } from '../shared/constants.ts';

/**
 * Six live protocol verification checks executed over a disposable probe WebSocket.
 * Never touches the user's active session socket or violation budget.
 * Each check enforces a strict 3-second timeout (timeout = Fail).
 */

export type ProbeCheckId =
  | 'malformed_json'
  | 'oversized_33kb'
  | 'wrong_version'
  | 'unknown_binary_opcode'
  | 'chat_before_room'
  | 'forged_token_join';

export interface ProbeCheckSpec {
  readonly id: ProbeCheckId;
  readonly number: number;
  readonly label: string;
  readonly expected: string;
}

export interface ProbeCheckResult {
  readonly id: ProbeCheckId;
  readonly status: 'idle' | 'running' | 'pass' | 'fail';
  readonly expected: string;
  readonly observed: string;
  readonly durationMs: number | null;
}

export const PROBE_CHECK_SPECS: readonly ProbeCheckSpec[] = [
  {
    id: 'malformed_json',
    number: 1,
    label: 'Malformed JSON payload',
    expected: 'sys:error (code: bad_frame)',
  },
  {
    id: 'oversized_33kb',
    number: 2,
    label: '33 KB text frame (> 32 KB WS_MAX_PAYLOAD)',
    expected: 'WebSocket close code 1009',
  },
  {
    id: 'wrong_version',
    number: 3,
    label: 'session:hello with wrong protocol version (v: 99)',
    expected: 'sys:error (code: bad_version) + close 4001',
  },
  {
    id: 'unknown_binary_opcode',
    number: 4,
    label: 'Binary frame with unknown opcode (0xFF)',
    expected: 'sys:error (code: bad_frame)',
  },
  {
    id: 'chat_before_room',
    number: 5,
    label: 'chat:send before joining a room',
    expected: 'sys:error (code: not_in_room)',
  },
  {
    id: 'forged_token_join',
    number: 6,
    label: 'Reclaim existing room seat with forged sessionToken',
    expected: 'sys:error (code: unauthorized)',
  },
];

const PROBE_TIMEOUT_MS = 3_000;

function resolveWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

function makeProbePlayerId(suffix: string): string {
  return `probe-${suffix}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Executes a single disposable probe check against the live WebSocket server.
 */
export async function runDisposableProbeCheck(
  id: ProbeCheckId
): Promise<ProbeCheckResult> {
  const spec = PROBE_CHECK_SPECS.find((s) => s.id === id)!;
  const startPerf = performance.now();

  if (id === 'forged_token_join') {
    return runForgedTokenProbeCheck(spec, startPerf);
  }

  return new Promise<ProbeCheckResult>((resolve) => {
    let settled = false;
    let sawBadVersionError = false;
    let probeSocket: WebSocket | null = null;

    const finish = (pass: boolean, observed: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (probeSocket && probeSocket.readyState === WebSocket.OPEN) {
        try {
          probeSocket.close();
        } catch {
          // Ignore
        }
      }
      resolve({
        id,
        status: pass ? 'pass' : 'fail',
        expected: spec.expected,
        observed,
        durationMs: Math.round(performance.now() - startPerf),
      });
    };

    const timeoutId = setTimeout(() => {
      finish(false, 'Timed out after 3000 ms');
    }, PROBE_TIMEOUT_MS);

    try {
      probeSocket = new WebSocket(resolveWsUrl());
      probeSocket.binaryType = 'arraybuffer';
    } catch {
      finish(false, 'Failed to open probe WebSocket');
      return;
    }

    probeSocket.onopen = () => {
      if (!probeSocket) return;

      if (id === 'wrong_version') {
        probeSocket.send(
          JSON.stringify({
            v: 99,
            t: 'session:hello',
            playerId: makeProbePlayerId('ver'),
            displayName: 'Probe',
          })
        );
        return;
      }

      // Checks 1, 2, 4, 5 perform a valid hello handshake first on the disposable probe socket
      probeSocket.send(
        JSON.stringify({
          v: PROTOCOL_VERSION,
          t: 'session:hello',
          playerId: makeProbePlayerId(id),
          displayName: 'Probe',
        })
      );
    };

    probeSocket.onmessage = (event: MessageEvent) => {
      if (!probeSocket || typeof event.data !== 'string') return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.t === 'session:welcome') {
        if (id === 'malformed_json') {
          probeSocket.send('{"v":1,"t":"chat:send","text":UNCLOSED_JSON');
        } else if (id === 'oversized_33kb') {
          const padding = 'A'.repeat(33 * 1024);
          probeSocket.send(
            JSON.stringify({
              v: PROTOCOL_VERSION,
              t: 'chat:send',
              text: padding,
            })
          );
        } else if (id === 'unknown_binary_opcode') {
          const unknownBinary = new Uint8Array([0xff, 0x00, 0x01, 0x02]);
          probeSocket.send(unknownBinary.buffer);
        } else if (id === 'chat_before_room') {
          probeSocket.send(
            JSON.stringify({
              v: PROTOCOL_VERSION,
              t: 'chat:send',
              text: 'Hello without room',
            })
          );
        }
        return;
      }

      if (msg.t === 'sys:error') {
        const errCode = String(msg.code ?? '');
        if (id === 'malformed_json') {
          finish(errCode === 'bad_frame', `sys:error (code: ${errCode})`);
        } else if (id === 'unknown_binary_opcode') {
          finish(errCode === 'bad_frame', `sys:error (code: ${errCode})`);
        } else if (id === 'chat_before_room') {
          finish(errCode === 'not_in_room', `sys:error (code: ${errCode})`);
        } else if (id === 'wrong_version') {
          if (errCode === 'bad_version') {
            sawBadVersionError = true;
          } else {
            finish(false, `sys:error (code: ${errCode})`);
          }
        }
      }
    };

    probeSocket.onclose = (event: CloseEvent) => {
      if (id === 'oversized_33kb') {
        finish(
          event.code === 1009,
          `WebSocket close code ${event.code}`
        );
      } else if (id === 'wrong_version') {
        const pass = sawBadVersionError && event.code === 4001;
        finish(
          pass,
          `${sawBadVersionError ? 'sys:error (code: bad_version) + ' : ''}close ${event.code}`
        );
      } else if (!settled) {
        finish(false, `Unexpected close ${event.code}`);
      }
    };
  });
}

/**
 * Check 6: Creates a disposable probe host in a temporary room, then opens a second disposable
 * attacker probe socket attempting to join/reclaim that seat with a forged token.
 */
async function runForgedTokenProbeCheck(
  spec: ProbeCheckSpec,
  startPerf: number
): Promise<ProbeCheckResult> {
  return new Promise<ProbeCheckResult>((resolve) => {
    let settled = false;
    let hostSocket: WebSocket | null = null;
    let attackerSocket: WebSocket | null = null;
    const victimPlayerId = makeProbePlayerId('victim');
    let tempRoomCode: string | null = null;

    const finish = (pass: boolean, observed: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      for (const sock of [attackerSocket, hostSocket]) {
        if (sock && sock.readyState === WebSocket.OPEN) {
          try {
            sock.close();
          } catch {
            // Ignore
          }
        }
      }
      resolve({
        id: spec.id,
        status: pass ? 'pass' : 'fail',
        expected: spec.expected,
        observed,
        durationMs: Math.round(performance.now() - startPerf),
      });
    };

    const timeoutId = setTimeout(() => {
      finish(false, 'Timed out after 3000 ms');
    }, PROBE_TIMEOUT_MS);

    try {
      hostSocket = new WebSocket(resolveWsUrl());
    } catch {
      finish(false, 'Failed to open host probe WebSocket');
      return;
    }

    hostSocket.onopen = () => {
      hostSocket?.send(
        JSON.stringify({
          v: PROTOCOL_VERSION,
          t: 'session:hello',
          playerId: victimPlayerId,
          displayName: 'ProbeHost',
        })
      );
    };

    hostSocket.onmessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.t === 'session:welcome') {
        hostSocket?.send(
          JSON.stringify({
            v: PROTOCOL_VERSION,
            t: 'room:create',
            displayName: 'ProbeHost',
          })
        );
        return;
      }

      if (msg.t === 'room:state' && !tempRoomCode) {
        const roomObj = msg.room as { roomCode?: string } | undefined;
        if (!roomObj?.roomCode) return;
        tempRoomCode = roomObj.roomCode;

        // Open attacker probe socket with a separate hello identity, then attempt to join as victim or pass forged token
        attackerSocket = new WebSocket(resolveWsUrl());
        attackerSocket.onopen = () => {
          // Attacker tries to authenticate as victimPlayerId with a forged sessionToken
          attackerSocket?.send(
            JSON.stringify({
              v: PROTOCOL_VERSION,
              t: 'session:hello',
              playerId: victimPlayerId,
              sessionToken: 'forged-token-000000000000000000000000',
              displayName: 'Attacker',
            })
          );
        };
        attackerSocket.onmessage = (atkEvent: MessageEvent) => {
          if (typeof atkEvent.data !== 'string') return;
          const atkMsg = JSON.parse(atkEvent.data) as Record<string, unknown>;
          if (atkMsg.t === 'sys:error') {
            const errCode = String(atkMsg.code ?? '');
            finish(
              errCode === 'unauthorized',
              `sys:error (code: ${errCode})`
            );
          }
        };
      }
    };
  });
}
