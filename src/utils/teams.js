import { numberOrZero } from './helpers.js';

export function updateTeamValue(updateState, teamId, key, value) {
  updateState((draft) => {
    const team = draft.teams.find((entry) => entry.id === teamId);
    if (team) {
      team[key] = key === "name" ? value : numberOrZero(value);
    }
    return draft;
  }, { coalesceKey: `team-${teamId}-${key}` });
}

export function updateTeamRound(updateState, teamId, roundIndex, value) {
  updateState((draft) => {
    const team = draft.teams.find((entry) => entry.id === teamId);
    if (team) {
      team.rounds[roundIndex] = numberOrZero(value);
    }
    return draft;
  }, { coalesceKey: `team-${teamId}-round-${roundIndex}` });
}

export function updateTeamDoubleTap(updateState, teamId, currentCategoryIndex) {
  updateState((draft) => {
    const team = draft.teams.find((entry) => entry.id === teamId);
    if (!team || team.doubleTapStatus === "used" || currentCategoryIndex === null) {
      return draft;
    }

    if (team.doubleTapStatus === "armed" && team.doubleTapCategoryIndex === currentCategoryIndex) {
      team.doubleTapStatus = "ready";
      team.doubleTapCategoryIndex = null;
      return draft;
    }

    team.doubleTapStatus = "armed";
    team.doubleTapCategoryIndex = currentCategoryIndex;
    return draft;
  });
}
