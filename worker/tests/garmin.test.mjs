// Garmin endpoints with simulated Garmin and Google. No real calls, keys or writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {webcrypto} from 'node:crypto';
if (!globalThis.crypto) Object.defineProperty(globalThis,'crypto',{value:webcrypto});
const testPath='/tmp/myday-garmin-test-'+process.pid+'.mjs';
fs.writeFileSync(testPath,fs.readFileSync(new URL('../worker.js',import.meta.url),'utf8'));
const {default:worker}=await import('file://'+testPath+'?'+Date.now());
const kv=new Map();
const env={APP_KEY:'k',ALLOWED_ORIGIN:'https://mydayappmh.github.io',GARMIN_API_KEY:'GKEY',GOOGLE_CLIENT_ID:'c',GOOGLE_CLIENT_SECRET:'s',TOKENS:{async get(k,t){const v=kv.get(k)||null;return t==='json'&&v?JSON.parse(v):v;},async put(k,v){kv.set(k,v)},async delete(k){kv.delete(k)}}};
kv.set('refreshToken:calendar','R');kv.set('accessToken:calendar',JSON.stringify({token:'AT',exp:Date.now()+3e6}));
const J=(x,s=200)=>new Response(typeof x==='string'?x:JSON.stringify(x),{status:s});
const now=Date.now(), iso=ms=>new Date(ms).toISOString().replace('T',' ').slice(0,19);
const run={activityId:25317862243,activityName:'Madrid Running',activityType:{typeKey:'running'},startTimeLocal:iso(now-3*36e5+36e5),startTimeGMT:iso(now-3*36e5),duration:2328.4,elapsedDuration:2328.4,movingDuration:2218.5,calories:363,averageHR:119,maxHR:135,distance:5147.7};
const rows=[run,{...run,activityId:2,activityType:{typeKey:'strength_training'}},{...run,activityId:25308785379,activityType:{typeKey:'tennis_v2'}}];
let calls=[],events=new Map(),garminTokenStatus=200;
globalThis.fetch=async(u,o={})=>{u=String(u);calls.push({u,m:o.method||'GET',h:o.headers,b:o.body});
 if(u.includes('personalapitoken-service')){assert.equal(o.method,'POST');assert.equal(o.headers.Authorization,'ApiKey GKEY');return garminTokenStatus===200?J('TOK123'):J('',garminTokenStatus)}
 if(u.includes('activitylist-service')){assert.equal(o.headers.Authorization,'Bearer TOK123');return J(rows)}
 if(u.includes('googleapis.com/calendar/v3/calendars/primary/events/ga')){const id=u.split('/events/')[1].split('?')[0];return events.has(id)?J(events.get(id)):J({error:{message:'nf'}},404)}
 if(u.includes('/calendars/primary/events?')&&!o.method)return J({items:[...events.values()]});
 if(u.includes('/calendars/primary/events?')&&o.method==='POST'){const b=JSON.parse(o.body);events.set(b.id,{...b,status:'confirmed',start:b.start,end:b.end});return J(events.get(b.id))}
 if(u.includes('oauth2')||u.includes('token'))return J({access_token:'AT',expires_in:3600});
 throw Error('unexpected '+u)};
const req=(p,{body,key='k'}={})=>worker.fetch(new Request('https://x.invalid'+p,{method:body?'POST':'GET',headers:{'X-App-Key':key,Origin:'https://mydayappmh.github.io','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),env);
const day=new Date(now-3*36e5).toLocaleDateString('en-CA',{timeZone:'Europe/Madrid'});
assert.equal((await req('/api/garmin/activities?from=2026-01-01&to=2026-01-02',{key:'bad'})).status,401);
let r=await req(`/api/garmin/activities?from=${day}&to=${day}`);assert.equal(r.status,200);
let j=await r.json();
assert.deepEqual(j.activities.map(a=>a.kind),['Run','Racket'],'strength dropped, tennis_v2 is Racket');
assert.equal(j.activities[0].durationS,2328);assert.equal(j.activities[0].distanceM,5148);
assert(!JSON.stringify(j).includes('GKEY')&&!JSON.stringify(j).includes('TOK123'));
assert.equal(calls.filter(c=>c.u.includes('personalapitoken')).length,1);
await req(`/api/garmin/activities?from=${day}&to=${day}`);
assert.equal(calls.filter(c=>c.u.includes('personalapitoken')).length,1,'token cached');
assert.equal((await req('/api/garmin/activities?from=bad&to=x')).status,400);
// add: one event per activity id
r=await req('/api/garmin/add',{body:{activityId:'25317862243'}});j=await r.json();assert.equal(r.status,200,JSON.stringify(j));assert.equal(j.created,true);
assert.equal(events.size,1);const ev=[...events.values()][0];assert.equal(ev.summary,'Run');assert.match(ev.description,/\[myday-activity:garmin-25317862243\]/);assert.match(ev.description,/39 min · 5\.15 km · 363 kcal · HR 119 avg \/ 135 max/);
assert.match(ev.id,/^ga[0-9a-f]{64}$/);
j=await (await req('/api/garmin/add',{body:{activityId:'25317862243'}})).json();assert.equal(j.existing,true);assert.equal(events.size,1,'retry creates no second event');
r=await req('/api/garmin/add',{body:{activityId:'25308785379',title:'Padel'}});assert.equal((await r.json()).created,true);assert.equal([...events.values()][1].summary,'Padel');
assert.equal((await req('/api/garmin/add',{body:{activityId:'999999'}})).status,404);
assert.equal((await req('/api/garmin/add',{body:{activityId:'../x'}})).status,400);
// failures are clear, not silent
kv.delete('garmin:token');garminTokenStatus=500;r=await req(`/api/garmin/activities?from=${day}&to=${day}`);assert.equal(r.status,502);assert.match((await r.json()).error,/Garmin did not accept the key/);
delete env.GARMIN_API_KEY;kv.delete('garmin:token');r=await req(`/api/garmin/activities?from=${day}&to=${day}`);assert.equal(r.status,409);
console.log('PASS garmin: auth, token cache, type mapping, idempotent add, clear failures.');
