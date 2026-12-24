/**
 * A short name for this browser and platform, with no version string and nothing that
 * identifies the person. Sent with feedback and browser errors so the owner can tell a
 * phone from a computer.
 */

export function browserSummary(
  ua = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  platform = typeof navigator === 'undefined' ? '' : navigator.platform
): string {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua) || /CriOS\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'A browser';
  const where =
    /iPhone|iPad|iPod/.test(ua) || /iPhone|iPad|iPod/.test(platform)
      ? 'iPhone or iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac/.test(platform) || /Mac OS/.test(ua)
          ? 'a Mac'
          : /Win/.test(platform) || /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(platform) || /Linux/.test(ua)
              ? 'Linux'
              : 'this device';
  return `${browser} on ${where}`;
}
