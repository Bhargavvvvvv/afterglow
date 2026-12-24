import { api, findLight, hint, letterLink, readLink } from "./delivery.js";

const {incoming,token,href} = readLink(location.href);
if (href !== location.href) history.replaceState(null,"",href);
// A second letter opened in this tab can be a same-document navigation.
window.addEventListener("hashchange", () => {
  if (incoming && location.href !== href) {
    reset();
    location.reload();
  }
});

const $ = id => document.getElementById(id);
const hour = new Date().getHours();
const welcome = {
  sender: "Bhargav",
  recipient: "you",
  note: "I wondered if I could send a letter through the sky. And here you are, reading one.\n\nWho came to mind? Write them a letter and let the sun or the moon deliver it.",
  light: document.body.dataset.light || (hour >= 6 && hour < 18 ? "sun" : "moon")
};
let letter = welcome;
const writer = $("writer");
const reading = $("reading");
const arrival = $("arrival");

const paper = $("paper");
let received = null;
let stopTracking;
let preview = false;
let choseLight = false;

function show(screen, title) {
  if (screen !== $("sharing")) $("url").value = "";
  for (const section of document.querySelectorAll("main > section")) {
    section.hidden = section !== screen;
  }
  $("write").hidden = screen === $("writing") || screen === $("sharing") || screen === $("finder");
  $("write").querySelector("span").textContent = preview ? "Edit letter" : "Write a letter";
  $(title).focus({preventScroll:true});
  window.scrollTo(0, 0);
}

function clearWords() {
  for (const id of ["salutation","bodyText","signature"]) $(id).textContent = "";
}

function clearReading() {
  extend?.cancel();
  paper.removeAttribute("aria-hidden");
  reading.classList.remove("away","legible");
  paper.style.removeProperty("--ink");
  paper.style.removeProperty("min-height");
  $("reply").disabled = true;
  reflect(null);
  $("needle").style.removeProperty("transform");
  clearWords();
}

function reset() {
  stopTracking?.();
  stopTracking = null;
  clearReading();
}

function showEnvelope(next) {
  reset();
  letter = next;
  preview = letter !== received && letter !== welcome;
  $("by").textContent = letter.sender;
  setStationery(letter.light);
  show(arrival, "greeting");
}

function setStationery(light) {
  document.body.classList.toggle("day", light === "sun");
  prepareEnvelope(light);
  $("deliveryText").textContent = (preview ? "Preview by " : "Sent by ") + light + "light";
  for (const id of ["lightIcon","skySymbol"]) $(id).setAttribute("href", "#" + light);
  paper.querySelector(".postage use").setAttribute("href","#" + light);
  const mail = document.createElement("em");
  mail.textContent = "mail";
  $("readTitle").replaceChildren(light === "sun" ? "Sun" : "Moon",mail);
}

let extend;
function writeInk(content = letter) {
  const height = paper.offsetHeight;
  paper.style.removeProperty("min-height");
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
  // Visitors can lower their phone to start writing after reading the welcome.
  if (letter !== welcome || progress === 1) $("reply").disabled = progress < 1;
}

const view = {
  changeLight(light) {
    // Correct the first impression with the phone's location after permission.
    welcome.light = light;
    setStationery(light);
  },
  problem(message,detail,missing) {
    if (missing) {
      received = null;
      unavailable(detail,true);
      return;
    }
    reset();
    prepareSheet();
    guide(message,detail);
    $("retry").hidden = false;
  },
  pause() { showEnvelope(letter); },
  aim(message,turn,near,safety) { guide(message,safety,turn,near); },
  eraseInk() {
    // Keep the blank sheet steady when a long message disappears.
    paper.style.minHeight = paper.offsetHeight + "px";
    clearWords();
  },
  writeInk,
  light: reflect,
  ink
};

function startFinding(settled) {
  $("retry").hidden = true;
  guide(letter === welcome ? "Finding your light…" : "Finding the " + letter.light + "…",
    "Allow location and compass access on your phone.");
  stopTracking = findLight({
    token:letter === received ? token : null, light:letter.light, welcome:letter === welcome
  },view,settled);
}

function prepareSheet() {
  clearReading();
  $("reply").querySelector("span").textContent = preview ? "Edit letter" :
    letter === welcome ? "Write a letter" : "Write back";
  ink(0);
}

function openLetter() {
  if (arrival.hidden || arrival.inert) return;
  prepareSheet();
  // Start the permission request in the tap gesture on iOS, but never let
  // a fast sensor or network response populate the sheet during its flight.
  const settled = new Promise(resolve => {
    unfoldLetter(() => {
      show(reading, "readTitle");
      resolve();
    });
  });
  startFinding(settled);
}

function unavailable(message,missing) {
  reset();
  $("findTitle").textContent = "Letter unavailable";
  $("loadMessage").textContent = message;
  $("reload").hidden = missing;
  show($("finder"),"findTitle");
}

async function loadLetter() {
  if (!token) return unavailable("This link is incomplete. Ask the sender for a new one.",true);
  $("findTitle").textContent = "A letter for you";
  $("loadMessage").textContent = "Finding the envelope…";
  $("reload").hidden = true;
  show($("finder"),"findTitle");
  try {
    received = await api("envelope",{token});
    await waitForEnvelope(received.light);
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
  else if (letter === welcome && !choseLight) writer.elements.light.value = welcome.light;
  setLight();
  countNote();
  $("sendError").hidden = true;
  show($("writing"), "writeTitle");
}

function home() {
  if (incoming) location.assign("/");
  else showEnvelope(welcome);
}
$("envelope").onclick = $("unseal").onclick = openLetter;
$("about").onclick = () => $("guide").showModal();
$("home").onclick = home;
$("cancel").onclick = () => showEnvelope(letter);
$("again").onclick = () => {
  if (reducedMotion.matches || scrollY > 24) {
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
  clearWords();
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
  if (letter === received && !writer.elements.recipient.value) writer.elements.recipient.value = letter.sender;
  compose();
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
writer.onchange = event => {
  if (event.target.name === "light") {
    choseLight = true;
    setLight();
  }
};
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
    $("url").value = letterLink(location.origin,result.token);
    const recipient = document.createElement("em");
    recipient.textContent = data.recipient;
    $("shareTitle").replaceChildren("For ",recipient);
    $("sentEnvelope").src = "/assets/" + data.light + ".webp";
    $("shareHint").textContent = hint(data.light) + " Share this link with someone you trust.";
    $("copied").textContent = "";
    $("copy").querySelector("span").textContent = "Copy link";
    $("expiry").textContent = "Expires " + new Date(result.expires).toLocaleDateString(undefined,{dateStyle:"medium"});
    $("share").hidden = !navigator.share;
    $("copy").className = $("share").hidden ? "primary" : "outlined";
    writer.reset();
    letter = received || welcome;
    choseLight = false;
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
  letter = received || welcome;
  $("url").value = "";
  compose();
};
if (incoming) loadLetter();
else showEnvelope(welcome);

// Fixed positions keep stars clear of the type and controls on each visit.
for (const [x,y,size] of [[11,19,10],[18,33,16],[19.4,31,5],[26,12,6],[33,27,9],[7,44,7],[64,9,10],[72,28,12],[76,15,7],[86,27,12],[87,29,5],[93,43,9],[24,54,10],[20,68,6],[75,62,7],[80,48,17],[77,74,6],[12,57,15],[53,12,6]]) {
  const star = document.createElementNS("http://www.w3.org/2000/svg","svg");
  star.setAttribute("viewBox","0 0 20 24");
  const use = document.createElementNS(star.namespaceURI,"use");
  use.setAttribute("href","#star");
  star.append(use);
  Object.assign(star.style,{left:x+"%",top:y+"%",width:size+"px",animationDelay:-(x%5)+"s"});
  $("stars").append(star);
}
