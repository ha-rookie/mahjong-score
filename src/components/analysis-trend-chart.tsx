import { useState } from "react";

export interface TrendSeries { id:string; label:string; values:readonly (number|null)[]; emphasis?:boolean }
const colors=["#1859c8","#b74905","#8024b2","#087747","#bd1855","#006c80","#745100","#343a53"];
const dashes=["","9 4","2 4","10 3 2 3","5 3","13 4 3 4","3 2 1 2","1 3"];
const styleAt=(i:number)=>({color:colors[i%colors.length],dash:dashes[(i+Math.floor(i/8))%dashes.length],marker:(i+Math.floor(i/8))%4});
const signed=(n:number|null)=>n===null?"—":(n>0?"+":"")+n+"pt";
function Marker({x,y,kind,color}:{x:number;y:number;kind:number;color:string}){
  return kind===0?<circle cx={x} cy={y} r="2.7" fill={color}/>:kind===1?<rect x={x-2.6} y={y-2.6} width="5.2" height="5.2" fill={color}/>:kind===2?<path d={`M ${x} ${y-3.5} l 3.5 6 h -7 Z`} fill={color}/>:<path d={`M ${x} ${y-3.5} l 3.5 3.5 -3.5 3.5 -3.5 -3.5 Z`} fill={color}/>;
}
function niceStep(span:number){
  const raw=span/4,power=10**Math.floor(Math.log10(Math.max(raw,1)));
  return Math.max(1,([1,2,5,10].find(v=>v*power>=raw)??10)*power);
}
export function AnalysisTrendChart({series,labels,axisLabel,ariaLabel}:{series:readonly TrendSeries[];labels:readonly string[];axisLabel:string;ariaLabel:string}){
  const [isolated,setIsolated]=useState<string|null>(null);
  const chosen=series.some(s=>s.id===isolated)?isolated:null;
  if(!labels.length||!series.length)return <p>対象データなし</p>;
  const allValues=series.flatMap(s=>s.values.filter((v):v is number=>v!==null&&Number.isFinite(v)));
  const low=allValues.reduce((a,b)=>Math.min(a,b),0),high=allValues.reduce((a,b)=>Math.max(a,b),0);
  const step=niceStep(high-low||4),lo=low===high?-step:Math.floor(low/step)*step,hi=low===high?step:Math.ceil(high/step)*step;
  const ticks=Array.from({length:Math.round((hi-lo)/step)+1},(_,i)=>lo+i*step);
  const left=Math.max(42,Math.max(...ticks.map(t=>String(t).length))*6+10),right=326;
  const x=(i:number)=>left+(right-left)*i/labels.length,y=(v:number)=>23+128*(hi-v)/(hi-lo);
  const shortGames=axisLabel==="半荘順"&&labels.length<=12;
  const axisIndices=shortGames?Array.from({length:labels.length+1},(_,i)=>i):[...new Set([0,...(labels.length>1?[Math.ceil(labels.length/2)]:[]),labels.length])];
  const visible=series.map((s,i)=>({...s,...styleAt(i)})).filter(s=>chosen===null||s.id===chosen);
  const paths=(values:readonly (number|null)[])=>{
    const chunks:string[][]=[[""+x(0)+","+y(0)]];
    values.forEach((v,i)=>{if(v===null||!Number.isFinite(v)){if(chunks.at(-1)?.length)chunks.push([]);}else chunks.at(-1)?.push(x(i+1)+","+y(v));});
    return chunks.filter(c=>c.length).map(c=>c.join(" "));
  };
  return <div className="analysis-chart">
    <svg className="analysis-trend" viewBox="0 0 340 201" role="img" aria-label={ariaLabel}>
      <title>{ariaLabel}</title><text className="analysis-axis-label" x={left} y="13">累積pt</text>
      {ticks.map(t=><g key={t}><line className={t===0?"analysis-zero-line":"analysis-grid-line"} x1={left} x2={right} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity={t===0?.6:.15}/><text className="analysis-axis-label" x={left-4} y={y(t)+3} textAnchor="end">{t}</text></g>)}
      {visible.map(s=><g key={s.id} className="analysis-chart-series" data-series={s.id} data-marker={s.marker}>
        {paths(s.values).map((p,i)=><polyline key={i} points={p} fill="none" stroke={s.color} strokeWidth={s.emphasis?3.2:2.2} strokeDasharray={s.dash} strokeLinejoin="round" strokeLinecap="round"/>)}
        {s.values.map((v,i)=>v===null?null:<Marker key={i} x={x(i+1)} y={y(v)} color={s.color} kind={s.marker}/>)}
      </g>)}
      {axisIndices.map(i=><text key={i} className="analysis-axis-label analysis-x-tick" x={x(i)} y="169" textAnchor={shortGames?"middle":i===0?"start":i===labels.length?"end":"middle"}>{i===0?"開始":labels[i-1]}</text>)}
      <text className="analysis-axis-label" x={(left+right)/2} y="190" textAnchor="middle">{axisLabel}</text>
    </svg>
    <div className="analysis-chart-legend" aria-label="グラフ凡例">{series.map((s,i)=>{const p=styleAt(i);return <div key={s.id} data-series={s.id} data-marker={p.marker} className={s.emphasis?"analysis-legend-item analysis-primary":"analysis-legend-item"}><span className="analysis-legend-name"><svg viewBox="0 0 32 12" width="32" height="12" aria-hidden="true"><line x1="1" x2="31" y1="6" y2="6" stroke={p.color} strokeWidth={s.emphasis?3.2:2.2} strokeDasharray={p.dash}/><Marker x={16} y={6} kind={p.marker} color={p.color}/></svg>{s.label}</span><strong className={pointTone(s.values.at(-1)??null)}>{signed(s.values.at(-1)??null)}</strong></div>;})}</div>
    {series.length>6?<label className="analysis-series-select">表示系列<select value={chosen??""} onChange={e=>setIsolated(e.target.value||null)}><option value="">全系列</option>{series.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>:null}
  </div>;
}
const pointTone=(v:number|null)=>v===null||v===0?"":v>0?"analysis-positive":"analysis-negative";
