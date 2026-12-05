import { describe, expect, it } from 'vitest';
import { pickAssetCandidates } from './binary.js';

describe('pickAssetCandidates', () => {
  const version = 'v1.19.34';
  const ext = process.platform === 'win32' ? 'zip' : 'gz';
  const os =
    process.platform === 'win32'
      ? 'windows'
      : process.platform === 'darwin'
        ? 'darwin'
        : process.platform === 'freebsd'
          ? 'freebsd'
          : 'linux';
  const arch =
    process.arch === 'x64'
      ? 'amd64'
      : process.arch === 'arm64'
        ? 'arm64'
        : process.arch === 'ia32'
          ? '386'
          : 'armv7';

  const assets = [
    `mihomo-${os}-${arch}-${version}.${ext}`,
    `mihomo-${os}-${arch}-v2-${version}.${ext}`,
    `mihomo-${os}-${arch}-compatible-${version}.${ext}`,
    `mihomo-${os}-${arch}-v1-${version}.${ext}`,
  ];

  it('prefers v2/compatible before default when preferCompatible is true on amd64', () => {
    const picked = pickAssetCandidates(assets, version, true);
    if (arch === 'amd64') {
      expect(picked).toEqual([
        `mihomo-${os}-amd64-v2-${version}.${ext}`,
        `mihomo-${os}-amd64-compatible-${version}.${ext}`,
        `mihomo-${os}-amd64-v1-${version}.${ext}`,
        `mihomo-${os}-amd64-${version}.${ext}`,
      ]);
    } else {
      expect(picked[0]).toBe(`mihomo-${os}-${arch}-${version}.${ext}`);
    }
  });

  it('prefers default before v2/compatible when preferCompatible is false on amd64', () => {
    const picked = pickAssetCandidates(assets, version, false);
    if (arch === 'amd64') {
      expect(picked).toEqual([
        `mihomo-${os}-amd64-${version}.${ext}`,
        `mihomo-${os}-amd64-v2-${version}.${ext}`,
        `mihomo-${os}-amd64-compatible-${version}.${ext}`,
        `mihomo-${os}-amd64-v1-${version}.${ext}`,
      ]);
    } else {
      expect(picked[0]).toBe(`mihomo-${os}-${arch}-${version}.${ext}`);
    }
  });
});
