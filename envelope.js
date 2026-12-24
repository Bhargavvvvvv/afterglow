// The same sheet lives in the reading view throughout. Move it from the
// envelope to its natural position, so neither the text nor the stamp swaps.
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const pocketImage = new Image();

function prepareEnvelope(light) {
  const image = document.getElementById("stationery");
  const base = "/assets/" + light;
  if (image.getAttribute("src") !== base + ".webp") image.src = base + ".webp";
  if (pocketImage.getAttribute("src") !== base + "-pocket.webp") pocketImage.src = base + "-pocket.webp";
  return [image, pocketImage];
}

// Keep the finding screen while the artwork arrives on a cold shared link.
// A slow or missing image must never prevent access to the letter.
async function waitForEnvelope(light) {
  const images = prepareEnvelope(light);
  const ready = Promise.allSettled(images.map(image => image.decode?.()));
  await Promise.race([ready, new Promise(resolve => setTimeout(resolve, 1500))]);
}

function unfoldLetter(finish, closing = false) {
  const arrival = document.getElementById("arrival");
  const reading = document.getElementById("reading");
  const paper = document.getElementById("paper");
  const envelope = document.getElementById("envelope");
  const header = document.querySelector("header");

  if (reducedMotion.matches || !envelope.animate || !pocketImage.naturalWidth ||
      !document.getElementById("stationery").naturalWidth) {
    finish();
    return;
  }

  const animations = [];
  document.addEventListener("visibilitychange", complete, {once:true});
  const lift = document.createElement("div");
  lift.className = "paper-lift";
  const parts = document.getElementById("envelope-parts").content.firstElementChild.cloneNode(true);
  const duration = 2160;
  const smooth = "cubic-bezier(.45,0,.25,1)";
  const settle = "cubic-bezier(.18,.72,.24,1)";
  function play(target, frames, options = {}) {
    const timing = {duration, delay:0, fill:"both", ...options};
    if (closing) {
      // Mirror every track's position on the common timeline. Shorter
      // tracks must wait for the sheet to return before the lid shuts.
      timing.direction = "reverse";
      timing.delay = (duration - timing.delay - timing.duration) / 1.65;
      timing.duration /= 1.65;
    }
    const animation = target.animate(frames, timing);
    animations.push(animation);
    return animation;
  }

  function complete() {
    if (!parts.isConnected) return;
    document.removeEventListener("visibilitychange", complete);
    window.removeEventListener("resize", complete);
    window.removeEventListener("keydown", skip);
    reducedMotion.removeEventListener("change", complete);
    for (const animation of animations) animation.cancel();
    parts.remove();
    lift.replaceWith(paper);
    document.body.classList.remove("opening");
    arrival.style.removeProperty("--arrival-y");
    arrival.inert = reading.inert = header.inert = false;
    finish();
  }
  function skip(event) {
    if (event.key === "Escape") complete();
  }

  const box = envelope.getBoundingClientRect();
  const start = getComputedStyle(document.getElementById("stationery")).transform;
  const y = arrival.getBoundingClientRect().top + scrollY;
  arrival.style.setProperty("--arrival-y", y + "px");
  for (const prop of ["left","top","width","height"]) {
    parts.style.setProperty("--" + prop, box[prop] + "px");
  }
  document.body.append(parts);
  arrival.inert = reading.inert = header.inert = true;
  document.body.classList.add("opening");
  reading.hidden = false;
  paper.before(lift);
  lift.append(paper);
  window.scrollTo(0,0);
  const end = paper.getBoundingClientRect();
  const height = innerHeight;
  const h = box.height;
  const center = box.top + h/2;
  const opened = Math.max(height * .63, center);
  const lowered = height * .78;
  const fall = height + h * 1.24;
  const move = (position, degrees, drift = 0) =>
    `translate(${drift}px,${position-center}px) rotate(${degrees}deg)`;

  // All envelope surfaces travel together. The lid changes depth only
  // when edge-on, as the far side of the paper becomes visible.
  const path = [
    {transform:start, offset:0,easing:"ease-out"},
    {transform:move(center+4,-3)+" scale(.978)",offset:.065,easing:smooth},
    {transform:move(opened,-1),offset:.36,easing:"cubic-bezier(.36,0,.62,.7)"},
    {transform:move(lowered,1,-h*.025),offset:.575,easing:"cubic-bezier(.34,.14,.64,.65)"},
    {transform:move(fall,9,-h*.13),offset:.875},
    {transform:move(fall,9,-h*.13),offset:1}
  ];
  for (const surface of parts.children) play(surface,path);
  const part = selector => parts.querySelector(selector);
  play(arrival,[{opacity:1},{opacity:0}],{duration:270});
  play(part(".closed"),[{opacity:1},{opacity:0}],{delay:85,duration:75});
  const hinge = part(".hinge");
  const turn = angle => `perspective(${box.width*2.7}px) rotateX(${angle}deg)`;
  play(hinge,[
    {transform:turn(0),offset:0,easing:"ease-in"},
    {transform:turn(12),offset:.2,easing:"cubic-bezier(.4,0,.8,.65)"},
    {transform:turn(90),offset:.48,easing:settle},
    {transform:turn(178),offset:.84,easing:"ease-out"},
    {transform:turn(172),offset:1}
  ],{delay:130,duration:730});
  // Switch faces at the same instant in WebKit and Chromium. A clipped
  // back face can otherwise bleed through the wax while the flap is down.
  const edgeOn = {delay:130 + 730 * .48 - .5, duration:1};
  play(part(".lid"),[{zIndex:5},{zIndex:0}],edgeOn);
  play(part(".outside"),[{opacity:1},{opacity:0}],edgeOn);
  play(part(".inside"),[{opacity:0},{opacity:1}],edgeOn);
  play(part(".outside"),[
    {filter:"brightness(1)"},{filter:"brightness(1.09)"},{filter:"brightness(.65)"}
  ],{delay:130,duration:350});
  play(part(".inside"),[{filter:"brightness(.52)"},{filter:"brightness(1)"}],
    {delay:480,duration:350,easing:settle});
  play(part(".cast div"),[
    {transform:"translateY(3px) scaleY(1)",opacity:.48},
    {transform:"translateY(12px) scaleY(.88)",opacity:.36},
    {transform:"translateY(10px) scaleY(.12)",opacity:0}
  ],{delay:130,duration:385,easing:"ease-in"});

  // The hand draws the top edge slightly to one side as the pocket drops.
  // Rotate around that edge, so the bottom of the sheet follows the pull.
  const scale = box.width * .865 / end.width;
  const pull = (top,angle,zoom,x=0,pitch=0) =>
    `translate(${x}px,${top-end.top}px) rotate(${angle}deg) scale(${zoom}) perspective(${end.width*3}px) rotateX(${pitch}deg)`;
  const peak = Math.min(height*.30,lowered-h*1.25);
  play(lift,[
    {transform:pull(center-.37*h,-3,scale),offset:0,easing:"ease-out"},
    {transform:pull(center+4-.37*h,-3,scale*.978),offset:.065,easing:smooth},
    {transform:pull(opened-.37*h,-1,scale),offset:.36,easing:"cubic-bezier(.42,0,.32,1)"},
    {transform:pull(peak,2.4,scale,h*.038,-6),offset:.625,easing:"cubic-bezier(.27,0,.16,1)"},
    {transform:pull(end.top-4,-.55,1.008,-2,1.5),offset:.87,easing:"ease-out"},
    {transform:pull(end.top,0,1),offset:1}
  ]);
  play(lift,[
    {filter:"drop-shadow(0 3px 4px #25162542)",offset:.34},
    {filter:"drop-shadow(-5px 16px 13px #32173759)",offset:.65},
    {filter:"drop-shadow(0 4px 5px #44294a19) drop-shadow(0 20px 46px #33194729)",offset:1}
  ]);

  // Only the stamped panel is in front at first. The rest of the blank
  // sheet is folded behind it. Each hinge carries its child along with it.
  const maxPanel = h * .72 / scale;
  const panelCount = Math.ceil(end.height / maxPanel);
  const panel = end.height / panelCount;
  if (panelCount > 1) {
    lift.style.setProperty("--panel",panel+"px");
    lift.style.setProperty("--sheet-height",end.height+"px");
    // Extremely long previews can extend many screens below the fold.
    // Only build hinges for panels that can actually enter the viewport.
    const count = Math.min(panelCount, Math.ceil(height/panel)+1);
    const topClip = "inset(0 0 "+(end.height-panel)+"px)";
    play(paper,[{clipPath:topClip},{clipPath:topClip}]);
    let parent = lift;
    for (let i=1;i<count;i++) {
      const leaf = document.createElement("div");
      leaf.className = "fold-leaf";
      leaf.setAttribute("aria-hidden","true");
      leaf.style.setProperty("--offset",-i*panel+"px");
      parent.append(leaf);
      const start = 1260 + (i-1)*Math.min(186,310/Math.max(1,count-2));
      const span = 2120-start;
      const sign = i%2 ? -1 : 1;
      const bend = angle => "rotateX(" + sign*angle + "deg)";
      play(leaf,[
        {transform:bend(180),offset:0,easing:"cubic-bezier(.35,.03,.35,.92)"},
        {transform:bend(6),offset:.73,easing:"ease-out"},
        {transform:bend(-1.6),offset:.88,easing:"ease-in-out"},
        {transform:bend(0),offset:1}
      ],{delay:start,duration:span});
      // Shade the inner fold independently of the adjacent panel.
      const surface = document.createElement("div");
      surface.className = "fold-face";
      leaf.append(surface);
      play(surface,[
        {filter:"brightness(.65)",offset:0},
        {filter:"brightness(.78)",offset:.31},
        {filter:"brightness(1.025)",offset:.62},
        {filter:"brightness(1)",offset:1}
      ],{delay:start,duration:span});
      parent=leaf;
    }
  }
  play(document.getElementById("readTitle"),[{opacity:0},{opacity:1}],
    {delay:1610,duration:450,easing:"ease-out"});
  play(document.getElementById(reading.classList.contains("shared") ? "lightGuide" : "lightControls"),[{opacity:0},{opacity:1}],
    {delay:1900,duration:260,easing:"ease-out"});

  window.addEventListener("resize", complete, {once:true});
  window.addEventListener("keydown", skip);
  reducedMotion.addEventListener("change", complete, {once:true});
  animations[0].onfinish = complete;
}
