import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Flag,
  Gauge,
  LogOut,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type {
  CarTransformFrame,
  PublicPlayer,
  RoomPhase,
} from '../../shared/protocol.ts';
import { TRACK_REGISTRY } from '../../shared/trackRegistry.ts';
import { triggerHaptic } from '../../services/haptics.ts';
import { soundFx } from '../../services/soundFx.ts';
import type { StudioWsClient } from '../../services/wsClient.ts';
import {
  type CompiledTrackCircuit,
  compileTrackCircuit,
  getOfficialTrackById,
} from './trackData.ts';
import {
  buildCurbRibbonBuffers,
  buildRoadRibbonBuffers,
} from './trackGeometry.ts';
import {
  RaycastVehicleEngine,
  VEHICLE_FIXED_DT,
  type VehicleControlInput,
  type VehicleSimulationState,
} from './trackPhysics.ts';

export type TrackCameraPreset = 'chase' | 'hood' | 'orbit';

export interface TrackGameProps {
  readonly initialTrackId: string;
  readonly laps: number;
  readonly isMultiplayer: boolean;
  readonly roomPhase?: RoomPhase;
  readonly isHost: boolean;
  readonly selfPlayerId: string;
  readonly players?: readonly PublicPlayer[];
  readonly wsClient?: StudioWsClient | null;
  readonly onExitTrack: () => void;
  readonly onChangeTrackId?: (trackId: string) => void;
}

interface GhostSample {
  readonly elapsedMs: number;
  readonly pos: [number, number, number];
  readonly quat: [number, number, number, number];
}

interface RemoteCarVisual {
  readonly group: THREE.Group;
  readonly targetPos: THREE.Vector3;
  readonly targetQuat: THREE.Quaternion;
  lastSeq: number;
  lastUpdateMs: number;
}

const GHOST_STORAGE_PREFIX = 'studio-arcade:track:pb-ghost:';

function formatLapTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—:—.———';
  const totalMs = Math.max(0, Math.round(ms));
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(
    2,
    '0'
  )}.${String(millis).padStart(3, '0')}`;
}

/**
 * Detects software WebGL (SwiftShader / llvmpipe / Basic Render) from the GPU renderer string.
 */
function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Builds a procedural 10-part composite sports prototype car (`THREE.Group`)
 * with distinct PBR roughness/metalness contrast and 4 articulated wheel hubs.
 */
function buildCompositeRaceCarMesh(
  primaryColorHex: string,
  isSoftwareGl: boolean,
  isGhost = false
): {
  root: THREE.Group;
  wheelHubs: [THREE.Group, THREE.Group, THREE.Group, THREE.Group];
  brakeLightMat: THREE.MeshStandardMaterial;
} {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(primaryColorHex),
    metalness: isGhost ? 0.1 : 0.72,
    roughness: isGhost ? 0.35 : 0.22,
    clearcoat: isSoftwareGl || isGhost ? 0 : 0.95,
    clearcoatRoughness: 0.12,
    transparent: isGhost,
    opacity: isGhost ? 0.42 : 1.0,
    depthWrite: !isGhost,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1F2124'),
    metalness: 0.25,
    roughness: 0.68,
    transparent: isGhost,
    opacity: isGhost ? 0.35 : 1.0,
    depthWrite: !isGhost,
  });

  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#141920'),
    metalness: 0.1,
    roughness: 0.1,
    transmission: isSoftwareGl || isGhost ? 0 : 0.75,
    transparent: true,
    opacity: isGhost ? 0.28 : isSoftwareGl ? 0.75 : 0.92,
    depthWrite: !isGhost,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FFF9E6'),
    emissive: new THREE.Color('#FFF3CC'),
    emissiveIntensity: isGhost ? 0.3 : 1.6,
    roughness: 0.2,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FF2E24'),
    emissive: new THREE.Color('#FF1E14'),
    emissiveIntensity: 0.45,
    roughness: 0.25,
  });

  // Part 1: Main sculpted lower monocoque tub
  const lowerTub = new THREE.Mesh(
    new THREE.BoxGeometry(1.78, 0.38, 4.1),
    bodyMat
  );
  lowerTub.position.set(0, 0.38, 0);
  lowerTub.castShadow = !isSoftwareGl && !isGhost;
  lowerTub.receiveShadow = !isSoftwareGl && !isGhost;
  root.add(lowerTub);

  // Part 2: Tapered nose hood
  const noseHood = new THREE.Mesh(
    new THREE.BoxGeometry(1.52, 0.26, 1.35),
    bodyMat
  );
  noseHood.position.set(0, 0.44, -1.48);
  noseHood.rotation.x = 0.11;
  noseHood.castShadow = !isSoftwareGl && !isGhost;
  root.add(noseHood);

  // Part 3: Carbon front splitter & ground-effect floor
  const splitter = new THREE.Mesh(
    new THREE.BoxGeometry(1.86, 0.08, 4.26),
    carbonMat
  );
  splitter.position.set(0, 0.18, -0.04);
  root.add(splitter);

  // Part 4: Tear-drop cockpit glass canopy
  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(1.24, 0.36, 1.65),
    canopyMat
  );
  canopy.position.set(0, 0.7, -0.1);
  root.add(canopy);

  // Part 5 & 6: Left & right sculpted side intake pods
  const leftPod = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.34, 1.9),
    carbonMat
  );
  leftPod.position.set(-0.92, 0.38, 0.15);
  root.add(leftPod);

  const rightPod = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.34, 1.9),
    carbonMat
  );
  rightPod.position.set(0.92, 0.38, 0.15);
  root.add(rightPod);

  // Part 7: Rear carbon wing airfoil + twin pylons
  const rearWingGroup = new THREE.Group();
  const wingBlade = new THREE.Mesh(
    new THREE.BoxGeometry(1.76, 0.07, 0.36),
    carbonMat
  );
  wingBlade.position.set(0, 0.92, 1.85);
  wingBlade.rotation.x = -0.14;
  rearWingGroup.add(wingBlade);

  const pylonGeo = new THREE.BoxGeometry(0.06, 0.36, 0.22);
  const pylonL = new THREE.Mesh(pylonGeo, carbonMat);
  pylonL.position.set(-0.48, 0.74, 1.82);
  const pylonR = new THREE.Mesh(pylonGeo, carbonMat);
  pylonR.position.set(0.48, 0.74, 1.82);
  rearWingGroup.add(pylonL, pylonR);
  root.add(rearWingGroup);

  // Part 8: Twin front LED light bars
  const hlGeo = new THREE.BoxGeometry(0.34, 0.07, 0.08);
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(-0.56, 0.43, -2.06);
  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(0.56, 0.43, -2.06);
  root.add(hlL, hlR);

  // Part 9: Full-width rear LED tail/brake bar
  const tailBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.54, 0.08, 0.08),
    brakeLightMat
  );
  tailBar.position.set(0, 0.48, 2.06);
  root.add(tailBar);

  // Part 10: Soft contact shadow decal under chassis
  if (!isGhost) {
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 64;
    shadowCanvas.height = 128;
    const sCtx = shadowCanvas.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createRadialGradient(32, 64, 6, 32, 64, 56);
      grad.addColorStop(0, 'rgba(0,0,0,0.55)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 64, 128);
    }
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const contactPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 4.6),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.set(0, 0.04, 0);
    root.add(contactPlane);
  }

  // 4 Articulated Wheel Hubs (Tire + Brushed Alloy Rim)
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#18191B'),
    roughness: 0.85,
    metalness: 0.08,
    transparent: isGhost,
    opacity: isGhost ? 0.35 : 1.0,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#D4D7DC'),
    roughness: 0.25,
    metalness: 0.88,
    transparent: isGhost,
    opacity: isGhost ? 0.35 : 1.0,
  });

  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 20);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.29, 12);
  rimGeo.rotateZ(Math.PI / 2);

  const wheelOffsets: [number, number, number][] = [
    [-0.92, 0.36, -1.35],
    [0.92, 0.36, -1.35],
    [-0.95, 0.36, 1.32],
    [0.95, 0.36, 1.32],
  ];

  const wheelHubs = wheelOffsets.map(([wx, wy, wz]) => {
    const hub = new THREE.Group();
    hub.position.set(wx, wy, wz);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    hub.add(tire, rim);
    root.add(hub);
    return hub;
  }) as [THREE.Group, THREE.Group, THREE.Group, THREE.Group];

  return { root, wheelHubs, brakeLightMat };
}

/**
 * Builds procedural road ribbon, red/white apex curbs, viaduct support pillars,
 * checkpoint arches, and instanced biome trees/rocks for a compiled circuit.
 */
function buildTrackEnvironmentGroup(
  circuit: CompiledTrackCircuit,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): THREE.Group {
  const worldGroup = new THREE.Group();
  const samples = circuit.samples;
  const n = samples.length;
  const halfW = circuit.roadWidth * 0.5;
  const curbW = 0.85;

  // Procedural asphalt texture with subtle dashed centerline & surface wear
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = 256;
  roadCanvas.height = 256;
  const rCtx = roadCanvas.getContext('2d');
  if (rCtx) {
    rCtx.fillStyle = circuit.biome.asphaltHex;
    rCtx.fillRect(0, 0, 256, 256);
    // Subtle asphalt aggregate grain
    rCtx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let i = 0; i < 400; i++) {
      const gx = (i * 73) % 256;
      const gy = (i * 137) % 256;
      rCtx.fillRect(gx, gy, 2, 2);
    }
    // Crisp edge lines
    rCtx.fillStyle = 'rgba(244, 241, 234, 0.75)';
    rCtx.fillRect(10, 0, 6, 256);
    rCtx.fillRect(240, 0, 6, 256);
    // Dashed center line
    rCtx.fillStyle = 'rgba(244, 241, 234, 0.38)';
    rCtx.fillRect(126, 24, 4, 96);
    rCtx.fillRect(126, 152, 4, 80);
  }
  const roadTex = new THREE.CanvasTexture(roadCanvas);
  roadTex.colorSpace = THREE.SRGBColorSpace;
  roadTex.wrapS = THREE.RepeatWrapping;
  roadTex.wrapT = THREE.RepeatWrapping;
  roadTex.repeat.set(1, Math.round(circuit.totalLengthMeters / 14));
  roadTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  // Build continuous closed ribbon geometry for the road deck (CCW upward-facing winding)
  const roadBuffers = buildRoadRibbonBuffers(circuit);
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(roadBuffers.positions, 3)
  );
  roadGeo.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(roadBuffers.normals, 3)
  );
  roadGeo.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(roadBuffers.uvs, 2)
  );
  roadGeo.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(roadBuffers.colors, 3)
  );
  roadGeo.setIndex(roadBuffers.indices);

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.08,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = !isSoftwareGl;
  worldGroup.add(roadMesh);

  // Build alternating red/white (biome-tinted) raised curb shoulders with CCW upward-facing winding
  const curbBuffers = buildCurbRibbonBuffers(circuit, curbW);
  const curbGeo = new THREE.BufferGeometry();
  curbGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(curbBuffers.positions, 3)
  );
  curbGeo.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(curbBuffers.normals, 3)
  );
  curbGeo.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(curbBuffers.colors, 3)
  );
  curbGeo.setIndex(curbBuffers.indices);

  const curbMesh = new THREE.Mesh(
    curbGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.05,
    })
  );
  curbMesh.receiveShadow = !isSoftwareGl;
  worldGroup.add(curbMesh);

  // Elevated viaduct concrete piers under raised spline sections
  const pierMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8A8D91'),
    roughness: 0.82,
    metalness: 0.08,
  });
  for (let i = 0; i < n; i += 10) {
    const s = samples[i];
    if (s.position.y > 1.2) {
      const pierHeight = s.position.y + 0.6;
      const pier = new THREE.Mesh(
        new THREE.BoxGeometry(circuit.roadWidth * 0.65, pierHeight, 1.8),
        pierMat
      );
      pier.position.set(
        s.position.x,
        s.position.y - pierHeight * 0.5 - 0.1,
        s.position.z
      );
      pier.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
      worldGroup.add(pier);
    }
  }

  // Checkpoint Arches & Start/Finish Gantry
  const archFrameMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1D1D1F'),
    roughness: 0.35,
    metalness: 0.65,
  });
  const startBannerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#34C759'),
    emissive: new THREE.Color('#248A3D'),
    emissiveIntensity: 0.6,
    roughness: 0.3,
  });
  const cpBannerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#007AFF'),
    emissive: new THREE.Color('#0055B3'),
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });

  for (const gate of circuit.checkpoints) {
    const archGroup = new THREE.Group();
    archGroup.position.copy(gate.position);
    archGroup.rotation.y = Math.atan2(-gate.forward.x, -gate.forward.z);

    const span = gate.width + 1.6;
    const height = 5.4;

    const leftPost = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, height, 0.45),
      archFrameMat
    );
    leftPost.position.set(-span * 0.5, height * 0.5, 0);

    const rightPost = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, height, 0.45),
      archFrameMat
    );
    rightPost.position.set(span * 0.5, height * 0.5, 0);

    const crossbar = new THREE.Mesh(
      new THREE.BoxGeometry(span + 0.6, 0.65, 0.55),
      gate.isStartFinish ? startBannerMat : cpBannerMat
    );
    crossbar.position.set(0, height, 0);

    archGroup.add(leftPost, rightPost, crossbar);
    worldGroup.add(archGroup);
  }

  // Expansive natural outdoor ground plane (no indoor walls)
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1600, 1600),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(circuit.biome.groundHex),
      roughness: 0.92,
      metalness: 0.02,
    })
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = -0.38;
  groundMesh.receiveShadow = !isSoftwareGl;
  worldGroup.add(groundMesh);

  // Instanced Biome Trees & Rock Outcrops around the circuit perimeter
  const treeCount = 90;
  const trunkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#5C4332'),
    roughness: 0.88,
  });
  const crownMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(circuit.biome.foliagePrimaryHex),
    roughness: 0.78,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(circuit.biome.rockHex),
    roughness: 0.85,
  });

  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 2.2, 7);
  trunkGeo.translate(0, 1.1, 0);
  const crownGeo = new THREE.ConeGeometry(1.85, 4.6, 7);
  crownGeo.translate(0, 4.1, 0);
  const rockGeo = new THREE.DodecahedronGeometry(1.7, 0);
  rockGeo.translate(0, 0.9, 0);

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, 55);

  const dummy = new THREE.Object3D();
  const c1 = new THREE.Color(circuit.biome.foliagePrimaryHex);
  const c2 = new THREE.Color(circuit.biome.foliageSecondaryHex);
  const tempCol = new THREE.Color();

  for (let i = 0; i < treeCount; i++) {
    const s = samples[(i * 4) % n];
    const side = i % 2 === 0 ? 1 : -1;
    const distFromCenter = halfW + 11 + ((i * 19) % 36);
    const px = s.position.x + s.binormal.x * side * distFromCenter;
    const pz = s.position.z + s.binormal.z * side * distFromCenter;
    const scale = 0.82 + ((i * 31) % 38) / 100;

    dummy.position.set(px, -0.35, pz);
    dummy.rotation.set(0, (i * 1.3) % (Math.PI * 2), 0);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();

    trunkInst.setMatrixAt(i, dummy.matrix);
    crownInst.setMatrixAt(i, dummy.matrix);
    tempCol.lerpColors(c1, c2, (i % 5) / 4);
    crownInst.setColorAt(i, tempCol);
  }
  trunkInst.computeBoundingSphere();
  crownInst.computeBoundingSphere();
  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;

  for (let i = 0; i < 55; i++) {
    const s = samples[(i * 7 + 3) % n];
    const side = i % 2 === 0 ? -1 : 1;
    const distFromCenter = halfW + 9 + ((i * 23) % 45);
    const px = s.position.x + s.binormal.x * side * distFromCenter;
    const pz = s.position.z + s.binormal.z * side * distFromCenter;
    const scale = 0.75 + ((i * 29) % 85) / 100;

    dummy.position.set(px, -0.35, pz);
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.scale.set(scale * 1.3, scale * 0.9, scale);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
  }
  rockInst.computeBoundingSphere();

  worldGroup.add(trunkInst, crownInst, rockInst);
  return worldGroup;
}

export const TrackGame: React.FC<TrackGameProps> = ({
  initialTrackId,
  laps,
  isMultiplayer,
  roomPhase = 'IN_GAME',
  isHost,
  selfPlayerId,
  players = [],
  wsClient,
  onExitTrack,
  onChangeTrackId,
}) => {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const [activeTrackId, setActiveTrackId] = useState(initialTrackId);
  const [cameraPreset, setCameraPreset] = useState<TrackCameraPreset>('chase');
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [showGhost, setShowGhost] = useState(true);

  const circuitRef = useRef<CompiledTrackCircuit>(
    compileTrackCircuit(getOfficialTrackById(initialTrackId))
  );
  const physicsRef = useRef<RaycastVehicleEngine | null>(null);
  const cameraPresetRef = useRef<TrackCameraPreset>('chase');
  const showGhostRef = useRef<boolean>(true);
  const roomPhaseRef = useRef<RoomPhase>(roomPhase);
  const connectedPeerCountRef = useRef<number>(
    players.filter((p) => p.connected).length
  );

  const [hudState, setHudState] = useState<VehicleSimulationState | null>(null);
  const [personalBestMs, setPersonalBestMs] = useState<number | null>(null);
  const personalBestMsRef = useRef<number | null>(null);

  // Live control inputs from Keyboard / Touch / Gamepad
  const inputStateRef = useRef<{
    up: boolean;
    down: boolean;
    left: boolean;
    right: boolean;
    handbrake: boolean;
    touchSteer: number;
    touchThrottle: number;
    touchBrake: number;
  }>({
    up: false,
    down: false,
    left: false,
    right: false,
    handbrake: false,
    touchSteer: 0,
    touchThrottle: 0,
    touchBrake: 0,
  });

  // Personal Best ghost recording & playback
  const currentLapGhostRef = useRef<GhostSample[]>([]);
  const pbGhostSamplesRef = useRef<GhostSample[]>([]);
  const lastGhostRecordMsRef = useRef<number>(0);

  useEffect(() => {
    setActiveTrackId(initialTrackId);
  }, [initialTrackId]);

  useEffect(() => {
    cameraPresetRef.current = cameraPreset;
  }, [cameraPreset]);

  useEffect(() => {
    showGhostRef.current = showGhost;
  }, [showGhost]);

  useEffect(() => {
    roomPhaseRef.current = roomPhase;
  }, [roomPhase]);

  useEffect(() => {
    connectedPeerCountRef.current = players.filter((p) => p.connected).length;
  }, [players]);

  // Load persisted PB ghost when activeTrackId changes
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(
        `${GHOST_STORAGE_PREFIX}${activeTrackId}`
      );
      if (raw) {
        const parsed = JSON.parse(raw) as {
          bestLapMs: number;
          samples: GhostSample[];
        };
        if (
          typeof parsed.bestLapMs === 'number' &&
          Array.isArray(parsed.samples)
        ) {
          personalBestMsRef.current = parsed.bestLapMs;
          setPersonalBestMs(parsed.bestLapMs);
          pbGhostSamplesRef.current = parsed.samples;
          return;
        }
      }
    } catch {
      // Ignore storage read errors
    }
    personalBestMsRef.current = null;
    setPersonalBestMs(null);
    pbGhostSamplesRef.current = [];
  }, [activeTrackId]);

  // Mount Three.js scene, 120 Hz accumulator loop, and multiplayer binary sync
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const spec = getOfficialTrackById(activeTrackId);
    const circuit = compileTrackCircuit(spec);
    circuitRef.current = circuit;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(mountEl.clientWidth, mountEl.clientHeight);
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(circuit.lighting.skyHorizonHex);
    scene.fog = new THREE.FogExp2(circuit.lighting.fogHex, 0.0018);

    // Zero-dependency procedural studio environment reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      62,
      Math.max(1, mountEl.clientWidth) / Math.max(1, mountEl.clientHeight),
      0.2,
      1100
    );

    // Warm directional sun + cool hemisphere sky/ground fill
    const hemiLight = new THREE.HemisphereLight(
      new THREE.Color(circuit.lighting.hemiSkyHex),
      new THREE.Color(circuit.lighting.hemiGroundHex),
      circuit.lighting.hemiIntensity
    );
    hemiLight.position.set(0, 80, 0);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(
      new THREE.Color(circuit.lighting.sunColorHex),
      circuit.lighting.sunIntensity
    );
    sunLight.position.set(90, 140, 60);
    if (!isSoftwareGl) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.width = 1024;
      sunLight.shadow.mapSize.height = 1024;
      const d = 140;
      sunLight.shadow.camera.left = -d;
      sunLight.shadow.camera.right = d;
      sunLight.shadow.camera.top = d;
      sunLight.shadow.camera.bottom = -d;
      sunLight.shadow.camera.near = 10;
      sunLight.shadow.camera.far = 380;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.02;
    }
    scene.add(sunLight);

    // Build circuit geometry & instanced props
    const trackGroup = buildTrackEnvironmentGroup(
      circuit,
      renderer,
      isSoftwareGl
    );
    scene.add(trackGroup);

    // Build local hero car (10-part composite group) & translucent PB ghost car
    const heroCar = buildCompositeRaceCarMesh('#D93829', isSoftwareGl, false);
    scene.add(heroCar.root);

    const ghostCar = buildCompositeRaceCarMesh('#007AFF', isSoftwareGl, true);
    ghostCar.root.visible = false;
    scene.add(ghostCar.root);

    // Remote multiplayer cars indexed by playerIdx
    const remoteCars = new Map<number, RemoteCarVisual>();
    const remotePalette = [
      '#007AFF',
      '#34C759',
      '#FF9500',
      '#AF52DE',
      '#5856D6',
      '#FF2D55',
      '#00C7BE',
    ];

    const selfSeat = players.find((p) => p.playerId === selfPlayerId);
    const selfPlayerIdx = selfSeat?.playerIdx ?? 0;

    const unsubscribeBinary = wsClient?.subscribeBinaryCarFrames((frame) => {
      if (frame.playerIdx === selfPlayerIdx) return;
      let remote = remoteCars.get(frame.playerIdx);
      if (!remote) {
        const col =
          remotePalette[frame.playerIdx % remotePalette.length] ?? '#007AFF';
        const meshBundle = buildCompositeRaceCarMesh(col, isSoftwareGl, false);
        scene.add(meshBundle.root);
        remote = {
          group: meshBundle.root,
          targetPos: new THREE.Vector3(...frame.position),
          targetQuat: new THREE.Quaternion(...frame.quaternion),
          lastSeq: frame.seq,
          lastUpdateMs: performance.now(),
        };
        remote.group.position.copy(remote.targetPos);
        remote.group.quaternion.copy(remote.targetQuat);
        remoteCars.set(frame.playerIdx, remote);
      } else {
        remote.targetPos.set(
          frame.position[0],
          frame.position[1],
          frame.position[2]
        );
        remote.targetQuat.set(
          frame.quaternion[0],
          frame.quaternion[1],
          frame.quaternion[2],
          frame.quaternion[3]
        );
        remote.lastSeq = frame.seq;
        remote.lastUpdateMs = performance.now();
      }
    });

    // Initialize 120 Hz Raycast Vehicle Engine
    currentLapGhostRef.current = [];
    lastGhostRecordMsRef.current = 0;

    const engine = new RaycastVehicleEngine(circuit, laps, {
      onCheckpoint: () => {
        triggerHaptic('tap');
        soundFx.playCheckpointChime();
      },
      onLapComplete: (lapTimeMs, isBest) => {
        triggerHaptic('success');
        soundFx.playLapFinishChime(isBest);

        const prevBestMs = personalBestMsRef.current;
        if (
          currentLapGhostRef.current.length > 4 &&
          (pbGhostSamplesRef.current.length === 0 ||
            prevBestMs === null ||
            lapTimeMs < prevBestMs)
        ) {
          const savedGhost = [...currentLapGhostRef.current];
          pbGhostSamplesRef.current = savedGhost;
          personalBestMsRef.current = lapTimeMs;
          setPersonalBestMs(lapTimeMs);
          try {
            window.localStorage.setItem(
              `${GHOST_STORAGE_PREFIX}${activeTrackId}`,
              JSON.stringify({ bestLapMs: lapTimeMs, samples: savedGhost })
            );
          } catch {
            // Ignore storage quota errors
          }
        }
        currentLapGhostRef.current = [];
        lastGhostRecordMsRef.current = 0;
      },
    });
    physicsRef.current = engine;
    setHudState(engine.getSnapshot());

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    soundFx.startEngineLoop();

    // Pre-allocated camera & loop vectors (zero GC in render loop)
    const camPos = new THREE.Vector3();
    const camLookTarget = new THREE.Vector3();
    const desiredCamPos = new THREE.Vector3();
    const desiredLookAt = new THREE.Vector3();
    const carForward = new THREE.Vector3();

    // Initialize camera behind start gate
    camPos.copy(engine.position).add(new THREE.Vector3(0, 3.6, 7.5));
    camLookTarget.copy(engine.position);

    let accumulatorSec = 0;
    let lastTimeMs = performance.now();
    let lastHudSyncMs = lastTimeMs;
    let lastNetworkBroadcastMs = lastTimeMs;
    let outboundSeq = 1;
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function readControlInput(): VehicleControlInput {
      const st = inputStateRef.current;
      let throttle = st.up ? 1 : st.touchThrottle;
      let brake = st.down ? 1 : st.touchBrake;
      let steer =
        (st.left ? 1 : 0) - (st.right ? 1 : 0) + st.touchSteer;
      let handbrake = st.handbrake;

      // Optional Gamepad polling
      if (typeof navigator !== 'undefined' && navigator.getGamepads) {
        const pads = navigator.getGamepads();
        const pad = pads?.[0];
        if (pad) {
          const axisX = pad.axes[0] ?? 0;
          if (Math.abs(axisX) > 0.12) {
            steer = -axisX;
          }
          const r2 = pad.buttons[7]?.value ?? 0;
          const l2 = pad.buttons[6]?.value ?? 0;
          if (r2 > 0.05) throttle = Math.max(throttle, r2);
          if (l2 > 0.05) brake = Math.max(brake, l2);
          if (pad.buttons[0]?.pressed || pad.buttons[1]?.pressed) {
            handbrake = true;
          }
        }
      }

      return {
        throttle: THREE.MathUtils.clamp(throttle, 0, 1),
        brake: THREE.MathUtils.clamp(brake, 0, 1),
        steer: THREE.MathUtils.clamp(steer, -1, 1),
        handbrake,
      };
    }

    function tick() {
      if (disposed) return;
      const nowMs = performance.now();
      const frameDeltaSec = Math.min(0.1, (nowMs - lastTimeMs) / 1000);
      lastTimeMs = nowMs;

      const control = readControlInput();
      accumulatorSec += frameDeltaSec;

      // Step fixed 120 Hz vehicle simulation
      let subSteps = 0;
      while (accumulatorSec >= VEHICLE_FIXED_DT && subSteps < 10) {
        engine.stepFixed(control, VEHICLE_FIXED_DT);
        accumulatorSec -= VEHICLE_FIXED_DT;
        subSteps += 1;
      }

      // Sync hero car visual transform & wheel rotation
      heroCar.root.position.copy(engine.position);
      heroCar.root.quaternion.copy(engine.quaternion);
      heroCar.brakeLightMat.emissiveIntensity = engine.braking ? 2.4 : 0.45;

      for (let w = 0; w < 4; w++) {
        const hub = heroCar.wheelHubs[w];
        hub.rotation.y = w < 2 ? engine. getSnapshot().wheels[w].steerRad : 0;
      }

      // Record PB ghost sample every 50 ms
      if (
        !engine.finished &&
        engine.currentLapElapsedMs - lastGhostRecordMsRef.current >= 50
      ) {
        lastGhostRecordMsRef.current = engine.currentLapElapsedMs;
        currentLapGhostRef.current.push({
          elapsedMs: Math.round(engine.currentLapElapsedMs),
          pos: [engine.position.x, engine.position.y, engine.position.z],
          quat: [
            engine.quaternion.x,
            engine.quaternion.y,
            engine.quaternion.z,
            engine.quaternion.w,
          ],
        });
      }

      // Update translucent PB ghost car pose
      const pbSamples = pbGhostSamplesRef.current;
      if (showGhostRef.current && pbSamples.length > 1 && !engine.finished) {
        ghostCar.root.visible = true;
        const lapMs = engine.currentLapElapsedMs;
        let idx = 0;
        while (
          idx < pbSamples.length - 2 &&
          pbSamples[idx + 1].elapsedMs <= lapMs
        ) {
          idx += 1;
        }
        const s0 = pbSamples[idx];
        const s1 = pbSamples[Math.min(pbSamples.length - 1, idx + 1)];
        const span = Math.max(1, s1.elapsedMs - s0.elapsedMs);
        const alpha = THREE.MathUtils.clamp(
          (lapMs - s0.elapsedMs) / span,
          0,
          1
        );
        ghostCar.root.position.set(
          THREE.MathUtils.lerp(s0.pos[0], s1.pos[0], alpha),
          THREE.MathUtils.lerp(s0.pos[1], s1.pos[1], alpha),
          THREE.MathUtils.lerp(s0.pos[2], s1.pos[2], alpha)
        );
      } else {
        ghostCar.root.visible = false;
      }

      // Smoothly damp remote multiplayer cars
      for (const remote of remoteCars.values()) {
        remote.group.position.lerp(remote.targetPos, 0.25);
        remote.group.quaternion.slerp(remote.targetQuat, 0.25);
      }

      // Broadcast 32-byte binary car transform frame at 20 Hz only while room is IN_GAME and >= 2 peers are connected
      if (
        !disposed &&
        isMultiplayer &&
        wsClient &&
        roomPhaseRef.current === 'IN_GAME' &&
        connectedPeerCountRef.current >= 2 &&
        nowMs - lastNetworkBroadcastMs >= 50
      ) {
        lastNetworkBroadcastMs = nowMs;
        wsClient.sendCarTransformFrame({
          playerIdx: selfPlayerIdx,
          seq: outboundSeq++ & 0xffff,
          timestamp: Math.round(engine.raceElapsedMs) & 0xffff,
          position: [engine.position.x, engine.position.y, engine.position.z],
          quaternion: [
            engine.quaternion.x,
            engine.quaternion.y,
            engine.quaternion.z,
            engine.quaternion.w,
          ],
          speedMetersPerSec: Math.abs(engine.forwardSpeedMps),
          checkpoint: engine.currentCheckpoint,
          lap: engine.currentLap,
          steer: control.steer,
          throttle: control.throttle,
          brakeInput: control.brake,
          flags: {
            braking: engine.braking,
            boosting: engine.boosting,
            drifting: engine.drifting,
            airborne: engine.airborne,
          },
        });
      }

      // Update camera preset with exponential damping & speed-driven FOV
      carForward
        .set(0, 0, -1)
        .applyQuaternion(engine.quaternion)
        .normalize();

      const preset = cameraPresetRef.current;
      if (preset === 'hood') {
        desiredCamPos
          .copy(engine.position)
          .add(new THREE.Vector3(0, 1.15, 0))
          .addScaledVector(carForward, 0.45);
        desiredLookAt
          .copy(engine.position)
          .addScaledVector(carForward, 18)
          .add(new THREE.Vector3(0, 0.8, 0));
        camPos.lerp(desiredCamPos, 1 - Math.exp(-26 * frameDeltaSec));
        camLookTarget.lerp(desiredLookAt, 1 - Math.exp(-26 * frameDeltaSec));
      } else if (preset === 'orbit') {
        const orbitAngle = nowMs * 0.00045;
        desiredCamPos.set(
          engine.position.x + Math.cos(orbitAngle) * 9.5,
          engine.position.y + 4.8,
          engine.position.z + Math.sin(orbitAngle) * 9.5
        );
        desiredLookAt.copy(engine.position).add(new THREE.Vector3(0, 0.7, 0));
        camPos.lerp(desiredCamPos, 1 - Math.exp(-10 * frameDeltaSec));
        camLookTarget.lerp(desiredLookAt, 1 - Math.exp(-14 * frameDeltaSec));
      } else {
        // Spring-damped Chase Camera
        desiredCamPos
          .copy(engine.position)
          .addScaledVector(carForward, -6.8)
          .add(new THREE.Vector3(0, 2.75, 0));
        desiredLookAt
          .copy(engine.position)
          .addScaledVector(carForward, 8.5)
          .add(new THREE.Vector3(0, 0.85, 0));
        camPos.lerp(desiredCamPos, 1 - Math.exp(-11.5 * frameDeltaSec));
        camLookTarget.lerp(desiredLookAt, 1 - Math.exp(-16 * frameDeltaSec));
      }

      const speedKmh = Math.abs(engine.forwardSpeedMps) * 3.6;
      const targetFov = THREE.MathUtils.clamp(
        60 + (speedKmh / 240) * 14 + (engine.boosting ? 5 : 0),
        60,
        78
      );
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov = THREE.MathUtils.damp(
          camera.fov,
          targetFov,
          8,
          frameDeltaSec
        );
        camera.updateProjectionMatrix();
      }

      camera.position.copy(camPos);
      camera.lookAt(camLookTarget);

      // Update procedural dual-oscillator engine synth
      soundFx.updateEngineLoop(
        engine.rpm,
        control.throttle,
        engine.drifting,
        engine.boosting
      );

      // Sync React HUD state at ~15 Hz so React never stalls WebGL
      if (nowMs - lastHudSyncMs >= 65) {
        lastHudSyncMs = nowMs;
        setHudState(engine.getSnapshot());
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    const handleResize = () => {
      if (!mountEl) return;
      const w = Math.max(1, mountEl.clientWidth);
      const h = Math.max(1, mountEl.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      unsubscribeBinary?.();
      soundFx.stopEngineLoop();
      envTarget.dispose();
      renderer.dispose();
    };
  }, [activeTrackId, laps, isMultiplayer, selfPlayerId, wsClient]);

  // Keyboard bindings: WASD / Arrows, Space (handbrake), R (checkpoint respawn), Backspace (full reset), C (camera), H (collapse dock)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLSelectElement
      ) {
        return;
      }
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp') {
        inputStateRef.current.up = true;
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        inputStateRef.current.down = true;
      } else if (code === 'KeyA' || code === 'ArrowLeft') {
        inputStateRef.current.left = true;
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        inputStateRef.current.right = true;
      } else if (code === 'Space') {
        e.preventDefault();
        inputStateRef.current.handbrake = true;
      } else if (code === 'KeyR') {
        e.preventDefault();
        triggerHaptic('tap');
        physicsRef.current?.respawnAtLastCheckpoint();
      } else if (code === 'Backspace') {
        e.preventDefault();
        triggerHaptic('warning');
        currentLapGhostRef.current = [];
        lastGhostRecordMsRef.current = 0;
        physicsRef.current?.fullResetRun();
      } else if (code === 'KeyC') {
        e.preventDefault();
        setCameraPreset((prev) =>
          prev === 'chase' ? 'hood' : prev === 'hood' ? 'orbit' : 'chase'
        );
      } else if (code === 'KeyH') {
        e.preventDefault();
        setHudCollapsed((prev) => !prev);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp') {
        inputStateRef.current.up = false;
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        inputStateRef.current.down = false;
      } else if (code === 'KeyA' || code === 'ArrowLeft') {
        inputStateRef.current.left = false;
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        inputStateRef.current.right = false;
      } else if (code === 'Space') {
        inputStateRef.current.handbrake = false;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const currentSpec = getOfficialTrackById(activeTrackId);
  const speedKmh = Math.round(Math.abs(hudState?.forwardSpeedMps ?? 0) * 3.6);
  const totalCheckpoints = circuitRef.current.checkpoints.length;

  // Determine earned medal for personalBestMs or finish
  const bestLapForMedal = hudState?.bestLapMs ?? personalBestMs;
  const activeMedal =
    bestLapForMedal === null
      ? null
      : bestLapForMedal <= currentSpec.medalsMs.author
        ? 'Author'
        : bestLapForMedal <= currentSpec.medalsMs.gold
          ? 'Gold'
          : bestLapForMedal <= currentSpec.medalsMs.silver
            ? 'Silver'
            : bestLapForMedal <= currentSpec.medalsMs.bronze
              ? 'Bronze'
              : null;

  return (
    <section
      aria-label="Track 3D Racing Arena"
      className="relative w-full h-[calc(100vh-116px)] min-h-[580px] rounded-[26px] overflow-hidden border border-[var(--studio-hairline)] bg-[#14181F] select-none"
    >
      {/* Dedicated WebGL Mount Container (Zero backdrop-filter over active WebGL canvas) */}
      <div ref={canvasMountRef} className="w-full h-full" />

      {/* Top-Left Minimal Spec & Lap Telemetry Pill (Solid rgba surface, no backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-4 left-4 right-4 flex flex-wrap items-start justify-between gap-3">
        <div className="pointer-events-auto rounded-[16px] bg-[#141619]/92 border border-white/12 px-4 py-2.5 text-[#F5F5F7] flex items-center gap-4 shadow-lg">
          <div>
            <div className="text-[11px] font-medium text-[#8E8E93] flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[#34C759]" strokeWidth={1.75} />
              <span>{currentSpec.biome.toUpperCase()} CIRCUIT</span>
            </div>
            <div className="text-sm font-semibold tracking-[-0.02em]">
              {currentSpec.name}
            </div>
          </div>

          <div className="h-7 w-px bg-white/12" />

          <div className="tabular-nums">
            <div className="text-[11px] text-[#8E8E93]">LAP</div>
            <div className="text-sm font-semibold">
              {hudState?.currentLap ?? 1} / {laps}
            </div>
          </div>

          <div className="h-7 w-px bg-white/12" />

          <div className="tabular-nums">
            <div className="text-[11px] text-[#8E8E93]">CHECKPOINT</div>
            <div className="text-sm font-semibold">
              {hudState?.currentCheckpoint ?? 0} / {totalCheckpoints - 1}
            </div>
          </div>

          <div className="h-7 w-px bg-white/12" />

          <div className="tabular-nums">
            <div className="text-[11px] text-[#8E8E93]">LAP TIME</div>
            <div className="text-sm font-mono font-semibold text-[#34C759]">
              {formatLapTime(hudState?.currentLapElapsedMs ?? 0)}
            </div>
          </div>

          <div className="hidden sm:block h-7 w-px bg-white/12" />

          <div className="hidden sm:block tabular-nums">
            <div className="text-[11px] text-[#8E8E93]">BEST LAP</div>
            <div className="text-sm font-mono font-semibold">
              {formatLapTime(bestLapForMedal)}
              {activeMedal ? (
                <span className="ml-1.5 text-[11px] text-[#FF9F0A]">
                  · {activeMedal}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Top-Right Exit / Return to Lobby Button */}
        <button
          type="button"
          onClick={onExitTrack}
          className="pointer-events-auto min-h-[40px] px-3.5 rounded-[14px] bg-[#141619]/92 border border-white/12 text-xs font-medium text-[#F5F5F7] hover:bg-[#22252A] inline-flex items-center gap-1.5 shadow-lg transition-transform duration-120 active:scale-[0.97]"
        >
          <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span>{isMultiplayer ? 'Return to Lobby' : 'Exit to Studio Hub'}</span>
        </button>
      </div>

      {/* Finish Banner Modal when Target Laps Completed */}
      {hudState?.finished ? (
        <div className="absolute inset-0 bg-black/65 flex items-center justify-center p-6 z-20">
          <div className="max-w-md w-full rounded-[24px] bg-[#1C1C1E] border border-white/15 p-6 text-[#F5F5F7] flex flex-col gap-4 shadow-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#34C759]">
              <Trophy className="w-4 h-4" strokeWidth={1.75} />
              <span>SESSION COMPLETE · {currentSpec.name}</span>
            </div>
            <h2 className="text-2xl font-semibold tracking-[-0.03em]">
              Total Time: {formatLapTime(hudState.finishTimeMs)}
            </h2>
            <div className="grid grid-cols-2 gap-3 rounded-[14px] bg-[#2C2C2E] p-3.5 text-xs tabular-nums">
              <div>
                <div className="text-[#8E8E93]">Best Lap</div>
                <div className="text-sm font-mono font-semibold text-[#F5F5F7] mt-0.5">
                  {formatLapTime(hudState.bestLapMs)}
                </div>
              </div>
              <div>
                <div className="text-[#8E8E93]">Medal Earned</div>
                <div className="text-sm font-semibold text-[#FF9F0A] mt-0.5">
                  {activeMedal ?? 'Finisher'}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  currentLapGhostRef.current = [];
                  lastGhostRecordMsRef.current = 0;
                  physicsRef.current?.fullResetRun();
                }}
                className="min-h-[42px] px-4 rounded-[12px] bg-white text-[#1D1D1F] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Race Again</span>
              </button>
              <button
                type="button"
                onClick={onExitTrack}
                className="min-h-[42px] px-4 rounded-[12px] bg-[#2C2C2E] text-[#F5F5F7] text-xs font-medium"
              >
                {isMultiplayer ? 'Return to Lobby' : 'Studio Hub'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Mobile Touch Driving Controls (Left Steer / Right Pedals) */}
      <div className="sm:hidden pointer-events-none absolute inset-x-4 bottom-24 flex items-center justify-between">
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            aria-label="Steer Left"
            onPointerDown={() => {
              inputStateRef.current.touchSteer = 1;
            }}
            onPointerUp={() => {
              inputStateRef.current.touchSteer = 0;
            }}
            onPointerCancel={() => {
              inputStateRef.current.touchSteer = 0;
            }}
            className="w-14 h-14 rounded-2xl bg-[#141619]/90 border border-white/15 text-[#F5F5F7] font-semibold text-sm active:bg-[#007AFF]"
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Steer Right"
            onPointerDown={() => {
              inputStateRef.current.touchSteer = -1;
            }}
            onPointerUp={() => {
              inputStateRef.current.touchSteer = 0;
            }}
            onPointerCancel={() => {
              inputStateRef.current.touchSteer = 0;
            }}
            className="w-14 h-14 rounded-2xl bg-[#141619]/90 border border-white/15 text-[#F5F5F7] font-semibold text-sm active:bg-[#007AFF]"
          >
            ▶
          </button>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            aria-label="Brake and Reverse"
            onPointerDown={() => {
              inputStateRef.current.touchBrake = 1;
            }}
            onPointerUp={() => {
              inputStateRef.current.touchBrake = 0;
            }}
            onPointerCancel={() => {
              inputStateRef.current.touchBrake = 0;
            }}
            className="w-14 h-14 rounded-2xl bg-[#141619]/90 border border-white/15 text-[#FF453A] font-semibold text-xs active:bg-[#FF453A] active:text-white"
          >
            BRK
          </button>
          <button
            type="button"
            aria-label="Accelerate"
            onPointerDown={() => {
              inputStateRef.current.touchThrottle = 1;
            }}
            onPointerUp={() => {
              inputStateRef.current.touchThrottle = 0;
            }}
            onPointerCancel={() => {
              inputStateRef.current.touchThrottle = 0;
            }}
            className="w-16 h-14 rounded-2xl bg-[#34C759]/90 border border-white/15 text-[#141619] font-semibold text-xs active:scale-95"
          >
            GAS
          </button>
        </div>
      </div>

      {/* Unified Collapsible Bottom Control Dock (Zero Side-Panel Viewport Occlusion) */}
      <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 w-full max-w-[920px] px-4 flex flex-col items-center">
        <button
          type="button"
          onClick={() => setHudCollapsed((c) => !c)}
          className="pointer-events-auto mb-1.5 px-3 py-1 rounded-full bg-[#141619]/92 border border-white/12 text-[11px] font-medium text-[#8E8E93] hover:text-[#F5F5F7] inline-flex items-center gap-1 shadow-md"
        >
          {hudCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Show Controls &amp; Telemetry (H)</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Hide Dock (H)</span>
            </>
          )}
        </button>

        {!hudCollapsed ? (
          <div className="pointer-events-auto w-full rounded-[20px] bg-[#141619]/94 border border-white/12 px-4 py-3 text-[#F5F5F7] flex flex-wrap items-center justify-between gap-4 shadow-2xl">
            {/* Digital Speedometer, Gear & Surface Readout */}
            <div className="flex items-center gap-3.5 tabular-nums">
              <div className="flex items-baseline gap-1.5">
                <Gauge
                  className="w-4 h-4 text-[#0A84FF] self-center"
                  strokeWidth={1.75}
                />
                <span className="text-2xl font-semibold tracking-tight">
                  {speedKmh}
                </span>
                <span className="text-xs text-[#8E8E93]">km/h</span>
              </div>

              <span className="px-2 py-0.5 rounded-[7px] bg-[#2C2C2E] text-xs font-mono font-semibold text-[#F5F5F7]">
                G{hudState?.gear ?? 1} · {Math.round(hudState?.rpm ?? 1100)} RPM
              </span>

              {hudState?.boosting ? (
                <span className="px-2 py-0.5 rounded-[7px] bg-[#30D158]/20 text-[#30D158] text-xs font-semibold inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3" strokeWidth={1.75} />
                  <span>BOOST</span>
                </span>
              ) : hudState?.drifting ? (
                <span className="px-2 py-0.5 rounded-[7px] bg-[#FF9F0A]/20 text-[#FF9F0A] text-xs font-semibold">
                  DRIFT
                </span>
              ) : null}
            </div>

            {/* Circuit Switcher (Available in Solo or for Host) */}
            <div className="flex items-center gap-2 flex-wrap">
              {!isMultiplayer || isHost ? (
                <select
                  aria-label="Select racing circuit"
                  value={activeTrackId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setActiveTrackId(nextId);
                    onChangeTrackId?.(nextId);
                  }}
                  className="h-9 px-2.5 rounded-[10px] bg-[#2C2C2E] border border-white/10 text-xs font-medium text-[#F5F5F7]"
                >
                  {TRACK_REGISTRY.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.biome} · {t.difficulty})
                    </option>
                  ))}
                </select>
              ) : null}

              {/* Camera Preset Pill */}
              <button
                type="button"
                onClick={() =>
                  setCameraPreset((prev) =>
                    prev === 'chase'
                      ? 'hood'
                      : prev === 'hood'
                        ? 'orbit'
                        : 'chase'
                  )
                }
                className="h-9 px-3 rounded-[10px] bg-[#2C2C2E] hover:bg-[#3A3A3C] text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Camera className="w-3.5 h-3.5 text-[#0A84FF]" strokeWidth={1.75} />
                <span>Cam: {cameraPreset.toUpperCase()} (C)</span>
              </button>

              {/* PB Ghost Toggle */}
              <button
                type="button"
                onClick={() => setShowGhost((g) => !g)}
                className={`h-9 px-3 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 ${
                  showGhost
                    ? 'bg-[#0A84FF]/25 text-[#64D2FF] border border-[#0A84FF]/40'
                    : 'bg-[#2C2C2E] text-[#8E8E93]'
                }`}
              >
                <Flag className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>PB Ghost: {showGhost ? 'ON' : 'OFF'}</span>
              </button>

              {/* Instant Checkpoint Respawn & Full Reset */}
              <button
                type="button"
                onClick={() => physicsRef.current?.respawnAtLastCheckpoint()}
                title="Respawn at last checkpoint (R)"
                className="h-9 px-3 rounded-[10px] bg-[#2C2C2E] hover:bg-[#3A3A3C] text-xs font-medium inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>CP (R)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  currentLapGhostRef.current = [];
                  lastGhostRecordMsRef.current = 0;
                  physicsRef.current?.fullResetRun();
                }}
                title="Full run reset (Backspace)"
                className="h-9 px-3 rounded-[10px] bg-[#2C2C2E] hover:bg-[#3A3A3C] text-xs font-medium text-[#FF9F0A]"
              >
                Restart
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
};
