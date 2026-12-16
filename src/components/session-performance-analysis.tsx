import { useMemo } from "react";
import type { SessionResultsSummary } from "../application/use-cases";
import { calculateSessionAnalysis, type SessionAnalysisRecord } from "../application/use-cases/session-result-metrics";
import "./player-performance-detail.css";
const colors=["#176b57","#a3692d","#496fa5","#a24b42","#6c568c","#52616d"];
const dash=["","5 3","2 3","8 2","3 2 1 2","6 3 2 3"];
const score=(n:number)=>n>0?"+"+n:String(n);
export function SessionPerformanceAnalysis({results,playerNameById}:{results:SessionResultsSummary;playerNameById:(id:string)=>string}){
  const data=useMemo(()=>calculateSessionAnalysis(results.participantPlayerIds,results.games),[results.participantPlayerIds,results.games]);
  const name=(id:string)=>{const n=playerNameById(id);return n==="不明"?"不明（記録者"+(data.ids.indexOf(id)+1)+"）":n;};
  const min=data.points.reduce((lo,p)=>p.totals.reduce((a,b)=>Math.min(a,b),lo),0),max=data.points.reduce((hi,p)=>p.totals.reduce((a,b)=>Math.max(a,b),hi),0);
  const y=(v:number)=>12+116*(max-v)/Math.max(1,max-min),x=(i:number)=>12+256*i/Math.max(1,data.points.length);
  const record=(items:SessionAnalysisRecord[],unit:string)=>items.length?items.map(r=>name(r.playerId)+" "+score(r.value)+unit).join("、"):"—";
  if(results.session.status!=="finalized")return null;
  return <details className="analysis-panel session-performance-analysis"><summary className="analysis-toggle">全参加者収支推移</summary><div className="analysis-content">
    {data.points.length?<><svg viewBox="0 0 280 146" className="analysis-trend" role="img" aria-label="全記録者の累積麻雀pt"><line x1="12" x2="268" y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".3"/>{data.ids.map((id,j)=><polyline key={id} fill="none" stroke={colors[j%colors.length]} strokeDasharray={dash[j%dash.length]} strokeWidth="2" points={[0,...data.points.map(p=>p.totals[j])].map((v,i)=>x(i)+","+y(v)).join(" ")}/>)}</svg>
    <p className="analysis-note">期首0 → {data.points.at(-1)?.sequence}半荘目。未参加は据置、チップは既存確定時表示のみ。</p>
    <div className="analysis-values">{data.ids.map((id,j)=><div key={id}><span><i style={{borderTop:"2px "+(dash[j%dash.length]?"dashed":"solid")+" "+colors[j%colors.length],display:"inline-block",width:"1rem"}}/> {name(id)}</span><strong>{score(data.totals[j])}pt</strong></div>)}</div>
    <div className="analysis-values"><div><span>最多トップ</span><strong>{record(data.mostTop,"回")}</strong></div><div><span>最大連続トップ</span><strong>{record(data.longestTop,"回")}</strong></div><div><span>最高半荘pt</span><strong>{record(data.highest,"pt")}</strong></div><div><span>最低半荘pt</span><strong>{record(data.lowest,"pt")}</strong></div></div>
    <p className="analysis-note">連続トップは各人の記録半荘順。未参加半荘は飛ばします。</p><details><summary>半荘順の数値一覧</summary>{data.points.map(p=><div key={p.id} className="analysis-stat"><strong>{p.sequence}半荘目</strong>{data.ids.map((id,j)=><div className="analysis-line" key={id}><span>{name(id)}</span><span>{p.recorded[j]===null?"—":score(p.recorded[j])} / 累積 {score(p.totals[j])}pt</span></div>)}</div>)}</details></>:<p>対象データなし</p>}
  </div></details>;
}
