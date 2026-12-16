import { useMemo } from "react";
import type { SessionResultsSummary } from "../application/use-cases";
import { calculateSessionAnalysis, type SessionAnalysisRecord } from "../application/use-cases/session-result-metrics";
import "./player-performance-detail.css";
import { AnalysisTrendChart } from "./analysis-trend-chart";
const score=(n:number)=>n>0?"+"+n:String(n);
export function SessionPerformanceAnalysis({results,playerNameById}:{results:SessionResultsSummary;playerNameById:(id:string)=>string}){
  const data=useMemo(()=>calculateSessionAnalysis(results.participantPlayerIds,results.games),[results.participantPlayerIds,results.games]);
  const name=(id:string)=>{const n=playerNameById(id);return n==="不明"?"不明（記録者"+(data.ids.indexOf(id)+1)+"）":n;};
  const record=(items:SessionAnalysisRecord[],unit:string)=>items.length?items.map(r=>name(r.playerId)+" "+(unit==="回"?String(r.value):score(r.value))+unit).join("、"):"—";
  if(results.session.status!=="finalized")return null;
  return <section className="analysis-panel session-performance-analysis"><h2 className="analysis-session-heading">全参加者収支推移</h2><div className="analysis-content">
    {data.points.length?<><AnalysisTrendChart series={data.ids.map((id,j)=>({id,label:name(id),values:data.points.map(p=>p.totals[j])}))} labels={data.points.map(p=>String(p.sequence))} axisLabel="半荘順" ariaLabel="全記録者の累積麻雀pt"/>
    <p className="analysis-note">期首0 → {data.points.at(-1)?.sequence}半荘目。未参加は据置、チップは既存確定時表示のみ。</p>
    <div className="analysis-values"><div><span>最多トップ</span><strong>{record(data.mostTop,"回")}</strong></div><div><span>最大連続トップ</span><strong>{record(data.longestTop,"回")}</strong></div><div><span>最高半荘pt</span><strong>{record(data.highest,"pt")}</strong></div><div><span>最低半荘pt</span><strong>{record(data.lowest,"pt")}</strong></div></div>
    <p className="analysis-note">連続トップは各人の記録半荘順。未参加半荘は飛ばします。</p><details><summary>半荘順の数値一覧</summary>{data.points.map(p=><div key={p.id} className="analysis-stat"><strong>{p.sequence}半荘目</strong>{data.ids.map((id,j)=><div className="analysis-line" key={id}><span>{name(id)}</span><span>{p.recorded[j]===null?"—":score(p.recorded[j])} / 累積 {score(p.totals[j])}pt</span></div>)}</div>)}</details></>:<p>対象データなし</p>}
  </div></section>;
}
