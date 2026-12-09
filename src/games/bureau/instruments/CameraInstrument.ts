import * as THREE from 'three';

export interface CameraViewfinderState {
  readonly equipped: boolean;
  readonly zoomLevel: number; // 1.0x -> 4.0x
  readonly shutterSpeedLabel: string;
  readonly apertureLabel: string;
  readonly isoLabel: string;
  readonly frameNumber: number;
  readonly focusAlignment01: number; // 1.0 when locked on target (e.g. Deccan Tea Stall)
  readonly aimedAtTeaStall: boolean;
}

export interface CapturedPhotoExhibit {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly timestampLabel: string;
  readonly zoomLevel: number;
  readonly isMinute0TeaStallShot: boolean;
  readonly dataUrl: string;
  readonly texture: THREE.Texture;
  readonly backNote: string;
}

// World position of the raincoat silhouette lighting a match at the Deccan Tea Stall
const TEA_STALL_WATCHER_POS = new THREE.Vector3(-1.12, 1.5, -13.4);

/**
 * 3D Telephoto Camera Instrument (`CameraInstrument.ts`).
 * - Equips with key `2` or interacting with the desk 35mm SLR camera.
 * - Smooth `1x -> 4x` optical zoom modulating `camera.fov` (`64° -> 18°`).
 * - Captures a real offscreen WebGL snapshot via `THREE.WebGLRenderTarget`
 *   (with authentic orange match-flame flare washing out the watcher's face
 *   when aimed out the Bureau 13 north window at the Deccan Tea Stall)
 *   and pins directly to the 3D Corkboard.
 */
export class BureauCameraInstrument {
  private equipped = false;
  private baseFovDeg = 64;
  private targetZoom = 1.0;
  private currZoom = 1.0;
  private frameCounter = 1;
  private focusAlignment01 = 0.35;
  private aimedAtTeaStall = false;

  private readonly snapshotWidth = 512;
  private readonly snapshotHeight = 384;
  private renderTarget: THREE.WebGLRenderTarget | null = null;
  private pixelBuffer: Uint8Array | null = null;
  private readonly createdTextures: THREE.Texture[] = [];

  // Pre-allocated scratch math helpers (zero per-frame allocations)
  private readonly camPos = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private readonly toTarget = new THREE.Vector3();

  public isEquipped(): boolean {
    return this.equipped;
  }

  public setEquipped(
    nextEquipped: boolean,
    camera?: THREE.PerspectiveCamera
  ): boolean {
    if (this.equipped === nextEquipped) return this.equipped;
    this.equipped = nextEquipped;
    if (nextEquipped && camera) {
      this.baseFovDeg = camera.fov;
      this.targetZoom = 1.4;
    } else if (!nextEquipped && camera) {
      this.targetZoom = 1.0;
      this.currZoom = 1.0;
      camera.fov = this.baseFovDeg;
      camera.updateProjectionMatrix();
    }
    return this.equipped;
  }

  public toggleEquipped(camera?: THREE.PerspectiveCamera): boolean {
    return this.setEquipped(!this.equipped, camera);
  }

  public setZoom(zoom: number): number {
    this.targetZoom = Math.max(1.0, Math.min(4.0, zoom));
    return this.targetZoom;
  }

  public adjustZoom(delta: number): number {
    return this.setZoom(this.targetZoom + delta);
  }

  /**
   * Smoothly damps optical zoom FOV and evaluates split-prism focus alignment
   * toward the Deccan Tea Stall raincoat silhouette outside the north window.
   */
  public update(dtSec: number, camera: THREE.PerspectiveCamera): CameraViewfinderState {
    if (this.equipped) {
      const blend = 1 - Math.exp(-12 * Math.max(0.001, Math.min(0.05, dtSec)));
      this.currZoom += (this.targetZoom - this.currZoom) * blend;
      const targetFov = Math.max(16, this.baseFovDeg / this.currZoom);
      if (Math.abs(camera.fov - targetFov) > 0.02) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }

      camera.getWorldPosition(this.camPos);
      camera.getWorldDirection(this.camDir);
      this.toTarget.copy(TEA_STALL_WATCHER_POS).sub(this.camPos).normalize();
      const alignDot = this.camDir.dot(this.toTarget);

      // Inside main office looking north toward the Deccan Tea Stall through the window
      const lookingOutNorthWindow =
        this.camPos.z < 1.8 && this.camPos.z > -4.05 && this.camDir.z < -0.55;
      this.aimedAtTeaStall = lookingOutNorthWindow && alignDot > 0.82;
      this.focusAlignment01 = Math.max(
        0.15,
        Math.min(1.0, (alignDot - 0.65) / 0.32)
      );
    }

    return this.getState();
  }

  public getState(): CameraViewfinderState {
    return {
      equipped: this.equipped,
      zoomLevel: Number(this.currZoom.toFixed(2)),
      shutterSpeedLabel: this.currZoom > 2.4 ? '1/125s' : '1/60s',
      apertureLabel: this.currZoom > 2.4 ? 'f/4.0' : 'f/2.8',
      isoLabel: 'ISO 400',
      frameNumber: this.frameCounter,
      focusAlignment01: this.focusAlignment01,
      aimedAtTeaStall: this.aimedAtTeaStall,
    };
  }

  /**
   * Captures a genuine offscreen WebGL snapshot using `THREE.WebGLRenderTarget`
   * (with a deterministic high-contrast procedural fallback in headless Node/Vitest).
   * When aimed out the Bureau 13 north window at the Deccan Tea Stall, adds the
   * orange match-flame flare washing out the raincoat silhouette's face!
   */
  public captureSnapshot(
    renderer: THREE.WebGLRenderer | null,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera
  ): CapturedPhotoExhibit {
    // Re-evaluate aim right at shutter press
    this.update(1 / 60, camera);
    const isTeaStall = this.aimedAtTeaStall;
    const frameNo = this.frameCounter++;
    const w = this.snapshotWidth;
    const h = this.snapshotHeight;

    let dataUrl = '';
    let texture: THREE.Texture;

    if (typeof document !== 'undefined') {
      const outCanvas = document.createElement('canvas');
      outCanvas.width = w;
      outCanvas.height = h;
      const ctx = outCanvas.getContext('2d');

      let capturedWebGL = false;
      if (renderer && ctx) {
        try {
          if (!this.renderTarget) {
            this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
              minFilter: THREE.LinearFilter,
              magFilter: THREE.LinearFilter,
              format: THREE.RGBAFormat,
            });
            this.pixelBuffer = new Uint8Array(w * h * 4);
          }

          const prevTarget = renderer.getRenderTarget();
          renderer.setRenderTarget(this.renderTarget);
          renderer.render(scene, camera);
          renderer.readRenderTargetPixels(
            this.renderTarget,
            0,
            0,
            w,
            h,
            this.pixelBuffer!
          );
          renderer.setRenderTarget(prevTarget);

          const imgData = ctx.createImageData(w, h);
          // Flip WebGL Y-axis into 2D Canvas coordinate system
          for (let y = 0; y < h; y++) {
            const srcRow = (h - 1 - y) * w * 4;
            const dstRow = y * w * 4;
            imgData.data.set(
              this.pixelBuffer!.subarray(srcRow, srcRow + w * 4),
              dstRow
            );
          }
          ctx.putImageData(imgData, 0, 0);
          capturedWebGL = true;
        } catch {
          capturedWebGL = false;
        }
      }

      if (ctx) {
        if (!capturedWebGL) {
          // Deterministic 35mm documentary fallback when no WebGL context is bound
          ctx.fillStyle = '#0D0F12';
          ctx.fillRect(0, 0, w, h);
          const grad = ctx.createLinearGradient(0, 0, 0, h);
          grad.addColorStop(0, '#171C21');
          grad.addColorStop(1, '#09090B');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
          if (isTeaStall) {
            // Silhouette + awning + chalked 11:42
            ctx.fillStyle = '#2B3034';
            ctx.fillRect(42, 76, 428, 34);
            ctx.fillStyle = '#141518';
            ctx.beginPath();
            ctx.ellipse(226, 250, 44, 96, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#EFECE6';
            ctx.font = 'bold 28px Georgia, serif';
            ctx.fillText('11:42', 332, 232);
          }
        }

        // Authentic Minute-0 orange match-flame optical flare washing out the watcher's face
        if (isTeaStall) {
          const flare = ctx.createRadialGradient(
            w * 0.46,
            h * 0.47,
            4,
            w * 0.46,
            h * 0.47,
            w * 0.24
          );
          flare.addColorStop(0, 'rgba(255, 240, 200, 0.96)');
          flare.addColorStop(0.26, 'rgba(240, 140, 48, 0.78)');
          flare.addColorStop(0.65, 'rgba(212, 110, 32, 0.24)');
          flare.addColorStop(1, 'rgba(212, 110, 32, 0.0)');
          ctx.fillStyle = flare;
          ctx.fillRect(0, 0, w, h);
        }

        // Subtle 35mm lens vignette + amber date stamp
        const vig = ctx.createRadialGradient(
          w * 0.5,
          h * 0.5,
          w * 0.28,
          w * 0.5,
          h * 0.5,
          w * 0.65
        );
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, 'rgba(9,9,11,0.52)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = 'rgba(212, 163, 89, 0.92)';
        ctx.font = 'bold 16px monospace';
        ctx.fillText(
          `FRAME #${String(frameNo).padStart(2, '0')}  ·  11:42  ·  ${this.currZoom.toFixed(1)}X`,
          18,
          h - 18
        );
      }

      dataUrl = outCanvas.toDataURL('image/png');
      const canvasTex = new THREE.CanvasTexture(outCanvas);
      canvasTex.colorSpace = THREE.SRGBColorSpace;
      canvasTex.needsUpdate = true;
      texture = canvasTex;
    } else {
      // Headless Node / Vitest DataTexture capture
      const data = new Uint8Array(64 * 64 * 4);
      for (let i = 0; i < 64 * 64; i++) {
        const off = i * 4;
        data[off] = isTeaStall ? 235 : 44;
        data[off + 1] = isTeaStall ? 132 : 48;
        data[off + 2] = isTeaStall ? 46 : 52;
        data[off + 3] = 255;
      }
      const dataTex = new THREE.DataTexture(data, 64, 64, THREE.RGBAFormat);
      dataTex.colorSpace = THREE.SRGBColorSpace;
      dataTex.needsUpdate = true;
      texture = dataTex;
      dataUrl = `data:image/png;base64,BUREAU13_FRAME_${frameNo}_${isTeaStall ? 'TEASTALL_FLARE' : 'SCENE'}`;
    }

    this.createdTextures.push(texture);

    return {
      id: `photo_frame_${frameNo}`,
      title: isTeaStall
        ? `Tea Stall Watcher (Frame #${frameNo})`
        : `Bureau Field Snapshot #${frameNo}`,
      subtitle: isTeaStall
        ? 'Deccan Tea Stall · Match Flare Obscures Face'
        : `Secunderabad Room 13 · ${this.currZoom.toFixed(1)}x Telephoto`,
      timestampLabel: '11:42 IST',
      zoomLevel: Number(this.currZoom.toFixed(2)),
      isMinute0TeaStallShot: isTeaStall,
      dataUrl,
      texture,
      backNote: isTeaStall
        ? 'Shot through Room 13 north window. Orange match flare washes out the watcher\'s face beneath the Deccan Tea Stall awning beside "11:42" chalked on the concrete pillar.'
        : `Captured on Bureau 13 35mm SLR at ${this.currZoom.toFixed(1)}x optical zoom.`,
    };
  }

  public dispose(): void {
    this.renderTarget?.dispose();
    this.renderTarget = null;
    this.pixelBuffer = null;
    for (const tex of this.createdTextures) {
      tex.dispose();
    }
    this.createdTextures.length = 0;
  }
}
