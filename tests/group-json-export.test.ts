import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import worker from "../src/worker";

const stamp="2026-01-01T00:00:00.000Z";
const secret="synthetic-export-test-session-secret-not-production";
type Row=Record<string, unknown>;

class Statement {
  private args: SQLInputValue[]=[];
  constructor(private db: TestDb, readonly sql:string){}
  bind(...args: SQLInputValue[]){this.args=args;return this;}
  async first<T>():Promise<T|null>{
    return (this.db.sqlite.prepare(this.sql).get(...this.args)??null) as T|null;
  }
  async all<T>():Promise<{success:boolean;results:T[]}>{
    assert.match(this.sql,/^(SELECT|WITH)\s/i);
    return {success:true,results:this.db.sqlite.prepare(this.sql).all(...this.args) as T[]};
  }
}

class TestDb {
  readonly sqlite=new DatabaseSync(":memory:");
  batches=0;
  failBatch=false;
  constructor(){
    for(const name of readdirSync("migrations").filter(x=>x.endsWith(".sql")).sort()){
      this.sqlite.exec(readFileSync("migrations/"+name,"utf8"));
    }
  }
  prepare(sql:string){return new Statement(this,sql);}
  async batch<T>(statements:Statement[]){
    this.batches++;
    if(this.failBatch)throw new Error("test DB failure");
    assert.equal(statements.length,11);
    this.sqlite.exec("BEGIN");
    try{
      const rows=await Promise.all(statements.map(s=>s.all<T>()));
      this.sqlite.exec("COMMIT");
      return rows;
    }catch(error){this.sqlite.exec("ROLLBACK");throw error;}
  }
  run(sql:string,...args:SQLInputValue[]){this.sqlite.prepare(sql).run(...args);}
  snapshot(){
    const tables=this.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
    return JSON.stringify(tables.map(({name})=>[name,this.sqlite.prepare('SELECT * FROM "'+String(name).replace(/"/g,'""')+'"').all()]));
  }
}

function fixture(){
  const db=new TestDb();
  for(const [id,role] of [["system","admin"],["manager","user"],["member","user"],["other","user"]]){
    db.run("INSERT INTO users(id,display_name,system_role,created_at,updated_at) VALUES(?,?,?,?,?)",id,"synthetic auth identity",role,stamp,stamp);
  }
  for(const id of ["g1","g2","empty"]){
    db.run("INSERT INTO groups(id,name,starting_points,return_points,chip_rate,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",id,id==="g1"?"三麻仲間":id,35000,40000,5,stamp,stamp);
  }
  for(const [g,u,role] of [["g1","manager","group_admin"],["g1","member","member"],["g2","other","member"]]){
    db.run("INSERT INTO group_memberships(group_id,user_id,role,created_at,updated_at) VALUES(?,?,?,?,?)",g,u,role,stamp,stamp);
  }
  for(const id of ["p1","p2","p3","p4","inactive","outside"]){
    db.run("INSERT INTO players(id,display_name,created_at,updated_at) VALUES(?,?,?,?)",id,id==="p1"?"試験プレイヤー":id,stamp,stamp);
  }
  for(const [p,active] of [["p1",1],["p2",1],["p3",1],["inactive",0]] as const){
    db.run("INSERT INTO group_players(group_id,player_id,active) VALUES('g1',?,?)",p,active);
  }
  db.run("UPDATE group_players SET user_id='member' WHERE group_id='g1' AND player_id='p1'");
  db.run("INSERT INTO group_players(group_id,player_id,active) VALUES('g2','outside',1)");
  for(const [id,g,status,count,rate] of [["s3","g1","finalized",3,5],["s4","g1","active",4,9],["s-other","g2","finalized",3,5]] as const){
    db.run("INSERT INTO sessions(id,group_id,session_date,started_at,ended_at,status,note,starting_points,return_points,chip_rate,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",id,g,"2026-01-01",stamp,status==="finalized"?stamp:null,status,id==="s-other"?"outside note":"メモ",35000,40000,rate,stamp,stamp);
    const segment="seg-"+id;
    db.run("INSERT INTO participant_segments(id,session_id,sequence) VALUES(?,?,1)",segment,id);
    const people=g==="g1"?["p1","p2","p3","p4"].slice(0,count):["outside"];
    for(let j=0;j<people.length;j++)db.run("INSERT INTO segment_players(segment_id,player_id,seat_order) VALUES(?,?,?)",segment,people[j],j+1);
    db.run("INSERT INTO games(id,session_id,segment_id,sequence,played_at) VALUES(?,?,?,1,?)","game-"+id,id,segment,stamp);
    const scores=count===4?[10,0,-5,-5]:[10,10,-20];
    for(let j=0;j<people.length;j++){
      db.run("INSERT INTO game_results(game_id,player_id,rank,score_point,placement,is_last) VALUES(?,?,?,?,?,?)","game-"+id,people[j],j+1,g==="g2"?0:scores[j],count===4&&j===3?3:j+1,count===4?Number(j>=2):Number(j===people.length-1));
    }
  }
  db.run("INSERT INTO chip_results(session_id,player_id,chip_count) VALUES('s3','p1',2),('s3','p2',-1),('s3','p3',-1)");
  db.run("INSERT INTO game_tags(game_id,tag_order,type,player_id) VALUES('game-s3',1,'yakuman','p1'),('game-s4',1,'double-yakuman',NULL)");
  db.run("INSERT INTO session_participant_notes(session_id,player_id,note) VALUES('s3','p1','合成メモ')");
  return db;
}

async function cookie(db:TestDb,user:string){
  const row=db.sqlite.prepare("SELECT auth_version FROM users WHERE id=?").get(user);
  const enc=new TextEncoder();
  const payload=Buffer.from(JSON.stringify({userId:user,exp:Math.floor(Date.now()/1000)+3600,authVersion:row?.auth_version})).toString("base64url");
  const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=Buffer.from(await crypto.subtle.sign("HMAC",key,enc.encode(payload))).toString("base64url");
  return "mahjong_session="+payload+"."+sig;
}
async function get(db:TestDb,group:string,user?:string){
  const headers=user?{cookie:await cookie(db,user)}:undefined;
  const env={DB:db,AUTH_SESSION_SECRET:secret} as unknown as Parameters<typeof worker.fetch>[1];
  return worker.fetch(new Request("https://example.test/api/groups/"+encodeURIComponent(group)+"/export",{headers}),env);
}

test("A1: System Admin, Group Admin and Member download the same scoped UTF-8 data",async()=>{
  const db=fixture();
  try{
    const before=db.snapshot();
    let first:unknown;
    for(const user of ["system","manager","member"]){
      const response=await get(db,"g1",user);
      assert.equal(response.status,200);
      assert.match(response.headers.get("content-type")??"",/application\/json; charset=utf-8/);
      assert.equal(response.headers.get("cache-control"),"no-store");
      assert.match(response.headers.get("content-disposition")??"",/^attachment/);
      const data=await response.json() as Record<string,unknown>;
      assert.equal(data.schemaVersion,1);
      assert.ok(Number.isFinite(Date.parse(String(data.exportedAt))));
      assert.equal((data.group as Row).name,"三麻仲間");
      delete data.exportedAt;
      if(first)assert.deepEqual(data,first);else first=data;
    }
    assert.equal(db.batches,3);
    assert.equal(db.snapshot(),before);
  }finally{db.sqlite.close();}
});

test("A2: preserve stored IDs, 3/4-player games, tied placements, chips, rules and historical players",async()=>{
  const db=fixture();
  try{
    const response=await get(db,"g1","member");
    assert.equal(response.status,200);
    const data=await response.json() as {counts:Record<string,number>;players:Row[];groupPlayers:Row[];sessions:Row[];participantSegments:Row[];segmentPlayers:Row[];games:Row[];gameResults:Row[];chipResults:Row[];gameTags:Row[];sessionParticipantNotes:Row[];group:Row};
    for(const [name,count] of Object.entries(data.counts)){
      assert.equal(count,name==="group"?1:(data[name as keyof typeof data] as Row[]).length);
    }
    assert.deepEqual(data.players.map(p=>p.id),["inactive","p1","p2","p3","p4"]);
    assert.equal(data.groupPlayers.find(p=>p.player_id==="inactive")?.active,0);
    assert.equal(data.groupPlayers.some(p=>p.player_id==="p4"),false);
    assert.deepEqual(data.sessions.map(s=>[s.id,s.status,s.chip_rate,s.ended_at]),[["s3","finalized",5,stamp],["s4","active",9,null]]);
    assert.deepEqual(data.segmentPlayers.filter(p=>p.segment_id==="seg-s3").map(p=>p.player_id),["p1","p2","p3"]);
    assert.deepEqual(data.segmentPlayers.filter(p=>p.segment_id==="seg-s4").map(p=>p.player_id),["p1","p2","p3","p4"]);
    assert.deepEqual(data.gameResults.filter(r=>r.game_id==="game-s4").map(r=>[r.rank,r.score_point,r.placement,r.is_last]),[[1,10,1,0],[2,0,2,0],[3,-5,3,1],[4,-5,3,1]]);
    assert.deepEqual(data.chipResults.map(r=>[r.session_id,r.player_id,r.chip_count]),[["s3","p1",2],["s3","p2",-1],["s3","p3",-1]]);
    assert.equal(data.gameTags.find(r=>r.game_id==="game-s4")?.player_id,null);
    assert.equal(data.sessionParticipantNotes[0].note,"合成メモ");
  }finally{db.sqlite.close();}
});

test("A1: empty group is valid; nonexistent group is not",async()=>{
  const db=fixture();
  try{
    const response=await get(db,"empty","system");
    assert.equal(response.status,200);
    const data=await response.json() as {counts:Record<string,number>};
    assert.equal(data.counts.group,1);
    for(const [key,count] of Object.entries(data.counts))if(key!=="group")assert.equal(count,0);
    assert.equal((await get(db,"missing","system")).status,404);
  }finally{db.sqlite.close();}
});

test("A3: reject anonymous and unauthorized groups; omit auth identities and unrelated rows",async()=>{
  const db=fixture();
  try{
    assert.equal((await get(db,"g1")).status,401);
    assert.equal((await get(db,"g1","other")).status,403);
    assert.equal((await get(db,"g2","member")).status,403);
    assert.equal(db.batches,0);
    const response=await get(db,"g1","member");
    assert.equal(response.status,200);
    const raw=await response.text();
    assert.doesNotMatch(raw,/user_id|auth_version|group_memberships|external_identities|passkey_credentials|synthetic auth identity|outside|s-other/);
    assert.deepEqual(Object.keys(JSON.parse(raw).players[0]).sort(),["created_at","display_name","id","updated_at"]);
    assert.deepEqual(Object.keys(JSON.parse(raw).groupPlayers[0]).sort(),["active","group_id","player_id"]);
  }finally{db.sqlite.close();}
});

test("A4: DB failures and broken references never produce a download",async()=>{
  const db=fixture();
  try{
    db.failBatch=true;
    let response=await get(db,"g1","member");
    assert.equal(response.status,503);
    assert.equal(response.headers.get("content-disposition"),null);
    const error=await response.json() as {error:{code:string;message:string}};
    assert.equal(error.error.code,"group_export_db");
    assert.doesNotMatch(JSON.stringify(error),/test DB failure/);
    db.failBatch=false;
    // Deliberately corrupt a cross-session reference using only synthetic fixture.
    db.run("UPDATE games SET segment_id='seg-s-other' WHERE id='game-s3'");
    response=await get(db,"g1","member");
    assert.equal(response.status,503);
    assert.equal(response.headers.get("content-disposition"),null);
    const integrity=await response.json() as {error:{code:string}};
    assert.equal(integrity.error.code,"group_export_integrity");
  }finally{db.sqlite.close();}
});

test("A4: existing Home D1 download uses busy guard and no admin-only condition",()=>{
  const source=readFileSync("src/App.tsx","utf8");
  assert.match(source,/if\(!group\|\|isBusy\)return;/);
  assert.match(source,/disabled=\{isBusy\} onClick=\{\(\)=>void exportGroupJson\(\)\}>JSONダウンロード/);
  assert.match(source,/if\(!response\.ok\)\{/);
  assert.match(source,/EXPORT-DB/);
  assert.match(source,/EXPORT-SAVE/);
  assert.match(source,/バックアップ復元/);
});

test("D1 compound SELECT regression: each of six reference sources contributes only its own Group players",async()=>{
  const db=fixture();
  try{
    for(const id of ["only-member","only-segment","only-result","only-chip","only-tag","only-note"]){
      db.run("INSERT INTO players(id,display_name,created_at,updated_at) VALUES(?,?,?,?)",id,id,stamp,stamp);
    }
    db.run("INSERT INTO group_players(group_id,player_id,active) VALUES('g1','only-member',0)");
    db.run("INSERT INTO segment_players(segment_id,player_id,seat_order) VALUES('seg-s3','only-segment',4)");
    db.run("INSERT INTO game_results(game_id,player_id,rank,score_point,placement,is_last) VALUES('game-s3','only-result',4,0,NULL,0)");
    db.run("INSERT INTO chip_results(session_id,player_id,chip_count) VALUES('s3','only-chip',0)");
    db.run("INSERT INTO game_tags(game_id,tag_order,type,player_id) VALUES('game-s3',2,'yakuman','only-tag')");
    db.run("INSERT INTO session_participant_notes(session_id,player_id,note) VALUES('s3','only-note','historical')");
    const before=db.snapshot();
    const response=await get(db,"g1","member");
    assert.equal(response.status,200);
    const data=await response.json() as {players:{id:string}[]};
    assert.deepEqual(data.players.map(p=>p.id),["inactive","only-chip","only-member","only-note","only-result","only-segment","only-tag","p1","p2","p3","p4"]);
    assert.equal(db.snapshot(),before);
    assert.equal(db.batches,1);
  }finally{db.sqlite.close();}
});
