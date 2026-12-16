import assert from "node:assert/strict";
import test from "node:test";
import { calculateExtendedAnalysis, calculatePlayerAnalysis, type ExtendedGame, type ExtendedSession, parseAnalysisFilter, readPlayerPerformanceAnalysis, type AnalysisGame, type AnalysisSession } from "../src/worker/player-performance-analysis";

const all={year:null,month:null,format:"all"} as const;
const s=(id:string,date:string,chip=0,chipRate=5):AnalysisSession=>({id,date,startedAt:date+"T00:00:00Z",chip,chipRate});
const g=(session:AnalysisSession,sequence:number,points:number,format:number,placement:number,last=0,id=session.id+"-"+sequence):AnalysisGame=>({id,sessionId:session.id,date:session.date,startedAt:session.startedAt,sequence,points,format,placement,last});
const a=s("a","2026-01-01",2),b=s("b","2026-02-01",-1,2);
const games=[g(a,1,10,3,1),g(a,2,-8,4,3,1),g(a,3,0,3,2),g(a,4,-5,3,2,1),g(b,1,6,4,1)];
test("analysis independent expected values: mixed format, saved tied last, chip per Session, zero",()=>{
  const r=calculatePlayerAnalysis([...games].reverse(),[b,a],all);
  assert.deepEqual(r.overall,{count:5,points:3,average:.6,averagePlacement:1.8,topCount:2,lastCount:2});
  assert.deepEqual(r.recent.map(x=>[x.limit,x.stats.count,x.stats.points]),[[10,5,3],[30,5,3],[50,5,3]]);
  assert.deepEqual(r.trend,{unit:"month",points:[{label:"2026-01",mahjong:-3,chip:10,final:7},{label:"2026-02",mahjong:3,chip:8,final:11}]});
  assert.deepEqual(r.sessions,{count:2,positiveCount:2,averageChip:.5});
  assert.equal(r.stability.positiveCount,2);assert.equal(r.stability.negativeCount,2);
  assert.equal(r.stability.averagePositive,8);assert.equal(r.stability.averageNegative,-6.5);
  assert.equal(r.stability.highest,10);assert.equal(r.stability.lowest,-8);
  assert.equal(r.stability.longestTop,1);assert.equal(r.stability.longestLast,1);assert.equal(r.stability.drawdown,13);
  assert.ok(Math.abs((r.stability.deviation??0)-Math.sqrt(44.64))<1e-10);
  assert.deepEqual(r.stages.map(x=>[x.count,x.points]),[[3,8],[1,0],[1,-5]]);
  assert.equal(r.afterLast.count,1);assert.equal(r.afterLast.points,0);
  assert.equal(r.formats.three.points,5);assert.equal(r.formats.four.points,-2);
});
test("filter applied after original Session stages; no skipped predecessor or chip allocation",()=>{
  const r=calculatePlayerAnalysis(games,[a,b],{...all,format:"3"});
  assert.equal(r.overall.count,3);assert.equal(r.overall.points,5);
  assert.equal(r.sessions,null);assert.deepEqual(r.trend.points,[{label:"2026-01",mahjong:5,chip:null,final:null}]);
  assert.deepEqual(r.stages.map(x=>x.count),[1,1,1]);assert.equal(r.afterLast.count,0);
  assert.equal(r.formats.four.count,2);
});
test("empty, zero and single result distinguish missing from zero; chip-only participants",()=>{
  const empty=calculatePlayerAnalysis([],[],all);
  assert.equal(empty.overall.average,null);assert.equal(empty.stability.drawdown,null);
  assert.equal(empty.sessions?.averageChip,null);assert.equal(empty.trend.points.length,0);
  const r=calculatePlayerAnalysis([g(a,1,0,3,2,1)],[a,b],all);
  assert.equal(r.stability.deviation,0);assert.equal(r.stability.highest,0);assert.equal(r.stability.averagePositive,null);
  assert.equal(r.stability.averageNegative,null);assert.equal(r.stability.drawdown,0);
  assert.equal(r.sessions?.count,2);assert.equal(r.sessions?.positiveCount,1);
  assert.deepEqual(r.stages.map(x=>x.count),[1,0,0]);
});
test("recent limits, deterministic ties, cross-Session streak and peak drawdown",()=>{
  const c=s("c","2026-02-01"),v=Array.from({length:51},(_,i)=>g(c,i+1,i===0?-100:2,3,i===0?3:1,i===0?1:0));
  const r=calculatePlayerAnalysis([g(b,1,2,3,1),...v].reverse(),[c,b],all);
  assert.deepEqual(r.recent.map(x=>[x.stats.count,x.stats.points]),[[10,20],[30,60],[50,100]]);
  assert.equal(r.stability.longestTop,50);assert.equal(r.stability.drawdown,100);
  const same=calculatePlayerAnalysis([g(a,1,-2,3,3,1,"z"),g(a,1,4,3,1,0,"a")],[a],all);
  assert.equal(same.stability.drawdown,2);
});
test("all-time trend rolls up >120 months and >120 years, preserves final values",()=>{
  const sessions=Array.from({length:241},(_,i)=>s("s"+i,String(1700+i)+"-01-01",1,2));
  const values=sessions.map(x=>g(x,1,3,3,1));
  const r=calculatePlayerAnalysis(values,sessions,all);
  assert.equal(r.trend.unit,"years");assert.ok(r.trend.points.length<=120);
  assert.equal(r.trend.points.at(-1)?.mahjong,723);assert.equal(r.trend.points.at(-1)?.final,1205);
  const two=calculatePlayerAnalysis([g(sessions[0],1,1,3,1),g(sessions[11],1,2,3,1)],[sessions[0],sessions[11]],all);
  assert.equal(two.trend.unit,"year");assert.equal(two.trend.points.at(-1)?.mahjong,3);
  const month=calculatePlayerAnalysis(games.slice(0,4),[a],{year:"2026",month:"1",format:"all"});
  assert.equal(month.trend.unit,"session");assert.equal(month.trend.points[0].label,"2026-01-01");
});
test("period validation and two bound SELECT statements, no per-game query",async()=>{
  for(const query of ["year=","year=26","month=1","year=2026&month=13","format=2","format="])assert.equal(parseAnalysisFilter(new URLSearchParams(query)),null);
  const filter=parseAnalysisFilter(new URLSearchParams("year=2026&month=1&format=4"));
  assert.deepEqual(filter,{year:"2026",month:"1",format:"4"});
  const prepared:{sql:string;binds:unknown[]}[]=[];let batches=0;
  const db={prepare(sql:string){const statement={sql,binds:[] as unknown[]};prepared.push(statement);return {bind(...binds:unknown[]){statement.binds=binds;return statement;}};},batch(statements:unknown[]){batches++;assert.equal(statements.length,2);return Promise.resolve([{success:true,results:games.slice(0,4)},{success:true,results:[a]}]);}} as unknown as D1Database;
  const r=await readPlayerPerformanceAnalysis(db,"group","player",filter!);
  assert.equal(r.overall.count,1);assert.equal(batches,1);assert.equal(prepared.length,2);
  for(const p of prepared){assert.match(p.sql,/s.group_id=\?/);assert.match(p.sql,/s.status='finalized'/);assert.deepEqual(p.binds.slice(0,4),["group","2026","01","player"]);}
  assert.throws(()=>calculatePlayerAnalysis([games[0],games[0]],[a],all),/integrity/);
});

const extendedGame=(game:AnalysisGame,otherIds:string[],top:number|null=20):ExtendedGame=>({...game,segmentIds:["self",...otherIds],members:[{id:"self",name:"Synthetic self",points:game.points,placement:game.placement},...otherIds.map((id,i)=>({id,name:"Synthetic "+id,points:top??0,placement:i===0&&top!==null&&game.placement!==1?1:3}))]});
test("#376 rank buckets, saved top gap, combinations, absent member, distinct Sessions, observed zero month",()=>{
  const x=s("x","2026-01-01"),y=s("y","2026-01-01"),z=s("z","2026-03-02"),other=s("other","2026-03-08");
  const sessions:ExtendedSession[]=[{...x,participated:1},{...y,participated:1},{...z,participated:1},{...other,participated:0}];
  const values=[extendedGame(g(x,1,10,3,1),["b","a"]),extendedGame(g(x,2,0,3,2,1),["a","b"],20),extendedGame(g(y,1,-4,4,2),["a","b","c"],null),extendedGame(g(z,1,-6,3,3,1),["c","b"])];
  const result=calculateExtendedAnalysis(values,sessions,all,"self");
  assert.deepEqual(result.placements.map(p=>[p.stats.count,p.stats.points,p.positiveCount]),[[1,10,1],[2,-4,0],[1,-6,0],[0,0,0]]);
  assert.deepEqual(result.secondGap,{count:1,missing:1,average:20});
  assert.equal(result.sessionCount,3);
  assert.equal(result.combinations.reduce((sum,c)=>sum+c.stats.count,0),4);
  assert.deepEqual(result.combinations[0].members.map(m=>m.id),["a","b"]);assert.equal(result.combinations[0].stats.sessionCount,1);
  const member=result.members.find(m=>m.member.id==="c")!;
  assert.deepEqual([member.with.count,member.with.points,member.with.sessionCount,member.without.count,member.without.points],[2,-10,2,2,10]);
  const activity=result.activity!;
  assert.deepEqual([activity.groupCount,activity.participantCount,activity.days,activity.weeks,activity.months],[4,3,67,10,3]);
  assert.deepEqual(activity.byMonth,[{month:"2026-01",count:2},{month:"2026-02",count:0},{month:"2026-03",count:1}]);
  assert.deepEqual(activity.byWeekday,[1,0,0,2,0,0,0]);
  assert.deepEqual(activity.groupIntervals,{count:3,average:66/3,longest:60});
  assert.deepEqual(activity.participantIntervals,{count:2,average:30,longest:60});
  const filtered=calculateExtendedAnalysis(values,sessions,{...all,format:"4"},"self");
  assert.equal(filtered.activity,null);assert.equal(filtered.sessionCount,1);assert.equal(filtered.combinations.length,1);
  assert.equal(filtered.placements[1].stats.points,-4);
  const empty=calculateExtendedAnalysis([],[],all,"self");assert.equal(empty.activity?.from,null);assert.equal(empty.activity?.groupCount,0);assert.equal(empty.secondGap.average,null);
  assert.throws(()=>calculateExtendedAnalysis([{...values[0],segmentIds:["self","a","outside"]}],sessions,all,"self"),/member_integrity/);
});
test("#376 opt-in preserves legacy DTO and uses two bound reads",async()=>{
  const game=extendedGame(g(a,1,10,3,1),["a","b"]);
  const {members,segmentIds,...plain}=game;
  const calls:{sql:string;bindings:unknown[]}[]=[];
  const db={prepare(sql:string){const p={sql,bindings:[] as unknown[]};calls.push(p);return {bind(...values:unknown[]){p.bindings=values;return p;}};},
    batch(statements:unknown[]){assert.equal(statements.length,2);return Promise.resolve([{success:true,results:[{...plain,memberJson:JSON.stringify(members),segmentJson:JSON.stringify(segmentIds)}]},{success:true,results:[{...a,participated:1},{...b,participated:0}]}]);}} as unknown as D1Database;
  const result=await readPlayerPerformanceAnalysis(db,"group","self",all,true);
  assert.equal(calls.length,2);assert.deepEqual(calls[0].bindings,["group","group","self"]);assert.deepEqual(calls[1].bindings,["group","self","self"]);
  assert.equal(result.overall.points,10);assert.equal(result.sessions?.count,1);assert.equal(result.extended?.activity?.groupCount,2);
  assert.equal(result.extended?.members.length,2);
  assert.match(calls[0].sql,/gp.group_id=\?/);assert.match(calls[0].sql,/json_group_array/);
  assert.ok(!JSON.stringify(result.extended).includes("memberJson"));
});
