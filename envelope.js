// The same sheet lives in the reading view throughout. Move it from the
// envelope to its natural position, so neither the text nor the stamp swaps.
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const pocketImage = new Image();

function preparePocket(light) {
  pocketImage.src = "/assets/" + light + "-pocket.webp";
}
preparePocket("moon");

function unfoldLetter(finish) {
  const arrival = document.getElementById("arrival");
  const reading = document.getElementById("reading");
  const paper = document.getElementById("paper");
  const envelope = document.getElementById("envelope");
  const header = document.querySelector("header");

  if (reducedMotion.matches || !envelope.animate || !pocketImage.naturalWidth) {
    finish();
    return;
  }

  const animations = [];
  document.addEventListener("visibilitychange", complete, {once:true});
  const lift = document.createElement("div");
  lift.className = "paper-lift";
  const parts = document.getElementById("envelope-parts").content.firstElementChild.cloneNode(true);
  const duration = 1880;
  const smooth = "cubic-bezier(.45,0,.25,1)";
  const settle = "cubic-bezier(.18,.72,.24,1)";
  function play(target, frames, options = {}) {
    const animation = target.animate(frames, {duration,fill:"both",...options});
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
    paper.style.removeProperty("--crease");
    paper.querySelector(".crease")?.remove();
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
  const move = (position, degrees) =>
    `translateY(${position-center}px) rotate(${degrees}deg)`;

  // All envelope surfaces travel together. The lid changes depth only
  // when edge-on, as the far side of the paper becomes visible.
  const path = [
    {transform:start, offset:0,easing:"ease-out"},
    {transform:move(center+2,-2)+" scale(.985)", offset:.075,easing:smooth},
    {transform:move(opened,-1), offset:.42,easing:smooth},
    {transform:move(lowered,0), offset:.65,easing:"cubic-bezier(.54,.08,.72,.84)"},
    {transform:move(fall,6), offset:.93},
    {transform:move(fall,6), offset:1}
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
    {transform:turn(176),offset:1}
  ],{delay:130,duration:730});
  // Switch faces at the same instant in WebKit and Chromium. A clipped
  // back face can otherwise bleed through the wax while the flap is down.
  const edgeOn = {duration:130 + 730 * .48, easing:"steps(1,end)"};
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

  // Keep the folded sheet inside the pocket until its lower edge clears
  // the seam. Reveal the remaining length only as the envelope falls away.
  const scale = box.width * .865 / end.width;
  const fold = Math.max(0, end.height - h * .72 / scale);
  const sheet = (top,angle,zoom) =>
    `translateY(${top-end.top}px) rotate(${angle}deg) scale(${zoom})`;
  const peak = Math.min(height*.30,lowered-h*1.25);
  play(lift,[
    {transform:sheet(center-.37*h,-2,scale),offset:0,easing:"ease-out"},
    {transform:sheet(center+2-.37*h,-2,scale*.985),offset:.075,easing:smooth},
    {transform:sheet(opened-.37*h,-1,scale),offset:.42,easing:smooth},
    {transform:sheet(peak,1.3,scale),offset:.71,easing:settle},
    {transform:sheet(end.top,0,1),offset:.96},
    {transform:sheet(end.top,0,1),offset:1}
  ]);
  if (fold > 0) {
    // Paper folded behind the visible note drops into view from its crease.
    paper.style.setProperty("--crease", end.height-fold+"px");
    play(paper, [
      {clipPath:`inset(0 0 ${fold}px round 3px)`},
      {clipPath:"inset(0 0 0px round 3px)"}
    ], {delay:duration*.70,duration:duration*.26,easing:"cubic-bezier(.25,.55,.3,1)"});
    const crease = document.createElement("div");
    crease.className = "crease";
    paper.append(crease);
    play(crease,[{opacity:1},{opacity:0}],{delay:duration*.70,duration:duration*.27});
  }
  play(document.getElementById("readTitle"),[{opacity:0},{opacity:1}],
    {delay:1410,duration:400,easing:"ease-out"});
  play(document.getElementById(reading.classList.contains("shared") ? "lightGuide" : "lightControls"),[{opacity:0},{opacity:1}],
    {delay:1720,duration:160,easing:"ease-out"});

  window.addEventListener("resize", complete, {once:true});
  window.addEventListener("keydown", skip);
  reducedMotion.addEventListener("change", complete, {once:true});
  animations[0].onfinish = complete;
}
