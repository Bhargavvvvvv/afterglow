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
  paper.removeAttribute("aria-hidden");
  reading.classList.remove("shared","away","done");
  for (const id of ["salutation","bodyText","signature"]) $(id).textContent = "";
  paper.querySelector(".ghost").textContent = "";
  $("realign").hidden = true;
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
  paper.style.setProperty("--progress", progress + "%");
  $("lightControls").querySelector(".knob").style.left =
    "calc(" + progress + "% - " + (42 * progress / 100) + "px)";
  if (progress === 100) {
    reading.classList.add("done");
    $("message").removeAttribute("aria-hidden");
    $("lightControls").hidden = true;
    $("readActions").hidden = false;
    nameLight();
    $("readTitle").focus({preventScroll:true});
  }
}

function nameLight() {
  $("readTitle").innerHTML = letter.light === "sun" ? "Sun<em>mail</em>" : "Moon<em>mail</em>";
}

function unfold(content, shared) {
  clearReading();
  if (shared) {
    reading.classList.add("shared","done");
    nameLight();
    $("message").removeAttribute("aria-hidden");
  } else {
    $("readTitle").innerHTML = "Find the <em>light.</em>";
    paper.querySelector(".ghost").textContent = content.note;
    illuminate(0);
  }
  $("salutation").textContent = content.recipient === "you" ? "Hey you," : "Dear " + content.recipient + ",";
  paper.querySelector(".postage use").setAttribute("href","#" + letter.light);
  $("bodyText").textContent = content.note;
  $("signature").textContent = "— " + letter.sender;
  $("lightControls").hidden = shared;
  $("readActions").hidden = !shared;
  $("lightControls").querySelector("label").textContent = "Slide the " + letter.light + " across the page";
  $("reply").querySelector("span").textContent = preview ? "Edit letter" : "Write back";
  $("again").querySelector("span").textContent = shared ? "Close" : "Replay";
  // A shared note returns to the same sealed envelope for the opening animation.
  if (shared) show(arrival,"greeting");
  unfoldLetter(() => {
    if (shared && !stopTracking) return;
    show(reading, "readTitle");
  });
}

function finder(title, instruction, detail, retry = false, missing = false) {
  reset();
  $("findTitle").textContent = title;
  $("instruction").textContent = instruction;
  $("detail").textContent = detail;
  $("dial").classList.remove("near","tracking");
  $("retry").hidden = !retry;
  $("leave").textContent = received && !missing ? "Back to the envelope" : "Go to Afterglow";
  show($("finder"),"findTitle");
}

const view = {
  problem(message,detail,missing) {
    if (missing) received = null;
    finder(missing ? "Letter unavailable" : "Still sealed", missing ? detail : message,
      missing ? "" : detail, !missing, missing);
  },
  pause() { showEnvelope(received); },
  aim(message,turn,near,safety) {
    $("dial").classList.toggle("near",near);
    $("dial").classList.add("tracking");
    $("needle").style.transform = "rotate(" + turn + "deg)";
    if ($("instruction").textContent !== message) $("instruction").textContent = message;
    if ($("detail").textContent !== safety) $("detail").textContent = safety;
  },
  open(result) { unfold(result,true); },
  ink(visible, message) {
    reading.classList.toggle("away",!visible);
    $("realign").hidden = visible;
    paper.setAttribute("aria-hidden",String(!visible));
    if (!visible && $("realign").textContent !== message) $("realign").textContent = message;
  }
};

function startFinding() {
  finder("Find the " + received.light, "Checking your sky…", "Allow location and compass access on your phone.");
  stopTracking = findLight(token,received.light,view);
}

function openLetter() {
  if (arrival.hidden || arrival.inert) return;
  if (letter === received) startFinding();
  else unfold(letter,false);
}

async function loadLetter() {
  finder("A letter for you", "Finding the envelope…", "");
  try {
    received = await api("envelope",{token});
    if (!$("finder").hidden) showEnvelope(received);
  } catch (e) {
    if ($("finder").hidden) return;
    if (e.message === "missing") view.problem("Letter unavailable","This link has expired or is incomplete. Ask the sender for a new one.",true);
    else view.problem("Can’t reach the letter", "Check your connection and try again.",false);
  }
}

function compose() {
  reset();
  if (preview) writer.elements.light.value = letter.light;
  setLight();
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
$("again").onclick = $("cancel").onclick = () => showEnvelope(letter);
$("retry").onclick = () => received ? startFinding() : loadLetter();
$("leave").onclick = () => received ? showEnvelope(received) : home();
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
writer.onchange = setLight;
writer.oninput = event => {
  event.target.setCustomValidity("");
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
  writer.inert = true;
  $("home").disabled = true;
  $("sendNote").textContent = "Sealing your letter…";
  try {
    const result = await api("create",data);
    $("url").value = location.origin + "/l/" + result.token;
    $("shareTitle").innerHTML = "For <em></em>";
    $("shareTitle").querySelector("em").textContent = data.recipient;
    $("sentEnvelope").src = "/assets/" + data.light + ".webp";
    $("shareHint").textContent = hint(data.light) + " Share this link with someone you trust.";
    $("copied").textContent = "";
    $("expiry").textContent = "Expires " + new Date(result.expires).toLocaleDateString(undefined,{dateStyle:"medium"});
    $("share").hidden = !navigator.share;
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
    $("sendNote").textContent = hint(data.light);
  }
};

$("url").onclick = () => $("url").select();
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("url").value);
    $("copied").textContent = "Link copied. It’s ready to send.";
  } catch {
    $("url").select();
    $("copied").textContent = "Select the link above and copy it.";
  }
};
$("share").onclick = async () => {
  try {
    await navigator.share({title:"A letter for you", url:$("url").value});
  } catch (error) {
    if (error.name !== "AbortError") $("copied").textContent = "Copy the link to share it instead.";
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
