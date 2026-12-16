import { useEffect, useMemo, useState } from "react";
import type { AnalysisActivity, AnalysisCountedStats, AnalysisFormat, AnalysisMember, AnalysisStats, ExtendedPlayerAnalysis, PlayerPerformanceAnalysis, PlayerPerformanceDetailAggregate } from "../application/use-cases";
import { derivePlayerPerformanceDetailMetrics } from "../application/use-cases/player-performance-detail-metrics";
import { Button } from "./ui";
import { AnalysisTrendChart } from "./analysis-trend-chart";
import "./player-performance-detail.css";

type PerformancePeriod="all"|"year"|"month";

interface Props {
  readonly players:readonly {id:string;displayName:string}[];
  readonly groupId:string;
  readonly playerId:string;
  readonly playerName:string;
  readonly initialPeriod:PerformancePeriod;
  readonly initialYear:number;
  readonly initialMonth:number;
  readonly onBack:()=>void;
}

const formatScore=(value:number)=>`${value>0?"+":""}${value}`;
const formatDecimal=(value:number)=>`${value>0?"+":""}${value.toFixed(1)}`;
const formatPercent=(value:number)=>`${Number.isInteger(value)?value.toFixed(0):value.toFixed(1)}%`;
const numberClass=(value:number)=>value<0?"number--negative":"";
const placementColors=["#176b57","#6f9b8d","#c09a61","#a24b42"] as const;

export function PlayerPerformanceDetail({players,groupId,playerId,playerName,initialPeriod,initialYear,initialMonth,onBack}:Props){
  const [period,setPeriod]=useState<PerformancePeriod>(initialPeriod);
  const [year,setYear]=useState(initialYear);
  const [month,setMonth]=useState(initialMonth);
  const [aggregate,setAggregate]=useState<PlayerPerformanceDetailAggregate|null>(null);
  const [isLoading,setIsLoading]=useState(true);
  const [loadFailed,setLoadFailed]=useState(false);
  const [reloadToken,setReloadToken]=useState(0);

  useEffect(()=>{
    let cancelled=false;
    const load=async()=>{
      setIsLoading(true);setLoadFailed(false);
      try{
        const params=new URLSearchParams();
        if(period!=="all"){params.set("year",String(year));if(period==="month")params.set("month",String(month));}
        const response=await fetch(`/api/groups/${encodeURIComponent(groupId)}/players/${encodeURIComponent(playerId)}/performance-detail${params.size?"?"+params.toString():""}`);
        if(!response.ok)throw new Error("player-performance-detail");
        const payload=await response.json() as {performance:PlayerPerformanceDetailAggregate};
        if(!cancelled)setAggregate(payload.performance);
      }catch{
        if(!cancelled)setLoadFailed(true);
      }finally{
        if(!cancelled)setIsLoading(false);
      }
    };
    void load();
    return()=>{cancelled=true;};
  },[groupId,playerId,period,year,month,reloadToken]);

  const metrics=useMemo(()=>aggregate?derivePlayerPerformanceDetailMetrics(aggregate):null,[aggregate]);
  const donutBackground=useMemo(()=>{
    if(!metrics||!aggregate||aggregate.gameCount===0)return undefined;
    let cursor=0;
    const slices=metrics.placements.filter(item=>item.count>0).map(item=>{
      const start=cursor;
      cursor+=item.rate;
      return `${placementColors[item.placement-1]} ${start}% ${cursor}%`;
    });
    return `conic-gradient(${slices.join(",")})`;
  },[aggregate,metrics]);
  const periodLabel=period==="all"?"通算":period==="year"?`${year}年`:`${year}年${month}月`;

  return <section className="session-setup player-performance-detail">
    <button className="player-performance-detail__back" type="button" onClick={onBack}>← 成績へ戻る</button>
    <p className="screen-eyebrow">PLAYER PERFORMANCE</p>
    <h1>{playerName}</h1>
    <p className="player-performance-detail__period-label">{periodLabel}</p>

    <div className="period-controls">
      <div className="period-tabs">{(["all","year","month"] as const).map(value=><button key={value} type="button" className={period===value?"tag-toggle tag-toggle--active":"tag-toggle"} onClick={()=>setPeriod(value)}>{value==="all"?"通算":value==="year"?"年間":"月間"}</button>)}</div>
      {period!=="all"?<div className="period-selectors"><select aria-label="個人成績の年" value={year} onChange={event=>setYear(Number(event.target.value))}>{Array.from({length:6},(_,index)=>new Date().getFullYear()-index).map(value=><option key={value} value={value}>{value}年</option>)}</select>{period==="month"?<select aria-label="個人成績の月" value={month} onChange={event=>setMonth(Number(event.target.value))}>{Array.from({length:12},(_,index)=>index+1).map(value=><option key={value} value={value}>{value}月</option>)}</select>:null}</div>:null}
    </div>

    {isLoading&&!aggregate?<p className="empty-hint">個人成績を読み込んでいます…</p>:loadFailed?<div className="read-retry"><p className="empty-hint">個人成績を読み込めませんでした。</p><Button variant="secondary" onClick={()=>setReloadToken(value=>value+1)}>再読み込み</Button></div>:aggregate&&metrics?<>
      <div className="player-performance-detail__summary" aria-label="個人成績サマリー">
        <div className="analysis-primary"><span>最終pt</span><strong className={pointTone(aggregate.finalPointTotal)}>{formatScore(aggregate.finalPointTotal)}</strong></div>
        <div><span>麻雀pt</span><strong className={pointTone(aggregate.mahjongPointTotal)}>{formatScore(aggregate.mahjongPointTotal)}</strong></div>
        <div><span>チップ</span><strong className={numberClass(aggregate.chipCountTotal)}>{formatScore(aggregate.chipCountTotal)}枚</strong></div>
        <div><span>チップ換算</span><strong className={pointTone(aggregate.chipPointTotal)}>{formatScore(aggregate.chipPointTotal)}pt</strong></div>
      </div>

      <div className="player-performance-detail__counts">
        <span>半荘 <strong>{aggregate.gameCount}</strong></span>
        <span>Session <strong>{aggregate.sessionCount}</strong></span>
      </div>

      <div className="player-performance-detail__metrics">
        <div><span>平均pt</span><strong className={pointTone(metrics.averageScorePoint)}>{formatDecimal(metrics.averageScorePoint)}</strong></div>
        <div><span>平均順位</span><strong>{aggregate.gameCount===0?"—":`${metrics.averagePlacement.toFixed(2)}位`}</strong></div>
        <div><span>半荘勝率</span><strong>{formatPercent(metrics.gameWinRate)}</strong><small>{aggregate.firstPlaceCount}/{aggregate.gameCount}</small></div>
        <div><span>ラス率</span><strong>{formatPercent(metrics.lastPlaceRate)}</strong><small>{aggregate.lastPlaceCount}/{aggregate.gameCount}</small></div>
        <div><span>Session勝率</span><strong>{formatPercent(metrics.sessionWinRate)}</strong><small>{aggregate.sessionFirstPlaceCount}/{aggregate.sessionCount}</small></div>
      </div>

      <section className="player-performance-detail__distribution" aria-labelledby="placement-distribution-title">
        <div className="player-performance-detail__section-head"><div><p className="screen-eyebrow">PLACEMENT</p><h2 id="placement-distribution-title">順位分布</h2></div><span>{aggregate.gameCount}半荘</span></div>
        {aggregate.gameCount===0?<p className="empty-hint">この期間の半荘データはありません。</p>:<div className="player-performance-detail__distribution-body">
          <div className="placement-donut" role="img" aria-label={`順位分布。${metrics.placements.map(item=>`${item.placement}位${item.count}回`).join("、")}`} style={{background:donutBackground}}><div className="placement-donut__center"><strong>{aggregate.gameCount}</strong><span>半荘</span></div></div>
          <div className="placement-legend">{metrics.placements.map(item=><div className="placement-legend__row" key={item.placement}><span className={`placement-legend__dot placement-legend__dot--${item.placement}`} aria-hidden="true"/><strong>{item.placement}位</strong><span>{item.count}回</span><span>{formatPercent(item.rate)}</span></div>)}</div>
        </div>}
      </section>
    </>:null}
    <PlayerAnalysis players={players} playerName={playerName} groupId={groupId} playerId={playerId} period={period} year={year} month={month}/>
  </section>;
}

const analysisNames=["成績推移","直近成績","参加形式別成績","安定性・最高最低記録","Session内傾向","順位別収支","参加メンバー・組み合わせ","活動頻度","プレイヤー比較"];
const decimal=(n:number|null)=>n===null?"—":formatDecimal(n);
const pointTone=(n:number|null)=>n===null||n===0?"":n>0?"analysis-positive":"analysis-negative";
const pointDecimal=(n:number|null)=>n===null?"—":formatDecimal(n)+"pt";
const neutralDecimal=(n:number|null)=>n===null?"—":n.toFixed(1);
const rate=(n:number,d:number)=>d?formatPercent(n/d*100):"—";
const ratio=(n:number,d:number)=>d?rate(n,d)+" ("+n+"/"+d+")":"—";
function AnalysisTable({rows,mode="recent"}:{rows:{label:string;stats:AnalysisStats}[];mode?:"recent"|"format"|"stage"}){
  const scale=Math.max(1,...rows.map(r=>Math.abs(r.stats.average??0)));
  return <div className="analysis-rows">{rows.map(({label,stats:s})=><div className={"analysis-stat"+(label==="ラス直後"?" analysis-after-last":"")} key={label}><strong>{label} · {s.count}半荘</strong><dl>
    <div className="analysis-primary"><dt>平均pt</dt><dd className={pointTone(s.average)}>{pointDecimal(s.average)}</dd></div>
    <div className={mode==="recent"?"analysis-primary":""}><dt>平均順位</dt><dd>{s.averagePlacement===null?"—":s.averagePlacement.toFixed(2)+"位"}</dd></div>
    <div><dt>麻雀pt</dt><dd className={pointTone(s.count?s.points:null)}>{s.count?formatScore(s.points)+"pt":"—"}</dd></div>
    <div><dt>トップ率</dt><dd>{ratio(s.topCount,s.count)}</dd></div>
    <div className={label==="ラス直後"?"analysis-primary":""}><dt>ラス率</dt><dd>{ratio(s.lastCount,s.count)}</dd></div>
  </dl>{mode==="stage"&&label!=="ラス直後"&&s.average!==null?<div className="analysis-diverging" role="img" aria-label={"平均麻雀pt "+pointDecimal(s.average)}><span className={pointTone(s.average)} style={{left:s.average<0?(50-Math.abs(s.average)/scale*50)+"%":"50%",width:Math.abs(s.average)/scale*50+"%"}}/></div>:null}</div>)}</div>;
}
function Trend({data}:{data:PlayerPerformanceAnalysis}){
  const points=data.trend.points;
  if(!points.length)return <p>対象データなし</p>;
  const series=[{id:"mahjong",label:"麻雀pt",values:points.map(p=>p.mahjong),emphasis:data.format!=="all"},
    ...(data.format==="all"?[{id:"chip",label:"チップ換算pt",values:points.map(p=>p.chip),emphasis:false},{id:"final",label:"最終pt",values:points.map(p=>p.final),emphasis:true}]:[])];
  const unit=data.trend.unit==="session"?"Session（日付）":data.trend.unit==="month"?"月別":data.trend.unit==="year"?"年別":"年グループ別";
  return <><AnalysisTrendChart series={series} labels={points.map(p=>p.label)} axisLabel={unit} ariaLabel="期首0からの累積得点推移"/>
    <p className="analysis-note">期首0 → {points.at(-1)?.label} {unit}終点</p>
    <details><summary>推移の数値一覧</summary><div className="analysis-rows">{points.map((p,i)=><div key={i} className="analysis-stat"><strong>{p.label}{data.trend.unit==="session"?"（"+(i+1)+"）":""}</strong><div>麻雀 {formatScore(p.mahjong)}pt{data.format==="all"?" / チップ "+(p.chip===null?"—":formatScore(p.chip)+"pt")+" / 最終 "+(p.final===null?"—":formatScore(p.final)+"pt"):""}</div></div>)}</div></details></>;
}
function PlayerAnalysis({players,playerName,groupId,playerId,period,year,month}:{players:readonly {id:string;displayName:string}[];playerName:string;groupId:string;playerId:string;period:PerformancePeriod;year:number;month:number}){
  const [format,setFormat]=useState<AnalysisFormat>("all");
  const [open,setOpen]=useState<number[]>([]);
  const [activated,setActivated]=useState(false);
  const [retry,setRetry]=useState(0);
  const [result,setResult]=useState<{key:string;data:PlayerPerformanceAnalysis|null;failed:boolean}|null>(null);
  const params=new URLSearchParams({format,extended:"1"});
  if(period!=="all"){params.set("year",String(year));if(period==="month")params.set("month",String(month));}
  const url="/api/groups/"+encodeURIComponent(groupId)+"/players/"+encodeURIComponent(playerId)+"/performance-analysis?"+params.toString();
  const key=url+"#"+retry;
  const [comparison,setComparison]=useState("");
  const [compareRetry,setCompareRetry]=useState(0);
  const [compareResult,setCompareResult]=useState<{key:string;data:PlayerPerformanceAnalysis|null;failed:boolean}|null>(null);
  const comparePlayer=players.find(p=>p.id===comparison&&p.id!==playerId);
  const compareUrl=comparePlayer?"/api/groups/"+encodeURIComponent(groupId)+"/players/"+encodeURIComponent(comparePlayer.id)+"/performance-analysis?"+params.toString():null;
  const compareKey=compareUrl?compareUrl+"#"+compareRetry:"";
  useEffect(()=>{
    if(!compareUrl)return;
    const controller=new AbortController();let cancelled=false;
    void (async()=>{try{
      const response=await fetch(compareUrl,{signal:controller.signal});
      if(!response.ok)throw new Error("comparison");
      const payload=await response.json() as {analysis:PlayerPerformanceAnalysis};
      if(!cancelled)setCompareResult({key:compareKey,data:payload.analysis,failed:false});
    }catch{if(!cancelled)setCompareResult({key:compareKey,data:null,failed:true});}})();
    return()=>{cancelled=true;controller.abort();};
  },[compareUrl,compareKey]);

  useEffect(()=>{
    if(!activated)return;
    const controller=new AbortController();let cancelled=false;
    void (async()=>{try{
      const response=await fetch(url,{signal:controller.signal});
      if(!response.ok)throw new Error("analysis");
      const payload=await response.json() as {analysis:PlayerPerformanceAnalysis};
      if(!cancelled)setResult({key,data:payload.analysis,failed:false});
    }catch{if(!cancelled)setResult({key,data:null,failed:true});}})();
    return()=>{cancelled=true;controller.abort();};
  },[activated,url,key]);
  const data=result?.key===key?result.data:null;
  const failed=result?.key===key&&result.failed;
  const toggle=(i:number)=>{setActivated(true);setOpen(old=>old.includes(i)?old.filter(v=>v!==i):[...old,i]);};
  return <section className="player-analysis" aria-label="詳細分析"><h2>詳細分析</h2><p className="analysis-note">形式選択は詳細分析のみ。上の個人成績は期間全体です。</p>
    <div className="analysis-formats">{(["all","3","4"] as const).map(f=><button type="button" key={f} aria-pressed={format===f} className={format===f?"tag-toggle tag-toggle--active":"tag-toggle"} onClick={()=>setFormat(f)}>{f==="all"?"全体":f==="3"?"3人":"4人回し"}</button>)}</div>
    {open.length>0&&!data&&!failed?<p role="status">詳細分析を読み込んでいます…</p>:null}
    {open.length>0&&failed?<div role="alert"><p>詳細分析を読み込めませんでした。</p><Button variant="secondary" onClick={()=>setRetry(v=>v+1)}>詳細分析を再読み込み</Button></div>:null}
    {analysisNames.map((name,i)=><section className="analysis-panel" key={name}><button className="analysis-toggle" type="button" aria-expanded={open.includes(i)} onClick={()=>toggle(i)}>{name}<span aria-hidden="true">{open.includes(i)?"−":"＋"}</span></button>
      {open.includes(i)&&data?<div className="analysis-content">
        {i===0?<Trend data={data}/>:i===1?<AnalysisTable rows={[{label:"選択期間全体",stats:data.overall},...data.recent.map(r=>({label:"直近"+r.limit+(r.stats.count<r.limit?"（母数不足）":""),stats:r.stats}))]}/>:
          i===2?<><AnalysisTable mode="format" rows={[{label:"3人",stats:data.formats.three},{label:"4人回し",stats:data.formats.four}]}/>{data.sessions?<div className="analysis-values"><div><span>プラスSession率</span><strong>{ratio(data.sessions.positiveCount,data.sessions.count)}</strong></div><div><span>平均チップ枚数 / Session</span><strong>{decimal(data.sessions.averageChip)}</strong></div></div>:<p className="analysis-note">チップとSession指標は全体のみ表示します。</p>}<p className="analysis-note">プラスSession率は最終ptが正の割合。Session勝率とは異なります。</p></>:
          i===3?<><div className="analysis-values">{[
            ["プラス半荘率",ratio(data.stability.positiveCount,data.overall.count)],["平均プラスpt",decimal(data.stability.averagePositive)],["平均マイナスpt",decimal(data.stability.averageNegative)],
            ["最高pt",data.stability.highest===null?"—":formatScore(data.stability.highest)],["最低pt",data.stability.lowest===null?"—":formatScore(data.stability.lowest)],
            ["得点標準偏差",neutralDecimal(data.stability.deviation)],["最大連続トップ",data.overall.count?data.stability.longestTop+"回":"—"],["最大連続ラス",data.overall.count?data.stability.longestLast+"回":"—"],
            ["最大ドローダウン",data.stability.drawdown===null?"—":data.stability.drawdown+"pt"]].map(([label,value])=><div key={label} className={label==="プラス半荘率"||label==="最大ドローダウン"?"analysis-primary":""}><span>{label}{label==="最大ドローダウン"?"（損失幅）":""}</span><strong className={["平均プラスpt","平均マイナスpt","最高pt","最低pt"].includes(label)?pointTone(value==="—"?null:Number(value)):""}>{value}</strong></div>)}</div><p className="analysis-note">連続記録は開催日をまたぎ、対象外形式を除いた本人の半荘順です。</p></>:
          i===4?<><AnalysisTable mode="stage" rows={[...data.stages.map((s,j)=>({label:["序盤","中盤","終盤"][j],stats:s})),{label:"ラス直後",stats:data.afterLast}]}/><p className="analysis-note">本人のSession内半荘順で3分割。疲労や実開始時刻を示すものではありません。</p></>:
          !data.extended?<p>追加分析を取得できませんでした。</p>:
          i===5?<PlacementAnalysis data={data.extended} count={data.overall.count}/>:
          i===6?<MemberAnalysis data={data.extended}/>:
          i===7?<ActivityAnalysis activity={data.extended.activity}/>:
          <div className="analysis-comparison"><label>比較対象<select aria-label="比較対象" value={comparePlayer?.id??""} onChange={e=>setComparison(e.target.value)}><option value="">選択してください</option>{players.filter(p=>p.id!==playerId).map(p=><option key={p.id} value={p.id}>{p.displayName}</option>)}</select></label>
            {comparePlayer?(compareResult?.key===compareKey&&compareResult.failed?<div role="alert">比較を読み込めませんでした。<Button variant="secondary" onClick={()=>setCompareRetry(v=>v+1)}>比較を再読み込み</Button></div>:compareResult?.key===compareKey&&compareResult.data?.extended?<Comparison left={data} right={compareResult.data} leftName={playerName} rightName={comparePlayer.displayName}/>:<p role="status">比較を読み込んでいます…</p>):null}</div>}
      </div>:null}
    </section>)}
  </section>;
}

function PlacementAnalysis({data,count}:{data:ExtendedPlayerAnalysis;count:number}){
  const connected=data.placements.filter(p=>p.placement<=2).reduce((sum,p)=>sum+p.stats.count,0);
  return <><div className="analysis-values"><div className="analysis-primary"><span>連対率</span><strong>{ratio(connected,count)}</strong></div><div><span>2位時のトップとの差（平均精算pt）</span><strong>{neutralDecimal(data.secondGap.average)}</strong><small>対象 {data.secondGap.count} / 欠測 {data.secondGap.missing}</small></div></div><div className="analysis-rows">{data.placements.map(p=><div key={p.placement} className="analysis-stat"><strong>{p.placement}位 · {p.stats.count}半荘</strong><dl><div><dt>構成比</dt><dd>{ratio(p.stats.count,count)}</dd></div><div className="analysis-primary"><dt>平均麻雀pt</dt><dd className={pointTone(p.stats.average)}>{pointDecimal(p.stats.average)}</dd></div><div><dt>累積麻雀pt</dt><dd className={pointTone(p.stats.count?p.stats.points:null)}>{p.stats.count?formatScore(p.stats.points)+"pt":"—"}</dd></div><div><dt>プラス率</dt><dd>{ratio(p.positiveCount,p.stats.count)}</dd></div></dl></div>)}</div><p className="analysis-note">差は麻雀精算ptであり、素点差・チップではありません。</p></>;
}
function MemberStats({label,stats:s}:{label:string;stats:AnalysisCountedStats}){
  return <div className="analysis-stat"><strong>{label} · <span className="analysis-count-emphasis">{s.count}半荘</span> / {s.sessionCount} Session</strong>{s.count<10?<small className="analysis-note">少数母数・参考</small>:null}<dl><div className="analysis-primary"><dt>平均麻雀pt</dt><dd className={pointTone(s.average)}>{pointDecimal(s.average)}</dd></div><div><dt>累積麻雀pt</dt><dd className={pointTone(s.count?s.points:null)}>{s.count?formatScore(s.points)+"pt":"—"}</dd></div><div><dt>トップ率</dt><dd>{ratio(s.topCount,s.count)}</dd></div><div><dt>ラス率</dt><dd>{ratio(s.lastCount,s.count)}</dd></div></dl></div>;
}
function MemberAnalysis({data}:{data:ExtendedPlayerAnalysis}){
  const labels=(members:AnalysisMember[])=>members.map(m=>m.name).join("・");
  return <><p className="analysis-note">保存済みの記録上の参加メンバー。同卓・休憩・支払額を示すものではありません。チップは含みません。</p>{!data.members.length?<p>対象データなし</p>:<details><summary>メンバー別（{data.members.length}人）</summary>{data.members.map(m=><details key={m.member.id} className="analysis-member"><summary>{m.member.name}</summary><MemberStats label="参加あり" stats={m.with}/><MemberStats label="参加なし" stats={m.without}/></details>)}</details>}{data.combinations.length?<details><summary>組み合わせ別（{data.combinations.length}組）</summary>{data.combinations.map(c=><MemberStats key={JSON.stringify(c.members.map(m=>m.id))} label={labels(c.members)} stats={c.stats}/>)}</details>:null}</>;
}
function ActivityAnalysis({activity:a}:{activity:AnalysisActivity|null}){
  if(!a)return <p>活動頻度は全体形式のみ表示します。</p>;
  const average=(n:number,d:number)=>d?neutralDecimal(n/d):"—";
  const rows=[["Group開催数",a.groupCount],["参加数",a.participantCount],["参加率",ratio(a.participantCount,a.groupCount)],["平均半荘 / 参加Session",neutralDecimal(a.averageGames)],["週平均参加数",average(a.participantCount,a.weeks)],["月平均参加数",average(a.participantCount,a.months)],["平均開催間隔（日）",neutralDecimal(a.groupIntervals.average)],["最長開催間隔（日）",a.groupIntervals.longest??"—"],["平均参加間隔（日）",neutralDecimal(a.participantIntervals.average)],["最長参加間隔（日）",a.participantIntervals.longest??"—"]];
  return <><p className="analysis-note">{a.from? a.from+"〜"+a.to+" / "+a.days+"日・"+a.weeks+"暦週・"+a.months+"暦月":"観測期間なし"}</p><div className="analysis-values">{rows.map(([label,value])=><div key={label} className={label==="参加率"||label==="参加数"?"analysis-primary":""}><span>{label}</span><strong>{value}</strong></div>)}</div><p className="analysis-note">週は月曜開始、部分週/月を含む。開催間隔 {a.groupIntervals.count}件、参加間隔 {a.participantIntervals.count}件。同日の別Sessionも数えます。</p><div className="analysis-weekdays">{a.byWeekday.map((n,i)=><div key={i}><span>{["月","火","水","木","金","土","日"][i]}</span><strong>{n}</strong></div>)}</div><details><summary>月別参加回数</summary>{a.byMonth.map(m=><div className="analysis-line" key={m.month}><span>{m.month}</span><strong>{m.count}回</strong></div>)}</details></>;
}
function Comparison({left,right,leftName,rightName}:{left:PlayerPerformanceAnalysis;right:PlayerPerformanceAnalysis;leftName:string;rightName:string}){
  const values=(a:PlayerPerformanceAnalysis)=>{
    const s=a.overall;return [s.count,a.extended?.sessionCount??"—",...([1,2,3,4].map(p=>ratio(a.extended?.placements.find(x=>x.placement===p)?.stats.count??0,s.count))),s.averagePlacement===null?"—":s.averagePlacement.toFixed(2),ratio(s.topCount,s.count),ratio(s.lastCount,s.count),decimal(s.average),s.average===null?"—":decimal(s.average*100)];
  };
  const l=values(left),r=values(right);
  return <><div className="analysis-compare-grid"><strong>指標</strong><strong>{leftName}</strong><strong>{rightName}</strong>{["半荘数","Session数","1位","2位","3位","4位","平均順位","トップ率","ラス率","平均麻雀pt","100半荘換算pt"].map((label,i)=><div className={"analysis-compare-row"+([6,9,10].includes(i)?" analysis-primary":"")} key={label}><span>{label}</span><span className={i>=9?pointTone(left.overall.average):""}>{l[i]}</span><span className={i>=9?pointTone(right.overall.average):""}>{r[i]}</span></div>)}</div><p className="analysis-note">100半荘換算は平均麻雀pt×100。{left.overall.count<10||right.overall.count<10?"少数母数・参考。":""}異なる参加条件から雀力を断定しません。</p></>;
}
