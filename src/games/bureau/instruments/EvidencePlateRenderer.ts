export interface EvidencePlateSpec {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly category: 'photo' | 'dossier' | 'audio' | 'registry' | 'darkroom' | 'note';
  readonly backNote?: string;
}

const MAX_PLATE_CACHE_ENTRIES = 64;
const plateCache = new Map<string, string>();

function setCachedPlate(key: string, value: string): void {
  if (plateCache.has(key)) {
    plateCache.delete(key);
  } else if (plateCache.size >= MAX_PLATE_CACHE_ENTRIES) {
    const oldestKey = plateCache.keys().next().value;
    if (oldestKey !== undefined) {
      plateCache.delete(oldestKey);
    }
  }
  plateCache.set(key, value);
}

/**
 * Generates a deterministic, archival-grade 4:3 documentary photograph or forensic plate
 * (`480×360` dataUrl) for any Bureau 13 evidence exhibit that does not come from a live
 * 3D SLR camera snapshot. Ensures zero blank cards, zero generic icons, and zero circular placeholders.
 */
export function renderProceduralEvidencePlate(spec: EvidencePlateSpec): string {
  const cacheKey = `${spec.id}::${spec.category}::${spec.title}`;
  const cached = plateCache.get(cacheKey);
  if (cached) {
    // Refresh LRU order
    plateCache.delete(cacheKey);
    plateCache.set(cacheKey, cached);
    return cached;
  }

  if (typeof document === 'undefined') {
    const svg = buildHeadlessArchivalSvg(spec);
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    setCachedPlate(cacheKey, encoded);
    return encoded;
  }

  const w = 480;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const fallback = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      buildHeadlessArchivalSvg(spec)
    )}`;
    setCachedPlate(cacheKey, fallback);
    return fallback;
  }

  const idLower = `${spec.id} ${spec.title}`.toLowerCase();

  if (idLower.includes('schematic') || idLower.includes('yard 4') && spec.category === 'dossier') {
    drawYard4SchematicPlate(ctx, w, h);
  } else if (idLower.includes('clock')) {
    drawFrozenClockPlate(ctx, w, h);
  } else if (idLower.includes('motto')) {
    drawDarkroomMottoPlate(ctx, w, h);
  } else if (idLower.includes('logbook')) {
    drawSignalLogbookPlate(ctx, w, h);
  } else if (idLower.includes('chappal') || idLower.includes('locker')) {
    drawLocker07ChappalPlate(ctx, w, h);
  } else if (idLower.includes('portrait') || idLower.includes('5th')) {
    drawFivePortraitsPlate(ctx, w, h);
  } else if (idLower.includes('overhead') || idLower.includes('wet_negative') || idLower.includes('grate')) {
    drawOverheadGrateNegativePlate(ctx, w, h);
  } else if (idLower.includes('roll09') || idLower.includes('roll #09') || idLower.includes('roll_09') || idLower.includes('bribe')) {
    drawRoll09Plate(ctx, w, h, idLower.includes('bribe') || idLower.includes('invert'));
  } else if (idLower.includes('shadow') || idLower.includes('crime') || idLower.includes('track4') || idLower.includes('derailment')) {
    drawTrack4CrimePhotoPlate(ctx, w, h);
  } else if (idLower.includes('clipping') || idLower.includes('1997')) {
    drawNewspaperClippingPlate(ctx, w, h);
  } else if (spec.category === 'audio' || idLower.includes('bell') || idLower.includes('whisper') || idLower.includes('audio')) {
    drawAudioSpectrogramPlate(ctx, w, h, spec.title);
  } else if (spec.category === 'registry' || idLower.includes('register') || idLower.includes('archive')) {
    drawRegistryMicrofichePlate(ctx, w, h, spec.title, spec.subtitle);
  } else if (idLower.includes('pratap') || idLower.includes('confession') || idLower.includes('timer')) {
    drawConfessionPlate(ctx, w, h);
  } else if (idLower.includes('line 2') || idLower.includes('subba') || idLower.includes('advance')) {
    drawAdvanceVoucherPlate(ctx, w, h, spec.title);
  } else if (spec.category === 'note') {
    drawDetectiveNotePlate(ctx, w, h, spec.title, spec.subtitle);
  } else {
    drawGenericArchivalDossierPlate(ctx, w, h, spec);
  }

  // Subtle archival film/paper grain & delicate corner framing
  applyArchivalFinish(ctx, w, h, spec.category === 'photo' || spec.category === 'darkroom');

  let dataUrl: string;
  try {
    dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  } catch {
    dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      buildHeadlessArchivalSvg(spec)
    )}`;
  }
  setCachedPlate(cacheKey, dataUrl);
  return dataUrl;
}

function drawYard4SchematicPlate(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // Architectural cyanotype / oxidized railway blueprint
  ctx.fillStyle = '#18242E';
  ctx.fillRect(0, 0, w, h);

  // Drafting grid
  ctx.strokeStyle = 'rgba(159, 179, 168, 0.14)';
  ctx.lineWidth = 1;
  for (let x = 20; x < w; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 16);
    ctx.lineTo(x, h - 16);
    ctx.stroke();
  }
  for (let y = 20; y < h; y += 24) {
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(w - 16, y);
    ctx.stroke();
  }

  // Outer engineering border
  ctx.strokeStyle = 'rgba(239, 236, 230, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(16, 16, w - 32, h - 32);

  // Railway tracks 1–4 with Track 4 siding branch
  ctx.strokeStyle = '#EFECE6';
  ctx.lineWidth = 2.2;
  const trackYs = [110, 152, 194, 244];
  trackYs.forEach((ty, idx) => {
    ctx.beginPath();
    ctx.moveTo(32, ty);
    ctx.lineTo(w - 32, ty);
    ctx.stroke();

    // Rail sleepers ticks
    ctx.strokeStyle = 'rgba(239, 236, 230, 0.28)';
    ctx.lineWidth = 1;
    for (let sx = 42; sx < w - 36; sx += 14) {
      ctx.beginPath();
      ctx.moveTo(sx, ty - 5);
      ctx.lineTo(sx, ty + 5);
      ctx.stroke();
    }
    ctx.strokeStyle = '#EFECE6';
    ctx.lineWidth = 2.2;

    ctx.fillStyle = 'rgba(216, 199, 168, 0.85)';
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.fillText(`TRACK 0${idx + 1}`, 36, ty - 9);
  });

  // Switch junction from Track 3 -> Track 4
  ctx.strokeStyle = '#D4A359';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(155, 194);
  ctx.bezierCurveTo(205, 194, 215, 244, 265, 244);
  ctx.stroke();

  // Signal Cabin 4 footprint box
  ctx.fillStyle = 'rgba(212, 163, 89, 0.16)';
  ctx.strokeStyle = '#D4A359';
  ctx.lineWidth = 1.8;
  ctx.fillRect(108, 52, 92, 42);
  ctx.strokeRect(108, 52, 92, 42);
  ctx.fillStyle = '#EFECE6';
  ctx.font = 'bold 10px ui-monospace, monospace';
  ctx.fillText('SIGNAL CABIN 4', 114, 76);

  // Platform 6 Parcel Godown block
  ctx.fillStyle = 'rgba(159, 179, 168, 0.14)';
  ctx.strokeStyle = '#9FB3A8';
  ctx.fillRect(326, 268, 118, 52);
  ctx.strokeRect(326, 268, 118, 52);
  ctx.fillStyle = '#EFECE6';
  ctx.fillText('PLAT. 6 GODOWN', 336, 298);

  // Red grease-pencil anomaly marker at Track 4 switch
  ctx.strokeStyle = '#C93A3A';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(258, 244, 48, 22, -0.1, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#E56B6F';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('DIVERTED 11:42', 214, 220);

  // Blueprint title block
  ctx.fillStyle = 'rgba(12, 18, 24, 0.85)';
  ctx.fillRect(24, 286, 250, 44);
  ctx.strokeStyle = 'rgba(239, 236, 230, 0.35)';
  ctx.strokeRect(24, 286, 250, 44);
  ctx.fillStyle = '#D4A359';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('SOUTH CENTRAL RAILWAY · YARD 4', 34, 304);
  ctx.fillStyle = '#9FB3A8';
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText('SECUNDERABAD DIV. · REV OCT 1997', 34, 321);
}

function drawFrozenClockPlate(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // Macro photograph of oxidized brass wall clock seized at 11:42
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, 290);
  bg.addColorStop(0, '#2B241B');
  bg.addColorStop(1, '#0C0B0B');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.5;

  // Heavy oxidized brass bezel
  const brass = ctx.createLinearGradient(cx - 135, cy - 135, cx + 135, cy + 135);
  brass.addColorStop(0, '#8A6732');
  brass.addColorStop(0.35, '#D4A359');
  brass.addColorStop(0.7, '#5A411F');
  brass.addColorStop(1, '#2D200E');
  ctx.fillStyle = brass;
  ctx.beginPath();
  ctx.arc(cx, cy, 134, 0, Math.PI * 2);
  ctx.fill();

  // Aged parchment dial face
  const dial = ctx.createRadialGradient(cx - 18, cy - 22, 10, cx, cy, 118);
  dial.addColorStop(0, '#EFE7D4');
  dial.addColorStop(0.75, '#D5C39F');
  dial.addColorStop(1, '#9E8A68');
  ctx.fillStyle = dial;
  ctx.beginPath();
  ctx.arc(cx, cy, 116, 0, Math.PI * 2);
  ctx.fill();

  // Minute ticks & Roman/railway numerals
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const isHour = i % 5 === 0;
    const r0 = isHour ? 94 : 103;
    const r1 = 110;
    ctx.strokeStyle = isHour ? '#1E1A16' : 'rgba(30, 26, 22, 0.45)';
    ctx.lineWidth = isHour ? 2.6 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = '#1E1A16';
  ctx.font = 'bold 12px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('S.C. RAILWAY', cx, cy - 42);
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText('SECUNDERABAD', cx, cy + 56);

  // Hands frozen at 11:42
  const hourAngle = ((11 + 42 / 60) / 12) * Math.PI * 2 - Math.PI / 2;
  const minAngle = (42 / 60) * Math.PI * 2 - Math.PI / 2;

  ctx.strokeStyle = '#141417';
  ctx.lineCap = 'round';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(hourAngle) * 62, cy + Math.sin(hourAngle) * 62);
  ctx.stroke();

  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(minAngle) * 92, cy + Math.sin(minAngle) * 92);
  ctx.stroke();

  ctx.fillStyle = '#8C1B1B';
  ctx.beginPath();
  ctx.arc(cx, cy, 7, 0, Math.PI * 2);
  ctx.fill();

  // Diagonal hairline glass crack across dial
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - 88, cy - 68);
  ctx.lineTo(cx - 12, cy - 10);
  ctx.lineTo(cx + 26, cy + 28);
  ctx.lineTo(cx + 96, cy + 62);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(20, 20, 23, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 12, cy - 10);
  ctx.lineTo(cx - 44, cy + 36);
  ctx.stroke();
  ctx.textAlign = 'left';
}

function drawDarkroomMottoPlate(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 30, w * 0.5, h * 0.5, 310);
  bg.addColorStop(0, '#3D1114');
  bg.addColorStop(1, '#0F0709');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Dark teak wooden frame
  ctx.fillStyle = '#2A1D15';
  ctx.fillRect(36, 46, w - 72, h - 92);
  ctx.strokeStyle = '#6A4D36';
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 52, w - 84, h - 104);

  // Aged crimson-lit enamel plaque
  ctx.fillStyle = '#171113';
  ctx.fillRect(58, 68, w - 116, h - 136);
  ctx.strokeStyle = 'rgba(212, 163, 89, 0.5)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(66, 76, w - 132, h - 152);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#D4A359';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('BUREAU 13 · CRIMSON DARKROOM THRESHOLD', w * 0.5, 114);

  ctx.fillStyle = '#EFECE6';
  ctx.font = 'italic 22px Georgia, serif';
  ctx.fillText('“In the darkroom,', w * 0.5, 162);
  ctx.fillText('white turns black and', w * 0.5, 194);
  ctx.fillText('black turns white.”', w * 0.5, 226);

  ctx.fillStyle = '#D8C7A8';
  ctx.font = '11px ui-monospace, monospace';
  ctx.fillText('WHAT THE EYE CALLS EMPTY IS ONLY UNDEVELOPED', w * 0.5, 264);
  ctx.textAlign = 'left';
}

function drawSignalLogbookPlate(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // Grazing-angle torchlit paper surface
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#352A1D');
  grad.addColorStop(0.55, '#9C835D');
  grad.addColorStop(1, '#261E16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Torn ledger page
  ctx.fillStyle = '#D8C7A8';
  ctx.beginPath();
  ctx.moveTo(32, 26);
  ctx.lineTo(w - 40, 26);
  ctx.lineTo(w - 58, 92);
  ctx.lineTo(w - 30, 160);
  ctx.lineTo(w - 52, 250);
  ctx.lineTo(w - 34, h - 26);
  ctx.lineTo(32, h - 26);
  ctx.closePath();
  ctx.fill();

  // Horizontal ledger rulings
  ctx.strokeStyle = 'rgba(58, 61, 64, 0.25)';
  ctx.lineWidth = 1;
  for (let y = 70; y < h - 36; y += 26) {
    ctx.beginPath();
    ctx.moveTo(46, y);
    ctx.lineTo(w - 54, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(155, 28, 28, 0.45)';
  ctx.beginPath();
  ctx.moveTo(118, 34);
  ctx.lineTo(118, h - 34);
  ctx.stroke();

  // Embossed graphite impression revealed by grazing light
  ctx.fillStyle = '#4B3E2F';
  ctx.font = 'bold 12px ui-monospace, monospace';
  ctx.fillText('SIGNAL CABIN 4 — SWITCH REGISTER', 52, 58);

  ctx.fillStyle = 'rgba(42, 34, 24, 0.72)';
  ctx.font = 'italic 16px Georgia, serif';
  ctx.fillText('Oct 14, 1997  ·  11:42 AM', 54, 114);
  ctx.fillText('Private Cargo Rake — Diverted Track 4', 54, 166);
  ctx.fillText('Order signed: Insp. Pratap & S.R.', 54, 218);

  // Grazing beam highlight across text
  const beam = ctx.createLinearGradient(0, 80, w, 240);
  beam.addColorStop(0, 'rgba(212, 163, 89, 0.32)');
  beam.addColorStop(0.5, 'rgba(255, 232, 180, 0.14)');
  beam.addColorStop(1, 'rgba(10, 10, 12, 0.35)');
  ctx.fillStyle = beam;
  ctx.fillRect(0, 0, w, h);
}

function drawTrack4CrimePhotoPlate(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // High-contrast 1997 monochrome silver-gelatin crime-scene photograph of Track 4
  ctx.fillStyle = '#151517';
  ctx.fillRect(0, 0, w, h);

  // Overcast morning sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, 175);
  sky.addColorStop(0, '#595B5E');
  sky.addColorStop(1, '#A6A49C');
  ctx.fillStyle = sky;
  ctx.fillRect(18, 18, w - 36, 155);

  // Gravel ballast ground
  const grd = ctx.createLinearGradient(0, 170, 0, h - 18);
  grd.addColorStop(0, '#44423E');
  grd.addColorStop(1, '#1A1918');
  ctx.fillStyle = grd;
  ctx.fillRect(18, 173, w - 36, h - 191);

  // Perspective railway tracks receding to horizon
  ctx.strokeStyle = '#CFCBC0';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(110, h - 20);
  ctx.lineTo(222, 173);
  ctx.moveTo(310, h - 20);
  ctx.lineTo(256, 173);
  ctx.stroke();

  // Signal pole casting a sharp 38° WEST-ANGLED MORNING SHADOW
  ctx.fillStyle = '#18181A';
  ctx.fillRect(326, 68, 14, 152);
  ctx.fillRect(306, 86, 46, 8);

  // Sharp west-angled shadow across rails (crucial forensic proof!)
  ctx.fillStyle = 'rgba(10, 10, 12, 0.78)';
  ctx.beginPath();
  ctx.moveTo(326, 220);
  ctx.lineTo(340, 220);
  ctx.lineTo(148, 286);
  ctx.lineTo(132, 274);
  ctx.closePath();
  ctx.fill();

  // Forensic protractor callout overlay
  ctx.strokeStyle = '#D4A359';
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(332, 220);
  ctx.lineTo(142, 282);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = 'rgba(15, 15, 18, 0.85)';
  ctx.fillRect(28, 294, 240, 34);
  ctx.fillStyle = '#D4A359';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('SHADOW ANGLE: 38° W (MORNING SUN)', 38, 315);
}

function drawLocker07ChappalPlate(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // Cold pale-green mortuary stainless steel tray
  const steel = ctx.createLinearGradient(0, 0, w, h);
  steel.addColorStop(0, '#5A6D68');
  steel.addColorStop(0.5, '#869B94');
  steel.addColorStop(1, '#3D4B47');
  ctx.fillStyle = steel;
  ctx.fillRect(0, 0, w, h);

  // Tray recessed border
  ctx.strokeStyle = 'rgba(20, 28, 26, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  // Size 7 rubber chappal sole silhouette (sculpted sandal footprint + Y-strap)
  ctx.save();
  ctx.translate(w * 0.48, h * 0.48);
  ctx.rotate(-0.18);
  ctx.fillStyle = '#5E1818';
  ctx.beginPath();
  ctx.ellipse(0, 0, 108, 44, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#240808';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Rubber Y-strap
  ctx.strokeStyle = '#9B2C2C';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(-10, -28);
  ctx.moveTo(64, 0);
  ctx.lineTo(-10, 28);
  ctx.stroke();
  ctx.restore();

  // Forensic centimeter scale ruler at bottom
  ctx.fillStyle = '#EFECE6';
  ctx.fillRect(72, 276, 336, 30);
  ctx.fillStyle = '#141417';
  for (let i = 0; i <= 24; i++) {
    const rx = 80 + i * 13;
    const rh = i % 5 === 0 ? 16 : 9;
    ctx.fillRect(rx, 276, 1.5, rh);
  }
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('LOCKER #07 · SIZE 7 (24.5 CM) ≠ KESHAV SIZE 10', 84, 300);
}

function drawFivePortraitsPlate(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const roomBg = ctx.createLinearGradient(0, 0, 0, h);
  roomBg.addColorStop(0, '#171112');
  roomBg.addColorStop(1, '#0B090A');
  ctx.fillStyle = roomBg;
  ctx.fillRect(0, 0, w, h);

  // Subtle darkroom drying wire with slight catenary sag
  ctx.strokeStyle = '#8F949B';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(12, 52);
  ctx.quadraticCurveTo(w * 0.5, 62, w - 12, 52);
  ctx.stroke();

  const portraits = [
    { name: 'VENKAT', role: 'SIG. CLERK', tilt: -0.025, coat: '#33312E', hair: '#1A1816', crossed: true },
    { name: 'REKHA', role: 'AUTOPSY', tilt: 0.018, coat: '#46413C', hair: '#181615', crossed: true },
    { name: 'SURESH', role: 'FOREMAN', tilt: -0.015, coat: '#2B2B2C', hair: '#252320', crossed: true },
    { name: 'PRATAP', role: 'INSPECTOR', tilt: 0.02, coat: '#3B362A', hair: '#1A1816', crossed: false },
    { name: '???', role: 'BLEACHED', tilt: -0.012, coat: '#FFFFFF', hair: '#FFFFFF', crossed: false },
  ];

  portraits.forEach((p, i) => {
    const px = 22 + i * 89;
    const py = 74;
    const pw = 78;
    const ph = 190;

    ctx.save();
    ctx.translate(px + pw * 0.5, py);
    ctx.rotate(p.tilt);

    // Wooden clothespin gripping wire
    ctx.fillStyle = '#8C653E';
    ctx.fillRect(-5, -24, 10, 30);
    ctx.fillStyle = '#563C22';
    ctx.fillRect(-5, -10, 10, 4);

    // Silver-gelatin print border
    ctx.fillStyle = i === 4 ? '#F6F4EE' : '#D2CBBF';
    ctx.fillRect(-pw * 0.5, 0, pw, ph);

    const ix = -pw * 0.5 + 6;
    const iy = 8;
    const iw = pw - 12;
    const ih = ph - 42;

    if (i < 4) {
      // Shaded studio portrait background
      const bg = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
      bg.addColorStop(0, '#44403B');
      bg.addColorStop(0.6, '#262320');
      bg.addColorStop(1, '#141211');
      ctx.fillStyle = bg;
      ctx.fillRect(ix, iy, iw, ih);

      // Tailored coat shoulders & collar lapels (sculpted polygon, zero circle-on-oval icon)
      ctx.fillStyle = p.coat;
      ctx.beginPath();
      ctx.moveTo(ix + 2, iy + ih);
      ctx.lineTo(ix + 8, iy + ih - 44);
      ctx.lineTo(ix + iw * 0.5 - 10, iy + ih - 56);
      ctx.lineTo(ix + iw * 0.5 + 10, iy + ih - 56);
      ctx.lineTo(ix + iw - 8, iy + ih - 44);
      ctx.lineTo(ix + iw - 2, iy + ih);
      ctx.closePath();
      ctx.fill();

      // Shirt collar V-neck
      ctx.fillStyle = '#ABA394';
      ctx.beginPath();
      ctx.moveTo(ix + iw * 0.5 - 8, iy + ih - 55);
      ctx.lineTo(ix + iw * 0.5, iy + ih - 32);
      ctx.lineTo(ix + iw * 0.5 + 8, iy + ih - 55);
      ctx.closePath();
      ctx.fill();

      // Sculpted neck & jaw profile
      ctx.fillStyle = '#8C8173';
      ctx.fillRect(ix + iw * 0.5 - 5, iy + ih - 64, 10, 14);
      ctx.beginPath();
      ctx.moveTo(ix + iw * 0.5 - 12, iy + 36);
      ctx.lineTo(ix + iw * 0.5 + 12, iy + 36);
      ctx.lineTo(ix + iw * 0.5 + 10, iy + 64);
      ctx.lineTo(ix + iw * 0.5, iy + 72);
      ctx.lineTo(ix + iw * 0.5 - 10, iy + 64);
      ctx.closePath();
      ctx.fill();

      // Side-lit facial shadow half
      ctx.fillStyle = 'rgba(18, 16, 15, 0.38)';
      ctx.beginPath();
      ctx.moveTo(ix + iw * 0.5, iy + 36);
      ctx.lineTo(ix + iw * 0.5 + 12, iy + 36);
      ctx.lineTo(ix + iw * 0.5 + 10, iy + 64);
      ctx.lineTo(ix + iw * 0.5, iy + 72);
      ctx.closePath();
      ctx.fill();

      // Hair / inspector cap silhouette
      ctx.fillStyle = p.hair;
      if (i === 3) {
        // Inspector Pratap peaked cap
        ctx.fillRect(ix + iw * 0.5 - 15, iy + 26, 30, 10);
        ctx.fillRect(ix + iw * 0.5 - 17, iy + 35, 34, 4);
      } else {
        ctx.beginPath();
        ctx.moveTo(ix + iw * 0.5 - 13, iy + 46);
        ctx.lineTo(ix + iw * 0.5 - 12, iy + 28);
        ctx.lineTo(ix + iw * 0.5 + 12, iy + 28);
        ctx.lineTo(ix + iw * 0.5 + 13, iy + 46);
        ctx.lineTo(ix + iw * 0.5 + 9, iy + 36);
        ctx.lineTo(ix + iw * 0.5 - 9, iy + 36);
        ctx.closePath();
        ctx.fill();
      }

      // Red grease-pencil X across first 3 victims
      if (p.crossed) {
        ctx.strokeStyle = '#B42020';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ix + 5, iy + 8);
        ctx.lineTo(ix + iw - 5, iy + ih - 8);
        ctx.moveTo(ix + iw - 5, iy + 8);
        ctx.lineTo(ix + 5, iy + ih - 8);
        ctx.stroke();
      }
    } else {
      // 5th portrait chemically bleached stark white with subtle emulsion edges
      const bleach = ctx.createRadialGradient(0, iy + ih * 0.48, 8, 0, iy + ih * 0.5, iw * 0.9);
      bleach.addColorStop(0, '#FFFFFF');
      bleach.addColorStop(0.85, '#F2EFE8');
      bleach.addColorStop(1, '#DDD6C7');
      ctx.fillStyle = bleach;
      ctx.fillRect(ix, iy, iw, ih);
      ctx.strokeStyle = 'rgba(20, 20, 23, 0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ix, iy, iw, ih);
    }

    ctx.fillStyle = '#141417';
    ctx.font = 'bold 9.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(p.name, 0, ph - 18);
    ctx.fillStyle = '#524B42';
    ctx.font = '8px ui-monospace, monospace';
    ctx.fillText(p.role, 0, ph - 7);
    ctx.restore();
  });
  ctx.textAlign = 'left';

  ctx.fillStyle = '#D4A359';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('QUARTERS 14B · 5TH PORTRAIT BLEACHED PURE WHITE', 24, 316);
}

function drawOverheadGrateNegativePlate(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // Amber-backlit 35mm film negative frame looking down through ceiling vent grate
  ctx.fillStyle = '#140F0B';
  ctx.fillRect(0, 0, w, h);

  // 35mm film sprocket strips top & bottom
  ctx.fillStyle = '#2B1F14';
  ctx.fillRect(0, 14, w, 28);
  ctx.fillRect(0, h - 42, w, 28);
  ctx.fillStyle = '#09090B';
  for (let sx = 18; sx < w - 16; sx += 34) {
    ctx.fillRect(sx, 20, 18, 14);
    ctx.fillRect(sx, h - 36, 18, 14);
  }

  // Warm backlit negative center
  const lit = ctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, 220);
  lit.addColorStop(0, '#D4A359');
  lit.addColorStop(0.7, '#6B4924');
  lit.addColorStop(1, '#1C130C');
  ctx.fillStyle = lit;
  ctx.fillRect(24, 52, w - 48, h - 104);

  // Corkboard rectangle seen from directly above
  ctx.strokeStyle = '#16110C';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(110, 96, 260, 160);
  ctx.fillStyle = 'rgba(20, 15, 11, 0.45)';
  ctx.fillRect(136, 118, 52, 42);
  ctx.fillRect(216, 126, 62, 48);
  ctx.fillRect(298, 116, 52, 42);
  ctx.fillRect(172, 188, 66, 46);

  // Dark ceiling ventilation grate slats across foreground
  ctx.fillStyle = 'rgba(9, 9, 11, 0.88)';
  for (let gy = 68; gy < h - 60; gy += 38) {
    ctx.fillRect(24, gy, w - 48, 11);
  }

  ctx.fillStyle = '#EFECE6';
  ctx.font = 'bold 10px ui-monospace, monospace';
  ctx.fillText('FRAME 36A · SHOT THROUGH BUREAU 13 CEILING VENT', 36, h - 60);
}

function drawRoll09Plate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  inverted: boolean
): void {
  if (!inverted) {
    // 35mm metal film canister taped beneath cardboard box
    ctx.fillStyle = '#181410';
    ctx.fillRect(0, 0, w, h);

    // Corrugated cardboard underside
    ctx.fillStyle = '#5E4B37';
    ctx.fillRect(28, 32, w - 56, h - 64);
    ctx.strokeStyle = 'rgba(20, 15, 10, 0.25)';
    for (let y = 40; y < h - 36; y += 12) {
      ctx.beginPath();
      ctx.moveTo(28, y);
      ctx.lineTo(w - 28, y);
      ctx.stroke();
    }

    // Metal 35mm canister body
    ctx.fillStyle = '#24272B';
    ctx.fillRect(162, 112, 156, 134);
    ctx.fillStyle = '#D4A359';
    ctx.fillRect(162, 146, 156, 64);
    ctx.fillStyle = '#141417';
    ctx.font = 'bold 20px ui-monospace, monospace';
    ctx.fillText('ROLL #09', 190, 182);
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillText('ILFORD HP5 · 11:42', 182, 200);

    // Brittle brown parcel tape strips holding canister
    ctx.fillStyle = 'rgba(216, 184, 132, 0.65)';
    ctx.fillRect(110, 158, 260, 34);
    return;
  }

  // Inverted Roll #09 silver-gelatin darkroom reveal — 11:42 AM Yard 4 Daylight Payoff!
  ctx.fillStyle = '#121110';
  ctx.fillRect(0, 0, w, h);

  // Overcast midday Secunderabad sky & Yard 4 steel truss canopy
  const sky = ctx.createLinearGradient(0, 18, 0, 210);
  sky.addColorStop(0, '#DCD6C8');
  sky.addColorStop(1, '#B4AC9C');
  ctx.fillStyle = sky;
  ctx.fillRect(18, 18, w - 36, 195);

  // Overhead Yard 4 riveted steel bridge girder & stanchion
  ctx.fillStyle = '#33312E';
  ctx.fillRect(18, 18, w - 36, 26);
  ctx.fillRect(46, 44, 22, 198);
  ctx.fillRect(w - 74, 44, 22, 198);
  ctx.strokeStyle = '#4B4842';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(68, 44);
  ctx.lineTo(138, 18);
  ctx.moveTo(w - 74, 44);
  ctx.lineTo(w - 144, 18);
  ctx.stroke();

  // Freight wagon siding silhouette in background
  ctx.fillStyle = '#6A655D';
  ctx.fillRect(80, 108, 310, 96);
  ctx.fillStyle = '#4D4943';
  ctx.fillRect(80, 108, 310, 12);
  for (let wx = 98; wx < 370; wx += 36) {
    ctx.fillRect(wx, 126, 2, 74);
  }

  // Sunlit railway ballast ground
  const ballast = ctx.createLinearGradient(0, 210, 0, h - 18);
  ballast.addColorStop(0, '#7C756A');
  ballast.addColorStop(1, '#3B3732');
  ctx.fillStyle = ballast;
  ctx.fillRect(18, 210, w - 36, h - 228);

  // Crisp 67° west-angled 11:42 AM daylight shadow cast across track ballast
  ctx.fillStyle = 'rgba(18, 16, 15, 0.56)';
  ctx.beginPath();
  ctx.moveTo(132, 268);
  ctx.lineTo(350, 268);
  ctx.lineTo(256, 336);
  ctx.lineTo(54, 336);
  ctx.closePath();
  ctx.fill();

  // Left figure: Inspector Pratap (sculpted khaki uniform shoulders, peaked service cap, extended arm)
  ctx.fillStyle = '#1D1C1A';
  ctx.beginPath();
  ctx.moveTo(124, 274);
  ctx.lineTo(130, 164);
  ctx.lineTo(146, 150);
  ctx.lineTo(182, 150);
  ctx.lineTo(198, 166);
  ctx.lineTo(220, 186); // Extended forearm handing envelope
  ctx.lineTo(214, 198);
  ctx.lineTo(192, 186);
  ctx.lineTo(190, 274);
  ctx.closePath();
  ctx.fill();
  // Head & peaked inspector cap
  ctx.fillRect(154, 114, 22, 34);
  ctx.fillRect(148, 108, 36, 10);
  ctx.fillRect(160, 116, 28, 4); // Cap visor facing right

  // Right figure: Subba Rao (tailored overcoat silhouette, parted hair profile, reaching hand)
  ctx.fillStyle = '#181716';
  ctx.beginPath();
  ctx.moveTo(294, 274);
  ctx.lineTo(292, 184);
  ctx.lineTo(266, 196); // Reaching forearm receiving parcel
  ctx.lineTo(260, 184);
  ctx.lineTo(286, 164);
  ctx.lineTo(302, 148);
  ctx.lineTo(338, 148);
  ctx.lineTo(352, 166);
  ctx.lineTo(356, 274);
  ctx.closePath();
  ctx.fill();
  // Head profile facing left
  ctx.fillRect(306, 112, 22, 34);
  ctx.fillStyle = '#2B2825';
  ctx.fillRect(308, 108, 22, 9);

  // Thick manila cash payoff parcel passed between both hands
  ctx.fillStyle = '#EAE2CF';
  ctx.fillRect(216, 180, 48, 24);
  ctx.strokeStyle = '#3B342B';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(216, 180, 48, 24);
  ctx.fillStyle = '#9B1C1C';
  ctx.fillRect(236, 180, 7, 24);

  // Archival contact stamp along lower edge
  ctx.fillStyle = 'rgba(18, 16, 15, 0.84)';
  ctx.fillRect(26, 294, w - 52, 30);
  ctx.fillStyle = '#D4A359';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('ROLL #09 INVERTED · YARD 4 · 11:42 AM · PRATAP -> SUBBA RAO', 36, 313);
}

function drawNewspaperClippingPlate(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#C9BC9C';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#2B2620';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  ctx.fillStyle = '#1C1916';
  ctx.font = 'bold 13px Georgia, serif';
  ctx.fillText('THE DECCAN CHRONICLE · OCTOBER 15, 1997', 36, 48);
  ctx.fillRect(36, 56, w - 72, 2);

  ctx.font = 'bold 22px Georgia, serif';
  ctx.fillText('YARD 4 EXPRESS DERAILMENT', 36, 90);
  ctx.font = 'bold 14px Georgia, serif';
  ctx.fillText('COACH S-3 CRUSHED · 14 DEAD AT SECUNDERABAD', 36, 114);

  // Newspaper photo halftone block
  ctx.fillStyle = '#3B3630';
  ctx.fillRect(36, 130, 190, 132);
  ctx.fillStyle = '#A89F8D';
  ctx.fillRect(46, 186, 170, 32);
  ctx.fillStyle = '#1E1C1A';
  ctx.fillRect(58, 192, 34, 18);
  ctx.fillRect(104, 192, 34, 18);
  ctx.fillRect(150, 192, 34, 18);

  // Right column body copy lines
  ctx.fillStyle = '#2A2621';
  ctx.font = '11px Georgia, serif';
  const lines = [
    'Officials blamed signal error',
    'at 11:42 PM. Survivors insist',
    'the private cargo rake was',
    'diverted in broad daylight.',
    'Among victims: family of',
    'railway clerk Keshav Rao.',
  ];
  lines.forEach((line, idx) => {
    ctx.fillText(line, 242, 148 + idx * 20);
  });

  // Red ink underline on "11:42"
  ctx.strokeStyle = '#9B1C1C';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(240, 172);
  ctx.lineTo(318, 172);
  ctx.stroke();

  ctx.fillStyle = '#9B1C1C';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('FILED IN QUARTERS 14B · COVER-UP EVIDENCE', 36, 306);
}

function drawAudioSpectrogramPlate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  title: string
): void {
  ctx.fillStyle = '#0D1114';
  ctx.fillRect(0, 0, w, h);

  // Subtle frequency grid
  ctx.strokeStyle = 'rgba(159, 179, 168, 0.14)';
  ctx.lineWidth = 1;
  for (let y = 36; y < h - 48; y += 36) {
    ctx.beginPath();
    ctx.moveTo(20, y);
    ctx.lineTo(w - 20, y);
    ctx.stroke();
  }

  // Dual waveform channels (Line 2 vs Window Mic)
  const drawWave = (cy: number, color: string, shift: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let x = 24; x < w - 24; x += 3) {
      const t = (x - 24) / (w - 48);
      const bellBurst =
        Math.exp(-Math.pow((t - (0.56 + shift)) * 18, 2)) * 42 +
        Math.sin(x * 0.27) * 7 +
        Math.cos(x * 0.61) * 4;
      const y = cy + Math.sin(x * 0.85) * bellBurst;
      if (x === 24) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };

  drawWave(118, '#D4A359', 0);
  drawWave(224, '#9FB3A8', 0.045);

  // 0.18s delay bracket
  ctx.strokeStyle = '#C93A3A';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(266, 56);
  ctx.lineTo(266, 276);
  ctx.moveTo(286, 56);
  ctx.lineTo(286, 276);
  ctx.stroke();

  ctx.fillStyle = '#EFECE6';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('Δt = 0.18s · CALLER WITHIN 60 METERS', 32, 314);
  ctx.fillStyle = '#9FB3A8';
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText(title.toUpperCase().slice(0, 44), 32, 334);
}

function drawRegistryMicrofichePlate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  title: string,
  subtitle: string
): void {
  ctx.fillStyle = '#111A16';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(159, 179, 168, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  ctx.fillStyle = '#9FB3A8';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('SECUNDERABAD ARCHIVAL REGISTRY · CRT DUMP', 34, 48);

  ctx.fillStyle = '#EFECE6';
  ctx.font = 'bold 15px ui-monospace, monospace';
  ctx.fillText(title.slice(0, 36), 34, 86);

  ctx.fillStyle = '#D4A359';
  ctx.font = '11px ui-monospace, monospace';
  ctx.fillText(subtitle.slice(0, 48), 34, 112);

  // Tabular record lines
  const rows = [
    ['CASE REF', 'SC-1997-YARD4'],
    ['TIMESTAMP', '11:42 IST (DISPUTED)'],
    ['CROSS-CHECK', '3 LINKED INCIDENTS'],
    ['STATUS', 'FLAGGED · BUREAU 13'],
  ];
  rows.forEach(([k, v], i) => {
    const ry = 154 + i * 38;
    ctx.fillStyle = 'rgba(159, 179, 168, 0.1)';
    ctx.fillRect(34, ry - 18, w - 68, 28);
    ctx.fillStyle = '#9FB3A8';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText(k!, 44, ry);
    ctx.fillStyle = '#EFECE6';
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillText(v!, 176, ry);
  });
}

function drawConfessionPlate(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#D9CBB0';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#3B3228';
  ctx.lineWidth = 2;
  ctx.strokeRect(22, 22, w - 44, h - 44);

  ctx.fillStyle = '#9B1C1C';
  ctx.font = 'bold 12px ui-monospace, monospace';
  ctx.fillText('ACT III · SIGNED STATEMENT · PLATFORM 6 GODOWN', 38, 52);

  ctx.fillStyle = '#1A1816';
  ctx.font = 'bold 18px Georgia, serif';
  ctx.fillText('Inspector Pratap — Confession', 38, 92);

  ctx.font = '13px Georgia, serif';
  ctx.fillText('“Seven years ago I hid Roll #09 inside Room 13,', 38, 140);
  ctx.fillText('taped beneath the previous tenant’s carton.', 38, 164);
  ctx.fillText('When the 04:10 AM Express vibrates Platform 6,', 38, 188);
  ctx.fillText('the 1997 camera shutter-timer ignites the rig.”', 38, 212);

  // Red stamp
  ctx.save();
  ctx.translate(340, 276);
  ctx.rotate(-0.14);
  ctx.strokeStyle = '#9B1C1C';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(-78, -20, 156, 40);
  ctx.fillStyle = '#9B1C1C';
  ctx.font = 'bold 12px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('URGENT · 04:10 AM', 0, 4);
  ctx.restore();
  ctx.textAlign = 'left';
}

function drawAdvanceVoucherPlate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  title: string
): void {
  ctx.fillStyle = '#DFD1B4';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#59452C';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  ctx.fillStyle = '#2B231A';
  ctx.font = 'bold 12px ui-monospace, monospace';
  ctx.fillText('BUREAU 13 · CASH RETAINER & LINE 2 LOG', 40, 56);
  ctx.fillStyle = '#9B1C1C';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillText('₹500 ADVANCE', 40, 108);

  ctx.fillStyle = '#2A251F';
  ctx.font = '13px ui-monospace, monospace';
  ctx.fillText('CLIENT: SUBBA RAO (LINE 2 INTERCOM)', 40, 156);
  ctx.fillText('OBJECTIVE: KESHAV WATCH + ROLL #09', 40, 184);
  ctx.fillText(title.toUpperCase().slice(0, 38), 40, 224);

  ctx.strokeStyle = 'rgba(155, 28, 28, 0.75)';
  ctx.lineWidth = 2;
  ctx.strokeRect(40, 262, 230, 44);
  ctx.fillStyle = '#9B1C1C';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('WARNING: LINE 2 DEAD SINCE ’98', 52, 288);
}

function drawDetectiveNotePlate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  title: string,
  subtitle: string
): void {
  ctx.fillStyle = '#E6D49C';
  ctx.fillRect(0, 0, w, h);

  // Subtle lined notepad rules
  ctx.strokeStyle = 'rgba(90, 74, 42, 0.18)';
  ctx.lineWidth = 1;
  for (let y = 76; y < h - 24; y += 28) {
    ctx.beginPath();
    ctx.moveTo(28, y);
    ctx.lineTo(w - 28, y);
    ctx.stroke();
  }

  ctx.fillStyle = '#8C1B1B';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText('DETECTIVE FIELD NOTE', 32, 48);

  ctx.fillStyle = '#1B1916';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText(title.slice(0, 30), 32, 104);

  ctx.font = '14px Georgia, serif';
  ctx.fillStyle = '#3A3228';
  ctx.fillText(subtitle.slice(0, 46), 32, 152);
}

function drawGenericArchivalDossierPlate(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: EvidencePlateSpec
): void {
  ctx.fillStyle = '#D8C7A8';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#C5B08B';
  ctx.fillRect(22, 22, 170, 26);
  ctx.strokeStyle = '#3A3D40';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(22, 48, w - 44, h - 70);

  ctx.fillStyle = '#141417';
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText(`EXHIBIT · ${spec.category.toUpperCase()}`, 34, 39);

  ctx.font = 'bold 18px Georgia, serif';
  ctx.fillText(spec.title.slice(0, 34), 38, 104);

  ctx.fillStyle = '#4A3F32';
  ctx.font = '12px ui-monospace, monospace';
  ctx.fillText(spec.subtitle.slice(0, 44), 38, 140);

  // Subtle horizontal document lines
  ctx.fillStyle = 'rgba(20, 20, 23, 0.14)';
  for (let y = 178; y <= 278; y += 22) {
    ctx.fillRect(38, y, w - 96 - (y % 44), 6);
  }
}

function applyArchivalFinish(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isPhotographic: boolean
): void {
  // Subtle optical vignette
  const vig = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    w * 0.28,
    w * 0.5,
    h * 0.5,
    w * 0.65
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, isPhotographic ? 'rgba(9, 9, 11, 0.48)' : 'rgba(20, 16, 12, 0.24)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Crisp subtle archival frame border
  ctx.strokeStyle = 'rgba(20, 20, 23, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
}

function buildHeadlessArchivalSvg(spec: EvidencePlateSpec): string {
  const safeTitle = spec.title.replace(/[<>&"]/g, '');
  const safeSub = spec.subtitle.replace(/[<>&"]/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360"><rect width="480" height="360" fill="#1A1816"/><rect x="18" y="18" width="444" height="324" fill="#2A251F" stroke="#D4A359" stroke-width="2"/><text x="36" y="64" fill="#D4A359" font-family="monospace" font-size="14">${spec.category.toUpperCase()} PLATE</text><text x="36" y="120" fill="#EFECE6" font-family="Georgia,serif" font-size="22">${safeTitle}</text><text x="36" y="162" fill="#D8C7A8" font-family="monospace" font-size="14">${safeSub}</text></svg>`;
}
