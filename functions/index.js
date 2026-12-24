import { welcomeSky } from "../server/sky.js";

// Pick the envelope before first paint without asking for device permissions.
// The phone supplies the actual location for alignment when the seal is tapped.
export async function onRequestGet({request, next}) {
  const page = await next();
  const {latitude, longitude} = request.cf || {};
  if (!page.ok || !latitude || !longitude ||
      !(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return page;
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
  response.headers.set("Cache-Control","private, no-store");
  response.headers.delete("ETag");
  return response;
}
