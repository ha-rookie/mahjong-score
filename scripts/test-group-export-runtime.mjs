// Isolated local Workers/D1 + real Chromium download. No remote bindings or credentials.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:net";

const root=process.cwd();
const work=fs.mkdtempSync(path.join(os.tmpdir(),"mahjong-export-runtime-"));
const generated=path.resolve("dist/mahjong_score/wrangler.json");
const configPath=path.join(path.dirname(generated),"wrangler.export-test.json");
const persist=path.join(work,"d1"),profile=path.join(work,"chrome"),downloads=path.join(work,"downloads");
const secret="local-export-regression-synthetic-session-secret";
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
  const config={name:"mahjong-export-runtime-test",main:built.main,compatibility_date:built.compatibility_date,compatibility_flags:built.compatibility_flags??[],no_bundle:built.no_bundle??false,assets:built.assets,
    vars:{AUTH_SESSION_SECRET:secret},d1_databases:[{binding:"DB",database_name:"export-synthetic",database_id:"00000000-0000-4000-8000-000000000372",migrations_dir:path.join(root,"migrations")}],preview_urls:false};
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
  const fixture=path.join(work,"fixture.sql");
  fs.writeFileSync(fixture,sql.join("\n"));
  run(["d1","execute","DB",...common,"--file",fixture]);
  // On synthetic local D1 only, expose the actual SQL error hidden by the
  // production-safe classifier. Use the identical source SQL and bound value.
  const {getPlatformProxy}=await import("wrangler");
  const ts=(await import("typescript")).default;
  const source=fs.readFileSync(path.join(root,"src/worker/group-json-export.ts"),"utf8");
  const compiled=ts.transpileModule(source+"\nexport { queries };",{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
  const {queries}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
  const proxy=await getPlatformProxy({configPath,persist:{path:path.join(persist,"v3")}});
  try {
    const db=proxy.env.DB;
    const statements=()=>Object.entries(queries).map(([key,sql])=>({key,statement:db.prepare(sql).bind("g-local")}));
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM groups WHERE id=?").bind("g-local").first("n"),1,"probe must read seeded synthetic D1");
    try {
      const results=await db.batch(statements().map(x=>x.statement));
      assert.equal(results.length,Object.keys(queries).length);
      console.log("EXPORT-PROBE BATCH PASS");
    } catch(error) {
      console.error("EXPORT-PROBE BATCH FAIL:",String(error?.message??error),String(error?.cause?.message??""));
      for(const {key,statement} of statements()){
        try{await statement.all();console.log("EXPORT-PROBE QUERY PASS:",key);}
        catch(queryError){console.error("EXPORT-PROBE QUERY FAIL:",key,String(queryError?.message??queryError),String(queryError?.cause?.message??""));}
      }
      // Continue to the actual Worker endpoint to confirm the failure is not proxy-only.
    }
  } finally {await proxy.dispose();}

  const port=await getPort(),origin="http://127.0.0.1:"+port;
  worker=spawn(cli,["dev",...common,"--ip","127.0.0.1","--port",String(port)],{cwd:root,env,stdio:["ignore","pipe","pipe"]});
  for(const stream of [worker.stdout,worker.stderr])stream.on("data",b=>{workerLog=(workerLog+b.toString()).slice(-12000);});
  await wait(async()=>{const r=await fetch(origin+"/api/health",{signal:AbortSignal.timeout(1500)});return r.ok&&await r.json();},"local Worker",45000);
  const api=async(group,user)=>{
    const r=await fetch(origin+"/api/groups/"+group+"/export",{headers:user?{cookie:"mahjong_session="+token(user)}:{},signal:AbortSignal.timeout(10000)});
    return {r,body:await r.json()};
  };
  let reference;
  for(const user of ["u-member","u-manager","u-system"]){
    const {r,body}=await api("g-local",user);
    assert.equal(r.status,200,"local D1 export: "+String(body.error?.code??r.status));
    assert.equal(r.headers.get("cache-control"),"no-store");
    assert.equal(body.group.id,"g-local");assert.equal(body.counts.games,2);assert.equal(body.counts.gameResults,7);
    assert.equal(body.gameResults.filter(x=>x.game_id==="game-s4"&&x.is_last===1).length,2);
    assert.equal(body.players.length,5);
    assert.ok(!JSON.stringify(body).includes("p-other"));
    assert.ok(!JSON.stringify(body).includes("user_id"));
    const {exportedAt,...stable}=body;
    assert.ok(Number.isFinite(Date.parse(exportedAt)));
    if(reference)assert.deepEqual(stable,reference);else reference=stable;
  }
  assert.equal((await api("g-local")).r.status,401);
  assert.equal((await api("g-local","u-other")).r.status,403);
  assert.equal((await api("g-empty","u-system")).body.counts.games,0);
  console.log("EXPORT-RUNTIME-API PASS: real local D1 batch, 3 roles, 3/4-player, empty and access denial");
  fs.mkdirSync(downloads);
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
    if(result.exceptionDetails)throw new Error("Browser evaluation failed");
    return result.result.value;
  };
  await send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:downloads});
  await page("Network.enable");
  const cookie=await page("Network.setCookie",{name:"mahjong_session",value:token("u-member"),url:origin+"/",httpOnly:true});
  assert.equal(cookie.success,true);
  await page("Page.navigate",{url:origin+"/"});
  const button='Array.from(document.querySelectorAll("button")).find(b=>b.textContent?.trim()==="JSONダウンロード")';
  await wait(()=>evaluate("Boolean(("+button+")&&!"+button+".disabled)"),"member Home download button",45000);
  const pos=await evaluate("(()=>{const b="+button+";b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()");
  await page("Input.dispatchMouseEvent",{type:"mousePressed",x:pos.x,y:pos.y,button:"left",clickCount:1});
  await page("Input.dispatchMouseEvent",{type:"mouseReleased",x:pos.x,y:pos.y,button:"left",clickCount:1});
  const file=await wait(()=>fs.readdirSync(downloads).find(x=>/^mahjong-score-.*\.json$/.test(x)),"actual JSON download",30000);
  const {exportedAt,...actual}=JSON.parse(fs.readFileSync(path.join(downloads,file),"utf8"));
  assert.ok(Number.isFinite(Date.parse(exportedAt)));
  assert.deepEqual(actual,reference);
  console.log("EXPORT-RUNTIME-BROWSER PASS: actual Chromium JSON file, payload matches API");
} catch(error) {
  // Only synthetic local runtime output; no real account, credentials or exported data.
  console.error("EXPORT-RUNTIME FAIL:",error.message);
  console.error(workerLog.split("\n").filter(l=>/group_export_failure|error|exception/i.test(l)).slice(-8).join("\n"));
  process.exitCode=1;
} finally {
  ws?.close();chrome?.kill();worker?.kill();
  await sleep(500);
  fs.rmSync(configPath,{force:true});
  fs.rmSync(work,{recursive:true,force:true,maxRetries:3,retryDelay:100});
}
