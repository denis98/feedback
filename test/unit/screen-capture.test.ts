import { describe, it, expect, vi, afterEach } from 'vitest';
import { captureScreenshot, releaseScreenCapture } from '../../src/utils/screenshot.js';

function mockScreenCapture() {
  const track = { readyState: 'live', stop: vi.fn(() => (track.readyState = 'ended')) };
  const stream = { getVideoTracks: () => [track], getTracks: () => [track] };
  const getDisplayMedia = vi.fn(async () => stream);
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getDisplayMedia },
    configurable: true,
  });
  vi.stubGlobal(
    'ImageCapture',
    class {
      grabFrame = async () => ({ width: 10, height: 10 });
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,TAB');
  return { getDisplayMedia, track };
}

describe('captureScreenshot capture method', () => {
  afterEach(() => {
    releaseScreenCapture();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders the DOM by default, without a permission prompt', async () => {
    const { getDisplayMedia } = mockScreenCapture();
    expect(await captureScreenshot()).toContain('MODERNSCREENSHOT_STUB');
    expect(getDisplayMedia).not.toHaveBeenCalled();
  });

  it('pixelPerfect prompts once and reuses the stream until released', async () => {
    const { getDisplayMedia, track } = mockScreenCapture();
    expect(await captureScreenshot({ pixelPerfect: true })).toContain('TAB');
    await captureScreenshot({ pixelPerfect: true });
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);

    releaseScreenCapture();
    expect(track.stop).toHaveBeenCalled();
    await captureScreenshot({ pixelPerfect: true });
    expect(getDisplayMedia).toHaveBeenCalledTimes(2);
  });
});
