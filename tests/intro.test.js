import test from 'node:test';
import assert from 'node:assert/strict';

test('intro waits for the actual backdrop and actor on each entry, and skips unavailable art', async t => {
 const deferred = () => Promise.withResolvers();
 const el = () => ({hidden:true, style:{}, focus(){}, querySelectorAll(){return []}});
 const ids = new Map();
 const byId = id => {if(!ids.has(id)) ids.set(id,el());return ids.get(id)};
 let bg=deferred(), sheet=deferred(), scheduled=0;
 byId('intro-backdrop').decode=()=>bg.promise;
 t.mock.method(globalThis,'setTimeout',((native)=>(fn,ms,...args)=>ms===2500 && forceTimeout ? native(fn,0,...args):native(fn,ms,...args))(setTimeout));
 let forceTimeout = false;
 globalThis.document={getElementById:byId};
 globalThis.matchMedia=()=>({matches:false});
 globalThis.Image=class {decode(){return sheet.promise}};
 globalThis.requestAnimationFrame=()=>++scheduled;
 globalThis.cancelAnimationFrame=()=>{};
 t.after(()=>{for(const key of ['document','matchMedia','Image','requestAnimationFrame','cancelAnimationFrame'])delete globalThis[key]});
 const {openEntryIntro}=await import('../src/intro/intro.js');
 const intro=byId('entry-intro');
 const flush=()=>new Promise(r=>setImmediate(r));
 let run=openEntryIntro({});sheet.resolve();await flush();assert.equal(intro.hidden,true);
 bg.resolve();await flush();assert.equal(intro.hidden,false);assert.equal(scheduled,1);run.close();
 run=openEntryIntro({});await flush();assert.equal(intro.hidden,false);assert.equal(scheduled,2);run.close();
 bg=deferred();run=openEntryIntro({});run.close();bg.resolve();await flush();assert.equal(intro.hidden,true);
 bg=deferred();run=openEntryIntro({});bg.reject(Error('offline'));await run.held;await run.reveal();assert.equal(intro.hidden,true);run.close();
 bg=deferred();forceTimeout=true;run=openEntryIntro({});await run.held;await run.reveal();bg.resolve();await flush();assert.equal(intro.hidden,true);run.close();
});
