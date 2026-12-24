import { getPosition, getMoonPosition } from "suncalc";
import { tolerance, separation } from "../direction.js";

// Only Bhargav's homepage letter follows the reader's sky. When the moon
// has set, keep its true bearing but aim at the horizon instead of the ground.
export function welcomeSky(lat, lng, time) {
  const date = new Date(time);
  const sun = getPosition(date, lat, lng);
  if (sun.altitude >= 0) return { light:"sun", target:sun };
  const {altitude, azimuth} = getMoonPosition(date, lat, lng);
  return {
    light:"moon", horizon:altitude < 0,
    target:{azimuth, altitude:Math.max(0,altitude)}
  };
}

export function skyAt(light, lat, lng, time) {
  const date = new Date(time);
  const sun = getPosition(date, lat, lng);
  if (light === "sun") return sun.altitude >= 0 ? { target: sun } : { wait: "night" };
  // SunCalc accounts for refraction. Wait for the solar disk to set fully,
  // even when a daytime moon is already high in the sky.
  if (sun.altitude >= -0.35) return { wait: "day" };
  const { altitude, azimuth } = getMoonPosition(date, lat, lng);
  return altitude >= 0 ? { target: { altitude, azimuth } } : { wait: "moonDown" };
}

export function nextWindow(light, lat, lng, time) {
  // Find the next overlap (night AND moon up), not simply the next sunset.
  // This estimate is for display only. Every opening gets a fresh check.
  const step = 15 * 60_000;
  for (let end = time + step; end <= time + 48*3600_000; end += step) {
    if (!skyAt(light, lat, lng, end).target) continue;
    let start = end - step;
    while (end - start > 30_000) {
      const mid = Math.floor((start + end)/2);
      if (skyAt(light, lat, lng, mid).target) end = mid;
      else start = mid;
    }
    return Math.ceil(end/60_000) * 60_000;
  }
  return null;
}

export function aligned(direction, target) {
  return Number.isFinite(direction?.altitude) && Math.abs(direction.altitude) <= 90 &&
    Number.isFinite(direction.azimuth) && direction.azimuth >= 0 && direction.azimuth < 360 &&
    separation(direction, target) <= tolerance;
}
