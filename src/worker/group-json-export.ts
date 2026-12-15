type Row = Record<string, unknown>;

export class GroupExportError extends Error {
  constructor(readonly code: "group_export_db" | "group_export_incomplete" | "group_export_integrity") {
    super(code);
  }
}

// Every query uses the selected Group, including indirect references. Never SELECT *.
const queries = {
  group: "SELECT id,name,starting_points,return_points,chip_rate,version,created_at,updated_at FROM groups WHERE id=?",
  players: `WITH selected_group AS (SELECT ? AS id), referenced_players AS (
    SELECT player_id FROM group_players WHERE group_id=(SELECT id FROM selected_group)
    UNION SELECT sp.player_id FROM segment_players sp JOIN participant_segments ps ON ps.id=sp.segment_id JOIN sessions s ON s.id=ps.session_id WHERE s.group_id=(SELECT id FROM selected_group)
    UNION SELECT gr.player_id FROM game_results gr JOIN games g ON g.id=gr.game_id JOIN sessions s ON s.id=g.session_id WHERE s.group_id=(SELECT id FROM selected_group)
    UNION SELECT cr.player_id FROM chip_results cr JOIN sessions s ON s.id=cr.session_id WHERE s.group_id=(SELECT id FROM selected_group)
    UNION SELECT gt.player_id FROM game_tags gt JOIN games g ON g.id=gt.game_id JOIN sessions s ON s.id=g.session_id WHERE s.group_id=(SELECT id FROM selected_group)
    UNION SELECT pn.player_id FROM session_participant_notes pn JOIN sessions s ON s.id=pn.session_id WHERE s.group_id=(SELECT id FROM selected_group)
  ) SELECT p.id,p.display_name,p.created_at,p.updated_at FROM players p JOIN referenced_players r ON r.player_id=p.id ORDER BY p.id`,
  groupPlayers: "SELECT group_id,player_id,active FROM group_players WHERE group_id=? ORDER BY player_id",
  sessions: "SELECT id,group_id,session_date,started_at,ended_at,status,note,starting_points,return_points,chip_rate,version,created_at,updated_at FROM sessions WHERE group_id=? ORDER BY started_at,id",
  participantSegments: "SELECT ps.id,ps.session_id,ps.sequence FROM participant_segments ps JOIN sessions s ON s.id=ps.session_id WHERE s.group_id=? ORDER BY ps.session_id,ps.sequence,ps.id",
  segmentPlayers: "SELECT sp.segment_id,sp.player_id,sp.seat_order FROM segment_players sp JOIN participant_segments ps ON ps.id=sp.segment_id JOIN sessions s ON s.id=ps.session_id WHERE s.group_id=? ORDER BY sp.segment_id,sp.seat_order,sp.player_id",
  games: "SELECT g.id,g.session_id,g.segment_id,g.sequence,g.played_at,g.version FROM games g JOIN sessions s ON s.id=g.session_id WHERE s.group_id=? ORDER BY g.session_id,g.sequence,g.id",
  gameResults: "SELECT gr.game_id,gr.player_id,gr.rank,gr.score_point,gr.placement,gr.is_last FROM game_results gr JOIN games g ON g.id=gr.game_id JOIN sessions s ON s.id=g.session_id WHERE s.group_id=? ORDER BY gr.game_id,gr.rank,gr.player_id",
  chipResults: "SELECT cr.session_id,cr.player_id,cr.chip_count FROM chip_results cr JOIN sessions s ON s.id=cr.session_id WHERE s.group_id=? ORDER BY cr.session_id,cr.player_id",
  gameTags: "SELECT gt.game_id,gt.tag_order,gt.type,gt.player_id FROM game_tags gt JOIN games g ON g.id=gt.game_id JOIN sessions s ON s.id=g.session_id WHERE s.group_id=? ORDER BY gt.game_id,gt.tag_order",
  sessionParticipantNotes: "SELECT pn.session_id,pn.player_id,pn.note FROM session_participant_notes pn JOIN sessions s ON s.id=pn.session_id WHERE s.group_id=? ORDER BY pn.session_id,pn.player_id",
} as const;

export async function readGroupJsonExport(db: D1Database, groupId: string) {
  const keys = Object.keys(queries) as (keyof typeof queries)[];
  // D1 batch executes the SELECTs in one transaction; no per-session round trips.
  const results = await db.batch<Row>(keys.map(key => db.prepare(queries[key]).bind(groupId))).catch(() => {
    throw new GroupExportError("group_export_db");
  });
  if (results.length !== keys.length || results.some(result => !result.success || !Array.isArray(result.results))) {
    throw new GroupExportError("group_export_incomplete");
  }
  const rows = Object.fromEntries(keys.map((key, index) => [key, results[index].results])) as Record<keyof typeof queries, Row[]>;
  const { group, ...data } = rows;
  if (group.length === 0) {
    if (Object.values(data).some(values => values.length !== 0)) throw new GroupExportError("group_export_integrity");
    return null;
  }
  const players = new Set(data.players.map(p => p.id));
  const sessions = new Set(data.sessions.map(s => s.id));
  const segments = new Map(data.participantSegments.map(s => [s.id, s.session_id]));
  const games = new Set(data.games.map(g => g.id));
  if (group.length !== 1 || group[0].id !== groupId ||
      data.groupPlayers.some(p => p.group_id !== groupId || !players.has(p.player_id)) ||
      data.sessions.some(s => s.group_id !== groupId) ||
      data.participantSegments.some(s => !sessions.has(s.session_id)) ||
      data.segmentPlayers.some(p => !segments.has(p.segment_id) || !players.has(p.player_id)) ||
      data.games.some(g => !sessions.has(g.session_id) || !segments.has(g.segment_id) || segments.get(g.segment_id) !== g.session_id) ||
      data.gameResults.some(r => !games.has(r.game_id) || !players.has(r.player_id)) ||
      data.gameTags.some(t => !games.has(t.game_id) || (t.player_id !== null && !players.has(t.player_id))) ||
      [...data.chipResults, ...data.sessionParticipantNotes].some(r => !sessions.has(r.session_id) || !players.has(r.player_id))) {
    throw new GroupExportError("group_export_integrity");
  }
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    counts: Object.fromEntries(keys.map(key => [key, rows[key].length])),
    group: group[0],
    ...data,
  };
}
