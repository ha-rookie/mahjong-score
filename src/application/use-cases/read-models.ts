import type {
  Game,
  GroupId,
  Player,
  PlayerId,
  Session,
  SessionId,
} from "../../domain";
import { ok, type Result } from "../../shared/errors";
import type {
  GameRepository,
  GroupRepository,
  PlayerRepository,
  SessionRepository,
} from "../ports";

export class ListGroupsUseCase {
  constructor(private readonly groups: GroupRepository) {}
  execute() { return this.groups.list(); }
}

export class ListPlayersByGroupUseCase {
  constructor(private readonly players: PlayerRepository) {}
  execute(groupId: GroupId): Promise<Result<readonly Player[]>> {
    return this.players.listByGroup(groupId);
  }
}

export interface ActiveSessionSummary {
  readonly session: Session;
  readonly participantPlayerIds: readonly PlayerId[];
}

export class GetActiveSessionUseCase {
  constructor(private readonly sessions: SessionRepository) {}

  execute(groupId: GroupId): Promise<Result<ActiveSessionSummary | null>> {
    return this.sessions.findActiveByGroup(groupId);
  }
}

export class ListGamesBySessionUseCase {
  constructor(private readonly games: GameRepository) {}

  execute(sessionId: SessionId): Promise<Result<readonly Game[]>> {
    return this.games.listBySession(sessionId);
  }
}

export interface SessionResultsSummary {
  readonly session: Session;
  readonly participantPlayerIds: readonly PlayerId[];
  readonly games: readonly Game[];
}

export class GetSessionResultsUseCase {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly games: GameRepository,
  ) {}

  async execute(sessionId: SessionId): Promise<Result<SessionResultsSummary | null>> {
    const session = await this.sessions.findById(sessionId);
    if (!session.ok) return session;
    if (session.value === null) return ok(null);

    const segments = await this.sessions.listSegments(sessionId);
    if (!segments.ok) return segments;
    const firstSegment = [...segments.value].sort((a,b)=>a.sequence-b.sequence)[0];
    if (firstSegment === undefined) return ok(null);

    const games = await this.games.listBySession(sessionId);
    if (!games.ok) return games;

    return ok({ session: session.value, participantPlayerIds: firstSegment.participantPlayerIds, games: games.value });
  }
}

export class ListFinalizedSessionsUseCase {
  constructor(private readonly sessions: SessionRepository) {}
  async execute(groupId: GroupId): Promise<Result<readonly Session[]>> {
    const listed = await this.sessions.listByGroup(groupId);
    if (!listed.ok) return listed;
    return ok([...listed.value].filter(x=>x.status==="finalized").sort((a,b)=>(b.endedAt??b.startedAt).localeCompare(a.endedAt??a.startedAt)));
  }
}

export interface PlayerPerformanceAggregate {
  readonly playerId: PlayerId;
  readonly sessionCount: number;
  readonly gameCount: number;
  readonly mahjongPointTotal: number;
  readonly finalPointTotal: number;
  readonly gameFirstPlaceCount: number;
  readonly sessionFirstPlaceCount: number;
}

export interface PlayerPerformanceDetailAggregate {
  readonly playerId: PlayerId;
  readonly sessionCount: number;
  readonly gameCount: number;
  readonly mahjongPointTotal: number;
  readonly chipCountTotal: number;
  readonly chipPointTotal: number;
  readonly finalPointTotal: number;
  readonly placementTotal: number;
  readonly firstPlaceCount: number;
  readonly secondPlaceCount: number;
  readonly thirdPlaceCount: number;
  readonly fourthPlaceCount: number;
  readonly lastPlaceCount: number;
  readonly sessionFirstPlaceCount: number;
}

export type AnalysisFormat = "all" | "3" | "4";
export interface AnalysisStats {
  count: number;
  points: number;
  average: number | null;
  averagePlacement: number | null;
  topCount: number;
  lastCount: number;
}
export interface AnalysisTrendPoint {
  label: string;
  mahjong: number;
  chip: number | null;
  final: number | null;
}
export interface PlayerPerformanceAnalysis {
  format: AnalysisFormat;
  overall: AnalysisStats;
  formats: { three: AnalysisStats; four: AnalysisStats };
  recent: { limit: number; stats: AnalysisStats }[];
  trend: { unit: "session" | "month" | "year" | "years"; points: AnalysisTrendPoint[] };
  stability: {
    positiveCount: number; negativeCount: number;
    averagePositive: number | null; averageNegative: number | null;
    highest: number | null; lowest: number | null; deviation: number | null;
    longestTop: number; longestLast: number; drawdown: number | null;
  };
  sessions: { count: number; positiveCount: number; averageChip: number | null } | null;
  stages: AnalysisStats[];
  afterLast: AnalysisStats;
  extended?: ExtendedPlayerAnalysis;
}

export interface AnalysisCountedStats extends AnalysisStats { sessionCount: number }
export interface AnalysisMember { id: string; name: string }
export interface AnalysisPlacementStats { placement: number; stats: AnalysisStats; positiveCount: number }
export interface AnalysisInterval { count: number; average: number | null; longest: number | null }
export interface AnalysisActivity {
  groupCount: number; participantCount: number; averageGames: number | null;
  from: string | null; to: string | null; days: number; weeks: number; months: number;
  byMonth: { month: string; count: number }[]; byWeekday: number[];
  groupIntervals: AnalysisInterval; participantIntervals: AnalysisInterval;
}
export interface ExtendedPlayerAnalysis {
  placements: AnalysisPlacementStats[];
  secondGap: { count: number; missing: number; average: number | null };
  sessionCount: number;
  members: { member: AnalysisMember; with: AnalysisCountedStats; without: AnalysisCountedStats }[];
  combinations: { members: AnalysisMember[]; stats: AnalysisCountedStats }[];
  activity: AnalysisActivity | null;
}
