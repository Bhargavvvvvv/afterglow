import { welcomeSky } from "../server/sky.js";

// Pages Functions must also set the document policy on dynamic responses.
// The header regression test keeps this in sync with the static _headers file.
const policy = {
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; base-uri 'none'",
  "Permissions-Policy": "geolocation=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), camera=(), microphone=(), payment=(), usb=()"
};

function protect(page) {
  const response = new Response(page.body,page);
  for (const [name,value] of Object.entries(policy)) response.headers.set(name,value);
  response.headers.set("Cache-Control","private, no-store");
  response.headers.delete("ETag");
  response.headers.delete("Access-Control-Allow-Origin");
  return response;
}

// Pick the envelope before first paint without asking for device permissions.
// The phone supplies the actual location for alignment when the seal is tapped.
export async function onRequestGet({request, next}) {
  const page = await next();
  const {latitude, longitude} = request.cf || {};
  if (!page.ok || !latitude || !longitude ||
      !(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return protect(page);
  const {light} = welcomeSky(Number(latitude),Number(longitude),Date.now());
  const response = new HTMLRewriter()
    .on("body", {element(el) {
      el.setAttribute("data-light",light);
      if (light === "sun") el.setAttribute("class","day");
    }})
    .on('link[rel="preload"]', {element(el) {
      const href = el.getAttribute("href");
      if (href?.startsWith("/assets/moon")) el.setAttribute("href",href.replace("moon",light));
    }})
    .on("#stationery", {element(el) {
      el.setAttribute("src","/assets/" + light + ".webp");
    }})
    .transform(page);
  return protect(response);
}
