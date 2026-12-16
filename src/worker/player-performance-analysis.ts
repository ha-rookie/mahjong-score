import type { AnalysisFormat, AnalysisStats, AnalysisTrendPoint, PlayerPerformanceAnalysis } from "../application/use-cases/read-models";

export interface AnalysisGame {
  id: string; sessionId: string; date: string; startedAt: string;
  sequence: number; format: number; points: number; placement: number; last: number;
}
export interface AnalysisSession {
  id: string; date: string; startedAt: string; chip: number; chipRate: number;
}
export interface AnalysisFilter { year: string | null; month: string | null; format: AnalysisFormat }
export function parseAnalysisFilter(params: URLSearchParams): AnalysisFilter | null {
  const year=params.get("year"),month=params.get("month"),format=params.get("format")??"all";
  if ((year!==null&&!/^[0-9]{4}$/.test(year))||
      (month!==null&&(!year||!/^[0-9]{1,2}$/.test(month)||Number(month)<1||Number(month)>12))||
      (format!=="all"&&format!=="3"&&format!=="4")) return null;
  return {year,month,format};
}
const compareText=(a:string,b:string)=>a<b?-1:a>b?1:0;
const sessionOrder=(a:{date:string;startedAt:string;id:string},b:{date:string;startedAt:string;id:string})=>
  compareText(a.date,b.date)||compareText(a.startedAt,b.startedAt)||compareText(a.id,b.id);
const gameOrder=(a:AnalysisGame,b:AnalysisGame)=>compareText(a.date,b.date)||compareText(a.startedAt,b.startedAt)||
  compareText(a.sessionId,b.sessionId)||a.sequence-b.sequence||compareText(a.id,b.id);
const stats=(games:readonly AnalysisGame[]):AnalysisStats=>{
  const count=games.length,points=games.reduce((sum,g)=>sum+g.points,0);
  return {count,points,average:count?points/count:null,
    averagePlacement:count?games.reduce((sum,g)=>sum+g.placement,0)/count:null,
    topCount:games.filter(g=>g.placement===1).length,lastCount:games.filter(g=>g.last===1).length};
};
export function calculatePlayerAnalysis(games:readonly AnalysisGame[],sessions:readonly AnalysisSession[],filter:AnalysisFilter):PlayerPerformanceAnalysis {
  const ordered=[...games].sort(gameOrder), orderedSessions=[...sessions].sort(sessionOrder);
  const sessionIds=new Set(orderedSessions.map(s=>s.id));
  if(sessionIds.size!==orderedSessions.length||new Set(ordered.map(g=>g.id)).size!==ordered.length||
      ordered.some(g=>!sessionIds.has(g.sessionId)||(g.format!==3&&g.format!==4)||!Number.isFinite(g.points))) throw new Error("analysis_integrity");
  const included=(g:AnalysisGame)=>filter.format==="all"||String(g.format)===filter.format;
  const selected=ordered.filter(included),overall=stats(selected);
  const positive=stats(selected.filter(g=>g.points>0)),negative=stats(selected.filter(g=>g.points<0));
  let highest:number|null=null,lowest:number|null=null,top=0,last=0,longestTop=0,longestLast=0,cumulative=0,peak=0,drawdown=0;
  const sums=new Map<string,number>();
  for(const g of selected){
    highest=highest===null?g.points:Math.max(highest,g.points);lowest=lowest===null?g.points:Math.min(lowest,g.points);
    top=g.placement===1?top+1:0;last=g.last===1?last+1:0;
    longestTop=Math.max(longestTop,top);longestLast=Math.max(longestLast,last);
    cumulative+=g.points;peak=Math.max(peak,cumulative);drawdown=Math.max(drawdown,peak-cumulative);
    sums.set(g.sessionId,(sums.get(g.sessionId)??0)+g.points);
  }
  const bySession=new Map<string,AnalysisGame[]>();
  for(const g of ordered){const values=bySession.get(g.sessionId)??[];values.push(g);bySession.set(g.sessionId,values);}
  const stages:AnalysisGame[][]=[[],[],[]],afterLast:AnalysisGame[]=[];
  for(const values of bySession.values()) values.forEach((g,i)=>{
    if(!included(g))return;
    stages[Math.min(2,Math.floor(3*i/values.length))].push(g);
    if(i>0&&values[i-1].last===1&&included(values[i-1]))afterLast.push(g);
  });
  const trendSessions=orderedSessions.filter(s=>filter.format==="all"||sums.has(s.id));
  const monthIndex=(date:string)=>Number(date.slice(0,4))*12+Number(date.slice(5,7))-1;
  const first=trendSessions[0]?.date,lastDate=trendSessions.at(-1)?.date;
  const firstYear=first?Number(first.slice(0,4)):0,lastYear=lastDate?Number(lastDate.slice(0,4)):0;
  let unit:PlayerPerformanceAnalysis["trend"]["unit"]=filter.month?"session":"month";
  if(!filter.year&&first&&lastDate&&monthIndex(lastDate)-monthIndex(first)+1>120)unit="year";
  const groupWidth=unit==="year"?Math.ceil((lastYear-firstYear+1)/120):1;
  if(unit==="year"&&groupWidth>1)unit="years";
  const points:AnalysisTrendPoint[]=[];
  let mahjong=0,chip=0,previousKey:string|undefined,sessionPositive=0,chipCount=0;
  for(const s of trendSessions){
    const score=sums.get(s.id)??0;
    const chipPoint=s.chip*s.chipRate;
    mahjong+=score;chip+=chipPoint;chipCount+=s.chip;sessionPositive+=Number(score+chipPoint>0);
    const year=Number(s.date.slice(0,4)),start=firstYear+Math.floor((year-firstYear)/groupWidth)*groupWidth;
    const key=unit==="session"?s.id:unit==="month"?s.date.slice(0,7):unit==="year"?String(year):String(start);
    const label=unit==="session"?s.date:unit==="years"?start+"〜"+Math.min(start+groupWidth-1,lastYear):key;
    const point={label,mahjong,chip:filter.format==="all"?chip:null,final:filter.format==="all"?mahjong+chip:null};
    if(previousKey===key&&points.length)points[points.length-1]=point;else points.push(point);
    previousKey=key;
  }
  return {format:filter.format,overall,formats:{three:stats(ordered.filter(g=>g.format===3)),four:stats(ordered.filter(g=>g.format===4))},
    recent:[10,30,50].map(limit=>({limit,stats:stats(selected.slice(-limit))})),trend:{unit,points},
    stability:{positiveCount:positive.count,negativeCount:negative.count,averagePositive:positive.average,averageNegative:negative.average,
      highest,lowest,deviation:overall.average===null?null:Math.sqrt(selected.reduce((sum,g)=>sum+(g.points-(overall.average??0))**2,0)/selected.length),
      longestTop,longestLast,drawdown:selected.length?drawdown:null},
    sessions:filter.format==="all"?{count:orderedSessions.length,positiveCount:sessionPositive,averageChip:orderedSessions.length?chipCount/orderedSessions.length:null}:null,
    stages:stages.map(stats),afterLast:stats(afterLast)};
}
export async function readPlayerPerformanceAnalysis(db:D1Database,groupId:string,playerId:string,filter:AnalysisFilter):Promise<PlayerPerformanceAnalysis> {
  const clauses=["s.group_id=?","s.status='finalized'"],binds: string[]=[groupId];
  if(filter.year){clauses.push("substr(s.session_date,1,4)=?");binds.push(filter.year);}
  if(filter.month){clauses.push("substr(s.session_date,6,2)=?");binds.push(filter.month.padStart(2,"0"));}
  const selected="WITH selected AS (SELECT s.id,s.session_date,s.started_at,s.chip_rate FROM sessions s WHERE "+clauses.join(" AND ")+") ";
  const gameSql=selected+`SELECT g.id,g.session_id AS sessionId,s.session_date AS date,s.started_at AS startedAt,g.sequence,
    (SELECT COUNT(*) FROM segment_players sp WHERE sp.segment_id=g.segment_id) AS format,
    gr.score_point AS points,gr.placement,gr.is_last AS last
    FROM selected s JOIN games g ON g.session_id=s.id JOIN game_results gr ON gr.game_id=g.id
    WHERE gr.player_id=? ORDER BY s.session_date,s.started_at,s.id,g.sequence,g.id`;
  const sessionSql=selected+`SELECT s.id,s.session_date AS date,s.started_at AS startedAt,COALESCE(cr.chip_count,0) AS chip,s.chip_rate AS chipRate
    FROM selected s LEFT JOIN chip_results cr ON cr.session_id=s.id AND cr.player_id=?
    WHERE EXISTS(SELECT 1 FROM participant_segments ps JOIN segment_players sp ON sp.segment_id=ps.id WHERE ps.session_id=s.id AND sp.player_id=?)
    ORDER BY s.session_date,s.started_at,s.id`;
  const result=await db.batch([db.prepare(gameSql).bind(...binds,playerId),db.prepare(sessionSql).bind(...binds,playerId,playerId)]);
  if(result.length!==2||result.some(r=>!r.success||!Array.isArray(r.results)))throw new Error("analysis_read");
  return calculatePlayerAnalysis(result[0].results as unknown as AnalysisGame[],result[1].results as unknown as AnalysisSession[],filter);
}
