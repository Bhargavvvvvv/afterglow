const radians = Math.PI / 180;
export const tolerance = 15;

export function wrap(angle) {
  return ((angle % 360) + 360) % 360;
}

// The screen faces along the device's +Z axis. Rotate that vector into
// east, north, up coordinates using the W3C intrinsic Z-X'-Y'' rotation.
export function screenDirection(event) {
  const { beta, gamma, webkitCompassHeading: heading, webkitCompassAccuracy: accuracy } = event;
  if (![beta, gamma].every(Number.isFinite) || Math.abs(beta) > 180 || Math.abs(gamma) > 90) return null;
  let alpha;
  if (Number.isFinite(heading) && heading >= 0 && heading <= 360) {
    if (accuracy < 0 || accuracy > 35) return null;
    alpha = -heading;
  } else if (event.absolute === true && Number.isFinite(event.alpha)) {
    alpha = event.alpha;
  } else return null; // Relative yaw has no north reference.
  const a = alpha * radians, b = beta * radians, g = gamma * radians;
  const east = Math.cos(a)*Math.sin(g) + Math.sin(a)*Math.sin(b)*Math.cos(g);
  const north = Math.sin(a)*Math.sin(g) - Math.cos(a)*Math.sin(b)*Math.cos(g);
  const up = Math.cos(b)*Math.cos(g);
  return {
    azimuth: wrap(Math.atan2(east, north) / radians),
    altitude: Math.asin(up) / radians
  };
}

export function separation(a, b) {
  const x = a.altitude * radians, y = b.altitude * radians;
  const dot = Math.sin(x)*Math.sin(y) + Math.cos(x)*Math.cos(y)*Math.cos((a.azimuth-b.azimuth)*radians);
  return Math.acos(Math.max(-1, Math.min(1, dot))) / radians;
}
