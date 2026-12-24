import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { getMoonPosition } from "suncalc";
import { screenDirection, separation, lightOnScreen } from "../direction.js";
import { skyAt, nextWindow, aligned } from "../server/sky.js";
import { inkLevel } from "../delivery.js";
import { onRequestPost } from "../functions/api/letters.js";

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
      const response = await onRequestPost({request,env:{DB}});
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
