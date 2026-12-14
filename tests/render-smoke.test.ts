import { afterAll, describe, expect, it, vi } from 'vitest';
import { SurferState } from '../src/contracts/types.ts';
import { SurfRenderer } from '../src/render/canvasRenderer.ts';
import { createWorld } from '../src/sim/world.ts';

class FakeCtx {
  imageSmoothingEnabled = true;
  fillStyle = '';
  strokeStyle = '';
  lineWidth = 1;
  font = '';
  textAlign = '';

  createImageData(w: number, h: number): ImageData {
    return {
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    } as ImageData;
  }

  putImageData(..._args: unknown[]): void {}
  drawImage(..._args: unknown[]): void {}
  save(): void {}
  restore(): void {}
  translate(..._args: unknown[]): void {}
  rotate(..._args: unknown[]): void {}
  beginPath(): void {}
  moveTo(..._args: unknown[]): void {}
  lineTo(..._args: unknown[]): void {}
  ellipse(..._args: unknown[]): void {}
  arc(..._args: unknown[]): void {}
  fill(): void {}
  stroke(): void {}
  fillText(..._args: unknown[]): void {}
}

class FakeCanvas {
  width = 300;
  height = 150;
  private readonly ctx = new FakeCtx();

  getContext(_type: string): FakeCtx {
    return this.ctx;
  }

  getBoundingClientRect(): DOMRect {
    return {
      left: 0,
      top: 0,
      width: this.width,
      height: this.height,
    } as DOMRect;
  }
}

describe('SurfRenderer headless smoke', () => {
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('renders riding surfers with particles in follow and full camera modes', () => {
    vi.stubGlobal('document', {
      createElement: () => new FakeCanvas(),
    });

    const world = createWorld({ aiCount: 2 }, 7);
    for (const i of [0, 1]) {
      world.surferState[i] = SurferState.RIDE;
      world.rideDirX[i] = 0.89;
      world.rideDirY[i] = 0.45;
      world.surferVX[i] = 5;
      world.surferVY[i] = 2.2;
      world.surferHeading[i] = Math.atan2(2.2, 5);
    }

    const renderer = new SurfRenderer(
      new FakeCanvas() as unknown as HTMLCanvasElement,
      world.config.gridW,
      world.config.gridH,
      'follow'
    );

    for (let f = 0; f < 60; f++) {
      renderer.render(world, 1 / 60);
    }
    expect(renderer.activeParticleCount).toBeGreaterThan(0);

    renderer.setCameraMode('full');
    for (let f = 0; f < 60; f++) {
      renderer.render(world, 1 / 60);
    }
  });

  it('spectator mode follows the riding AI, zooms in on the ride, and the mode toggle cycles through it', () => {
    vi.stubGlobal('document', {
      createElement: () => new FakeCanvas(),
    });

    const world = createWorld({ aiCount: 2 }, 7);
    world.surferState[1] = SurferState.RIDE;
    world.rideDirX[1] = 0.89;
    world.rideDirY[1] = 0.45;
    world.surferVX[1] = 5;
    world.surferVY[1] = 2.2;
    world.surferRideTime[1] = 3;

    const renderer = new SurfRenderer(
      new FakeCanvas() as unknown as HTMLCanvasElement,
      world.config.gridW,
      world.config.gridH,
      'follow'
    );

    expect(renderer.toggleCameraMode()).toBe('spectator');
    for (let f = 0; f < 180; f++) {
      renderer.render(world, 1 / 60);
    }
    expect(renderer.spectatorTargetIndex).toBe(1);
    // Spectator director pushes in toward SPECTATOR_RIDE_ZOOM (1.9).
    expect(renderer.zoom).toBeGreaterThan(1.5);

    expect(renderer.toggleCameraMode()).toBe('full');
    expect(renderer.toggleCameraMode()).toBe('follow');
  });

  it('renders 101 surfers (100 AI) and the spectator director picks a rider', () => {
    vi.stubGlobal('document', {
      createElement: () => new FakeCanvas(),
    });

    const world = createWorld({ aiCount: 100 }, 7);
    expect(world.numSurfers).toBe(101);
    world.surferState[57] = SurferState.RIDE;
    world.rideDirX[57] = 0.89;
    world.rideDirY[57] = 0.45;
    world.surferVX[57] = 5;
    world.surferVY[57] = 2.2;
    world.surferRideTime[57] = 3;

    const renderer = new SurfRenderer(
      new FakeCanvas() as unknown as HTMLCanvasElement,
      world.config.gridW,
      world.config.gridH,
      'spectator'
    );
    for (let f = 0; f < 30; f++) {
      renderer.render(world, 1 / 60);
    }
    expect(renderer.spectatorTargetIndex).toBe(57);
  });

  it('zoomBy eases toward the clamped target zoom', () => {
    vi.stubGlobal('document', {
      createElement: () => new FakeCanvas(),
    });

    const world = createWorld({ aiCount: 0 }, 7);
    const renderer = new SurfRenderer(
      new FakeCanvas() as unknown as HTMLCanvasElement,
      world.config.gridW,
      world.config.gridH,
      'follow'
    );

    renderer.zoomBy(2);
    renderer.render(world, 0); // dt = 0 snaps the easing
    expect(renderer.zoom).toBeCloseTo(2, 6);

    renderer.zoomBy(100); // clamped at ZOOM_MAX
    renderer.render(world, 0);
    expect(renderer.zoom).toBeCloseTo(3.2, 6);

    renderer.setZoom(1);
    renderer.render(world, 0);
    expect(renderer.zoom).toBeCloseTo(1, 6);
  });
});
