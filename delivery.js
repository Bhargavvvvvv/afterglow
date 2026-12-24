import { screenDirection, separation, tolerance, wrap, lightOnScreen } from "./direction.js";

// Keep the bearer key out of the document request. Legacy /l/<key> links
// still work, but are replaced in history as soon as the page loads.
const validKey = key => /^[A-Za-z0-9_-]{22}$/.test(key);
export function letterLink(origin, key) {
  if (typeof key !== "string" || !validKey(key)) throw new Error("invalid");
  return new URL("/l#" + key, origin).href;
}

export function readLink(url) {
  const clean = new URL(url);
  clean.search = "";
  clean.pathname = clean.pathname.replace(/\/index\.html$/, "/");
  const incoming = clean.pathname === "/l" || clean.pathname.startsWith("/l/");
  const pathKey = clean.pathname.slice(3).replace(/\/$/, "");
  const key = pathKey || clean.hash.slice(1);
  const token = incoming && validKey(key) ? key : "";
  clean.hash = "";
  if (incoming) clean.pathname = "/l";
  return {incoming, token, href:token ? letterLink(clean.origin,token) : clean.href};
}

export async function api(action, data = {}) {
  const response = await fetch("/api/letters", {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    headers: {"Content-Type":"application/json"},
    body: JSON.stringify({ ...data, action }),
    signal: AbortSignal.timeout(15000)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

export function hint(light) {
  return light === "sun" ? "Sunmail opens while the sun is up." : "Moonmail opens at night when the moon is up.";
}

function locate() {
  return new Promise((resolve,reject) => {
    if (!navigator.geolocation) return reject(new Error("location"));
    navigator.geolocation.getCurrentPosition(({coords}) => {
      resolve({ lat: +coords.latitude.toFixed(2), lng: +coords.longitude.toFixed(2) });
    }, () => reject(new Error("location")), {timeout:15000,maximumAge:60000});
  });
}

// Ask from a tap for iOS. Android supplies absolute readings separately.
async function allowMotion() {
  try {
    const sensor = window.DeviceOrientationEvent;
    if (sensor?.requestPermission) return (await sensor.requestPermission(true)) === "granted";
    return Boolean(sensor);
  } catch {
    return false;
  }
}

export function guidance(direction, target) {
  const turn = wrap(target.azimuth - direction.azimuth + 180) - 180;
  const tilt = target.altitude - direction.altitude;
  if (direction.altitude > 82 || direction.altitude < 0) {
    return {text: "Hold the phone upright first", turn:0};
  }
  if (Math.abs(turn)*Math.cos(target.altitude*Math.PI/180) > Math.max(10, Math.abs(tilt))) {
    const degrees = Math.round(Math.abs(turn)/5)*5;
    return {text: "Turn " + (turn > 0 ? "right " : "left ") + degrees + "°", turn};
  }
  return {text: tilt > 0 ? "Tilt the screen up" : "Hold the phone more upright", turn};
}

const failures = {
  missing: ["Letter unavailable", "This link has expired or is incomplete. Ask the sender for a new one."],
  location: ["Location needed", "Allow location for this site in your browser settings, then try again."],
  motion: ["Compass needed", "Open the link in Safari on iPhone or Chrome on Android. Allow motion and orientation in your browser settings."],
  compass: ["No compass reading", "Try Safari on iPhone or Chrome on Android. Move away from magnets and slowly trace a figure eight with your phone."],
  network: ["Can’t reach the sky", "Check your connection and try again."]
};

// Develop the ink only while the screen continuously faces the target.
export function inkLevel(elapsed) {
  return Math.min(1, Math.max(0,elapsed / 4000));
}

export function findLight({token, light, welcome}, view, settled) {
  let location, target, direction, tick, refresh, erase, validUntil = 0;
  let lastReading = 0, heldSince = 0, inkSince = 0, slippedAt = 0;
  let previousHint = "", hintAt = 0;
  let opened = false, opening = false, stopped = false;
  let horizon = false;
  function instructions() {
    if (light === "sun") return "Keep your back to the sun. Never look directly at it.";
    if (horizon) return "The moon is below the horizon. Hold your phone upright and turn in its direction.";
    return "Keep the screen facing you. Turn with your phone to catch the moonlight.";
  }

  function stop() {
    stopped = true;
    clearTimeout(refresh);
    clearTimeout(erase);
    clearInterval(tick);
    window.removeEventListener("deviceorientationabsolute", sense);
    window.removeEventListener("deviceorientation", sense);
    document.removeEventListener("visibilitychange", hide);
    window.removeEventListener("pagehide", hide);
  }
  function hide() {
    if (!stopped) {
      stop();
      view.pause();
    }
  }
  function fail(reason) {
    if (stopped) return;
    stop();
    view.problem(...(failures[reason] || failures.network),reason === "missing");
  }
  function update(sky, start) {
    if (stopped) return false;
    clearTimeout(refresh);
    if (!sky.target) {
      stop();
      const reason = {
        night: "The sun has set here.",
        day: "It’s still daylight here.",
        moonDown: "The moon is below the horizon."
      }[sky.wait];
      const next = sky.next ? "Try around " + new Date(sky.next).toLocaleString(undefined,
        {weekday:"long", hour:"numeric", minute:"2-digit"}) + "." : hint(light);
      view.problem(reason,next,false);
      return false;
    }
    if (welcome) {
      horizon = Boolean(sky.horizon);
      if (light !== sky.light) {
        light = sky.light;
        heldSince = inkSince = slippedAt = 0;
        previousHint = "";
        view.ink(0);
        view.changeLight(light);
      }
    }
    target = sky.target;
    validUntil = start + sky.validFor;
    refresh = setTimeout(checkSky, Math.max(1000, sky.validFor - 2500));
    return true;
  }
  async function checkSky() {
    const start = performance.now();
    try {
      const sky = token ? await api("sky", {token, ...location})
        : welcome ? await api("welcome", location)
        : await api("preview", {light, ...location});
      return update(sky, start);
    } catch (e) { fail(e.message); }
  }
  function sense(e) {
    const next = screenDirection(e);
    if (!next) {
      if (Number.isFinite(e.webkitCompassHeading)) direction = null;
      return;
    }
    direction = next;
    lastReading = performance.now();
  }
  function facing() {
    const now = performance.now();
    return direction && now - lastReading <= 8000 && now < validUntil && separation(direction,target) <= tolerance;
  }
  async function open() {
    if (!token) {
      // Only the welcome letter or a draft can enter here, after the same hold.
      opened = true;
      view.writeInk();
      return;
    }
    opening = true;
    const start = performance.now();
    const hold = heldSince;
    try {
      const {azimuth, altitude} = direction;
      const result = await api("open", {token, ...location, direction:{azimuth,altitude}});
      if (stopped) return;
      if (result.wait === "aim") {
        target = result.target;
        heldSince = 0;
        return;
      }
      if (!update(result,start) || !facing() || heldSince !== hold) return;
      clearTimeout(erase);
      opened = true;
      view.writeInk(result);
    } catch (e) { fail(e.message); }
    finally { opening = false; }
  }
  function follow() {
    if (stopped || !target) return;
    const now = performance.now();
    if (now - lastReading > 8000) return fail("compass");
    const projection = direction && now < validUntil
      ? lightOnScreen(direction,target,window.screen.orientation?.angle ?? window.orientation ?? 0)
      : null;
    view.light(projection);
    if (!projection || projection.distance > tolerance) {
      // Let a tiny hand tremor darken the light rather than restarting
      // four seconds of reading. Never request a letter outside the cone.
      if (opened && projection && projection.distance < tolerance + 3) {
        slippedAt ||= now;
        if (now - slippedAt < 160) return;
      }
      heldSince = inkSince = slippedAt = 0;
      if (opened) {
        view.ink(0);
        if (token) {
          // Finish the paper's .42s fade, then discard the personal text.
          // It takes a fresh server check to populate the page again.
          opened = false;
          erase = setTimeout(view.eraseInk,430);
        }
      }
      const aim = direction ? guidance(direction,target) : {text:"Waiting for your compass…",turn:0};
      const hint = now >= validUntil ? "Checking the sky…" : aim.text;
      if (!previousHint || now - hintAt >= 240) {
        previousHint = hint;
        hintAt = now;
      }
      view.aim(previousHint,aim.turn,false,instructions());
      return;
    }
    if (slippedAt && inkSince) inkSince += now - slippedAt;
    slippedAt = 0;
    previousHint = "";
    heldSince ||= now;
    if (!opened) {
      view.aim("Hold it there…",0,true,light === "sun" ? instructions() : "The ink will appear in a moment.");
      if (!opening && now-heldSince >= 400) open();
      return;
    }
    inkSince ||= now;
    const level = inkLevel(now - inkSince);
    view.ink(level);
    view.aim(level === 1 ? (horizon ? "Facing the moon" : "In the " + light + "light") : "Hold it there…",0,true,
      level === 1 ? "Turn away and the ink will fade." : "The ink is slowly appearing.");
  }
  async function start() {
    try {
      const [allowed] = await Promise.all([allowMotion(),settled]);
      if (stopped) return;
      location = await locate();
      if (stopped || !(await checkSky())) return;
      if (!allowed) return fail("motion");
      lastReading = performance.now();
      window.addEventListener("deviceorientationabsolute", sense);
      window.addEventListener("deviceorientation", sense);
      document.addEventListener("visibilitychange", hide);
      window.addEventListener("pagehide", hide);
      if (document.hidden) return hide();
      view.aim("Waiting for your compass…",0,false,instructions());
      tick = setInterval(follow,50);
    } catch (e) { fail(e.message); }
  }
  start();
  return stop;
}
