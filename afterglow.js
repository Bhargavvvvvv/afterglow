// Keep every view at the site's base URL, including on subdirectory hosts.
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

function show(screen, title) {
  for (const section of document.querySelectorAll("main > section")) {
    section.hidden = section !== screen;
  }
  $("write").hidden = screen === $("writing");
  $("write").querySelector("span").textContent = letter === sample ? "Write a letter" : "Edit letter";
  $(title).focus({preventScroll:true});
  window.scrollTo(0, 0);
}

function showEnvelope(next) {
  letter = next;
  const sun = letter.light === "sun";
  document.body.classList.toggle("day", sun);
  $("by").textContent = letter.sender;
  $("stationery").src = "assets/" + letter.light + ".webp";
  preparePocket(letter.light);
  $("deliveryText").textContent = sun ? "Sent by sunlight" : "Sent by moonlight";
  for (const id of ["lightIcon", "knobIcon"]) $(id).setAttribute("href", "#" + letter.light);
  show(arrival, "greeting");
}

function illuminate(value) {
  const progress = Math.max(0, Math.min(100, Math.round(value)));
  beam.value = progress;
  $("paper").style.setProperty("--progress", progress + "%");
  $("lightControls").querySelector(".knob").style.left =
    "calc(" + progress + "% - " + (42 * progress / 100) + "px)";
  if (progress === 100) {
    reading.classList.add("done");
    $("message").removeAttribute("aria-hidden");
    $("readTitle").innerHTML = letter.light === "sun" ? "Sun<em>mail</em>" : "Moon<em>mail</em>";
    $("lightControls").hidden = true;
    $("readActions").hidden = false;
    $("readTitle").focus({preventScroll:true});
  }
}

function openLetter() {
  if (arrival.hidden || arrival.inert) return;
  reading.classList.remove("done");
  $("readTitle").innerHTML = "Find the <em>light.</em>";
  $("message").setAttribute("aria-hidden","true");
  $("salutation").textContent = letter.recipient === "you" ? "Hey you," : "Dear " + letter.recipient + ",";
  paper.querySelector(".postage use").setAttribute("href","#" + letter.light);
  paper.querySelector(".ghost").textContent = letter.note;
  $("bodyText").textContent = letter.note;
  $("signature").textContent = "— " + letter.sender;
  $("lightControls").hidden = false;
  $("readActions").hidden = true;
  $("lightControls").querySelector("label").textContent =
    "Slide the " + letter.light + " across the page";
  $("reply").querySelector("span").textContent = letter === sample ? "Write back" : "Edit letter";
  illuminate(0);
  unfoldLetter(() => show(reading, "readTitle"));
}

function compose() {
  if (letter !== sample) writer.elements.light.value = letter.light;
  document.body.classList.toggle("day", writer.elements.light.value === "sun");
  show($("writing"), "writeTitle");
}

$("envelope").onclick = $("unseal").onclick = openLetter;
$("about").onclick = () => $("guide").showModal();
$("home").onclick = () => showEnvelope(sample);
$("again").onclick = $("cancel").onclick = () => showEnvelope(letter);
$("write").onclick = compose;
$("reply").onclick = () => {
  if (letter === sample && !writer.elements.recipient.value) writer.elements.recipient.value = letter.sender;
  compose();
};
beam.oninput = () => illuminate(+beam.value);
$("reveal").onclick = () => illuminate(100);
const paper = $("paper");
function followLight(event) {
  if (reading.classList.contains("done")) return;
  const bounds = paper.getBoundingClientRect();
  illuminate(100 * ((event.clientX - bounds.left) / bounds.width - .05) / .9);
}
paper.onpointerdown = event => {
  paper.setPointerCapture(event.pointerId);
  followLight(event);
};
paper.onpointermove = event => {
  if (paper.hasPointerCapture(event.pointerId)) followLight(event);
};

writer.onchange = () => document.body.classList.toggle("day", writer.elements.light.value === "sun");
writer.oninput = event => event.target.setCustomValidity("");
writer.onsubmit = event => {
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
  showEnvelope(data);
};

// Fixed positions keep stars clear of the type and controls on each visit.
for (const [x,y,size] of [[11,19,10],[18,33,16],[19.4,31,5],[26,12,6],[33,27,9],[7,44,7],[64,9,10],[72,28,12],[76,15,7],[86,27,12],[87,29,5],[93,43,9],[24,54,10],[20,68,6],[75,62,7],[80,48,17],[77,74,6],[12,57,15],[53,12,6]]) {
  const star = document.createElementNS("http://www.w3.org/2000/svg","svg");
  star.setAttribute("viewBox","0 0 20 24");
  star.innerHTML = '<use href="#star"/>';
  star.style.cssText = "left:"+x+"%;top:"+y+"%;width:"+size+"px;animation-delay:-"+(x%5)+"s";
  $("stars").append(star);
}
