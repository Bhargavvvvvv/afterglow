import { api, findLight, hint } from "./delivery.js";

// Preserve the letter path. No message content goes into the URL.
if (location.protocol === "https:" || location.protocol === "http:") {
  const cleanURL = new URL(location.href);
  cleanURL.pathname = cleanURL.pathname.replace(/\/index\.html$/, "/");
  cleanURL.search = cleanURL.hash = "";
  if (cleanURL.href !== location.href) history.replaceState(history.state, "", cleanURL);
}

const $ = id => document.getElementById(id);
const sample = {
  sender: "Mira",
  recipient: "you",
  note: "The moon followed me all the way home tonight. I kept thinking how you’d have stopped halfway down the street to take a blurry photo of it.\n\nI miss walking slowly with you.",
  light: "moon"
};
let letter = sample;
const writer = $("writer");
const beam = $("beam");
const reading = $("reading");
const arrival = $("arrival");

const paper = $("paper");
const incoming = location.pathname.startsWith("/l/");
const token = incoming ? location.pathname.slice(3).replace(/\/$/,"") : "";
let received = null;
let stopTracking;
let preview = false;

function show(screen, title) {
  for (const section of document.querySelectorAll("main > section")) {
    section.hidden = section !== screen;
  }
  $("write").hidden = screen === $("writing") || screen === $("sharing") || screen === $("finder");
  $("write").querySelector("span").textContent = preview ? "Edit letter" : "Write a letter";
  $(title).focus({preventScroll:true});
  window.scrollTo(0, 0);
}

function clearReading() {
  extend?.cancel();
  paper.removeAttribute("aria-hidden");
  reading.classList.remove("shared","away","done","legible");
  paper.style.removeProperty("--ink");
  reflect(null);
  $("needle").style.removeProperty("transform");
  for (const id of ["salutation","bodyText","signature"]) $(id).textContent = "";
  $("lightGuide").hidden = true;
  $("message").setAttribute("aria-hidden","true");
}

function reset() {
  stopTracking?.();
  stopTracking = null;
  clearReading();
}

function showEnvelope(next) {
  reset();
  letter = next;
  preview = letter !== received && letter !== sample;
  document.body.classList.toggle("day", letter.light === "sun");
  $("by").textContent = letter.sender;
  $("stationery").src = "/assets/" + letter.light + ".webp";
  preparePocket(letter.light);
  $("deliveryText").textContent = (preview ? "Preview by " : letter === sample ? "Sample by " : "Sent by ") + letter.light + "light";
  for (const id of ["lightIcon", "knobIcon","skySymbol"]) $(id).setAttribute("href", "#" + letter.light);
  $("access").hidden = letter !== received;
  $("access").textContent = "Open on your phone and allow location and compass access. You can stay indoors.";
  show(arrival, "greeting");
}

function illuminate(value) {
  if (letter === received) return;
  const progress = Math.max(0, Math.min(100, Math.round(value)));
  beam.value = progress;
  $("salutation").style.opacity = Math.min(1,progress/20);
  $("salutation").setAttribute("aria-hidden",String(!progress));
  paper.style.setProperty("--progress", progress + "%");
  reflect(progress && progress < 100 ? {x:(progress-50)/90,y:-.09,distance:0} : null);
  $("lightControls").querySelector(".knob").style.left =
    "calc(" + progress + "% - " + (42 * progress / 100) + "px)";
  if (progress === 100) {
    reading.classList.add("done");
    $("message").removeAttribute("aria-hidden");
    $("lightControls").hidden = true;
    $("readActions").hidden = false;
    nameLight();
    $("readTitle").focus({preventScroll:true});
    window.scrollTo(0,0);
  }
}

function nameLight() {
  $("readTitle").innerHTML = letter.light === "sun" ? "Sun<em>mail</em>" : "Moon<em>mail</em>";
}

let extend;
function writeInk(content) {
  const height = paper.offsetHeight;
  $("salutation").textContent = content.recipient === "you" ? "Hey you," : "Dear " + content.recipient + ",";
  $("bodyText").textContent = content.note;
  $("signature").textContent = "—\u00a0" + letter.sender;
  // We don't know the length before the sky check. Ease the blank page
  // to a longer letter's actual height before the first lines darken.
  if (height && !reducedMotion.matches && paper.offsetHeight > height) {
    extend = paper.animate([{height:height+"px"},{height:paper.offsetHeight+"px"}],
      {duration:420,easing:"cubic-bezier(.36,0,.2,1)"});
  }
}

let needleAngle = 0;
function guide(message, detail, turn = null, near = false) {
  $("dial").classList.toggle("near",near);
  $("dial").classList.toggle("tracking",turn !== null);
  // Cross north on the short arc rather than spinning the needle around.
  if (turn !== null) {
    const current = needleAngle % 360;
    needleAngle += (turn-current+540) % 360 - 180;
    $("needle").style.transform = "rotate(" + needleAngle + "deg)";
  } else needleAngle = 0;
  if ($("instruction").textContent !== message) $("instruction").textContent = message;
  if ($("detail").textContent !== detail) $("detail").textContent = detail;
}

// Move a broad highlight and its cast shadow together. Only the light
// moves across the page, so the writing stays still under the reader.
function reflect(projection) {
  if (!projection || reducedMotion.matches) {
    paper.removeAttribute("data-lit");
    return;
  }
  const {x,y,distance} = projection;
  const clamp = n => Math.max(-1,Math.min(1,n));
  const strength = Math.max(0, Math.cos(Math.min(distance,90)*Math.PI/180));
  paper.toggleAttribute("data-lit",true);
  paper.style.setProperty("--dx",clamp(x*1.65).toFixed(2));
  paper.style.setProperty("--dy",clamp(y*1.65).toFixed(2));
  paper.style.setProperty("--intensity",strength.toFixed(2));
}

function ink(progress) {
  if (paper.style.getPropertyValue("--ink") === String(progress)) return;
  paper.style.setProperty("--ink",progress);
  reading.classList.toggle("away",progress === 0);
  reading.classList.toggle("legible",progress === 1);
  paper.setAttribute("aria-hidden",String(progress < 1));
  $("reply").disabled = progress < 1;
}

const view = {
  problem(message,detail,missing) {
    if (missing) {
      received = null;
      unavailable(detail,true);
      return;
    }
    reset();
    prepareSheet(true);
    guide(message,detail);
    $("retry").hidden = false;
  },
  pause() { showEnvelope(received); },
  aim(message,turn,near,safety) { guide(message,safety,turn,near); },
  writeInk,
  light: reflect,
  ink
};

function startFinding(settled) {
  $("retry").hidden = true;
  guide("Finding the " + received.light + "…","Allow location and compass access on your phone.");
  stopTracking = findLight(token,received.light,view,settled);
}

function prepareSheet(shared) {
  clearReading();
  $("salutation").removeAttribute("style");
  $("salutation").removeAttribute("aria-hidden");
  paper.querySelector(".postage use").setAttribute("href","#" + letter.light);
  $("lightControls").hidden = shared;
  $("lightGuide").hidden = !shared;
  $("readActions").hidden = !shared;
  $("reply").disabled = false;
  $("reply").querySelector("span").textContent = preview ? "Edit letter" : "Write back";
  $("again").querySelector("span").textContent = shared ? "Close" : "Replay";
  if (shared) {
    reading.classList.add("shared","done");
    nameLight();
    $("message").removeAttribute("aria-hidden");
    ink(0);
  } else {
    $("readTitle").innerHTML = "Find the <em>light.</em>";
    $("lightControls").querySelector("label").textContent = "Slide the " + letter.light + " across the page";
    writeInk(letter);
    illuminate(0);
  }
}

function openLetter() {
  if (arrival.hidden || arrival.inert) return;
  const shared = letter === received;
  prepareSheet(shared);
  // Start the permission request in the tap gesture on iOS, but never let
  // a fast sensor or network response populate the sheet during its flight.
  const settled = new Promise(resolve => {
    unfoldLetter(() => {
      show(reading, "readTitle");
      resolve();
    });
  });
  if (shared) startFinding(settled);
}

function unavailable(message,missing) {
  reset();
  $("findTitle").textContent = "Letter unavailable";
  $("loadMessage").textContent = message;
  $("reload").hidden = missing;
  show($("finder"),"findTitle");
}

async function loadLetter() {
  $("findTitle").textContent = "A letter for you";
  $("loadMessage").textContent = "Finding the envelope…";
  $("reload").hidden = true;
  show($("finder"),"findTitle");
  try {
    received = await api("envelope",{token});
    if (!$("finder").hidden) showEnvelope(received);
  } catch (e) {
    if ($("finder").hidden) return;
    const missing = e.message === "missing";
    unavailable(missing ? "This link has expired or is incomplete. Ask the sender for a new one." :
      "Check your connection and try again.",missing);
  }
}

function compose() {
  reset();
  if (preview) writer.elements.light.value = letter.light;
  setLight();
  countNote();
  $("sendError").hidden = true;
  show($("writing"), "writeTitle");
}

function home() {
  if (incoming) location.assign("/");
  else showEnvelope(sample);
}
$("envelope").onclick = $("unseal").onclick = openLetter;
$("about").onclick = () => $("guide").showModal();
$("home").onclick = home;
$("cancel").onclick = () => showEnvelope(letter);
$("again").onclick = () => {
  // Replay takes previews back immediately. A real letter folds shut.
  if (letter !== received || reducedMotion.matches || scrollY > 24) {
    showEnvelope(letter);
    return;
  }
  stopTracking?.();
  stopTracking = null;
  extend?.cancel();
  reflect(null);
  ink(0);
  const height = paper.offsetHeight;
  paper.style.height = height + "px";
  $("bodyText").textContent = $("signature").textContent = $("salutation").textContent = "";
  reading.hidden = true;
  arrival.hidden = false;
  unfoldLetter(() => {
    paper.style.removeProperty("height");
    showEnvelope(letter);
  }, true);
};
$("retry").onclick = () => startFinding();
$("reload").onclick = loadLetter;
$("leave").onclick = home;
$("write").onclick = compose;
$("reply").onclick = () => {
  if (!preview && !writer.elements.recipient.value) writer.elements.recipient.value = letter.sender;
  compose();
};
beam.oninput = () => illuminate(+beam.value);
$("reveal").onclick = () => illuminate(100);
function followLight(event) {
  if (reading.classList.contains("done") || letter === received) return;
  const bounds = paper.getBoundingClientRect();
  illuminate(100 * ((event.clientX - bounds.left) / bounds.width - .05) / .9);
}
paper.onpointerdown = event => {
  if (reading.classList.contains("done")) return;
  paper.setPointerCapture(event.pointerId);
  followLight(event);
};
paper.onpointermove = event => {
  if (paper.hasPointerCapture(event.pointerId)) followLight(event);
};

function setLight() {
  const light = writer.elements.light.value;
  document.body.classList.toggle("day", light === "sun");
  $("sendNote").textContent = hint(light);
}
function countNote() {
  const note = writer.elements.note;
  const left = note.maxLength - note.value.length;
  $("remaining").textContent = left > 60 ? "" : left === 0 ? "Letter full" :
    left + (left === 1 ? " character left" : " characters left");
}
writer.onchange = setLight;
writer.oninput = event => {
  event.target.setCustomValidity("");
  if (event.target === writer.elements.note) countNote();
  $("sendError").hidden = true;
};

writer.onsubmit = async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(writer));
  for (const key of ["sender","note","recipient"]) data[key] = data[key].trim();
  for (const key of ["note","sender"]) {
    if (!data[key]) {
      writer.elements[key].setCustomValidity(key === "note" ? "Write a few words first." : "Sign your letter first.");
      writer.reportValidity();
      return;
    }
  }
  data.recipient ||= "you";
  if (event.submitter !== $("seal")) return showEnvelope(data);
  if (writer.inert) return;
  $("sendError").hidden = true;
  writer.inert = true;
  $("home").disabled = true;
  $("sendStatus").textContent = "Sealing your letter…";
  $("seal").querySelector("span").textContent = "Sealing…";
  try {
    const result = await api("create",data);
    $("url").value = location.origin + "/l/" + result.token;
    $("shareTitle").innerHTML = "For <em></em>";
    $("shareTitle").querySelector("em").textContent = data.recipient;
    $("sentEnvelope").src = "/assets/" + data.light + ".webp";
    $("shareHint").textContent = hint(data.light) + " Share this link with someone you trust.";
    $("copied").textContent = "";
    $("copy").querySelector("span").textContent = "Copy link";
    $("expiry").textContent = "Expires " + new Date(result.expires).toLocaleDateString(undefined,{dateStyle:"medium"});
    $("share").hidden = !navigator.share;
    $("copy").className = $("share").hidden ? "primary" : "outlined";
    writer.reset();
    preview = false;
    show($("sharing"), "shareTitle");
  } catch (e) {
    $("sendError").hidden = false;
    $("sendError").textContent = e.message === "limit" ? "Too many letters this hour. Try again later." :
      "Couldn’t seal your letter. Your draft is still here. Check your connection and try again.";
  } finally {
    writer.inert = false;
    $("home").disabled = false;
    $("sendStatus").textContent = "";
    $("seal").querySelector("span").textContent = "Create link";
    if (!$("sendError").hidden) {
      $("sendStatus").textContent = $("sendError").textContent;
      $("seal").focus();
      $("sendError").scrollIntoView({block:"nearest"});
    }
  }
};

$("url").onclick = () => $("url").select();
$("copy").onclick = async () => {
  const url = $("url").value;
  try {
    await navigator.clipboard.writeText(url);
    if ($("url").value !== url) return;
    $("copy").querySelector("span").textContent = "Copied";
    $("copied").className = "sr";
    $("copied").textContent = "Link copied. It’s ready to send.";
  } catch {
    if ($("url").value !== url) return;
    $("copy").querySelector("span").textContent = "Copy link";
    $("url").focus();
    $("url").select();
    $("copied").className = "";
    $("copied").textContent = "Select the link above and copy it.";
  }
};
$("share").onclick = async () => {
  try {
    await navigator.share({title:"A letter for you", url:$("url").value});
  } catch (error) {
    if (error.name !== "AbortError") {
      $("copied").className = "";
      $("copied").textContent = "Copy the link to share it instead.";
    }
  }
};
$("another").onclick = () => {
  letter = received || sample;
  $("url").value = "";
  compose();
};
if (incoming) loadLetter();
else showEnvelope(sample);

// Fixed positions keep stars clear of the type and controls on each visit.
for (const [x,y,size] of [[11,19,10],[18,33,16],[19.4,31,5],[26,12,6],[33,27,9],[7,44,7],[64,9,10],[72,28,12],[76,15,7],[86,27,12],[87,29,5],[93,43,9],[24,54,10],[20,68,6],[75,62,7],[80,48,17],[77,74,6],[12,57,15],[53,12,6]]) {
  const star = document.createElementNS("http://www.w3.org/2000/svg","svg");
  star.setAttribute("viewBox","0 0 20 24");
  star.innerHTML = '<use href="#star"/>';
  star.style.cssText = "left:"+x+"%;top:"+y+"%;width:"+size+"px;animation-delay:-"+(x%5)+"s";
  $("stars").append(star);
}
