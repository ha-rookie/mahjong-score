import type { Game, PlayerId } from "../../domain";

export interface SessionPlayerResultMetric {
  readonly playerId: PlayerId;
  readonly gameCount: number;
  readonly scorePointTotal: number;
  readonly averageScorePoint: number;
  readonly firstPlaceCount: number;
  readonly winRate: number;
}

export const calculateSessionResultMetrics = (
  participantPlayerIds: readonly PlayerId[],
  games: readonly Game[],
): readonly SessionPlayerResultMetric[] => {
  const totals = new Map<PlayerId, number>(participantPlayerIds.map((playerId) => [playerId, 0]));
  const firstPlaces = new Map<PlayerId, number>(participantPlayerIds.map((playerId) => [playerId, 0]));

  for (const game of games) {
    for (const result of game.results) {
      if (!totals.has(result.playerId)) continue;
      totals.set(result.playerId, (totals.get(result.playerId) ?? 0) + result.scorePoint);
      if (result.placement === 1) {
        firstPlaces.set(result.playerId, (firstPlaces.get(result.playerId) ?? 0) + 1);
      }
    }
  }

  const gameCount = games.length;
  return participantPlayerIds.map((playerId) => {
    const scorePointTotal = totals.get(playerId) ?? 0;
    const firstPlaceCount = firstPlaces.get(playerId) ?? 0;
    return {
      playerId,
      gameCount,
      scorePointTotal,
      averageScorePoint: gameCount === 0 ? 0 : scorePointTotal / gameCount,
      firstPlaceCount,
      winRate: gameCount === 0 ? 0 : firstPlaceCount / gameCount * 100,
    };
  });
};

export interface SessionAnalysisRecord { playerId: PlayerId; value: number }
export interface SessionAnalysisPoint { sequence: number; id: string; totals: number[]; recorded: (number|null)[] }
export function calculateSessionAnalysis(participantIds:readonly PlayerId[],games:readonly Game[]){
  const ordered=[...games].sort((a,b)=>a.sequence-b.sequence||(a.id<b.id?-1:a.id>b.id?1:0));
  const ids=[...new Set([...participantIds,...ordered.flatMap(g=>g.results.map(r=>r.playerId))])];
  const totals=ids.map(()=>0),tops=ids.map(()=>0),streaks=ids.map(()=>0),longest=ids.map(()=>0);
  const highs:SessionAnalysisRecord[]=[],lows:SessionAnalysisRecord[]=[];
  let highest:number|null=null,lowest:number|null=null;
  const points:SessionAnalysisPoint[]=[];
  for(const game of ordered){
    const byPlayer=new Map(game.results.map(r=>[r.playerId,r]));
    const recorded=ids.map((id,i)=>{
      const r=byPlayer.get(id);if(!r)return null;
      totals[i]+=r.scorePoint;
      if(r.placement===1){tops[i]++;streaks[i]++;longest[i]=Math.max(longest[i],streaks[i]);}else streaks[i]=0;
      if(highest===null||r.scorePoint>highest){highest=r.scorePoint;highs.length=0;}
      if(r.scorePoint===highest&&!highs.some(x=>x.playerId===id))highs.push({playerId:id,value:r.scorePoint});
      if(lowest===null||r.scorePoint<lowest){lowest=r.scorePoint;lows.length=0;}
      if(r.scorePoint===lowest&&!lows.some(x=>x.playerId===id))lows.push({playerId:id,value:r.scorePoint});
      return r.scorePoint;
    });
    points.push({sequence:game.sequence,id:game.id,totals:[...totals],recorded});
  }
  const records=(values:number[]):SessionAnalysisRecord[]=>{
    const maximum=Math.max(0,...values);return maximum?ids.flatMap((id,i)=>values[i]===maximum?[{playerId:id,value:maximum}]:[]):[];
  };
  return {ids,points,totals,mostTop:records(tops),longestTop:records(longest),highest:highs,lowest:lows};
}
