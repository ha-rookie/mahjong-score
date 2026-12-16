import { useEffect, useMemo, useState } from "react";
import type { AnalysisFormat, AnalysisStats, PlayerPerformanceAnalysis, PlayerPerformanceDetailAggregate } from "../application/use-cases";
import { derivePlayerPerformanceDetailMetrics } from "../application/use-cases/player-performance-detail-metrics";
import { Button } from "./ui";
import "./player-performance-detail.css";

type PerformancePeriod="all"|"year"|"month";

interface Props {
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

export function PlayerPerformanceDetail({groupId,playerId,playerName,initialPeriod,initialYear,initialMonth,onBack}:Props){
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
        <div><span>最終pt</span><strong className={numberClass(aggregate.finalPointTotal)}>{formatScore(aggregate.finalPointTotal)}</strong></div>
        <div><span>麻雀pt</span><strong className={numberClass(aggregate.mahjongPointTotal)}>{formatScore(aggregate.mahjongPointTotal)}</strong></div>
        <div><span>チップ</span><strong className={numberClass(aggregate.chipCountTotal)}>{formatScore(aggregate.chipCountTotal)}枚</strong></div>
        <div><span>チップ換算</span><strong className={numberClass(aggregate.chipPointTotal)}>{formatScore(aggregate.chipPointTotal)}pt</strong></div>
      </div>

      <div className="player-performance-detail__counts">
        <span>半荘 <strong>{aggregate.gameCount}</strong></span>
        <span>Session <strong>{aggregate.sessionCount}</strong></span>
      </div>

      <div className="player-performance-detail__metrics">
        <div><span>平均pt</span><strong className={numberClass(metrics.averageScorePoint)}>{formatDecimal(metrics.averageScorePoint)}</strong></div>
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
    <PlayerAnalysis groupId={groupId} playerId={playerId} period={period} year={year} month={month}/>
  </section>;
}

const analysisNames=["成績推移","直近成績","参加形式別成績","安定性・最高最低記録","Session内傾向"];
const decimal=(n:number|null)=>n===null?"—":formatDecimal(n);
const rate=(n:number,d:number)=>d?formatPercent(n/d*100):"—";
const ratio=(n:number,d:number)=>d?rate(n,d)+" ("+n+"/"+d+")":"—";
function AnalysisTable({rows}:{rows:{label:string;stats:AnalysisStats}[]}){
  return <div className="analysis-rows">{rows.map(({label,stats:s})=><div className="analysis-stat" key={label}><strong>{label} · {s.count}半荘</strong><dl><div><dt>平均pt</dt><dd>{decimal(s.average)}</dd></div><div><dt>麻雀pt</dt><dd>{s.count?formatScore(s.points):"—"}</dd></div><div><dt>トップ率</dt><dd>{ratio(s.topCount,s.count)}</dd></div><div><dt>ラス率</dt><dd>{ratio(s.lastCount,s.count)}</dd></div><div><dt>平均順位</dt><dd>{s.averagePlacement===null?"—":s.averagePlacement.toFixed(2)}</dd></div></dl></div>)}</div>;
}
function Trend({data}:{data:PlayerPerformanceAnalysis}){
  const points=data.trend.points;
  if(!points.length)return <p>対象データなし</p>;
  const series=[{label:"麻雀pt",color:"#176b57",dash:"",values:points.map(p=>p.mahjong)},
    ...(data.format==="all"?[{label:"チップ換算pt",color:"#a3692d",dash:"5 3",values:points.map(p=>p.chip??0)},{label:"最終pt",color:"#496fa5",dash:"2 3",values:points.map(p=>p.final??0)}]:[])];
  const values=series.flatMap(s=>s.values),lo=Math.min(0,...values),hi=Math.max(0,...values),y=(n:number)=>12+116*(hi-n)/Math.max(1,hi-lo);
  const x=(i:number)=>12+256*i/points.length;
  return <><svg className="analysis-trend" viewBox="0 0 280 146" role="img" aria-label="期首0からの累積得点推移"><line x1="12" x2="268" y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".3"/>
    {series.map(s=><polyline key={s.label} fill="none" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash} points={[0,...s.values].map((v,i)=>x(i)+","+y(v)).join(" ")}/>)}</svg>
    <p className="analysis-note">期首0 → {points.at(-1)?.label} {data.trend.unit==="session"?"Session別":data.trend.unit==="month"?"月別":data.trend.unit==="year"?"年別":"年グループ別"}終点</p>
    <div className="analysis-values">{series.map(s=><div key={s.label}><span>{s.label}</span><strong>{formatScore(s.values.at(-1)??0)}pt</strong></div>)}</div>
    <details><summary>推移の数値一覧</summary><div className="analysis-rows">{points.map((p,i)=><div key={i} className="analysis-stat"><strong>{p.label}{data.trend.unit==="session"?"（"+(i+1)+"）":""}</strong><div>麻雀 {formatScore(p.mahjong)}pt{p.chip!==null?" / チップ "+formatScore(p.chip)+"pt / 最終 "+formatScore(p.final??0)+"pt":""}</div></div>)}</div></details></>;
}
function PlayerAnalysis({groupId,playerId,period,year,month}:{groupId:string;playerId:string;period:PerformancePeriod;year:number;month:number}){
  const [format,setFormat]=useState<AnalysisFormat>("all");
  const [open,setOpen]=useState<number[]>([]);
  const [activated,setActivated]=useState(false);
  const [retry,setRetry]=useState(0);
  const [result,setResult]=useState<{key:string;data:PlayerPerformanceAnalysis|null;failed:boolean}|null>(null);
  const params=new URLSearchParams({format});
  if(period!=="all"){params.set("year",String(year));if(period==="month")params.set("month",String(month));}
  const url="/api/groups/"+encodeURIComponent(groupId)+"/players/"+encodeURIComponent(playerId)+"/performance-analysis?"+params.toString();
  const key=url+"#"+retry;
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
          i===2?<><AnalysisTable rows={[{label:"3人",stats:data.formats.three},{label:"4人回し",stats:data.formats.four}]}/>{data.sessions?<div className="analysis-values"><div><span>プラスSession率</span><strong>{ratio(data.sessions.positiveCount,data.sessions.count)}</strong></div><div><span>平均チップ枚数 / Session</span><strong>{decimal(data.sessions.averageChip)}</strong></div></div>:<p className="analysis-note">チップとSession指標は全体のみ表示します。</p>}<p className="analysis-note">プラスSession率は最終ptが正の割合。Session勝率とは異なります。</p></>:
          i===3?<><div className="analysis-values">{[
            ["プラス半荘率",ratio(data.stability.positiveCount,data.overall.count)],["平均プラスpt",decimal(data.stability.averagePositive)],["平均マイナスpt",decimal(data.stability.averageNegative)],
            ["最高pt",data.stability.highest===null?"—":formatScore(data.stability.highest)],["最低pt",data.stability.lowest===null?"—":formatScore(data.stability.lowest)],
            ["得点標準偏差",decimal(data.stability.deviation)],["最大連続トップ",data.overall.count?data.stability.longestTop+"回":"—"],["最大連続ラス",data.overall.count?data.stability.longestLast+"回":"—"],
            ["最大ドローダウン",data.stability.drawdown===null?"—":data.stability.drawdown+"pt"]].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div><p className="analysis-note">連続記録は開催日をまたぎ、対象外形式を除いた本人の半荘順です。</p></>:
          <><AnalysisTable rows={[...data.stages.map((s,j)=>({label:["序盤","中盤","終盤"][j],stats:s})),{label:"ラス直後",stats:data.afterLast}]}/><p className="analysis-note">本人のSession内半荘順で3分割。疲労や実開始時刻を示すものではありません。</p></>}
      </div>:null}
    </section>)}
  </section>;
}
