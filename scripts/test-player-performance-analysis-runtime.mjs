// Isolated local Workers/D1 + real Chromium analysis, synthetic data only.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:net";

const root=process.cwd();
const work=fs.mkdtempSync(path.join(os.tmpdir(),"mahjong-analysis-runtime-"));
const generated=path.resolve("dist/mahjong_score/wrangler.json");
const configPath=path.join(path.dirname(generated),"wrangler.analysis-test.json");
const persist=path.join(work,"d1"),profile=path.join(work,"chrome");
const secret="local-analysis-regression-synthetic-session-secret";
const cli=path.resolve("node_modules/.bin/wrangler");
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const env={...process.env,CI:"true",WRANGLER_SEND_METRICS:"false"};
delete env.CLOUDFLARE_API_TOKEN; delete env.CLOUDFLARE_ACCOUNT_ID; delete env.CLOUDFLARE_API_KEY;
let worker,chrome,ws,workerLog="";
const wait=async(fn,label,timeout=30000)=>{
  const until=Date.now()+timeout;
  while(Date.now()<until){try{const v=await fn();if(v)return v;}catch{/* startup or pending result */}await sleep(200);}
  throw new Error("Timed out: "+label);
};
const run=(args)=>execFileSync(cli,args,{cwd:root,env,encoding:"utf8",timeout:90000,maxBuffer:16*1024*1024});
const getPort=()=>new Promise((resolve,reject)=>{
  const s=createServer();s.on("error",reject);s.listen(0,"127.0.0.1",()=>{const port=s.address().port;s.close(()=>resolve(port));});
});
const token=user=>{
  const payload=Buffer.from(JSON.stringify({userId:user,exp:Math.floor(Date.now()/1000)+3600,authVersion:0})).toString("base64url");
  return payload+"."+createHmac("sha256",secret).update(payload).digest("base64url");
};
const stamp="2026-01-01T00:00:00.000Z";
const q=v=>v===null?"NULL":typeof v==="number"?String(v):"'"+String(v).replaceAll("'","''")+"'";
const row=(table,columns,values)=>"INSERT INTO "+table+"("+columns+") VALUES("+values.map(q).join(",")+");";
try {
  const built=JSON.parse(fs.readFileSync(generated,"utf8"));
  // Isolate the local runtime from all real environments and inherited credentials.
  const config={name:"mahjong-analysis-runtime-test",main:built.main,compatibility_date:built.compatibility_date,compatibility_flags:built.compatibility_flags??[],no_bundle:built.no_bundle??false,assets:built.assets,
    vars:{AUTH_SESSION_SECRET:secret},d1_databases:[{binding:"DB",database_name:"analysis-synthetic",database_id:"00000000-0000-4000-8000-000000000375",migrations_dir:path.join(root,"migrations")}],preview_urls:false};
  fs.writeFileSync(configPath,JSON.stringify(config));
  const common=["--local","--config",configPath,"--persist-to",persist];
  run(["d1","migrations","apply","DB",...common]);
  const sql=[];
  for(const [id,role] of [["u-member","user"],["u-manager","user"],["u-system","admin"],["u-other","user"]]){
    sql.push(row("users","id,display_name,system_role,created_at,updated_at",[id,id,role,stamp,stamp]));
  }
  for(const group of ["g-local","g-other","g-empty"]){
    sql.push(row("groups","id,name,created_at,updated_at",[group,group,stamp,stamp]));
  }
  for(const [group,user,role] of [["g-local","u-member","member"],["g-local","u-manager","group_admin"],["g-other","u-other","member"]]){
    sql.push(row("group_memberships","group_id,user_id,role,created_at,updated_at",[group,user,role,stamp,stamp]));
  }
  for(const id of ["p1","p2","p3","p4","p-old","p-other"]){
    sql.push(row("players","id,display_name,created_at,updated_at",[id,"合成"+id,stamp,stamp]));
    sql.push(row("group_players","group_id,player_id,active",[id==="p-other"?"g-other":"g-local",id,id==="p-old"?0:1]));
  }
  for(const [id,count] of [["s3",3],["s4",4]]){
    sql.push(row("sessions","id,group_id,session_date,started_at,ended_at,status,note,created_at,updated_at",[id,"g-local","2026-01-01",stamp,stamp,"finalized","合成",stamp,stamp]));
    sql.push(row("participant_segments","id,session_id,sequence",["seg-"+id,id,1]));
    sql.push(row("games","id,session_id,segment_id,sequence,played_at",["game-"+id,id,"seg-"+id,1,stamp]));
    const scores=count===3?[12,-5,-7]:[12,2,-7,-7];
    for(let i=0;i<count;i++){
      const player="p"+(i+1);
      sql.push(row("segment_players","segment_id,player_id,seat_order",["seg-"+id,player,i]));
      sql.push(row("game_results","game_id,player_id,rank,score_point,placement,is_last",["game-"+id,player,i+1,scores[i],1+scores.filter(x=>x>scores[i]).length,Number(scores[i]===Math.min(...scores))]));
      sql.push(row("chip_results","session_id,player_id,chip_count",[id,player,0]));
    }
  }
  sql.push(row("players","id,display_name,created_at,updated_at",["p-empty","合成empty",stamp,stamp]));
  sql.push(row("group_players","group_id,player_id,active",["g-empty","p-empty",1]));
  // A mixed-format Session with a missing chip entry, active excluded and independent Group.
  for(const [id,group,date,status] of [["s-mix","g-local","2026-02-01","finalized"],["s-active","g-local","2026-03-01","active"]]){
    sql.push(row("sessions","id,group_id,session_date,started_at,ended_at,status,note,created_at,updated_at,chip_rate",[id,group,date,stamp,status==="active"?null:stamp,status,"合成",stamp,stamp,2]));
    for(const [j,count] of [[1,3],[2,4]]){
      const seg=id+"-seg"+j,gid=id+"-game"+j;
      sql.push(row("participant_segments","id,session_id,sequence",[seg,id,j]));
      sql.push(row("games","id,session_id,segment_id,sequence,played_at",[gid,id,seg,j,stamp]));
      const scores=j===1?[-8,4,4]:[8,0,-4,-4];
      // Use unique top; preserve tied bottom in 4 player game.
      if(j===1){scores[1]=5;scores[2]=3;}
      for(let i=0;i<count;i++){
        const p="p"+(i+1);
        sql.push(row("segment_players","segment_id,player_id,seat_order",[seg,p,i]));
        sql.push(row("game_results","game_id,player_id,rank,score_point,placement,is_last",[gid,p,i+1,scores[i],1+scores.filter(x=>x>scores[i]).length,Number(scores[i]===Math.min(...scores))]));
      }
    }
  }
  // Browser user has a separate finalized-only Group: the real Home is intentionally
  // replaced by the active score sheet whenever an active Session exists.
  // Keep g-local active exclusion coverage intact; clone only synthetic finalized rows.
  const browserRows=sql.filter(line=>/'(?:s3|s4|s-mix)(?:'|-)|'(?:seg|game)-(?:s3|s4)'/.test(line))
    .map(line=>line.replaceAll("'g-local'","'g-browser'").replace(/s-mix|s3|s4/g,id=>"browser-"+id));
  assert.equal(browserRows.filter(line=>line.startsWith("INSERT INTO sessions(")).length,3);
  sql.push(row("users","id,display_name,system_role,created_at,updated_at",["u-browser","u-browser","user",stamp,stamp]));
  sql.push(row("groups","id,name,created_at,updated_at",["g-browser","g-browser",stamp,stamp]));
  sql.push(row("group_memberships","group_id,user_id,role,created_at,updated_at",["g-browser","u-browser","member",stamp,stamp]));
  for(const id of ["p1","p2","p3","p4"])sql.push(row("group_players","group_id,player_id,active",["g-browser",id,1]));
  sql.push(...browserRows);
  // Independent Group: nonactive historical member, nonparticipation and zero-month denominator.
  sql.push(row("groups","id,name,created_at,updated_at",["g-extra","g-extra",stamp,stamp]));
  for(const id of ["p1","p2","p3","p-old"])sql.push(row("group_players","group_id,player_id,active",["g-extra",id,id==="p-old"?0:1]));
  for(const [sid,date,ids] of [["s-extra1","2026-01-01",["p1","p2","p-old"]],["s-extra2","2026-03-02",["p2","p3","p-old"]]]){
    sql.push(row("sessions","id,group_id,session_date,started_at,ended_at,status,note,created_at,updated_at",[sid,"g-extra",date,stamp,stamp,"finalized","synthetic",stamp,stamp]));
    sql.push(row("participant_segments","id,session_id,sequence",[sid+"-seg",sid,1]));
    sql.push(row("games","id,session_id,segment_id,sequence,played_at,version",[sid+"-game",sid,sid+"-seg",1,stamp,2]));
    const scores=[10,0,-10];ids.forEach((id,i)=>{
      sql.push(row("segment_players","segment_id,player_id,seat_order",[sid+"-seg",id,i]));
      sql.push(row("game_results","game_id,player_id,rank,score_point,placement,is_last",[sid+"-game",id,i+1,scores[i],i+1,Number(i===2)]));
    });
  }
  // Mark the stored mixed fixture as a corrected version; no write is performed by analysis.
  sql.push("UPDATE games SET version=2 WHERE id='s-mix-game2' OR id='browser-s-mix-game2';");
  const fixture=path.join(work,"fixture.sql");
  fs.writeFileSync(fixture,sql.join("\n"));
  run(["d1","execute","DB",...common,"--file",fixture]);

  // Existing deterministic long-term fixture, isolated local D1 only.
  execFileSync(process.execPath,["scripts/performance/generate-long-term-fixture.mjs"],{cwd:root,env,encoding:"utf8",timeout:30000});
  run(["d1","execute","DB",...common,"--file",path.resolve("performance-output/long-term-fixture.sql")]);
  const port=await getPort(),origin="http://127.0.0.1:"+port;
  worker=spawn(cli,["dev",...common,"--ip","127.0.0.1","--port",String(port)],{cwd:root,env,stdio:["ignore","pipe","pipe"]});
  for(const stream of [worker.stdout,worker.stderr])stream.on("data",b=>{workerLog=(workerLog+b.toString()).slice(-12000);});
  await wait(async()=>{const r=await fetch(origin+"/api/health",{signal:AbortSignal.timeout(1500)});return r.ok&&await r.json();},"local Worker",45000);
  const api=async(group,user,player="p1",params="")=>{
    const start=performance.now();
    const r=await fetch(origin+"/api/groups/"+group+"/players/"+player+"/performance-analysis"+params,{headers:user?{cookie:"mahjong_session="+token(user)}:{},signal:AbortSignal.timeout(10000)});
    return {status:r.status,body:await r.json(),ms:performance.now()-start};
  };
  const exportStable=async(group="g-local",user="u-member")=>{
    const r=await fetch(origin+"/api/groups/"+group+"/export",{headers:{cookie:"mahjong_session="+token(user)}});
    assert.equal(r.status,200);const body=await r.json();delete body.exportedAt;return body;
  };
  const before=await exportStable();
  const browserBefore=await exportStable("g-browser","u-browser");
  assert.deepEqual((await api("g-browser","u-browser")).body.analysis,(await api("g-local","u-member")).body.analysis);
  let reference;
  for(const user of ["u-member","u-manager","u-system"]){
    const {status,body}=await api("g-local",user);
    assert.equal(status,200);const a=body.analysis;
    assert.equal(a.overall.count,4);assert.equal(a.overall.points,24);assert.equal(a.sessions.count,3);
    assert.equal(a.formats.three.count,2);assert.equal(a.formats.four.count,2);
    assert.equal(a.trend.points.at(-1).final,24);
    assert.ok(!JSON.stringify(a).includes("p2"));assert.ok(!JSON.stringify(a).includes("game-"));
    if(reference)assert.deepEqual(a,reference);else reference=a;
  }
  assert.equal((await api("g-local")).status,401);
  assert.equal((await api("g-local","u-other")).status,403);
  assert.equal((await api("g-local","u-system","p-other")).status,404);
  assert.equal((await api("g-local","u-system","p1","?format=2")).status,400);
  assert.equal((await api("g-local","u-system","p1","?month=1")).status,400);
  assert.equal((await api("g-empty","u-system","p-empty")).body.analysis.overall.count,0);
  const format=(await api("g-local","u-member","p1","?format=4&year=2026&month=2")).body.analysis;
  assert.equal(format.overall.points,8);assert.equal(format.sessions,null);
  assert.equal(format.afterLast.count,0);assert.equal(format.trend.unit,"session");
  const lowerTie=(await api("g-local","u-member","p3","?format=4")).body.analysis;
  assert.equal(lowerTie.overall.lastCount,2);assert.equal(lowerTie.overall.averagePlacement,3);
  // Extended read is opt-in; the legacy payload is exactly preserved.
  for(const user of ["u-member","u-manager","u-system"]){
    const result=await api("g-local",user,"p1","?extended=1");
    assert.equal(result.status,200);
    const {extended,...legacy}=result.body.analysis;assert.deepEqual(legacy,reference);
    assert.deepEqual(extended.placements.map(p=>p.stats.count),[3,0,1,0]);
    assert.deepEqual(extended.secondGap,{count:0,missing:0,average:null});
    assert.equal(extended.activity.groupCount,3);assert.equal(extended.activity.participantCount,3);
    assert.equal(extended.activity.weeks,5);assert.equal(extended.activity.months,2);
    assert.deepEqual(extended.activity.byMonth,[{month:"2026-01",count:2},{month:"2026-02",count:1}]);
    assert.equal(extended.combinations.reduce((sum,c)=>sum+c.stats.count,0),4);
    const p4=extended.members.find(m=>m.member.id==="p4");assert.equal(p4.with.count,2);assert.equal(p4.without.count,2);
    assert.equal(p4.with.points,20);assert.equal(p4.without.points,4);
    assert.ok(!JSON.stringify(extended).includes("p-other"));assert.ok(!JSON.stringify(extended).includes("game-"));
  }
  assert.equal((await api("g-local",null,"p1","?extended=1")).status,401);
  assert.equal((await api("g-local","u-other","p1","?extended=1")).status,403);
  assert.equal((await api("g-local","u-system","p-other","?extended=1")).status,404);
  const extendedEmpty=(await api("g-empty","u-system","p-empty","?extended=1")).body.analysis.extended;
  assert.equal(extendedEmpty.activity.from,null);assert.equal(extendedEmpty.members.length,0);
  const p2=(await api("g-local","u-member","p2","?extended=1")).body.analysis.extended;
  assert.equal(p2.secondGap.count,3);assert.equal(p2.secondGap.average,35/3);
  const ext4=(await api("g-local","u-member","p1","?format=4&extended=1")).body.analysis.extended;
  assert.equal(ext4.activity,null);assert.equal(ext4.sessionCount,2);
  const extraBefore=await exportStable("g-extra","u-system");
  const extra=(await api("g-extra","u-system","p1","?extended=1")).body.analysis.extended;
  assert.equal(extra.activity.groupCount,2);assert.equal(extra.activity.participantCount,1);
  assert.deepEqual(extra.activity.byMonth.map(m=>m.count),[1,0,0]);
  assert.ok(extra.members.some(m=>m.member.id==="p-old"&&m.member.name==="合成p-old"));
  const noParticipation=(await api("g-extra","u-system","p1","?extended=1&year=2026&month=3")).body.analysis;
  assert.equal(noParticipation.overall.count,0);assert.equal(noParticipation.extended.activity.groupCount,1);assert.equal(noParticipation.extended.activity.participantCount,0);
  assert.deepEqual(await exportStable("g-extra","u-system"),extraBefore);
  console.log("ANALYSIS-EXTENDED-API PASS: legacy equality, roles, rank, member, activity and format");
  console.log("ANALYSIS-RUNTIME-API PASS: real D1 3 roles, mixed, active excluded, tied last, group and parameter boundaries");
  for(const [key,n] of [["5y",3120],["10y",6240]]){
    const timings=[];
    for(let k=0;k<3;k++){
      const result=await api("perf-"+key,"u-system","perf-"+key+"-p1");
      assert.equal(result.status,200);assert.equal(result.body.analysis.overall.count,n);
      assert.ok(result.body.analysis.trend.points.length<=120);
      assert.equal(result.body.analysis.trend.points.at(-1).mahjong,result.body.analysis.overall.points);
      timings.push(result.ms);
    }
    console.log("ANALYSIS-PERF "+key+" games="+n+" local API ms="+timings.map(v=>v.toFixed(1)).join(","));
    assert.ok(timings.filter(t=>t>2000).length<2,"Repeated local API latency >2s");
    const extendedTimes=[],comparisonTimes=[];let bytes=0;
    for(let k=0;k<3;k++){
      for(const player of [1,2]){
        const result=await api("perf-"+key,"u-system","perf-"+key+"-p"+player,"?extended=1");
        assert.equal(result.status,200);const data=result.body.analysis;
        assert.equal(data.overall.count,n);assert.equal(data.extended.placements.reduce((sum,p)=>sum+p.stats.count,0),n);
        assert.equal(data.extended.combinations.reduce((sum,p)=>sum+p.stats.count,0),n);
        assert.equal(data.extended.activity.participantCount,n/12);
        bytes=Math.max(bytes,Buffer.byteLength(JSON.stringify(result.body)));
        (player===1?extendedTimes:comparisonTimes).push(result.ms);
      }
    }
    for(const times of [extendedTimes,comparisonTimes]){assert.ok(times.filter(t=>t>2000).length<2);assert.ok([...times].sort((a,b)=>a-b)[1]<=1000);}
    console.log("ANALYSIS-EXTENDED-PERF "+key+" bytes="+bytes+" primary="+extendedTimes.map(v=>v.toFixed(1)).join(",")+" compare="+comparisonTimes.map(v=>v.toFixed(1)).join(","));
  }
  assert.deepEqual(await exportStable(),before);
  console.log("ANALYSIS-READONLY PASS: before/after Group data identical");
  const executable=["/usr/bin/google-chrome","/usr/bin/google-chrome-stable","/usr/bin/chromium","/usr/bin/chromium-browser"].find(x=>fs.existsSync(x));
  assert.ok(executable,"Chromium not installed on runner");
  chrome=spawn(executable,["--headless=new","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--no-first-run","--no-default-browser-check","--remote-debugging-port=0","--user-data-dir="+profile,"--window-size=420,900","about:blank"],{stdio:"ignore"});
  const debug=await wait(()=>{const f=path.join(profile,"DevToolsActivePort");return fs.existsSync(f)&&fs.readFileSync(f,"utf8").trim().split("\n");},"Chromium DevTools");
  ws=new WebSocket("ws://127.0.0.1:"+debug[0]+debug[1]);
  await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
  let seq=0;const pending=new Map();
  ws.addEventListener("message",event=>{
    const m=JSON.parse(event.data);const p=pending.get(m.id);
    if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}
  });
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
    const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(new Error("CDP timeout: "+method));},10000);
    pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
  });
  const {targetId}=await send("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await send("Target.attachToTarget",{targetId,flatten:true});
  const page=(method,params)=>send(method,params,sessionId);
  const evaluate=async expression=>{
    const result=await page("Runtime.evaluate",{expression,returnByValue:true});
    if(result.exceptionDetails)throw new Error("Browser evaluation failed: "+expression+" :: "+(result.exceptionDetails.exception?.description??result.exceptionDetails.text));
    return result.result.value;
  };

  await page("Page.enable");
  await page("Runtime.enable");
  await page("Network.enable");
  const cookie=await page("Network.setCookie",{name:"mahjong_session",value:token("u-browser"),url:origin+"/",httpOnly:true});
  assert.equal(cookie.success,true);
  await page("Page.addScriptToEvaluateOnNewDocument",{source:`(()=>{const original=window.fetch.bind(window);window.__analysisCalls=[];window.__analysisFail=false;window.__analysisDelay=false;window.__compareDelay=false;window.fetch=async(...args)=>{const url=String(args[0]);if(!url.includes("/performance-analysis"))return original(...args);window.__analysisCalls.push(url);if(window.__analysisFail){window.__analysisFail=false;return new Response("",{status:503});}if((window.__analysisDelay&&url.includes("format=3"))||(window.__compareDelay&&url.includes("/players/p2/"))){const r=await original(args[0]);await new Promise(resolve=>setTimeout(resolve,1300));return r;}const response=await original(...args);if(window.__trendFixture&&url.includes("format=all")&&response.ok){const payload=await response.json();payload.analysis.trend=window.__trendFixture;return new Response(JSON.stringify(payload),{status:200,headers:{"content-type":"application/json"}});}return response;};})();`});
  await page("Emulation.setDeviceMetricsOverride",{width:320,height:800,deviceScaleFactor:1,mobile:true});
  await page("Page.navigate",{url:origin+"/"});
  // Select and click within the same JS task to avoid a DOM replacement between CDP calls.
  const clickMatch=async(selector,label,prefix=false)=>{
    const expression="(()=>{const b=Array.from(document.querySelectorAll("+JSON.stringify(selector)+")).find(b=>!b.disabled&&"+(prefix?"b.textContent?.trim().startsWith(":"b.textContent?.trim()===(")+JSON.stringify(label)+"));if(!b)return false;b.click();return true;})()";
    await wait(()=>evaluate(expression),label,45000);
    console.log("ANALYSIS-BROWSER CLICK PASS: "+label);
  };
  const click=label=>clickMatch("button",label);
  const toggle=label=>clickMatch(".analysis-toggle",label,true);
  const has=t=>evaluate("document.querySelector('.player-analysis')?.textContent.includes("+JSON.stringify(t)+")");
  const verifyChart=async(selector,count)=>{
    const result=await evaluate("(()=>{const c=document.querySelector("+JSON.stringify(selector)+");if(!c)return null;const groups=[...c.querySelectorAll('.analysis-chart-series')],legend=[...c.querySelectorAll('.analysis-legend-item')];return {count:groups.length,legend:legend.length,zero:!!c.querySelector('.analysis-zero-line'),axis:c.querySelector('.analysis-trend').textContent.includes('累積pt'),matches:groups.every(g=>{const l=legend.find(v=>v.dataset.series===g.dataset.series),p=g.querySelector('polyline'),k=l?.querySelector('line');return !!p&&!!k&&p.getAttribute('stroke')===k.getAttribute('stroke')&&p.getAttribute('stroke-dasharray')===k.getAttribute('stroke-dasharray')&&g.dataset.marker===l.dataset.marker;}),unique:new Set(groups.map(g=>g.querySelector('polyline')?.getAttribute('stroke'))).size,finite:!c.querySelector('.analysis-trend').outerHTML.includes('NaN')};})()");
    assert.deepEqual(result,{count,legend:count,zero:true,axis:true,matches:true,unique:count,finite:true});
  };
  const verifyPlotGeometry=async(selector)=>{
    const result=await evaluate("(()=>{const c=document.querySelector("+JSON.stringify(selector)+"),svg=c?.querySelector('.analysis-trend');if(!svg)return null;const zero=svg.querySelector('.analysis-zero-line'),left=Number(zero.getAttribute('x1')),right=Number(zero.getAttribute('x2')),width=svg.viewBox.baseVal.width;const groups=[...svg.querySelectorAll('.analysis-chart-series')];const legends=[...c.querySelectorAll('.analysis-legend-item')];return {horizontal:[...svg.querySelectorAll('line')].every(l=>l.getAttribute('y1')===l.getAttribute('y2')),onlyGrid:[...svg.querySelectorAll('line')].every(l=>l.matches('.analysis-grid-line,.analysis-zero-line')),noEndpoints:!svg.querySelector('.analysis-endpoint'),wide:(right-left)/width>=0.8,within:groups.every(g=>[...g.querySelectorAll('polyline')].every(p=>p.getAttribute('points').split(' ').every(q=>Number(q.split(',')[0])>=left-.01&&Number(q.split(',')[0])<=right+.01))),legendRows:legends.every(l=>{const n=l.querySelector('.analysis-legend-name'),v=l.querySelector('strong'),nr=n.getBoundingClientRect(),vr=v.getBoundingClientRect();return nr.right<=vr.left+.5&&vr.right<=l.getBoundingClientRect().right+.5&&!/^\\d+\\./.test(n.textContent.trim());})};})()");
    assert.deepEqual(result,{horizontal:true,onlyGrid:true,noEndpoints:true,wide:true,within:true,legendRows:true});
  };
  await click("通算成績を見る");
  await click("合成p1");
  await wait(()=>evaluate("Boolean(document.querySelector('.player-analysis')&&document.querySelector('.player-performance-detail__summary'))"),"player detail");
  assert.equal(await evaluate("Array.isArray(window.__analysisCalls)"),true,"analysis fetch instrumentation installed before navigation");
  assert.equal(await evaluate("window.__analysisCalls.length"),0);
  await toggle("成績推移");
  await wait(()=>evaluate("Boolean(document.querySelector('.analysis-trend'))"),"real analysis SVG");
  assert.equal(await evaluate("window.__analysisCalls.length"),1);
  await verifyChart(".player-analysis .analysis-chart",3);
  await verifyPlotGeometry(".player-analysis .analysis-chart");
  assert.ok(await evaluate("Number(document.querySelector('[data-series=final] polyline').getAttribute('stroke-width'))>Number(document.querySelector('[data-series=mahjong] polyline').getAttribute('stroke-width'))"));
  assert.ok(await evaluate("document.querySelector('.analysis-legend-item[data-series=mahjong]').textContent.includes('+24pt')"));
  await toggle("成績推移");await toggle("成績推移");
  assert.equal(await evaluate("window.__analysisCalls.length"),1);
  await toggle("直近成績");await wait(()=>has("母数不足"),"recent stats");
  await toggle("参加形式別成績");await toggle("安定性・最高最低記録");await toggle("Session内傾向");
  await wait(()=>has("ラス直後"),"all sections");
  assert.ok(await evaluate("(()=>{const p=document.querySelectorAll('.player-analysis .analysis-panel')[1];const big=p.querySelector('.analysis-primary dd'),small=p.querySelector('dl div:not(.analysis-primary) dd');return parseFloat(getComputedStyle(big).fontSize)>=1.3*parseFloat(getComputedStyle(small).fontSize)&&Number(getComputedStyle(big).fontWeight)>=700;})()"));
  assert.ok(await evaluate("Boolean(document.querySelector('.analysis-diverging')&&document.querySelector('.analysis-after-last .analysis-primary'))"));
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),"320px overflow");
  await page("Emulation.setDeviceMetricsOverride",{width:420,height:900,deviceScaleFactor:1,mobile:true});
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),"420px overflow");
  await evaluate("window.__analysisDelay=true");
  await click("3人");
  await wait(()=>evaluate("window.__analysisCalls.some(u=>u.includes('format=3'))"),"delayed request");
  await click("4人回し");
  await wait(()=>has("チップとSession指標は全体のみ"),"format filter");
  await sleep(1600);
  assert.ok(await evaluate("document.querySelector('.analysis-formats button[aria-pressed=true]')?.textContent==='4人回し'"));
  assert.ok(await has("選択期間全体 · 2半荘"));
  await verifyChart(".player-analysis .analysis-chart",1);
  assert.ok(await evaluate("document.querySelectorAll(\".analysis-panel\")[1]?.querySelector(\".analysis-stat\")?.textContent.includes(\"+20\")"),"late 3-person result must not overwrite 4-person points");
  await evaluate("window.__analysisFail=true;window.__analysisDelay=false");
  await click("全体");
  await wait(()=>has("詳細分析を読み込めませんでした。"),"failure state");
  assert.ok(await evaluate("Boolean(document.querySelector('.player-performance-detail__summary'))"));
  await click("詳細分析を再読み込み");await wait(()=>has("選択期間全体 · 4半荘"),"retry");
  await toggle("順位別収支");await wait(()=>has("連対率"),"rank");
  await toggle("参加メンバー・組み合わせ");await wait(()=>has("組み合わせ別"),"members");
  await toggle("活動頻度");await wait(()=>has("Group開催数"),"activity");
  await toggle("プレイヤー比較");
  const selectCompare=id=>evaluate("(()=>{const el=document.querySelector('select[aria-label=\\\"比較対象\\\"]');if(!el)return false;el.value="+JSON.stringify(id)+";el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()");
  const callsBefore=await evaluate("window.__analysisCalls.length");
  assert.equal(await selectCompare("p2"),true);
  await wait(()=>has("100半荘換算pt"),"compare");
  assert.equal(await evaluate("window.__analysisCalls.length"),callsBefore+1);
  await evaluate("document.querySelectorAll('.player-analysis .analysis-panel')[6].querySelectorAll('details').forEach(d=>d.open=true)");
  assert.ok(await evaluate("Array.from(document.querySelectorAll('.player-analysis .analysis-panel')).every(p=>Array.from(p.querySelectorAll('.analysis-primary')).some(e=>e.getBoundingClientRect().height>0||Array.from(e.children).some(child=>child.getBoundingClientRect().height>0)))"),"all 9 sections contain visible primary metrics");
  assert.ok(await evaluate("document.querySelectorAll('.analysis-compare-row.analysis-primary').length===3"));
  await evaluate("window.__analysisFail=true");
  await selectCompare("p3");await wait(()=>has("比較を読み込めませんでした。"),"compare failure");
  await click("比較を再読み込み");await wait(()=>has("100半荘換算pt"),"compare retry");
  assert.ok(await evaluate("document.querySelector('.analysis-compare-grid')?.textContent.includes('合成p3')"));
  await evaluate("window.__compareDelay=true");
  const raceBefore=await evaluate("window.__analysisCalls.length");
  await selectCompare("p2");
  await wait(()=>evaluate("window.__analysisCalls.length>"+raceBefore),"comparison delayed");
  await selectCompare("p3");
  await wait(()=>evaluate("document.querySelector('.analysis-compare-grid')?.textContent.includes('合成p3')"),"comparison latest");
  await sleep(1500);
  assert.ok(await evaluate("document.querySelector('.analysis-compare-grid')?.textContent.includes('合成p3')&&!document.querySelector('.analysis-compare-grid')?.textContent.includes('合成p2')"));
  await evaluate("window.__compareDelay=false");
  await selectCompare("");
  await click("3人");await wait(()=>has("活動頻度は全体形式のみ"),"activity format hidden");
  await click("全体");await wait(()=>has("Group開催数"),"all format restored");
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),"extended 420px overflow");
  await page("Emulation.setDeviceMetricsOverride",{width:320,height:800,deviceScaleFactor:1,mobile:true});
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),"extended 320px overflow");
  // Exercise rendering edge cases with synthetic response projections only; no DB writes.
  // The real local API and read-only snapshot have already been verified above.
  const projection=async(points)=>{
    await evaluate("window.__trendFixture="+JSON.stringify({unit:"month",points}));
    await click("3人");
    await wait(()=>has("活動頻度は全体形式のみ"),"fixture switch");
    await click("全体");
    await wait(()=>evaluate("document.querySelector('.player-analysis .analysis-chart-series[data-series=final]')!==null"),"fixture graph");
    await wait(()=>evaluate("document.querySelector('.player-analysis .analysis-chart .analysis-legend-item[data-series=final] strong')?.textContent==="+JSON.stringify(points.at(-1).final===null?"—":(points.at(-1).final>0?"+":"")+points.at(-1).final+"pt")),"fixture endpoint");
  };
  await projection([{label:"2026-01",mahjong:0,chip:0,final:0}]);
  await verifyChart(".player-analysis .analysis-chart",3);
  await verifyPlotGeometry(".player-analysis .analysis-chart");
  assert.ok(await evaluate("Array.from(document.querySelectorAll('.player-analysis .analysis-chart-series')).every(g=>g.querySelector('polyline').getAttribute('points').split(' ').length===2)"));
  await projection([{label:"2026-01",mahjong:8,chip:null,final:null},{label:"2026-02",mahjong:-8,chip:4,final:-4},{label:"2026-03",mahjong:4,chip:null,final:null},{label:"2026-04",mahjong:0,chip:0,final:0}]);
  assert.ok(await evaluate("document.querySelectorAll('.player-analysis .analysis-chart-series[data-series=chip] polyline').length===3"));
  await verifyChart(".player-analysis .analysis-chart",3);
  await verifyPlotGeometry(".player-analysis .analysis-chart");
  await projection(Array.from({length:120},(_,i)=>({label:String(2016+Math.floor(i/12))+"-"+String(i%12+1).padStart(2,"0"),mahjong:i-60,chip:60-i,final:0})));
  assert.equal(await evaluate("document.querySelector('.player-analysis .analysis-chart-series[data-series=mahjong] polyline').getAttribute('points').split(' ').length"),121);
  await verifyChart(".player-analysis .analysis-chart",3);
  await verifyPlotGeometry(".player-analysis .analysis-chart");
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),"120 points 320px overflow");
  await evaluate("window.__trendFixture=null");
  console.log("ANALYSIS-UI-379 EDGE PASS: one point/all zero, tied endpoints, crossed/missing series and 120 points");
  await click("年間");
  await wait(()=>evaluate("Boolean(document.querySelector('select[aria-label=\"個人成績の年\"]'))"),"year selector");
  await evaluate("(()=>{const el=document.querySelector('select[aria-label=\"個人成績の年\"]');el.value='2025';el.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait(()=>has("対象データなし"),"empty period");
  await click("月間");
  await wait(()=>evaluate("Boolean(document.querySelector('select[aria-label=\"個人成績の月\"]'))"),"month selector");
  await evaluate("(()=>{const el=document.querySelector('select[aria-label=\"個人成績の月\"]');el.value='1';el.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait(()=>evaluate("window.__analysisCalls.some(u=>u.includes('year=2025')&&u.includes('month=1'))"),"month request");
  assert.deepEqual(await exportStable(),before);
  // Reopen Home in the finalized-only browser Group, then navigate to February fixture.
  await page("Page.navigate",{url:origin+"/"});
  await click("過去の麻雀を見る");
  await wait(()=>evaluate("Boolean(document.querySelector('.history-month-title'))"),"history");
  for(let i=0;i<36;i++){
    const title=await evaluate("document.querySelector('.history-month-title')?.textContent");
    if(title?.includes("2026年2月"))break;
    const [year,month]=title.match(/(\d+)年(\d+)月/).slice(1).map(Number);
    const label=year*12+month>2026*12+2?"前月":"翌月";
    await wait(()=>evaluate("(()=>{const b=document.querySelector('button[aria-label="+JSON.stringify(label)+"]');if(!b||b.disabled)return false;b.click();return true;})()"),"history month navigation");
    await wait(()=>evaluate("document.querySelector('.history-month-title')?.textContent!=="+JSON.stringify(title)),"history month changed");
  }
  await wait(()=>evaluate("document.querySelector('.history-month-title')?.textContent.includes('2026年2月')"),"fixture month");
  await wait(()=>evaluate("(()=>{const b=document.querySelector('.history-session-open');if(!b||b.disabled)return false;b.click();return true;})()"),"open mixed history Session");
  await wait(()=>evaluate("Boolean(document.querySelector('.session-performance-analysis'))"),"Session analysis");
  assert.equal(await evaluate("document.querySelector('.session-performance-analysis').tagName"),"SECTION");
  assert.ok(await evaluate("document.querySelector('.session-performance-analysis .analysis-trend').getBoundingClientRect().height>0"));
  assert.equal(await evaluate("document.querySelector('.session-performance-analysis details').open"),false);
  await wait(()=>evaluate("Boolean(document.querySelector('.session-performance-analysis svg'))"),"Session chart");
  assert.equal(await evaluate("document.querySelectorAll('.session-performance-analysis .analysis-chart-series polyline').length"),4);
  assert.ok(await evaluate("document.querySelector('.session-performance-analysis').textContent.includes('合成p4')"));
  await verifyChart(".session-performance-analysis .analysis-chart",4);
  await verifyPlotGeometry(".session-performance-analysis .analysis-chart");
  assert.ok(await evaluate("(()=>{const c=document.querySelector('.session-performance-analysis .analysis-chart'),svg=c.querySelector('.analysis-trend'),zero=svg.querySelector('.analysis-zero-line'),right=Number(zero.getAttribute('x2')),ticks=[...svg.querySelectorAll('.analysis-x-tick')];const count=svg.querySelector('.analysis-chart-series polyline').getAttribute('points').split(' ').length;return ticks.length===count&&ticks[0].textContent==='開始'&&ticks.slice(1).every((t,i)=>Number(t.textContent)===i+1)&&[...svg.querySelectorAll('.analysis-chart-series polyline')].every(p=>Number(p.getAttribute('points').split(' ').at(-1).split(',')[0])===right);})()"),"Session axis labels and final data point");

  await evaluate("document.querySelector('.session-performance-analysis details summary').click()");
  assert.equal(await evaluate("document.querySelector('.session-performance-analysis details').open"),true);
  await evaluate("document.querySelector('.session-performance-analysis details summary').click()");
  assert.equal(await evaluate("document.querySelector('.session-performance-analysis details').open"),false);
  await page("Emulation.setDeviceMetricsOverride",{width:420,height:900,deviceScaleFactor:1,mobile:true});
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),"Session 420px overflow");
  await page("Emulation.setDeviceMetricsOverride",{width:320,height:800,deviceScaleFactor:1,mobile:true});
  await verifyPlotGeometry(".session-performance-analysis .analysis-chart");
  console.log("ANALYSIS-UI-381 PASS: no endpoint leaders or numbers, wider real plot, compact matching legends, full short Session axis, 320/420px");
  console.log("ANALYSIS-UI-379 PASS: axes, exact legend styles, primary hierarchy, always visible Session and numeric details");
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),"Session 320px overflow");
  assert.deepEqual(await exportStable("g-browser","u-browser"),browserBefore);
  // Active Group review must not show the new history-only section. Never finalize.
  const activeCookie=await page("Network.setCookie",{name:"mahjong_session",value:token("u-member"),url:origin+"/",httpOnly:true});
  assert.equal(activeCookie.success,true);
  await page("Page.navigate",{url:origin+"/"});
  await click("Session終了へ進む");
  await wait(()=>evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent?.trim()==='終了を確定')"),"active review");
  assert.equal(await evaluate("Boolean(document.querySelector('.session-performance-analysis'))"),false);
  assert.deepEqual(await exportStable(),before);
  console.log("ANALYSIS-EXTENDED-BROWSER PASS: rank, members, activity, compare, Session chart and read-only");
  console.log("ANALYSIS-RUNTIME-BROWSER PASS: real Chromium lazy panels, filters, empty, retry, stale response, 320/420px");
} catch(error) {
  console.error("ANALYSIS-RUNTIME FAIL:",error.message);
  console.error(workerLog.split("\n").filter(l=>/error|exception/i.test(l)).slice(-8).join("\n"));
  process.exitCode=1;
} finally {
  ws?.close();chrome?.kill();worker?.kill();
  await sleep(500);
  fs.rmSync(configPath,{force:true});
  fs.rmSync(work,{recursive:true,force:true,maxRetries:3,retryDelay:100});
}
