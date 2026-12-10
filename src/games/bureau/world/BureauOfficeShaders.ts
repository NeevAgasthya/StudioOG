import * as THREE from 'three';

/**
 * Animated Raindrop-Streak Colonial Window Glass Shader (`THREE.ShaderMaterial`).
 * Renders layered vertical monsoon rivulets, clinging micro-beads, and distorted
 * warm 2700K sodium streetlamp light refracting across the glass pane.
 */
export function createRaindropWindowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSodiumColor: { value: new THREE.Color('#D4A359') },
      uNightTint: { value: new THREE.Color('#131A1F') },
      uRainIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSodiumColor;
      uniform vec3 uNightTint;
      uniform float uRainIntensity;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      // Single vertical raindrop rivulet layer
      float rainLayer(vec2 uv, float cols, float speed, float time) {
        vec2 grid = vec2(cols, cols * 0.24);
        vec2 st = uv * grid;
        float colSeed = hash12(vec2(floor(st.x), cols));
        st.y += time * speed * (0.75 + colSeed * 0.65) + colSeed * 17.0;

        vec2 cellId = floor(st);
        vec2 local = fract(st) - 0.5;

        float rnd = hash12(cellId + cols * 3.1);
        float wobble = sin(uv.y * 18.0 + rnd * 6.2831 + colSeed * 4.0) * 0.14;
        float dropX = (rnd - 0.5) * 0.42 + wobble;

        // Head droplet at bottom of streak
        float headY = -0.22 + sin(time * 2.4 + rnd * 12.0) * 0.08;
        vec2 dHead = vec2((local.x - dropX) * 2.4, (local.y - headY) * 1.15);
        float head = smoothstep(0.24, 0.05, length(dHead));

        // Vertical watery tail above the head
        float tailMask = smoothstep(-0.26, 0.44, local.y) * smoothstep(0.5, 0.12, local.y);
        float tailWidth = smoothstep(0.11, 0.015, abs(local.x - dropX));
        float tail = tailMask * tailWidth * 0.62;

        return clamp(head + tail, 0.0, 1.0) * step(0.22, rnd);
      }

      void main() {
        float t = uTime;
        float layerA = rainLayer(vUv, 26.0, 0.42, t);
        float layerB = rainLayer(vUv + vec2(0.17, 0.31), 42.0, 0.28, t * 0.85);
        float layerC = rainLayer(vUv + vec2(0.41, 0.63), 68.0, 0.14, t * 0.55);
        float streaks = clamp((layerA * 0.78 + layerB * 0.54 + layerC * 0.32) * uRainIntensity, 0.0, 1.0);

        // Mullion shadow crossbars (3x2 colonial window grid) so droplets gather along muntins
        float mullionX = smoothstep(0.018, 0.004, min(abs(vUv.x - 0.333), abs(vUv.x - 0.666)));
        float mullionY = smoothstep(0.022, 0.005, abs(vUv.y - 0.5));
        float mullionBead = clamp(mullionX + mullionY, 0.0, 1.0) * 0.35;

        // Condensation mist near glass perimeter
        vec2 edge = min(vUv, 1.0 - vUv);
        float borderFog = smoothstep(0.15, 0.0, min(edge.x, edge.y));

        // Refracted warm sodium streetlamp glow concentrated on the upper-right exterior
        vec2 lampCenter = vec2(0.66, 0.54) + vec2(streaks * 0.045, -streaks * 0.065);
        float lampHalo = exp(-dot(vUv - lampCenter, vUv - lampCenter) * 7.2);

        // Subtle match-flame orange glint toward left-lower tea stall sightline
        vec2 matchCenter = vec2(0.38, 0.32);
        float matchGlint = exp(-dot(vUv - matchCenter, vUv - matchCenter) * 26.0) * (0.76 + 0.24 * sin(t * 11.0));

        // Rivulet edge specular glint
        float rivuletSpec = pow(streaks, 2.2) * (0.45 + lampHalo * 0.65);

        vec3 glassColor = uNightTint * 0.84;
        glassColor += uSodiumColor * (lampHalo * 0.44 + streaks * (0.30 + lampHalo * 0.58) + rivuletSpec * 0.24);
        glassColor += vec3(0.90, 0.48, 0.18) * matchGlint * (0.38 + streaks * 0.48);
        glassColor += vec3(0.62, 0.70, 0.66) * (borderFog * 0.17 + mullionBead * 0.12);

        float alpha = clamp(0.19 + borderFog * 0.28 + streaks * 0.38 + lampHalo * 0.08 + mullionBead * 0.15, 0.15, 0.78);
        gl_FragColor = vec4(glassColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Animated Darkroom Chemical Developer Liquid Ripple Shader (`THREE.ShaderMaterial`).
 * Renders subtle liquid capillary ripples and crimson safelight reflections inside
 * the 3 stainless-steel developer trays.
 */
export function createDeveloperTrayLiquidMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: new THREE.Color('#2B090B') },
      uSafelightColor: { value: new THREE.Color('#9B1C1C') },
      uHighlightColor: { value: new THREE.Color('#E3725B') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uBaseColor;
      uniform vec3 uSafelightColor;
      uniform vec3 uHighlightColor;
      varying vec2 vUv;

      void main() {
        vec2 centered = vUv - 0.5;
        float dist = length(centered);

        // Dual subtle concentric ripples + gentle tray slosh
        float rippleA = sin(dist * 32.0 - uTime * 2.8) * exp(-dist * 3.5);
        float rippleB = sin((vUv.x * 16.0 + vUv.y * 10.0) + uTime * 1.9) * 0.35;
        float wave = clamp(0.5 + (rippleA * 0.55 + rippleB * 0.35), 0.0, 1.0);

        float spec = pow(wave, 4.0) * 0.72;
        float rimGlow = smoothstep(0.52, 0.22, dist);

        vec3 col = mix(uBaseColor, uSafelightColor, 0.35 + rimGlow * 0.42);
        col += uHighlightColor * spec;

        gl_FragColor = vec4(col, 0.92);
      }
    `,
    transparent: true,
    depthWrite: true,
  });
}

export type BureauSignageKind =
  | 'darkroom_motto'
  | 'corkboard_canvas'
  | 'railway_clock_1142'
  | 'dispatch_map'
  | 'sticky_note_line2'
  | 'crt_terminal'
  | 'cardboard_box_label'
  | 'chalk_1142';

/**
 * Generates crisp procedural signage textures via 2D Canvas in browser environments,
 * with a deterministic DataTexture fallback for headless Node/Vitest suites.
 */
export function createBureauSignageTexture(
  kind: BureauSignageKind
): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) {
      const off = i * 4;
      data[off] = kind === 'crt_terminal' ? 40 : 210;
      data[off + 1] = kind === 'crt_terminal' ? 160 : 195;
      data[off + 2] = kind === 'sticky_note_line2' ? 90 : 165;
      data[off + 3] = 255;
    }
    const fallback = new THREE.DataTexture(data, 64, 64, THREE.RGBAFormat);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    return fallback;
  }

  const canvas = document.createElement('canvas');
  const dims: Record<BureauSignageKind, [number, number]> = {
    darkroom_motto: [512, 224],
    corkboard_canvas: [1024, 540],
    railway_clock_1142: [256, 256],
    dispatch_map: [512, 384],
    sticky_note_line2: [256, 256],
    crt_terminal: [512, 384],
    cardboard_box_label: [256, 128],
    chalk_1142: [256, 128],
  };
  const [w, h] = dims[kind];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    if (kind === 'darkroom_motto') {
      ctx.fillStyle = '#EFECE6';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#3A3D40';
      ctx.lineWidth = 10;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.strokeStyle = '#9B1C1C';
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, w - 48, h - 48);

      ctx.fillStyle = '#141417';
      ctx.font = 'italic 600 22px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('"In the darkroom, white turns black', w / 2, 82);
      ctx.fillText('and black turns white.', w / 2, 114);
      ctx.fillText('What the eye calls empty', w / 2, 148);
      ctx.fillText('is only undeveloped."', w / 2, 180);
    } else if (kind === 'corkboard_canvas') {
      // Warm corkboard backdrop with fleck texture
      ctx.fillStyle = '#7A593B';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        const px = (i * 197) % w;
        const py = (i * 131) % h;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(54,36,20,0.28)' : 'rgba(180,140,95,0.22)';
        ctx.fillRect(px, py, 3, 3);
      }

      // Top-center Agency Signboard
      ctx.fillStyle = '#EFECE6';
      ctx.fillRect(280, 26, 464, 96);
      ctx.strokeStyle = '#141417';
      ctx.lineWidth = 3;
      ctx.strokeRect(286, 32, 452, 84);
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 26px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('BUREAU 13', 512, 68);
      ctx.font = '600 14px monospace';
      ctx.fillStyle = '#524438';
      ctx.fillText('LOST PROPERTY · MISSING PERSONS · ₹500 ADVANCE', 512, 98);

      // Left: Secunderabad Yard 4 Schematic
      ctx.fillStyle = '#D8C7A8';
      ctx.fillRect(54, 152, 340, 290);
      ctx.strokeStyle = '#3A3D40';
      ctx.lineWidth = 2;
      ctx.strokeRect(64, 162, 320, 270);
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('SECUNDERABAD YARD 4 — SCHEMATIC', 76, 188);
      ctx.strokeStyle = '#3A3D40';
      ctx.lineWidth = 3;
      for (let r = 0; r < 4; r++) {
        ctx.beginPath();
        ctx.moveTo(78, 232 + r * 42);
        ctx.lineTo(368, 232 + r * 42);
        ctx.stroke();
      }
      ctx.fillStyle = '#9B1C1C';
      ctx.font = 'bold 14px monospace';
      ctx.fillText('PLATFORM 4 · SIGNAL BOX · 11:42', 78, 410);

      // Right: 4 Polaroid Evidence Slots
      const slotLabels = [
        'EXHIBIT A: YARD 4',
        'EXHIBIT B: TEA STALL',
        'EXHIBIT C: LINE 2',
        'EXHIBIT D: ROLL #09',
      ];
      for (let i = 0; i < 4; i++) {
        const sx = 458 + (i % 2) * 245;
        const sy = 152 + Math.floor(i / 2) * 180;
        ctx.fillStyle = '#F5F2EB';
        ctx.fillRect(sx, sy, 210, 156);
        ctx.fillStyle = '#191B1E';
        ctx.fillRect(sx + 12, sy + 12, 186, 108);
        ctx.fillStyle = '#3A3D40';
        ctx.font = '600 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(slotLabels[i]!, sx + 105, sy + 142);

        // Brass/Oxblood pushpin
        ctx.fillStyle = '#9B1C1C';
        ctx.beginPath();
        ctx.arc(sx + 105, sy + 10, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'railway_clock_1142') {
      ctx.fillStyle = '#EFECE6';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#3A3D40';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(128, 128, 114, 0, Math.PI * 2);
      ctx.stroke();

      // Hour ticks
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
        ctx.strokeStyle = '#141417';
        ctx.lineWidth = i % 3 === 0 ? 5 : 2.5;
        ctx.beginPath();
        ctx.moveTo(128 + Math.cos(ang) * 90, 128 + Math.sin(ang) * 90);
        ctx.lineTo(128 + Math.cos(ang) * 106, 128 + Math.sin(ang) * 106);
        ctx.stroke();
      }
      ctx.fillStyle = '#3A3D40';
      ctx.font = 'bold 14px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('S.C. RLY', 128, 86);

      // Hands frozen at 11:42:
      // Hour hand ~ 11.7 hrs => ((11.7/12)*2PI - PI/2)
      const hrAng = (11.7 / 12) * Math.PI * 2 - Math.PI / 2;
      const minAng = (42 / 60) * Math.PI * 2 - Math.PI / 2;
      ctx.strokeStyle = '#141417';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      ctx.lineTo(128 + Math.cos(hrAng) * 58, 128 + Math.sin(hrAng) * 58);
      ctx.stroke();

      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      ctx.lineTo(128 + Math.cos(minAng) * 86, 128 + Math.sin(minAng) * 86);
      ctx.stroke();

      // Cracked glass diagonal hairline
      ctx.strokeStyle = 'rgba(70,82,86,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(46, 52);
      ctx.lineTo(118, 122);
      ctx.lineTo(202, 168);
      ctx.moveTo(118, 122);
      ctx.lineTo(96, 198);
      ctx.stroke();
    } else if (kind === 'dispatch_map') {
      ctx.fillStyle = '#D8C7A8';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#5C4D3B';
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 20px Georgia, serif';
      ctx.fillText('SECUNDERABAD DIVISION — DISPATCH MAP', 26, 44);

      // Rail corridors
      ctx.strokeStyle = '#3A3D40';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(40, 120);
      ctx.bezierCurveTo(180, 130, 320, 210, 470, 180);
      ctx.moveTo(70, 310);
      ctx.lineTo(440, 260);
      ctx.stroke();

      const sites: readonly [number, number, string][] = [
        [118, 136, '1. YARD 4'],
        [244, 174, '2. TEA STALL'],
        [360, 232, '3. MORTUARY'],
        [184, 294, '4. MINT LAB'],
      ];
      for (const [sx, sy, label] of sites) {
        ctx.fillStyle = '#D4A359';
        ctx.beginPath();
        ctx.arc(sx, sy, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#9B1C1C';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = '#141417';
        ctx.font = 'bold 14px monospace';
        ctx.fillText(label, sx + 14, sy + 5);
      }
    } else if (kind === 'sticky_note_line2') {
      ctx.fillStyle = '#E8CF6B';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#C9AE4B';
      ctx.fillRect(0, 0, w, 24);
      ctx.fillStyle = '#1B1A17';
      ctx.font = 'bold 20px Georgia, serif';
      ctx.fillText("Line 2 dead since '98 —", 16, 68);
      ctx.fillText('disconnected from street.', 16, 102);
      ctx.fillText('Only rings from', 16, 146);
      ctx.fillText('ground-floor intercom', 16, 180);
      ctx.fillText('box.', 16, 214);
    } else if (kind === 'crt_terminal') {
      ctx.fillStyle = '#09110D';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#6BD496';
      ctx.font = 'bold 18px monospace';
      ctx.fillText('BUREAU-13 ARCHIVIST TERMINAL // 2004', 24, 44);
      ctx.font = '15px monospace';
      ctx.fillStyle = '#9FB3A8';
      ctx.fillText('> MOUNT /SECUNDERABAD/YARD4_LOG.DB', 24, 86);
      ctx.fillText('> CASE 01: THE EXPOSURE [ACTIVE]', 24, 118);
      ctx.fillText('> ANOMALY TIMESTAMP: 11:42 IST', 24, 150);
      ctx.fillText('> LINE 2 INTERCOM TRACE: STANDBY', 24, 182);
      ctx.fillText('> DARKROOM PLATE INDEX: 08 / 09', 24, 214);
      ctx.fillStyle = '#D4A359';
      ctx.fillText('> WARNING: ROLL #09 UNACCOUNTED_', 24, 258);

      // Subtle CRT scanlines
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      for (let y = 0; y < h; y += 4) {
        ctx.fillRect(0, y, w, 2);
      }
    } else if (kind === 'cardboard_box_label') {
      ctx.fillStyle = '#8F6E4A';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#EFECE6';
      ctx.fillRect(24, 24, w - 48, h - 48);
      ctx.strokeStyle = '#3A3D40';
      ctx.lineWidth = 3;
      ctx.strokeRect(24, 24, w - 48, h - 48);
      ctx.fillStyle = '#141417';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Prev. Tenant', w / 2, 58);
      ctx.fillText('— Room 13 —', w / 2, 88);
    } else if (kind === 'chalk_1142') {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(239, 236, 230, 0.88)';
      ctx.font = 'bold 74px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('11:42', w / 2, 86);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
