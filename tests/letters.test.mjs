import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { getMoonPosition } from "suncalc";
import { screenDirection, separation, lightOnScreen } from "../direction.js";
import { skyAt, nextWindow, aligned } from "../server/sky.js";
import { findLight, inkLevel, letterLink, readLink } from "../delivery.js";
import { onRequest } from "../functions/api/letters.js";
import { onRequestGet } from "../functions/index.js";

// Keep the API tests on real SQLite with a minimal adapter for D1 statements.
function mailbox() {
  const db = new DatabaseSync(":memory:");
  const DB = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        run() { return {results:stmt.all(...args)}; },
        first() { return stmt.get(...args); }
      };
    },
    batch: statements => statements.map(s => s.run())
  };
  return {
    db,
    async send(action, fields, status = 200) {
      const request = new Request("https://example.test/api/letters",{
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({action,...fields})
      });
      const response = await onRequest({request,env:{DB}});
      assert.equal(response.status,status);
      assert.match(response.headers.get("Cache-Control"), /no-store/);
      return response.json();
    }
  };
}

const letter = {sender:"Jo",recipient:"Mo",note:"A secret letter.", light:"moon"};
const date = Date.parse("2026-12-24T16:47:00Z");
const day = {lat:30,lng:-70};
const night = {lat:30,lng:45};

test("private links use fragments and legacy paths migrate without tracking parameters", () => {
  const origin = "https://example.test";
  const token = "0123456789abcdefghij_-";
  const href = letterLink(origin,token);
  const url = new URL(href);
  assert.equal(url.pathname + url.search,"/l");
  assert.equal(url.hash,"#" + token);
  for (const path of ["/l#" + token, "/l/?ref=test#" + token, "/l/" + token + "/?ref=test#ignored"]) {
    assert.deepEqual(readLink(origin + path),{incoming:true,token,href});
  }
  for (const path of ["/l", "/l#short", "/l/" + token + "/extra", "/l#" + token + "x"]) {
    assert.deepEqual(readLink(origin + path),{incoming:true,token:"",href:origin + "/l"});
  }
  assert.throws(() => letterLink(origin,"short"));
  assert.deepEqual(readLink(origin + "/index.html?ref=test#" + token),
    {incoming:false,token:"",href:origin + "/"});
});

test("static and dynamic pages apply the same browser protections", async () => {
  const rules = readFileSync(new URL("../_headers",import.meta.url),"utf8");
  const [global,personal,legacy] = rules.split(/^\/l(?:\/\*)?$/m);
  for (const rule of [personal,legacy]) {
    assert.match(rule,/Cache-Control: private, no-store/);
    assert.match(rule,/X-Robots-Tag: noindex/);
  }
  const page = await onRequestGet({
    request:new Request("https://example.test/"),
    next:async () => new Response("Welcome",{headers:{"ETag":"test","Access-Control-Allow-Origin":"*"}})
  });
  for (const entry of global.trim().split("\n").slice(1)) {
    const [key,value] = entry.trim().split(": ");
    assert.equal(page.headers.get(key),value,key);
  }
  assert.match(page.headers.get("Cache-Control"),/no-store/);
  assert.equal(page.headers.has("ETag"),false);
  assert.equal(page.headers.has("Access-Control-Allow-Origin"),false);
  const policy = page.headers.get("Content-Security-Policy");
  assert.match(policy,/frame-ancestors 'none'/);
  assert.match(policy,/script-src 'self';/);
  assert.doesNotMatch(policy,/unsafe-inline|unsafe-eval/);
  assert.equal(await page.text(),"Welcome");
});

async function checkInput(body, headers, status) {
  const request = new Request("https://example.test/api/letters",{
    method:"POST", headers:{"Content-Type":"application/json",...headers}, body, duplex:"half"
  });
  // No database binding here. Rejected requests must not depend on storage.
  const response = await onRequest({request,env:{}});
  assert.equal(response.status,status);
  assert.match(response.headers.get("Cache-Control"),/no-store/);
  assert.equal(response.headers.get("X-Content-Type-Options"),"nosniff");
  assert.equal(response.headers.get("Cross-Origin-Resource-Policy"),"same-origin");
  assert.equal(response.headers.has("Access-Control-Allow-Origin"),false);
}

test("only same-origin browser JSON requests are accepted", async () => {
  const request = new Request("https://example.test/api/letters");
  const denied = await onRequest({request,env:{}});
  assert.equal(denied.status,405);
  assert.equal(denied.headers.get("Allow"),"POST");
  const body = JSON.stringify({action:"welcome",...day});
  await checkInput(body,{"Origin":"https://example.test","Sec-Fetch-Site":"same-origin",
    "Content-Type":"application/json; charset=utf-8"},200);
  await checkInput(body,{"Origin":"https://other.test"},403);
  await checkInput(body,{"Origin":"null"},403);
  await checkInput(body,{"Sec-Fetch-Site":"cross-site"},403);
  await checkInput(body,{"Content-Type":"text/plain"},415);
  for (const invalid of ["{","[]","null",new Uint8Array([0xff])]) await checkInput(invalid,{},400);
});

test("request size is bounded in bytes even for a stream without Content-Length", async () => {
  const body = JSON.stringify({action:"welcome",...day}).padEnd(5000);
  await checkInput(body,{},200);
  await checkInput(body.slice(0,-1) + "é",{},413);
  await checkInput("{}",{"Content-Length":"5001"},413);
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(3000));
      controller.enqueue(new Uint8Array(2001));
    },
    cancel() { cancelled = true; }
  });
  await checkInput(stream,{},413);
  assert.equal(cancelled,true);
});

test("clock, local horizon, and night are independent conditions", () => {
  assert.equal(skyAt("moon",30,-70,date).wait,"day");
  assert.equal(skyAt("sun",30,45,date).wait,"night");
  assert.ok(skyAt("moon",30,45,date).target.altitude>20);
  assert.ok(skyAt("sun",30,-70,date).target.altitude>30);
  const dark = Date.parse("2026-08-12T00:00:00Z");
  assert.equal(skyAt("moon",0,0,dark).wait,"moonDown");
  const next = nextWindow("moon",30,-70,date);
  assert.ok(next>date && skyAt("moon",30,-70,next).target);
  assert.equal(nextWindow("sun",89,0,date),null);
});

test("absolute Android and Safari compass readings use the screen normal", () => {
  const target = {azimuth:90,altitude:30};
  assert.ok(separation(screenDirection({absolute:true,alpha:90,beta:60,gamma:0}),target)<0.001);
  assert.ok(separation(screenDirection({webkitCompassHeading:270,beta:60,gamma:0}),target)<0.001);
  assert.ok(separation(screenDirection({absolute:true,alpha:0,beta:0,gamma:60}),target)<0.001);
  assert.equal(screenDirection({alpha:0,beta:0,gamma:0}),null);
  assert.equal(screenDirection({absolute:true,alpha:null,beta:null,gamma:null}),null);
  assert.equal(screenDirection({webkitCompassHeading:90,webkitCompassAccuracy:-1,beta:45,gamma:0}),null);
  assert.ok(aligned({azimuth:359,altitude:10},{azimuth:1,altitude:10}));
  assert.ok(!aligned({azimuth:190,altitude:30},target));
});

for (const light of ["sun","moon"]) test(light + " letter stays sealed until both checks pass", async t => {
  t.mock.timers.enable({apis:["Date"], now:date});
  const {db,send} = mailbox();
  const data = {...letter,light};
  const {token,expires} = await send("create",data,201);
  assert.equal(token.length,22);
  assert.equal(readLink(letterLink("https://example.test", token)).token,token);
  assert.notEqual((await send("create",data,201)).token,token);
  assert.equal(expires,date+30*86400000);
  const stored = JSON.stringify(db.prepare("SELECT * FROM letters").all());
  assert.ok(!stored.includes(token) && !stored.includes(data.note));
  assert.deepEqual(await send("envelope",{token}),{sender:data.sender,light});
  const ok = {token,...(light==="sun"?day:night)};
  const wrong = {token,...(light==="sun"?night:day)};
  const sky = await send("sky",ok);
  assert.ok(sky.target && !sky.note);
  const closed = await send("open",{...wrong,direction:sky.target,time:date+43200000});
  assert.equal(closed.wait, light==="sun"?"night":"day");
  assert.ok(!closed.note && !closed.recipient);
  for (const direction of [undefined,{}, {altitude:0,azimuth:-1}, {altitude:-90,azimuth:0}]) {
    const result = await send("open",{...ok,direction});
    assert.ok(!result.note && !result.recipient);
  }
  assert.equal((await send("open",{...ok,direction:sky.target})).note,letter.note);
  await send("open",{...ok,lat:null,direction:sky.target},400);
  t.mock.timers.setTime(expires);
  await send("envelope",{token},404);
  await send("open",{...ok,direction:sky.target},404);
});

test("the welcome follows the sky and only it can use the moon's bearing below the horizon", async t => {
  t.mock.timers.enable({apis:["Date"], now:date});
  const {db,send} = mailbox();
  for (const [location,light] of [[day,"sun"],[night,"moon"]]) {
    const welcome = await send("welcome",{...location,light:"ignored"});
    assert.equal(welcome.light,light);
    assert.deepEqual(welcome.target,skyAt(light,location.lat,location.lng,date).target);
  }
  await send("welcome",{lat:null,lng:0},400);
  const dark = Date.parse("2026-08-12T00:00:00Z");
  t.mock.timers.setTime(dark);
  const here = {lat:0,lng:0};
  const {azimuth,altitude} = getMoonPosition(new Date(dark),0,0);
  assert.ok(altitude < 0);
  const welcome = await send("welcome",here);
  assert.equal(welcome.light,"moon");
  assert.equal(welcome.horizon,true);
  assert.deepEqual(welcome.target,{altitude:0,azimuth});
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='letters'").get(),undefined);
  assert.equal((await send("preview",{...here,light:"moon"})).wait,"moonDown");
  const {token} = await send("create",letter,201);
  const result = await send("open",{token,...here,welcome:true,direction:welcome.target});
  assert.equal(result.wait,"moonDown");
  assert.ok(!result.note);
});

test("drafts use the same sky without reading or creating a letter", async t => {
  t.mock.timers.enable({apis:["Date"], now:date});
  const {db,send} = mailbox();
  for (const light of ["sun","moon"]) {
    const here = light === "sun" ? day : night;
    const elsewhere = light === "sun" ? night : day;
    const result = await send("preview",{light,...here});
    assert.deepEqual(result,{...skyAt(light,here.lat,here.lng,date),validFor:60000});
    const wait = await send("preview",{light,...elsewhere});
    assert.equal(wait.wait,light === "sun" ? "night" : "day");
    assert.ok(wait.next > date && !wait.target);
  }
  await send("preview",{light:"moon",lat:null,lng:45},400);
  await send("preview",{light:"stars",...day},400);
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='letters'").get(),undefined);
  const {token} = await send("create",letter,201);
  const sky = await send("preview",{token,...day,light:"sun"});
  assert.ok(sky.target && !sky.note && !sky.recipient);
  assert.equal((await send("open",{token,...day,light:"sun",direction:sky.target})).wait,"day");
});

test("reject malformed letters and limit bulk creation",async () => {
  const {send} = mailbox();
  for (const invalid of [{light:"stars"},{note:" "},{note:"a".repeat(481)},{sender:1}]) {
    await send("create",{...letter,...invalid},400);
  }
  await send("envelope",{token:"bad"},404);
  for (let i=0;i<30;i++) await send("create",letter,201);
  await send("create",letter,429);
});

test("ink develops gradually over four seconds of alignment", () => {
  assert.deepEqual([0,1000,2000,3000,4000,8000].map(inkLevel),[0,.25,.5,.75,1,1]);
});

test("turning away clears personal text and a fresh hold must be checked again", async t => {
  t.mock.timers.enable({apis:["Date","setInterval","setTimeout"],now:1000});
  t.mock.method(performance,"now",() => Date.now());
  const phone = Object.assign(new EventTarget(),{DeviceOrientationEvent:{},screen:{}});
  let stop;
  t.after(() => stop?.());
  const geo = {getCurrentPosition(done) { done({coords:{latitude:0,longitude:0}}); }};
  for (const [name,value] of Object.entries({window:phone,document:new EventTarget(),navigator:{geolocation:geo}})) {
    const original = Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(() => {
      if (original) Object.defineProperty(globalThis,name,original);
      else delete globalThis[name];
    });
  }
  const actions = [];
  let release;
  t.mock.method(globalThis,"fetch",async (url,options) => {
    assert.equal(url,"/api/letters");
    assert.equal(options.method,"POST");
    assert.equal(options.cache,"no-store");
    assert.equal(options.credentials,"omit");
    assert.equal(options.redirect,"error");
    const {action} = JSON.parse(options.body);
    actions.push(action);
    if (actions.length === 3) await new Promise(resolve => { release = resolve; });
    const sky = {target:{azimuth:90,altitude:30},validFor:60000};
    return Response.json(action === "sky" ? sky : {...sky,note:letter.note});
  });
  const turn = alpha => phone.dispatchEvent(Object.assign(new Event("deviceorientationabsolute"),
    {absolute:true,alpha,beta:60,gamma:0}));
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const advance = ms => {
    for (let elapsed=0;elapsed<ms;elapsed+=50) t.mock.timers.tick(50);
  };
  let text = "", level = 0;
  stop = findLight({token:"0123456789abcdefghij_-",light:"moon"},{
    aim() {}, light() {}, ink(n) { level = n; }, writeInk(data) { text = data.note; },
    eraseInk() { text = ""; }, problem(message) { assert.fail(message); }
  },Promise.resolve());
  await settle();
  turn(90);
  advance(500);
  await settle();
  assert.equal(text,letter.note);
  advance(4100);
  assert.equal(level,1);
  turn(270);
  advance(50);
  assert.equal(level,0);
  assert.equal(text,letter.note);
  advance(450);
  assert.equal(text,"");
  turn(90);
  advance(500);
  await settle();
  assert.deepEqual(actions,["sky","open","open"]);
  // A slow response from an earlier hold cannot fill the sheet after a turn.
  turn(270);
  advance(50);
  turn(90);
  advance(50);
  release();
  await settle();
  assert.equal(text,"");
  advance(450);
  await settle();
  assert.deepEqual(actions,["sky","open","open","open"]);
  assert.equal(text,letter.note);
});

test("the light tracks the screen across north, tilt and landscape rotation", () => {
  const facing = {azimuth:359,altitude:35,roll:0};
  const center = lightOnScreen(facing, facing);
  assert.ok(Math.hypot(center.x, center.y) < 1e-8);
  const east = lightOnScreen(facing, {azimuth:1,altitude:35});
  assert.ok(east.distance < 2 && east.x < 0 && east.x > -.04);
  const high = lightOnScreen(facing, {azimuth:359,altitude:55});
  assert.ok(high.y < 0 && Math.abs(high.x) < 1e-8);
  const landscape = lightOnScreen(facing, {azimuth:359,altitude:55}, 90);
  assert.ok(Math.abs(landscape.x-high.y) < 1e-8 && Math.abs(landscape.y) < 1e-8);
});
