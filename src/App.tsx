import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  CHIP_COUNT_ABS_MAX,
  GAME_SCORE_ABS_MAX,
  GROUP_NAME_MAX_LENGTH,
  PLAYER_NAME_MAX_LENGTH,
  SESSION_NOTE_MAX_LENGTH,
  type Game,
  type Group,
  type Player,
  type PlayerId,
  type Session,
} from "./domain";
import type { ActiveSessionSummary, SessionResultsSummary, PlayerPerformanceAggregate } from "./application/use-cases";
import { calculateSessionResultMetrics } from "./application/use-cases/session-result-metrics";
import { createBrowserServices } from "./infrastructure/composition";
import { Button, Section, TextField } from "./components/ui";
import { AuthStatus } from "./components/auth-status";
import { PasskeyGuestAccess } from "./components/passkey-guest-access";
import { MemberAccessManagement } from "./components/member-access-management";
import { SessionMemoEditor } from "./components/session-memo-editor";
import { FinalizedGameCorrection } from "./components/finalized-game-correction";
import { PlayerPerformanceDetail } from "./components/player-performance-detail";
import { SessionPerformanceAnalysis } from "./components/session-performance-analysis";

type View = "home" | "session-setup" | "results" | "history" | "performance" | "player-performance" | "members" | "groups" | "rules";
type AppAuth = { user:{systemRole:"admin"|"user";displayName:string|null}; memberships:Array<{groupId:string;role:"group_admin"|"member"}> };
const getLocalDateValue = (): string => {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,"0"), String(now.getDate()).padStart(2,"0")].join("-");
};
const getModeLabel = (count:number):string => count === 4 ? "4人回し三麻" : "3人三麻";
const formatScore = (value:number):string => (value > 0 ? "+" : "") + value;
const formatPercent = (value:number):string => `${Number.isInteger(value)?value.toFixed(0):value.toFixed(1)}%`;
const numberClass = (value:number):string => value < 0 ? "number--negative" : "";

function App() {
  const services=useMemo(()=>createBrowserServices(),[]);
  const [view,setView]=useState<View>("home");
  const [authState,setAuthState]=useState<"checking"|"authenticated"|"unauthenticated">("checking");
  const [appAuth,setAppAuth]=useState<AppAuth|null>(null);
  const [resultsBackView,setResultsBackView]=useState<"home"|"history">("home");
  const [group,setGroup]=useState<Group|null>(null);
  const [groups,setGroups]=useState<readonly Group[]>([]);
  const [players,setPlayers]=useState<readonly Player[]>([]);
  const [activeSession,setActiveSession]=useState<ActiveSessionSummary|null>(null);
  const [games,setGames]=useState<readonly Game[]>([]);
  const [sessionResults,setSessionResults]=useState<SessionResultsSummary|null>(null);
  const [history,setHistory]=useState<readonly Session[]>([]);
  const [historyGameCounts,setHistoryGameCounts]=useState<Record<string,number>>({});
  const [historyYear,setHistoryYear]=useState(new Date().getFullYear());
  const [historyMonth,setHistoryMonth]=useState(new Date().getMonth()+1);
  const [sessionPendingDelete,setSessionPendingDelete]=useState<Session|null>(null);
  const [performance,setPerformance]=useState<readonly PlayerPerformanceAggregate[]>([]);
  const [performancePlayerId,setPerformancePlayerId]=useState<string|null>(null);
  const [performancePeriod,setPerformancePeriod]=useState<"all"|"year"|"month">("all");
  const [performanceYear,setPerformanceYear]=useState(new Date().getFullYear());
  const [performanceMonth,setPerformanceMonth]=useState(new Date().getMonth()+1);
  const [groupName,setGroupName]=useState("");
  const [editingGroupId,setEditingGroupId]=useState<string|null>(null);
  const [editingGroupName,setEditingGroupName]=useState("");
  const [editingGroupExpectedUpdatedAt,setEditingGroupExpectedUpdatedAt]=useState<string|null>(null);
  const backupFileRef=useRef<HTMLInputElement>(null);
  const [playerName,setPlayerName]=useState("");
  const [showAddPlayer,setShowAddPlayer]=useState(false);
  const [selectedPlayerIds,setSelectedPlayerIds]=useState<readonly string[]>([]);
  const [sessionDate,setSessionDate]=useState(getLocalDateValue);
  const [sessionStartingPoints,setSessionStartingPoints]=useState(35000);
  const [sessionReturnPoints,setSessionReturnPoints]=useState(40000);
  const [sessionChipRate,setSessionChipRate]=useState(5);
  const [showSessionRuleOverride,setShowSessionRuleOverride]=useState(false);
  const [ruleStartingPoints,setRuleStartingPoints]=useState(35000);
  const [ruleReturnPoints,setRuleReturnPoints]=useState(40000);
  const [ruleChipRate,setRuleChipRate]=useState(5);
  const [scoreInputs,setScoreInputs]=useState<Record<string,string>>({});
  const [editingGameId,setEditingGameId]=useState<string|null>(null);
  const [editingGameVersion,setEditingGameVersion]=useState<number|undefined>(undefined);
  const [chipInputs,setChipInputs]=useState<Record<string,string>>({});
  const [sessionNote,setSessionNote]=useState("");
  const [isLoading,setIsLoading]=useState(true);
  const [isBusy,setIsBusy]=useState(false);
  const [isHistoryLoading,setIsHistoryLoading]=useState(false);
  const [isPerformanceLoading,setIsPerformanceLoading]=useState(false);
  const [historyLoadFailed,setHistoryLoadFailed]=useState(false);
  const [performanceLoadFailed,setPerformanceLoadFailed]=useState(false);
  const [errorMessage,setErrorMessage]=useState<string|null>(null);
  const [statusMessage,setStatusMessage]=useState<string|null>(null);
  const [showCancelEmptySessionConfirm,setShowCancelEmptySessionConfirm]=useState(false);
  const [showRefreshConfirm,setShowRefreshConfirm]=useState(false);
  const [pendingNavigation,setPendingNavigation]=useState<null|(()=>void)>(null);
  const [isSessionRefreshing,setIsSessionRefreshing]=useState(false);
  const [gamePendingDelete,setGamePendingDelete]=useState<Game|null>(null);
  const [historyEditingGameId,setHistoryEditingGameId]=useState<string|null>(null);

  const refresh=useCallback(async(preferredGroupId?:string,showLoading=true)=>{
    if(showLoading)setIsLoading(true);setErrorMessage(null);
    const groupsResult=await services.listGroups.execute();
    if(!groupsResult.ok){setErrorMessage(groupsResult.error.userMessage??"グループを読み込めませんでした。");setIsLoading(false);return;}
    setGroups(groupsResult.value);
    const currentGroup=groupsResult.value.find(x=>x.id===preferredGroupId)??groupsResult.value[0]??null;
    setGroup(currentGroup);
    if(currentGroup===null){setPlayers([]);setActiveSession(null);setGames([]);setIsLoading(false);return;}
    const [playersResult,activeResult]=await Promise.all([
      services.listPlayersByGroup.execute(currentGroup.id),services.getActiveSession.execute(currentGroup.id),
    ]);
    if(!playersResult.ok){setErrorMessage(playersResult.error.userMessage??"メンバーを読み込めませんでした。");setIsLoading(false);return;}
    if(!activeResult.ok){setErrorMessage(activeResult.error.userMessage??"Sessionを読み込めませんでした。");setIsLoading(false);return;}
    setPlayers(playersResult.value);setActiveSession(activeResult.value);
    if(activeResult.value){setSessionNote(activeResult.value.session.note??"");setChipInputs(Object.fromEntries(activeResult.value.session.chipResults.map(x=>[x.playerId,String(x.chipCount)])));}
    if(activeResult.value===null)setGames([]);
    else {
      const result=await services.listGamesBySession.execute(activeResult.value.session.id);
      if(!result.ok){setErrorMessage(result.error.userMessage??"半荘履歴を読み込めませんでした。");setIsLoading(false);return;}
      setGames(result.value);
    }
    setIsLoading(false);
  },[services]);
  useEffect(()=>{
    const onAuthState=(event:Event)=>{const detail=(event as CustomEvent<AppAuth|null>).detail;setAppAuth(detail);setAuthState(detail?"authenticated":"unauthenticated");};
    window.addEventListener("mahjong:auth-state",onAuthState);
    return()=>window.removeEventListener("mahjong:auth-state",onAuthState);
  },[]);
  useEffect(()=>{
    if(authState==="authenticated"){void refresh();return;}
    if(authState==="unauthenticated"){
      setAppAuth(null);setIsLoading(false);setGroup(null);setGroups([]);setPlayers([]);setActiveSession(null);setGames([]);setHistory([]);setPerformance([]);setPerformancePlayerId(null);
    }
  },[authState,refresh]);
  useEffect(()=>{
    if(!statusMessage)return;
    const timer=window.setTimeout(()=>setStatusMessage(null),3000);
    return()=>window.clearTimeout(timer);
  },[statusMessage]);

  const playerNameById=(id:string)=>players.find(p=>p.id===id)?.displayName??"不明";
  const switchGroup=async(groupId:string)=>{if(groupId===group?.id)return;setSessionResults(null);setHistory([]);setHistoryGameCounts({});setPerformance([]);setPerformancePlayerId(null);setStatusMessage(null);setErrorMessage(null);setView("home");await refresh(groupId);};
  const exportGroupJson=async()=>{
    if(!group||isBusy)return;
    const groupId=group.id;
    let failureCode="EXPORT-NETWORK";
    setIsBusy(true);setErrorMessage(null);setStatusMessage(null);
    try{
      const response=await fetch(`/api/groups/${encodeURIComponent(groupId)}/export`,{credentials:"same-origin",cache:"no-store"});
      if(!response.ok){
        failureCode="EXPORT-HTTP-"+response.status;
        const payload=await response.json().catch(()=>null) as {error?:{code?:string}}|null;
        const code=payload?.error?.code;
        if(code==="group_export_db")failureCode="EXPORT-DB";
        if(code==="group_export_incomplete")failureCode="EXPORT-INCOMPLETE";
        if(code==="group_export_integrity")failureCode="EXPORT-INTEGRITY";
        throw new Error("export");
      }
      failureCode="EXPORT-FORMAT";
      if(!response.headers.get("content-type")?.includes("application/json"))throw new Error("export format");
      const raw=await response.text();
      const payload=JSON.parse(raw) as {schemaVersion?:number;group?:{id?:string};counts?:unknown};
      if(payload.schemaVersion!==1||payload.group?.id!==groupId||!payload.counts)throw new Error("export format");
      failureCode="EXPORT-SAVE";
      const blob=new Blob([raw],{type:"application/json"});
      const url=URL.createObjectURL(blob);
      const link=document.createElement("a");
      try{
        link.href=url;link.download=`mahjong-score-${getLocalDateValue()}.json`;
        document.body.appendChild(link);link.click();
      }finally{
        link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
      }
      setStatusMessage("JSONのダウンロードを開始しました。");
    }catch{setErrorMessage(`麻雀データをダウンロードできませんでした。（${failureCode}）`);}
    finally{setIsBusy(false);}
  };
  const exportBackup=async()=>{setIsBusy(true);setErrorMessage(null);const r=await services.exportBackup.execute();if(!r.ok)setErrorMessage(r.error.userMessage??"バックアップを作成できませんでした。");else{const blob=new Blob([r.value],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`mahjong-score-backup-${getLocalDateValue()}.json`;a.click();URL.revokeObjectURL(url);setStatusMessage("バックアップを保存しました。");}setIsBusy(false);};
  const importBackup=async(e:ChangeEvent<HTMLInputElement>)=>{const file=e.target.files?.[0];e.target.value="";if(!file)return;if(!window.confirm("現在の端末データをバックアップ内容で置き換えます。復元しますか？"))return;setIsBusy(true);setErrorMessage(null);try{const raw=await file.text();const r=await services.importBackup.execute(raw);if(!r.ok)setErrorMessage(r.error.userMessage??"バックアップを復元できませんでした。");else{setStatusMessage("バックアップを復元しました。");setView("home");await refresh();}}catch{setErrorMessage("バックアップファイルを読み込めませんでした。");}setIsBusy(false);};
  const loadPerformance=async(period=performancePeriod,year=performanceYear,month=performanceMonth)=>{if(!group)return;setView("performance");setIsPerformanceLoading(true);setPerformanceLoadFailed(false);setErrorMessage(null);try{const params=new URLSearchParams();if(period!=="all"){params.set("year",String(year));if(period==="month")params.set("month",String(month));}const response=await fetch(`/api/groups/${encodeURIComponent(group.id)}/performance-summary${params.size?"?"+params.toString():""}`);if(!response.ok)throw new Error("performance");const payload=await response.json() as {performance:PlayerPerformanceAggregate[]};setPerformance(payload.performance);setView("performance");}catch{setPerformanceLoadFailed(true);setErrorMessage("通算成績を読み込めませんでした。");}setIsPerformanceLoading(false);};
  const openPerformance=async()=>{setPerformancePlayerId(null);setPerformancePeriod("all");pushView("performance");await loadPerformance("all");};
  const loadHistoryMonth=async(year:number,month:number):Promise<boolean>=>{if(!group)return false;setIsHistoryLoading(true);setHistoryLoadFailed(false);setErrorMessage(null);try{const params=new URLSearchParams({year:String(year),month:String(month)});const response=await fetch(`/api/groups/${encodeURIComponent(group.id)}/history-summary?${params.toString()}`);if(!response.ok)throw new Error("history");const payload=await response.json() as {sessions:Array<Session&{gameCount:number}>};setHistory(payload.sessions);setHistoryGameCounts(Object.fromEntries(payload.sessions.map(s=>[s.id,s.gameCount])));setIsHistoryLoading(false);return true;}catch{setHistoryLoadFailed(true);setErrorMessage("過去の麻雀を読み込めませんでした。");setIsHistoryLoading(false);return false;}};
  const openHistory=async()=>{const now=new Date();setHistoryYear(now.getFullYear());setHistoryMonth(now.getMonth()+1);pushView("history");await loadHistoryMonth(now.getFullYear(),now.getMonth()+1);};
  const moveHistoryMonth=async(delta:number)=>{const next=new Date(historyYear,historyMonth-1+delta,1);const year=next.getFullYear(),month=next.getMonth()+1;setHistoryYear(year);setHistoryMonth(month);await loadHistoryMonth(year,month);};
  const handleDeleteSession=async(session:Session):Promise<boolean>=>{if(!group)return false;setSessionPendingDelete(null);setIsBusy(true);setErrorMessage(null);const r=await services.deleteSession.execute(session.id,session.version);if(!r.ok){if(r.error.code==="stale_update"||r.error.code==="forbidden"){const refreshed=await loadHistoryMonth(historyYear,historyMonth);if(refreshed){const detail=await services.getSessionResults.execute(session.id);if(detail.ok&&detail.value)setSessionResults(detail.value);else{setSessionResults(null);setView("history");}setErrorMessage("最新状態に更新したので、内容を確認して再操作してください。");}}else setErrorMessage(r.error.userMessage??"Sessionを削除できませんでした。");setIsBusy(false);return false;}await loadHistoryMonth(historyYear,historyMonth);setStatusMessage(`${session.sessionDate} のSessionを削除しました。`);setIsBusy(false);return true;};
  const openHistoryResult=async(id:string)=>{setResultsBackView("history");setHistoryEditingGameId(null);setIsBusy(true);setErrorMessage(null);const r=await services.getSessionResults.execute(id);if(!r.ok||!r.value)setErrorMessage(r.ok?"結果を読み込めませんでした。":r.error.userMessage??"結果を読み込めませんでした。");else{setSessionResults(r.value);pushView("results");}setIsBusy(false);};
  const handleCreateGroup=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();setIsBusy(true);setErrorMessage(null);
    const r=await services.createGroup.execute({name:groupName});
    if(!r.ok){setErrorMessage(r.error.userMessage??"グループを作成できませんでした。");setIsBusy(false);return;}
    setGroupName("");await refresh(r.value.id);setIsBusy(false);
  };
  const handleRenameGroup=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();if(!editingGroupId)return;setIsBusy(true);setErrorMessage(null);
    const r=await services.updateGroupName.execute({id:editingGroupId,name:editingGroupName,expectedUpdatedAt:editingGroupExpectedUpdatedAt??undefined});
    if(!r.ok){if(r.error.code==="stale_update"){await refresh(group?.id,false);setEditingGroupId(null);setEditingGroupName("");setEditingGroupExpectedUpdatedAt(null);setErrorMessage("他の端末でグループ設定が更新されました。最新状態を確認して再操作してください。");}else setErrorMessage(r.error.userMessage??"グループ名を変更できませんでした。");setIsBusy(false);return;}
    const preferred=group?.id;setEditingGroupId(null);setEditingGroupName("");setEditingGroupExpectedUpdatedAt(null);await refresh(preferred);setStatusMessage("グループ名を変更しました。");setIsBusy(false);
  };
  const handleCreateAdditionalGroup=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();setIsBusy(true);setErrorMessage(null);
    const r=await services.createGroup.execute({name:groupName});
    if(!r.ok){setErrorMessage(r.error.userMessage??"グループを作成できませんでした。");setIsBusy(false);return;}
    setGroupName("");await refresh(r.value.id);setStatusMessage("グループを作成しました。");setView("groups");setIsBusy(false);
  };
  const handleAddPlayer=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();if(!group)return;setIsBusy(true);setErrorMessage(null);
    const r=await services.addPlayerToGroup.execute({groupId:group.id,displayName:playerName});
    if(!r.ok){setErrorMessage(r.error.userMessage??"メンバーを追加できませんでした。");setIsBusy(false);return;}
    setPlayerName("");setShowAddPlayer(false);await refresh(group.id);setIsBusy(false);
  };
  const openSessionSetup=()=>{
    if(group){setSessionStartingPoints((group.startingPoints??35000));setSessionReturnPoints(group.returnPoints??40000);setSessionChipRate(group.chipRate??5);}setShowSessionRuleOverride(false);
    setSelectedPlayerIds(players.length>=3&&players.length<=4?players.map(p=>p.id):[]);
    setSessionDate(getLocalDateValue());setErrorMessage(null);pushView("session-setup");
  };
  const toggleParticipant=(id:string)=>setSelectedPlayerIds(current=>{
    if(current.includes(id))return current.filter(x=>x!==id);
    return current.length>=4?current:[...current,id];
  });
  const handleStartSession=async()=>{
    if(!group)return;setIsBusy(true);setErrorMessage(null);
    const r=await services.startSession.execute({groupId:group.id,sessionDate,participantPlayerIds:selectedPlayerIds,rules:{startingPoints:sessionStartingPoints,returnPoints:sessionReturnPoints,chipRate:sessionChipRate}});
    if(!r.ok){if(r.error.code==="active_session_exists"){await refresh(group.id,false);setErrorMessage("他の端末でSessionが開始されました。最新状態を表示しています。");}else setErrorMessage(r.error.userMessage??"Sessionを開始できませんでした。");setIsBusy(false);return;}
    await refresh(group.id);setScoreInputs({});setStatusMessage("Sessionを開始しました。");setView("home");setIsBusy(false);
  };

  const canManageGroup=Boolean(group&&appAuth&&(appAuth.user.systemRole==="admin"||appAuth.memberships.some(m=>m.groupId===group.id&&m.role==="group_admin")));
  const canDeleteSession=canManageGroup;
  const openRuleSettings=()=>{if(!group)return;setRuleStartingPoints(group.startingPoints??35000);setRuleReturnPoints(group.returnPoints??40000);setRuleChipRate(group.chipRate??5);setErrorMessage(null);pushView("rules");};
  const saveGroupRules=async()=>{if(!group||!canManageGroup)return;setIsBusy(true);setErrorMessage(null);try{const response=await fetch(`/api/groups/${encodeURIComponent(group.id)}/rules`,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({startingPoints:ruleStartingPoints,returnPoints:ruleReturnPoints,chipRate:ruleChipRate,updatedAt:new Date().toISOString(),expectedUpdatedAt:group.updatedAt})});if(!response.ok){const payload=await response.json().catch(()=>null) as {error?:{code?:string}}|null;if(payload?.error?.code==="stale_update"){await refresh(group.id,false);setErrorMessage("他の端末でグループ設定が更新されました。最新状態を確認して再操作してください。");setIsBusy(false);return;}throw new Error("rules");}await refresh(group.id,false);setStatusMessage("標準ルールを変更しました。次に開始するSessionから適用されます。");setView("home");}catch{setErrorMessage("標準ルールを変更できませんでした。");}setIsBusy(false);};
  const participantIds=activeSession?.participantPlayerIds??[];
  const hasUnsavedSessionInput=Boolean(activeSession&&(
    editingGameId||
    Object.values(scoreInputs).some(value=>value.trim()!=="")||
    sessionNote!==(activeSession.session.note??"")||
    participantIds.some(id=>{
      const saved=activeSession.session.chipResults.find(x=>x.playerId===id);
      return (chipInputs[id]?.trim()??"")!==(saved===undefined?"":String(saved.chipCount));
    })
  ));
  useEffect(()=>{if(!hasUnsavedSessionInput)return;const handler=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};window.addEventListener("beforeunload",handler);return()=>window.removeEventListener("beforeunload",handler);},[hasUnsavedSessionInput]);
  const applyBackNavigation=useCallback((target:View)=>{setStatusMessage(null);if(view==="results")setSessionResults(null);if(target!=="player-performance")setPerformancePlayerId(target==="performance"?performancePlayerId:null);setView(target);},[performancePlayerId,view]);
  const navigateSafely=(action:()=>void)=>{if(hasUnsavedSessionInput){setPendingNavigation(()=>action);return;}action();};
  const pushView=(target:View)=>{if(target===view)return;window.history.pushState({mahjongView:target},"");setView(target);};
  useEffect(()=>{window.history.replaceState({...window.history.state,mahjongView:view},"");},[]);
  useEffect(()=>{
    const onPopState=(event:PopStateEvent)=>{
      const target=(event.state as {mahjongView?:View}|null)?.mahjongView;
      if(!target)return;
      if(hasUnsavedSessionInput){window.history.go(1);setPendingNavigation(()=>()=>window.history.back());return;}
      applyBackNavigation(target);
    };
    window.addEventListener("popstate",onPopState);
    return()=>window.removeEventListener("popstate",onPopState);
  },[applyBackNavigation,hasUnsavedSessionInput]);
  const refreshActiveSession=async()=>{
    if(!group)return;
    const scrollY=window.scrollY;
    setShowRefreshConfirm(false);setIsSessionRefreshing(true);setErrorMessage(null);setStatusMessage(null);
    const activeResult=await services.getActiveSession.execute(group.id);
    if(!activeResult.ok){setErrorMessage(activeResult.error.userMessage??"最新のSessionを読み込めませんでした。");setIsSessionRefreshing(false);return;}
    if(activeResult.value===null){
      setActiveSession(null);setGames([]);setScoreInputs({});setEditingGameId(null);setEditingGameVersion(undefined);setChipInputs({});setSessionNote("");
      setStatusMessage("このSessionは他の端末で終了されています。");setIsSessionRefreshing(false);return;
    }
    const gamesResult=await services.listGamesBySession.execute(activeResult.value.session.id);
    if(!gamesResult.ok){setErrorMessage(gamesResult.error.userMessage??"最新の半荘結果を読み込めませんでした。");setIsSessionRefreshing(false);return;}
    setActiveSession(activeResult.value);setGames(gamesResult.value);setScoreInputs({});setEditingGameId(null);setEditingGameVersion(undefined);
    setSessionNote(activeResult.value.session.note??"");
    setChipInputs(Object.fromEntries(activeResult.value.session.chipResults.map(x=>[x.playerId,String(x.chipCount)])));
    setStatusMessage("最新の状態に更新しました。");setIsSessionRefreshing(false);
    window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>window.scrollTo({top:scrollY,left:0,behavior:"auto"})));
  };
  const requestSessionRefresh=()=>{if(hasUnsavedSessionInput)setShowRefreshConfirm(true);else void refreshActiveSession();};
  const parsedEntries=participantIds.map(id=>{
    const raw=scoreInputs[id]?.trim()??"";
    return {id,raw,value:/^-?\d+$/.test(raw)?Number(raw):null};
  });
  const entered=parsedEntries.filter(x=>x.raw!==""&&x.value!==null);
  const invalid=parsedEntries.some(x=>x.raw!==""&&x.value===null);
  const scoreOutOfRange=entered.some(x=>Math.abs(x.value??0)>GAME_SCORE_ABS_MAX);const enteredScoreTotal=entered.reduce((sum,x)=>sum+(x.value??0),0);const derivedScoreOutOfRange=Math.abs(enteredScoreTotal)>GAME_SCORE_ABS_MAX;const canCalculate=participantIds.length>=3&&!invalid&&!scoreOutOfRange&&!derivedScoreOutOfRange&&entered.length===participantIds.length-1;
  const missingId=canCalculate?parsedEntries.find(x=>x.raw==="")?.id:null;
  const calculatedScore=canCalculate?-enteredScoreTotal:null;
  const toggleScoreSign=(id:string)=>setScoreInputs(current=>{const raw=current[id]??"";if(raw==="")return current;return {...current,[id]:raw.startsWith("-")?raw.slice(1):"-"+raw};});
  const handleSaveGame=async()=>{
    if(!activeSession||!group||!canCalculate||!missingId)return;
    const scores:Record<PlayerId,number|null>={};
    for(const id of participantIds)scores[id]=id===missingId?null:parsedEntries.find(x=>x.id===id)?.value??null;
    setIsBusy(true);setErrorMessage(null);setStatusMessage(null);
    const r=editingGameId?await services.updateGame.execute({gameId:editingGameId,expectedVersion:editingGameVersion,scorePointsByPlayer:scores,tags:[]}):await services.addGameResult.execute({sessionId:activeSession.session.id,scorePointsByPlayer:scores,tags:[]});
    if(!r.ok){if(r.error.code==="stale_update"||r.error.code==="game_not_found"||r.error.code==="game_session_not_active"){await refresh(group.id,false);setErrorMessage("他の端末で状態が更新されました。最新状態を確認して再操作してください。");}else setErrorMessage(r.error.userMessage??"半荘結果を保存できませんでした。");setIsBusy(false);return;}
    setScoreInputs({});setEditingGameId(null);setEditingGameVersion(undefined);await refresh(group.id,false);setStatusMessage(editingGameId?"半荘結果を更新しました。":"半荘結果を保存しました。");setIsBusy(false);
  };
  const startEditGame=(game:Game)=>{const autoPlayerId=participantIds[participantIds.length-1];setEditingGameId(game.id);setEditingGameVersion(game.version);setScoreInputs(Object.fromEntries(game.results.map(x=>[x.playerId,x.playerId===autoPlayerId?"":String(x.scorePoint)])));};
  const handleDeleteGame=async(game:Game)=>{if(!group)return;setGamePendingDelete(null);setIsBusy(true);const r=await services.deleteGame.execute(game.id,game.version);if(!r.ok){if(r.error.code==="stale_update"||r.error.code==="game_not_found"){await refresh(group.id,false);setErrorMessage("最新状態に更新したので、内容を確認して再操作してください。");}else setErrorMessage(r.error.userMessage??"削除できませんでした。");}else{if(editingGameId===game.id){setEditingGameId(null);setEditingGameVersion(undefined);setScoreInputs({});}await refresh(group.id);setStatusMessage("半荘結果を削除しました。");}setIsBusy(false);};
  const chipParsed=participantIds.map(id=>{const raw=chipInputs[id]?.trim()??"";return {id,raw,value:/^-?\d+$/.test(raw)?Number(raw):null};});
  const chipEntered=chipParsed.filter(x=>x.raw!==""&&x.value!==null);const chipInvalid=chipParsed.some(x=>x.raw!==""&&x.value===null);const chipOutOfRange=chipEntered.some(x=>Math.abs(x.value??0)>CHIP_COUNT_ABS_MAX);const chipEnteredTotal=chipEntered.reduce((s,x)=>s+(x.value??0),0);const derivedChipOutOfRange=Math.abs(chipEnteredTotal)>CHIP_COUNT_ABS_MAX;const canCalcChip=participantIds.length>=3&&!chipInvalid&&!chipOutOfRange&&!derivedChipOutOfRange&&chipEntered.length===participantIds.length-1;const chipAllEntered=participantIds.length>=3&&!chipInvalid&&!chipOutOfRange&&chipEntered.length===participantIds.length;const canSaveChip=canCalcChip||(chipAllEntered&&chipEnteredTotal===0);const chipMissingId=canCalcChip?chipParsed.find(x=>x.raw==="")?.id:null;const calculatedChip=canCalcChip?-chipEnteredTotal:null;
  const chipValue=(id:string)=>id===chipMissingId&&calculatedChip!==null?calculatedChip:(chipParsed.find(x=>x.id===id)?.value??0);
  const toggleChipSign=(id:string)=>setChipInputs(current=>{const raw=current[id]??"";if(raw==="")return current;return {...current,[id]:raw.startsWith("-")?raw.slice(1):"-"+raw};});
  const normalizedSessionNote=sessionNote.trim()||null;
  const savedSessionNote=activeSession?.session.note?.trim()||null;
  const hasUnsavedChipInput=Boolean(activeSession&&participantIds.some(id=>{
    const saved=activeSession.session.chipResults.find(x=>x.playerId===id);
    return (chipInputs[id]?.trim()??"")!==(saved===undefined?"":String(saved.chipCount));
  }));
  const hasUnsavedSettlementInput=Boolean(activeSession&&(normalizedSessionNote!==savedSessionNote||hasUnsavedChipInput));
  const saveSessionDetails=async(options:{forReview?:boolean}={}):Promise<boolean>=>{
    if(!activeSession||!group)return false;
    if(!hasUnsavedSettlementInput)return true;
    if(hasUnsavedChipInput&&!canSaveChip){setErrorMessage("チップの入力を確認してから保存してください。");return false;}
    const chips=hasUnsavedChipInput?participantIds.map(id=>({playerId:id,chipCount:chipValue(id)})):activeSession.session.chipResults;
    setIsBusy(true);setErrorMessage(null);setStatusMessage(null);
    const r=await services.updateSessionDetails.execute({sessionId:activeSession.session.id,expectedVersion:activeSession.session.version,note:normalizedSessionNote,participantNotes:activeSession.session.participantNotes,chipResults:chips});
    if(!r.ok){
      if(r.error.code==="stale_update"||r.error.code==="session_not_found"||r.error.code==="session_not_active"){await refresh(group.id,false);setErrorMessage("最新状態に更新したので、内容を確認して再操作してください。");}
      else setErrorMessage(r.error.userMessage??"精算情報を保存できませんでした。");
      setIsBusy(false);return false;
    }
    await refresh(group.id,false);
    if(!options.forReview)setStatusMessage("チップとメモを保存しました。");
    setIsBusy(false);return true;
  };
  const handleCancelEmptySession=async()=>{if(!activeSession||!group)return;setShowCancelEmptySessionConfirm(false);setIsBusy(true);setErrorMessage(null);setStatusMessage(null);const r=await services.cancelEmptySession.execute(activeSession.session.id,activeSession.session.version);if(!r.ok){if(r.error.code==="stale_update"||r.error.code==="forbidden"||r.error.code==="session_not_found"||r.error.code==="session_not_empty"||r.error.code==="session_not_active"){await refresh(group.id,false);setErrorMessage("最新状態に更新したので、内容を確認して再操作してください。");}else setErrorMessage(r.error.userMessage??"Sessionを取り消せませんでした。");setIsBusy(false);return;}setScoreInputs({});setEditingGameId(null);setEditingGameVersion(undefined);setChipInputs({});setSessionNote("");await refresh(group.id);setStatusMessage("Sessionを取り消しました。");setIsBusy(false);};
  const handleReviewSession=async()=>{
    if(!activeSession||!group)return;
    if(editingGameId||Object.values(scoreInputs).some(value=>value.trim()!=="")){setErrorMessage("未保存の半荘入力があります。先に保存するか入力を取り消してください。");return;}
    const sessionId=activeSession.session.id;
    if(hasUnsavedSettlementInput){
      const saved=await saveSessionDetails({forReview:true});
      if(!saved)return;
    }
    setResultsBackView("home");setIsBusy(true);setErrorMessage(null);setStatusMessage(null);
    const result=await services.getSessionResults.execute(sessionId);
    if(!result.ok||!result.value)setErrorMessage(result.ok?"結果を読み込めませんでした。":result.error.userMessage??"結果を読み込めませんでした。");
    else{setSessionResults(result.value);pushView("results");}
    setIsBusy(false);
  };
  const handleFinalizeSession=async()=>{if(!sessionResults||!group)return;setIsBusy(true);setErrorMessage(null);const r=await services.finalizeSession.execute(sessionResults.session);if(!r.ok){if(r.error.code==="stale_update"||r.error.code==="session_not_found"||r.error.code==="session_not_active"){await refresh(group.id,false);setErrorMessage("最新状態に更新したので、内容を確認して再操作してください。");}else setErrorMessage(r.error.userMessage??"Sessionを終了できませんでした。");setIsBusy(false);return;}setSessionResults({...sessionResults,session:r.value});setScoreInputs({});setEditingGameId(null);setEditingGameVersion(undefined);setChipInputs({});setSessionNote("");await refresh(group.id);setStatusMessage("Sessionを終了しました。");setIsBusy(false);};
  const totals=useMemo(()=>{
    const m=new Map<string,number>();for(const g of games)for(const r of g.results)m.set(r.playerId,(m.get(r.playerId)??0)+r.scorePoint);return m;
  },[games]);
  const resultFor=(game:Game,id:string)=>game.results.find(r=>r.playerId===id)?.scorePoint;
  const historySessionDates=new Set(history.map(s=>s.sessionDate));
  const historyFirstWeekday=new Date(historyYear,historyMonth-1,1).getDay();
  const historyDaysInMonth=new Date(historyYear,historyMonth,0).getDate();
  const historyCalendarCells=Array.from({length:historyFirstWeekday+historyDaysInMonth},(_,i)=>i<historyFirstWeekday?null:i-historyFirstWeekday+1);

  return <div className="app-shell">
    <header className="app-header"><div className="app-header__inner">
      <div className="brand-lockup"><img className="brand-mark" src="/mahjong-score-icon.png" alt="" aria-hidden="true"/><div className="brand-copy"><p className="brand-name">三麻スコア</p><p className="brand-subtitle">SANMA SCORE</p></div></div>
      <div className="header-actions">{view!=="home"?<button className="header-back-button" type="button" aria-label="戻る" title="戻る" onClick={()=>navigateSafely(()=>window.history.back())}><span className="header-back-button__arrow" aria-hidden="true">←</span><span className="header-back-button__label">戻る</span></button>:null}{view==="home"&&activeSession?<button className="header-session-refresh" type="button" aria-label="最新の状態に更新" title="最新の状態に更新" disabled={isBusy||isSessionRefreshing} onClick={requestSessionRefresh}><svg className={isSessionRefreshing?"session-refresh-icon session-refresh-icon--spinning":"session-refresh-icon"} viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.34 5.66"/><path d="M20 4v7h-7"/></svg><span>{isSessionRefreshing?"更新中":"更新"}</span></button>:null}<AuthStatus /></div>
    </div></header>
    {(errorMessage||statusMessage)?<div className="toast-stack" aria-live="polite">
      {errorMessage?<div className="toast toast--error" role="alert"><span>{errorMessage}</span><button type="button" aria-label="エラー通知を閉じる" onClick={()=>setErrorMessage(null)}>×</button></div>:null}
      {statusMessage?<div className="toast" role="status"><span>{statusMessage}</span></div>:null}
    </div>:null}
    <main className="page">
      {authState==="checking"?<div className="loading" role="status" aria-live="polite">認証を確認しています…</div>:
      authState==="unauthenticated"?<section className="login-gate"><p className="screen-eyebrow">WELCOME</p><h1>三麻スコアへログイン</h1><p>LINEまたはパスキーでログインできます。LINEが使えない方も、招待URLからパスキーを登録して参加できます。</p><button className="login-gate__button" type="button" onClick={()=>{const token=new URL(window.location.href).searchParams.get("invite");const url=new URL("/api/auth/line/start",window.location.origin);if(token&&/^[A-Za-z0-9_-]{43}$/.test(token))url.searchParams.set("invite",token);window.location.assign(url.toString());}}>LINEでログイン</button><PasskeyGuestAccess /><p className="login-gate__note">ログイン前は、端末に残っている過去データやグループ情報を表示しません。</p></section>:
      <>
      {isLoading?<div className="loading">記録を読み込んでいます…</div>:
      view==="results"&&sessionResults?<section className="score-session">
        <p className="screen-eyebrow">SESSION RESULTS</p><h1>{sessionResults.session.sessionDate}</h1>
        <p className="score-session__meta">{getModeLabel(sessionResults.participantPlayerIds.length)} · {sessionResults.games.length}半荘</p>
        <SessionMemoEditor session={sessionResults.session} editable={resultsBackView==="history"&&sessionResults.session.status==="finalized"} disabled={isBusy} onBusyChange={setIsBusy} onError={setErrorMessage} onStatus={setStatusMessage} onUpdated={(note,version)=>{const sessionId=sessionResults.session.id;setSessionResults(current=>current&&current.session.id===sessionId?{...current,session:{...current.session,note,version}}:current);setHistory(current=>current.map(s=>s.id===sessionId?{...s,note,version}:s));}} />
        {(()=>{const ids=sessionResults.participantPlayerIds;const sums=new Map<string,number>();for(const g of sessionResults.games)for(const r of g.results)sums.set(r.playerId,(sums.get(r.playerId)??0)+r.scorePoint);const chip=(id:string)=>sessionResults.session.chipResults.find(x=>x.playerId===id)?.chipCount??0;const final=(id:string)=>(sums.get(id)??0)+chip(id)*(sessionResults.session.chipRate??5);const sorted=[...ids].sort((a,b)=>final(b)-final(a));const rank=(id:string)=>sorted.findIndex(x=>final(x)===final(id))+1;const metricsByPlayer=new Map(calculateSessionResultMetrics(ids,sessionResults.games).map(metric=>[metric.playerId,metric]));return <><div className={"score-sheet score-sheet--"+ids.length}><div className="score-sheet__corner">半荘</div>{ids.map(id=><div className="score-sheet__player" key={"rh"+id}>{playerNameById(id)}</div>)}{sessionResults.games.map(g=><div className="score-sheet__row" key={g.id}><div className={resultsBackView==="history"&&appAuth?.user.systemRole==="admin"?"score-sheet__label score-sheet__label--actions":"score-sheet__label"}><span>{g.sequence}</span>{resultsBackView==="history"&&appAuth?.user.systemRole==="admin"?<button className="icon-action" type="button" aria-label={`${g.sequence}半荘目の結果を修正`} title="結果を修正" onClick={()=>setHistoryEditingGameId(g.id)}><svg className="edit-pencil-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4.2L19 9.2 14.8 5 4 15.8V20Z"/><path d="m13.7 6.1 4.2 4.2"/><path d="M4 20h16"/></svg></button>:null}</div>{ids.map(id=><div className={`score-sheet__value ${numberClass(g.results.find(r=>r.playerId===id)?.scorePoint??0)}`} key={id}>{formatScore(g.results.find(r=>r.playerId===id)?.scorePoint??0)}</div>)}</div>)}<div className="score-sheet__row score-sheet__row--subtotal"><div className="score-sheet__label">小計</div>{ids.map(id=><div className={`score-sheet__value ${numberClass(sums.get(id)??0)}`} key={id}>{formatScore(sums.get(id)??0)}</div>)}</div><div className="score-sheet__row"><div className="score-sheet__label">チップ</div>{ids.map(id=><div className={`score-sheet__value ${numberClass(chip(id))}`} key={id}>{formatScore(chip(id))}</div>)}</div><div className="score-sheet__row"><div className="score-sheet__label">換算</div>{ids.map(id=><div className={`score-sheet__value ${numberClass(chip(id)*(sessionResults.session.chipRate??5))}`} key={id}>{formatScore(chip(id)*(sessionResults.session.chipRate??5))}</div>)}</div><div className="score-sheet__row score-sheet__row--subtotal"><div className="score-sheet__label">合計</div>{ids.map(id=><div className={`score-sheet__value ${numberClass(final(id))}`} key={id}>{formatScore(final(id))}</div>)}</div><div className="score-sheet__row"><div className="score-sheet__label">順位</div>{ids.map(id=><div className="score-sheet__value" key={id}>{rank(id)}位</div>)}</div><div className="score-sheet__row"><div className="score-sheet__label">平均</div>{ids.map(id=>{const metric=metricsByPlayer.get(id);const average=metric?.averageScorePoint??0;return <div className={`score-sheet__value ${numberClass(average)}`} key={"avg"+id}>{average>0?"+":""}{average.toFixed(1)}</div>})}</div><div className="score-sheet__row"><div className="score-sheet__label">勝率</div>{ids.map(id=>{const metric=metricsByPlayer.get(id);return <div className="score-sheet__value session-result-metric__value" key={"win"+id}><span>{(metric?.winRate??0).toFixed(1)}%</span><small>{metric?.firstPlaceCount??0}/{metric?.gameCount??sessionResults.games.length}</small></div>})}</div></div>{resultsBackView==="history"&&appAuth?.user.systemRole==="admin"&&historyEditingGameId?<FinalizedGameCorrection game={sessionResults.games.find(game=>game.id===historyEditingGameId)!} participantPlayerIds={ids} playerNameById={playerNameById} disabled={isBusy} onCancel={()=>setHistoryEditingGameId(null)} onBusyChange={setIsBusy} onError={setErrorMessage} onSaved={async()=>{const refreshed=await services.getSessionResults.execute(sessionResults.session.id);if(!refreshed.ok||!refreshed.value){setErrorMessage(refreshed.ok?"最新のSession結果を読み込めませんでした。":refreshed.error.userMessage??"最新のSession結果を読み込めませんでした。");return;}setSessionResults(refreshed.value);setHistoryEditingGameId(null);setStatusMessage("半荘結果を修正しました。");}}/>:null}<div className={"score-sheet score-sheet--"+ids.length}><div className="score-sheet__corner">名前</div>{ids.map(id=><div className="score-sheet__player" key={"rf"+id}>{playerNameById(id)}</div>)}</div>{(()=>{const max=Math.max(1,...ids.map(id=>Math.abs(final(id))));return <div className="diverging-chart session-result-chart" aria-label="Session最終ポイント"><div className="diverging-chart__head"><span>− pt</span><strong>名前</strong><span>＋ pt</span></div>{ids.map(id=>{const value=final(id);const width=Math.abs(value)/max*100;return <div className="diverging-chart__row" key={"result-chart-"+id}><div className="diverging-chart__negative">{value<0?<><span className="diverging-chart__value number--negative">{formatScore(value)}</span><span className="diverging-chart__bar" style={{width:width+"%"}}/></>:null}</div><div className="diverging-chart__name" title={playerNameById(id)}>{playerNameById(id)}</div><div className="diverging-chart__positive">{value>0?<><span className="diverging-chart__bar" style={{width:width+"%"}}/><span className="diverging-chart__value">{formatScore(value)}</span></>:value===0?<span className="diverging-chart__zero">0</span>:null}</div></div>})}</div>})()}{resultsBackView==="history"&&sessionResults.session.status==="finalized"?<SessionPerformanceAnalysis key={sessionResults.session.id} results={sessionResults} playerNameById={playerNameById}/>:null}{sessionResults.session.status==="active"?<div className="result-review-actions"><Button block variant="secondary" disabled={isBusy} onClick={()=>{setSessionResults(null);setStatusMessage(null);setView("home");}}>修正する</Button><Button block disabled={isBusy} onClick={()=>void handleFinalizeSession()}>終了を確定</Button></div>:resultsBackView==="history"&&canDeleteSession?<div className="result-review-actions"><Button block onClick={()=>{setSessionResults(null);setStatusMessage(null);setView("history");}}>過去の麻雀へ戻る</Button><button className="button button--danger" type="button" disabled={isBusy} onClick={()=>setSessionPendingDelete(sessionResults.session)}>Sessionを削除</button></div>:<Button block onClick={()=>{setSessionResults(null);setStatusMessage(null);setView(resultsBackView);}}>{resultsBackView==="history"?"過去の麻雀へ戻る":"Homeへ戻る"}</Button>}</>})()}
      </section>:
      view==="player-performance"&&group&&performancePlayerId?<PlayerPerformanceDetail players={players} groupId={group.id} playerId={performancePlayerId} playerName={playerNameById(performancePlayerId)} initialPeriod={performancePeriod} initialYear={performanceYear} initialMonth={performanceMonth} onBack={()=>navigateSafely(()=>window.history.back())}/>:
      view==="performance"&&group?<section className="session-setup"><p className="screen-eyebrow">PERFORMANCE</p><h1>成績</h1><div className="period-controls"><div className="period-tabs">{(["all","year","month"] as const).map(p=><button key={p} type="button" className={performancePeriod===p?"tag-toggle tag-toggle--active":"tag-toggle"} onClick={()=>{setPerformancePeriod(p);void loadPerformance(p);}}>{p==="all"?"通算":p==="year"?"年間":"月間"}</button>)}</div>{performancePeriod!=="all"?<div className="period-selectors"><select aria-label="年" value={performanceYear} onChange={e=>{const y=Number(e.target.value);setPerformanceYear(y);void loadPerformance(performancePeriod,y,performanceMonth);}}>{Array.from({length:6},(_,i)=>new Date().getFullYear()-i).map(y=><option key={y} value={y}>{y}年</option>)}</select>{performancePeriod==="month"?<select aria-label="月" value={performanceMonth} onChange={e=>{const m=Number(e.target.value);setPerformanceMonth(m);void loadPerformance("month",performanceYear,m);}}>{Array.from({length:12},(_,i)=>i+1).map(m=><option key={m} value={m}>{m}月</option>)}</select>:null}</div>:null}</div>{isPerformanceLoading&&performance.length===0?<p className="empty-hint">成績を読み込んでいます…</p>:performanceLoadFailed?<div className="read-retry"><p className="empty-hint">成績を読み込めませんでした。</p><Button variant="secondary" onClick={()=>void loadPerformance()}>再読み込み</Button></div>:performance.length===0?<p className="empty-hint">終了済みSessionの成績はまだありません。</p>:<>{(()=>{const max=Math.max(1,...performance.map(a=>Math.abs(a.finalPointTotal)));return <div className="diverging-chart" aria-label="プレイヤー別最終ポイント"><div className="diverging-chart__head"><span>− pt</span><strong>名前</strong><span>＋ pt</span></div>{performance.map(a=>{const value=a.finalPointTotal;const width=Math.abs(value)/max*100;return <div className="diverging-chart__row" key={"chart-"+a.playerId}><div className="diverging-chart__negative">{value<0?<><span className="diverging-chart__value number--negative">{formatScore(value)}</span><span className="diverging-chart__bar" style={{width:width+"%"}}/></>:null}</div><div className="diverging-chart__name" title={playerNameById(a.playerId)}>{playerNameById(a.playerId)}</div><div className="diverging-chart__positive">{value>0?<><span className="diverging-chart__bar" style={{width:width+"%"}}/><span className="diverging-chart__value">{formatScore(value)}</span></>:value===0?<span className="diverging-chart__zero">0</span>:null}</div></div>})}</div>})()}<div className="performance-list">{performance.map((a,index)=>{const average=a.gameCount===0?0:a.mahjongPointTotal/a.gameCount;const gameWinRate=a.gameCount===0?0:a.gameFirstPlaceCount/a.gameCount*100;const sessionWinRate=a.sessionCount===0?0:a.sessionFirstPlaceCount/a.sessionCount*100;return <article className="performance-card" key={a.playerId}><div><span className="performance-card__rank">{index+1}</span><button className="performance-card__player-link" type="button" onClick={()=>{setPerformancePlayerId(a.playerId);pushView("player-performance");}}><strong>{playerNameById(a.playerId)}</strong></button></div><dl><div className="performance-card__points"><dt>最終pt</dt><dd className={numberClass(a.finalPointTotal)}>{formatScore(a.finalPointTotal)}</dd><small>（麻雀 <span className={numberClass(a.mahjongPointTotal)}>{formatScore(a.mahjongPointTotal)}</span> / チップ <span className={numberClass(a.finalPointTotal-a.mahjongPointTotal)}>{formatScore(a.finalPointTotal-a.mahjongPointTotal)}</span>）</small></div><div className="performance-card__metric"><dt>平均</dt><dd className={numberClass(average)}>{average>0?"+":""}{average.toFixed(1)}</dd></div><div className="performance-card__metric"><dt>半荘勝率</dt><dd>{formatPercent(gameWinRate)}<small>{a.gameFirstPlaceCount}/{a.gameCount}</small></dd></div><div className="performance-card__metric"><dt>Session勝率</dt><dd>{formatPercent(sessionWinRate)}<small>{a.sessionFirstPlaceCount}/{a.sessionCount}</small></dd></div></dl></article>})}</div></>}</section>:
      view==="history"&&group?<section className="session-setup"><p className="screen-eyebrow">HISTORY</p><h1>過去の麻雀</h1><div className="history-calendar"><div className="history-calendar__nav"><button type="button" aria-label="前月" disabled={isHistoryLoading} onClick={()=>void moveHistoryMonth(-1)}>‹</button><strong>{historyYear}年{historyMonth}月</strong><button type="button" aria-label="翌月" disabled={isHistoryLoading} onClick={()=>void moveHistoryMonth(1)}>›</button></div><div className="history-calendar__weekdays">{["日","月","火","水","木","金","土"].map(d=><span key={d}>{d}</span>)}</div><div className="history-calendar__days">{historyCalendarCells.map((day,index)=>day===null?<span className="history-calendar__blank" key={`b${index}`}/>:<span className={"history-calendar__day "+(historySessionDates.has(`${historyYear}-${String(historyMonth).padStart(2,"0")}-${String(day).padStart(2,"0")}`)?"history-calendar__day--played":"")} key={day}>{day}{historySessionDates.has(`${historyYear}-${String(historyMonth).padStart(2,"0")}-${String(day).padStart(2,"0")}`)?<i aria-label="Sessionあり"/>:null}</span>)}</div></div><h2 className="history-month-title">{historyYear}年{historyMonth}月の麻雀</h2>{isHistoryLoading?<p className="empty-hint">過去の麻雀を読み込んでいます…</p>:historyLoadFailed?<div className="read-retry"><p className="empty-hint">過去の麻雀を読み込めませんでした。</p><Button variant="secondary" onClick={()=>void loadHistoryMonth(historyYear,historyMonth)}>再読み込み</Button></div>:history.length===0?<p className="empty-hint">この月のSessionはありません。</p>:<div className="form-stack">{history.map(s=><div className="history-session-row" style={{gridTemplateColumns:"minmax(0,1fr)"}} key={s.id}><button className="history-session-open" type="button" disabled={isBusy} onClick={()=>void openHistoryResult(s.id)}><span className="history-session-date">{Number(s.sessionDate.slice(5,7))}月{Number(s.sessionDate.slice(8,10))}日</span><span className="history-session-count">{historyGameCounts[s.id]??0}半荘</span>{s.note?.trim()?<span className="history-session-note">· {s.note}</span>:null}</button></div>)}</div>}</section>:
      view==="groups"&&appAuth?.user.systemRole==="admin"?<section className="session-setup"><p className="screen-eyebrow">GROUPS</p><h1>グループ管理</h1><p className="screen-lead">グループの切り替え・名前変更・追加を行います。</p><div className="group-management-list">{groups.map(g=><div className="group-management-row" key={g.id}><div><strong>{g.name}</strong>{g.id===group?.id?<span className="group-current-badge">選択中</span>:null}</div><div className="group-management-actions">{g.id!==group?.id?<Button variant="quiet" disabled={isBusy} onClick={()=>void switchGroup(g.id)}>切り替え</Button>:null}<Button variant="secondary" disabled={isBusy} onClick={()=>{setEditingGroupId(g.id);setEditingGroupName(g.name);setEditingGroupExpectedUpdatedAt(g.updatedAt);}}>名前変更</Button></div>{editingGroupId===g.id?<form className="group-rename-form" onSubmit={handleRenameGroup}><TextField id={"group-rename-"+g.id} label="グループ名" maxLength={GROUP_NAME_MAX_LENGTH} value={editingGroupName} onChange={e=>setEditingGroupName(e.target.value)} autoFocus/><div className="group-management-actions"><Button type="button" variant="quiet" onClick={()=>{setEditingGroupId(null);setEditingGroupName("");setEditingGroupExpectedUpdatedAt(null);}}>キャンセル</Button><Button type="submit" disabled={isBusy}>変更</Button></div></form>:null}</div>)}</div><form className="form-stack group-create-panel" onSubmit={handleCreateAdditionalGroup}><h2>新しいグループ</h2><TextField id="additional-group-name" label="グループ名" maxLength={GROUP_NAME_MAX_LENGTH} value={groupName} onChange={e=>setGroupName(e.target.value)}/><Button block disabled={isBusy} type="submit">＋ 新しいグループを作成</Button></form></section>:
      view==="members"&&group?<section className="session-setup"><p className="screen-eyebrow">GROUP</p><h1>メンバー管理</h1><p className="screen-lead">Player・LINE連携・グループ権限をまとめて管理します。</p><MemberAccessManagement group={group} players={players}/>{showAddPlayer?<form className="form-stack member-add-panel" onSubmit={handleAddPlayer}><TextField id="player-name" label="名前" maxLength={PLAYER_NAME_MAX_LENGTH} value={playerName} onChange={e=>setPlayerName(e.target.value)} autoFocus/><div className="member-add-actions"><Button type="button" variant="quiet" onClick={()=>{setShowAddPlayer(false);setPlayerName("");}}>キャンセル</Button><Button type="submit" variant="secondary" disabled={isBusy}>追加</Button></div></form>:<Button block variant="secondary" onClick={()=>setShowAddPlayer(true)}>＋ メンバーを追加</Button>}</section>:
      view==="session-setup"&&group?<section className="session-setup">
        <p className="screen-eyebrow">SESSION SETUP</p><h1>今日の参加者</h1>
        <TextField id="session-date" label="日付" type="date" value={sessionDate} onChange={e=>setSessionDate(e.target.value)}/>
        <fieldset className="member-choices"><legend>参加するメンバー</legend><div className="member-choice-list">{players.map(p=>{
          const selected=selectedPlayerIds.includes(p.id),locked=!selected&&selectedPlayerIds.length>=4;
          return <label className={"member-choice "+(selected?"member-choice--selected ":"")+(locked?"member-choice--disabled":"")} key={p.id}><input type="checkbox" checked={selected} disabled={locked} onChange={()=>toggleParticipant(p.id)}/><span className="member-choice__name">{p.displayName}</span><span className="member-choice__state">{selected?"参加":"不参加"}</span></label>;
        })}</div></fieldset>
        <div className="selection-summary"><span>{selectedPlayerIds.length}人選択</span><strong>{selectedPlayerIds.length===3||selectedPlayerIds.length===4?getModeLabel(selectedPlayerIds.length):"3人または4人を選択"}</strong></div>{canManageGroup?<details className="session-rule-override" open={showSessionRuleOverride} onToggle={e=>setShowSessionRuleOverride((e.currentTarget as HTMLDetailsElement).open)}><summary>今回だけルールを変更</summary><p className="score-sheet__hint">このSessionだけに適用します。グループの標準ルールは変わりません。</p><div className="rule-fields"><label>持ち点<input type="number" min="1" step="1000" value={sessionStartingPoints} onChange={e=>setSessionStartingPoints(Number(e.target.value))}/></label><label>返し点<input type="number" min="1" step="1000" value={sessionReturnPoints} onChange={e=>setSessionReturnPoints(Number(e.target.value))}/></label><label>チップ倍率<input type="number" min="0" step="1" value={sessionChipRate} onChange={e=>setSessionChipRate(Number(e.target.value))}/></label></div></details>:null}
        <Button block disabled={![3,4].includes(selectedPlayerIds.length)||isBusy} onClick={()=>void handleStartSession()}>このメンバーで開始</Button>
      </section>:
      view==="rules"&&group&&canManageGroup?<section className="session-setup"><p className="screen-eyebrow">ADVANCED SETTINGS</p><h1>麻雀ルール</h1><p className="screen-lead">通常は変更不要です。変更内容は次に開始するSessionから適用され、過去のSessionには影響しません。</p><div className="rule-fields"><label>持ち点<input type="number" min="1" step="1000" value={ruleStartingPoints} onChange={e=>setRuleStartingPoints(Number(e.target.value))}/></label><label>返し点<input type="number" min="1" step="1000" value={ruleReturnPoints} onChange={e=>setRuleReturnPoints(Number(e.target.value))}/></label><label>チップ倍率<input type="number" min="0" step="1" value={ruleChipRate} onChange={e=>setRuleChipRate(Number(e.target.value))}/></label></div><p className="score-sheet__hint">現在: {(group.startingPoints??35000).toLocaleString()}点持ち / {(group.returnPoints??40000).toLocaleString()}点返し / チップ×{group.chipRate??5}</p><p className="score-sheet__hint">持ち点・返し点はSessionのルール記録として保存します。半荘スコアは精算済みの±ポイントを直接入力し、チップ倍率だけを合計へ自動反映します。</p><Button block disabled={isBusy||ruleStartingPoints<=0||ruleReturnPoints<=0||ruleChipRate<0} onClick={()=>void saveGroupRules()}>標準ルールを保存</Button></section>:
      group===null&&appAuth?.user.systemRole!=="admin"?<section className="login-gate"><p className="screen-eyebrow">INVITATION REQUIRED</p><h1>招待を待っています</h1><p>LINEログインは完了していますが、まだ三麻スコアのグループに参加していません。</p><p>管理者から届いた招待URLをこの端末で開いて、もう一度LINEログインしてください。</p><p className="login-gate__note">通常の「LINEでログイン」から入っただけでは、Playerとの紐付けやグループ参加は行いません。</p></section>:
      group===null?<section className="welcome"><p className="screen-eyebrow">FIRST SETUP</p><h1>最初のグループを作る</h1><form className="form-stack" onSubmit={handleCreateGroup}><TextField id="group-name" label="グループ名" maxLength={GROUP_NAME_MAX_LENGTH} value={groupName} onChange={e=>setGroupName(e.target.value)}/><Button block disabled={isBusy} type="submit">グループを作成</Button></form></section>:
      activeSession?<section className="score-session">
        <div className="score-session__heading"><div><p className="screen-eyebrow">SCORE SHEET</p><h1>{activeSession.session.sessionDate}</h1><p className="score-session__meta">{getModeLabel(participantIds.length)} · {games.length}半荘</p></div></div>
        <div className={"score-sheet score-sheet--"+participantIds.length}>
          <div className="score-sheet__corner">半荘</div>{participantIds.map(id=><div className="score-sheet__player" key={"h"+id}>{playerNameById(id)}</div>)}
          {games.map(game=><div className="score-sheet__row" key={game.id}>
            <div className="score-sheet__label score-sheet__label--actions"><span>{game.sequence}</span><button className="icon-action" type="button" aria-label={`${game.sequence}半荘目を編集`} title="編集" onClick={()=>startEditGame(game)}><svg className="edit-pencil-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4.2L19 9.2 14.8 5 4 15.8V20Z"/><path d="m13.7 6.1 4.2 4.2"/><path d="M4 20h16"/></svg></button></div>{participantIds.map(id=>{const v=resultFor(game,id);return <div className={`score-sheet__value ${v===undefined?"":numberClass(v)}`} key={id}>{v===undefined?"—":formatScore(v)}</div>;})}
          </div>)}
          <div className="score-sheet__row score-sheet__row--input">
            <div className="score-sheet__label">{editingGameId?"訂正":games.length+1}</div>{participantIds.map(id=><div className="score-sheet__input-cell" key={id}>{missingId===id&&calculatedScore!==null?<output className={numberClass(calculatedScore)}>{formatScore(calculatedScore)}</output>:<><input aria-label={playerNameById(id)+"のポイント"} inputMode="numeric" pattern="[0-9]*" placeholder="入力" value={scoreInputs[id]??""} onChange={e=>setScoreInputs(current=>({...current,[id]:e.target.value.replace(/[^0-9-]/g,"")}))}/><button className="sign-toggle" type="button" onClick={()=>toggleScoreSign(id)} disabled={!scoreInputs[id]}>±</button></>}</div>)}
          </div>
          <div className="score-sheet__row score-sheet__row--subtotal"><div className="score-sheet__label">小計</div>{participantIds.map(id=><div className={`score-sheet__value ${numberClass(totals.get(id)??0)}`} key={id}>{formatScore(totals.get(id)??0)}</div>)}</div>
          <div className="score-sheet__corner">半荘</div>{participantIds.map(id=><div className="score-sheet__player" key={"f"+id}>{playerNameById(id)}</div>)}
        </div>
        <p className="score-sheet__hint">1人分だけ空欄にして、残りを入力してください。負数は数字を入力してから ± を押します。</p>
        <Button block disabled={!canCalculate||isBusy} onClick={()=>void handleSaveGame()}>{isBusy?"保存しています…":editingGameId?"訂正を保存":"この半荘を保存"}</Button>
        {editingGameId?<div className="edit-actions"><Button block variant="quiet" onClick={()=>{setEditingGameId(null);setScoreInputs({});}}>訂正をやめる</Button><button className="delete-icon-action" type="button" aria-label="この半荘を削除" title="削除" onClick={()=>{const game=games.find(item=>item.id===editingGameId);if(game)setGamePendingDelete(game);}}>🗑</button></div>:null}
        <section className="settlement"><h2>チップ・メモ</h2><p className="score-sheet__hint">チップも1人分だけ空欄にします。1枚 = {(activeSession.session.chipRate??5)}pt。</p><div className={"score-sheet score-sheet--"+participantIds.length}><div className="score-sheet__corner">チップ</div>{participantIds.map(id=><div className="score-sheet__player" key={"ch"+id}>{playerNameById(id)}</div>)}<div className="score-sheet__row score-sheet__row--input"><div className="score-sheet__label">枚</div>{participantIds.map(id=><div className="score-sheet__input-cell" key={id}>{chipMissingId===id&&calculatedChip!==null?<output className={numberClass(calculatedChip)}>{formatScore(calculatedChip)}</output>:<><input aria-label={playerNameById(id)+"のチップ枚数"} inputMode="numeric" pattern="[0-9]*" value={chipInputs[id]??""} placeholder="入力" onChange={e=>setChipInputs(x=>({...x,[id]:e.target.value.replace(/[^0-9-]/g,"")}))}/><button className="sign-toggle" type="button" onClick={()=>toggleChipSign(id)} disabled={!chipInputs[id]}>±</button></>}</div>)}</div><div className="score-sheet__row"><div className="score-sheet__label">換算</div>{participantIds.map(id=><div className={`score-sheet__value ${numberClass(chipValue(id)*(activeSession.session.chipRate??5))}`} key={id}>{formatScore(chipValue(id)*(activeSession.session.chipRate??5))}</div>)}</div><div className="score-sheet__row score-sheet__row--subtotal"><div className="score-sheet__label">合計</div>{participantIds.map(id=><div className={`score-sheet__value ${numberClass((totals.get(id)??0)+chipValue(id)*(activeSession.session.chipRate??5))}`} key={id}>{formatScore((totals.get(id)??0)+chipValue(id)*(activeSession.session.chipRate??5))}</div>)}</div></div><label className="memo-field">Sessionメモ<textarea maxLength={SESSION_NOTE_MAX_LENGTH} value={sessionNote} onChange={e=>setSessionNote(e.target.value)} /></label><Button block variant="secondary" disabled={isBusy||!hasUnsavedSettlementInput||(hasUnsavedChipInput&&!canSaveChip)} onClick={()=>void saveSessionDetails()}>{isBusy?"保存しています…":"チップ・メモを保存"}</Button></section><section className="session-end">{games.length===0?<Button block variant="quiet" disabled={isBusy} onClick={()=>setShowCancelEmptySessionConfirm(true)}>Sessionを取り消す</Button>:<><div className="session-end__copy"><h2>Sessionを終える</h2><p>すべての結果を確認してから終了します。</p></div><Button block disabled={isBusy} onClick={()=>void handleReviewSession()}>{isBusy?"確認画面を開いています…":"Session終了へ進む"}</Button></>}</section>
      </section>:
      <><section className="home-hero"><p className="screen-eyebrow">SCORE MANAGEMENT</p><h1>麻雀スコア管理</h1><p className="home-hero__description">スコア・チップ・成績を管理</p><div className="home-hero__group-line"><p className="home-hero__meta">{group.name} · {players.length}人登録</p>{groups.length>1?<label className="group-switcher"><span>グループ</span><select aria-label="グループを切り替え" value={group.id} disabled={isBusy} onChange={e=>void switchGroup(e.target.value)}>{groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>:null}</div>{players.length>=3?<Button block onClick={openSessionSetup}>今日の麻雀を始める</Button>:<p className="empty-hint">Sessionを始めるには、メンバーを3人以上登録してください。</p>}<Button block variant="secondary" disabled={isBusy} onClick={()=>void openHistory()}>過去の麻雀を見る</Button><Button block variant="secondary" disabled={isBusy} onClick={()=>void openPerformance()}>通算成績を見る</Button>{appAuth?.user.systemRole==="admin"?<Button block variant="quiet" disabled={isBusy} onClick={()=>pushView("groups")}>グループ管理</Button>:null}{canManageGroup?<button className="member-manage-link" type="button" onClick={openRuleSettings}>詳細設定 <span aria-hidden="true">›</span></button>:null}</section>
      <Section eyebrow="BACKUP" title="データ保全">{services.persistenceMode==="d1"?<><p className="backup-description">麻雀データはクラウド（D1）に保存されています。移行前の端末データは安全用に残しています。</p><p className="score-sheet__hint">選択中のグループの全期間の保存済みデータをJSONで取得できます。</p><div className="backup-actions"><Button variant="secondary" disabled={isBusy} onClick={()=>void exportGroupJson()}>JSONダウンロード</Button></div></>:<><p className="backup-description">この端末の麻雀データをJSONファイルに保存・復元できます。</p><div className="backup-actions"><Button variant="secondary" disabled={isBusy} onClick={()=>void exportBackup()}>バックアップ保存</Button><Button variant="quiet" disabled={isBusy} onClick={()=>backupFileRef.current?.click()}>バックアップ復元</Button><input ref={backupFileRef} className="backup-file-input" type="file" accept="application/json,.json" onChange={e=>void importBackup(e)}/></div></>}</Section><Section eyebrow="GROUP" title="メンバー" action={<span className="member-count">{players.length}人</span>}><div className="member-summary" aria-label="登録メンバー">{players.map(p=><span key={p.id}>{p.displayName}</span>)}</div><button className="member-manage-link" type="button" onClick={()=>{setShowAddPlayer(false);setPlayerName("");pushView("members");}}>メンバー管理 <span aria-hidden="true">›</span></button></Section></>}
          </>}
</main>{sessionPendingDelete?<div className="confirm-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setSessionPendingDelete(null);}}><div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-session-dialog-title"><div className="confirm-dialog__icon confirm-dialog__icon--danger" aria-hidden="true">!</div><h2 id="delete-session-dialog-title">{sessionPendingDelete.sessionDate} のSessionを削除しますか？</h2><p>このSessionの半荘結果も削除され、元に戻せません。</p><div className="confirm-dialog__actions"><Button variant="secondary" disabled={isBusy} onClick={()=>setSessionPendingDelete(null)}>キャンセル</Button><button className="button button--danger" disabled={isBusy} onClick={async()=>{const deleted=await handleDeleteSession(sessionPendingDelete);if(deleted){setSessionResults(null);setView("history");}}}>{isBusy?"削除しています…":"削除する"}</button></div></div></div>:null}{gamePendingDelete?<div className="confirm-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setGamePendingDelete(null);}}><div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-game-dialog-title"><div className="confirm-dialog__icon confirm-dialog__icon--danger" aria-hidden="true">!</div><h2 id="delete-game-dialog-title">{gamePendingDelete.sequence}半荘目を削除しますか？</h2><p>削除した半荘結果は元に戻せません。</p><div className="confirm-dialog__actions"><Button variant="secondary" disabled={isBusy} onClick={()=>setGamePendingDelete(null)}>キャンセル</Button><button className="button button--danger" disabled={isBusy} onClick={()=>void handleDeleteGame(gamePendingDelete)}>{isBusy?"削除しています…":"削除する"}</button></div></div></div>:null}{pendingNavigation?<div className="confirm-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setPendingNavigation(null);}}><div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="navigation-dialog-title"><div className="confirm-dialog__icon" aria-hidden="true">!</div><h2 id="navigation-dialog-title">この画面を離れますか？</h2><p>未保存の入力は破棄されます。</p><div className="confirm-dialog__actions"><Button variant="secondary" onClick={()=>setPendingNavigation(null)}>キャンセル</Button><Button onClick={()=>{const action=pendingNavigation;setPendingNavigation(null);action();}}>破棄して移動</Button></div></div></div>:null}{showRefreshConfirm?<div className="confirm-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setShowRefreshConfirm(false);}}><div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="refresh-dialog-title"><div className="confirm-dialog__icon" aria-hidden="true">↻</div><h2 id="refresh-dialog-title">最新の状態を読み込みますか？</h2><p>未保存の入力は破棄されます。</p><div className="confirm-dialog__actions"><Button variant="secondary" disabled={isSessionRefreshing} onClick={()=>setShowRefreshConfirm(false)}>キャンセル</Button><Button disabled={isSessionRefreshing} onClick={()=>void refreshActiveSession()}>{isSessionRefreshing?"更新しています…":"更新する"}</Button></div></div></div>:null}{showCancelEmptySessionConfirm?<div className="confirm-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setShowCancelEmptySessionConfirm(false);}}><div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-empty-session-dialog-title"><div className="confirm-dialog__icon" aria-hidden="true">↩</div><h2 id="cancel-empty-session-dialog-title">このSessionを取り消しますか？</h2><p>まだ半荘が登録されていません。取り消すと、このSessionの参加者・チップ・メモは削除され、履歴には残りません。</p><div className="confirm-dialog__actions"><Button variant="secondary" disabled={isBusy} onClick={()=>setShowCancelEmptySessionConfirm(false)}>戻る</Button><Button disabled={isBusy} onClick={()=>void handleCancelEmptySession()}>{isBusy?"取り消しています…":"Sessionを取り消す"}</Button></div></div></div>:null}<footer className="app-footer"><p>三麻スコア</p></footer>
  </div>;
}
export default App;
