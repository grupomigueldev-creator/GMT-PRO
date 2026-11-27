const MATCH_DURATION_MINUTES = 60;
const FIRST_SLOT_MINUTES = 7 * 60 + 30;
const SLOT_INTERVAL_MINUTES = 30;
const LAST_SLOT_MINUTES = 23 * 60 + 30;
const SLOT_STARTS = Array.from({ length: (LAST_SLOT_MINUTES - FIRST_SLOT_MINUTES) / SLOT_INTERVAL_MINUTES + 1 }, (_, index) => {
  const startAt = FIRST_SLOT_MINUTES + index * SLOT_INTERVAL_MINUTES;
  return `${String(Math.floor(startAt / 60)).padStart(2, '0')}:${String(startAt % 60).padStart(2, '0')}`;
});
const ZONE_DAYS = [
  { label: 'Viernes', key: 'viernes' },
  { label: 'Sábado', key: 'sabado' }
];

function normalize(value = '') {
  return String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function minutes(value, fallback) {
  const match = /^(\d{2}):(\d{2})$/.exec(value || '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : fallback;
}

function availability(pair) {
  const days = normalize(pair.diasDisponibles || 'viernes y sabado');
  const from = minutes(pair.horaDesde, 18 * 60);
  const rawUntil = minutes(pair.horaHasta, 23 * 60);
  return {
    pair,
    days: new Set(ZONE_DAYS.filter(({ key }) => days.includes(key)).map(({ key }) => key)),
    from,
    until: rawUntil === 0 && from > 0 ? 24 * 60 : rawUntil
  };
}

function scheduleLimits(value) {
  const match = /([0-2][0-9]:[0-5][0-9])\s*a\s*([0-2][0-9]:[0-5][0-9])/i.exec(value || '');
  if (!match) return { from: FIRST_SLOT_MINUTES, until: 1440 };
  const from = minutes(match[1], FIRST_SLOT_MINUTES);
  const rawUntil = minutes(match[2], 1440);
  return { from, until: rawUntil === 0 && from > 0 ? 1440 : rawUntil };
}

function availableSlots(pairs, limits = { from: 450, until: 1350 }) {
  const windows = pairs.map(availability);
  return ZONE_DAYS.flatMap(({ label, key }) => SLOT_STARTS
    .filter((start) => {
      const startAt = minutes(start, 0);
      const endAt = startAt + MATCH_DURATION_MINUTES;
      return startAt >= limits.from
        && endAt <= limits.until
        && windows.every((window) => window.days.has(key)
        && startAt >= window.from
        && endAt <= window.until);
    })
    .map((start) => ({ day: label, dayKey: key, start })));
}

function roundRobinMatches(pairs) {
  if (pairs.length === 3) return [[pairs[0], pairs[1]], [pairs[1], pairs[2]], [pairs[2], pairs[0]]];
  const matches = [];
  for (let i = 0; i < pairs.length; i += 1) {
    for (let j = i + 1; j < pairs.length; j += 1) matches.push([pairs[i], pairs[j]]);
  }
  return matches;
}

function zoneMatchSpecs(group, limits) {
  const members = group.members;
  const fixedMatch = (number, a, b, round = 'todos') => ({
    id: `${group.id}-m${number}`,
    group,
    a,
    b,
    rondaZona: round,
    participants: [a, b],
    candidates: availableSlots([a, b], limits)
  });
  if (members.length !== 4) {
    return roundRobinMatches(members).map(([a, b], index) => fixedMatch(index + 1, a, b));
  }

  const opening1 = fixedMatch(1, members[0], members[3], 'apertura');
  const opening2 = fixedMatch(2, members[1], members[2], 'apertura');
  const followUp = (number, outcome) => ({
    id: `${group.id}-m${number}`,
    group,
    a: null,
    b: null,
    rondaZona: outcome,
    participants: members,
    dependencies: [opening1.id, opening2.id],
    parallelGroupId: `${group.id}-definicion`,
    outcome,
    candidates: availableSlots(members, limits)
  });
  return [opening1, opening2, followUp(3, 'ganadores'), followUp(4, 'perdedores')];
}

function taskParticipantName(task, side) {
  const pair = task[side];
  if (pair) return pairName(pair);
  const sourceIndex = side === 'a' ? 0 : 1;
  return `${task.outcome === 'ganadores' ? 'Ganador' : 'Perdedor'} del partido ${sourceIndex + 1}`;
}

function groupIsCompatible(pairs, limits) {
  return roundRobinMatches(pairs).every(([a, b]) => availableSlots([a, b], limits).length > 0);
}

function groupHasCompleteSchedule(pairs, limits) {
  const tasks = roundRobinMatches(pairs).map(([a, b]) => ({
    a,
    b,
    candidates: availableSlots([a, b], limits)
  })).sort((a, b) => a.candidates.length - b.candidates.length);
  if (tasks.some((task) => !task.candidates.length)) return false;
  const scheduled = [];
  const pending = new Set(tasks);

  function search() {
    if (!pending.size) return true;
    let nextTask = null;
    let legal = null;
    for (const task of pending) {
      const options = task.candidates.filter((candidate) => !scheduled.some((item) => {
        if (item.candidate.dayKey !== candidate.dayKey) return false;
        const samePair = item.task.a === task.a || item.task.a === task.b
          || item.task.b === task.a || item.task.b === task.b;
        if (!samePair) return false;
        const start = minutes(candidate.start, 0);
        return start < item.start + MATCH_DURATION_MINUTES
          && item.start < start + MATCH_DURATION_MINUTES;
      }));
      if (!options.length) return false;
      if (!legal || options.length < legal.length) {
        nextTask = task;
        legal = options;
      }
    }
    pending.delete(nextTask);
    for (const candidate of legal) {
      scheduled.push({ task: nextTask, candidate, start: minutes(candidate.start, 0) });
      if (search()) return true;
      scheduled.pop();
    }
    pending.add(nextTask);
    return false;
  }
  return search();
}

function findConstrainedTriple(pairs, limits) {
  let best = null;
  for (let first = 0; first < pairs.length - 2; first += 1) {
    for (let second = first + 1; second < pairs.length - 1; second += 1) {
      for (let third = second + 1; third < pairs.length; third += 1) {
        const members = [pairs[first], pairs[second], pairs[third]];
        const commonSlots = availableSlots(members, limits).length;
        if (!commonSlots || commonSlots > 4) continue;
        if (!groupHasCompleteSchedule(members, limits)) continue;
        const matchSlots = roundRobinMatches(members)
          .reduce((total, [a, b]) => total + availableSlots([a, b], limits).length, 0);
        // Prefer a trio with a narrow shared window; these are the pairs most
        // likely to be split into a larger zone that cannot be fully scheduled.
        if (matchSlots > 15) continue;
        const score = commonSlots * 100 + matchSlots;
        if (!best || score < best.score) best = { members, score };
      }
    }
  }
  return best?.members || null;
}

function createGroupSizeOptions(count, maxGroupSize) {
  const options = [];
  for (let groupCount = Math.ceil(count / maxGroupSize); groupCount <= Math.floor(count / 2); groupCount += 1) {
    const layouts = [];
    function build(remaining, groupsLeft, sizes = []) {
      if (!groupsLeft) {
        if (!remaining) layouts.push(sizes);
        return;
      }
      const largest = Math.min(maxGroupSize, remaining - (groupsLeft - 1) * 2);
      const smallest = Math.max(2, remaining - (groupsLeft - 1) * maxGroupSize);
      for (let size = largest; size >= smallest; size -= 1) build(remaining - size, groupsLeft - 1, [...sizes, size]);
    }
    build(count, groupCount);
    options.push(...layouts);
  }
  const layoutScore = (sizes) => {
    const twoPairZones = sizes.filter((size) => size === 2).length;
    const nonPreferredSizes = sizes.filter((size) => size !== 3 && size !== 4).length;
    const distanceFromThree = sizes.reduce((total, size) => total + Math.abs(size - 3), 0);
    return [nonPreferredSizes, twoPairZones, distanceFromThree, sizes.length];
  };
  options.sort((a, b) => {
    const scoreA = layoutScore(a);
    const scoreB = layoutScore(b);
    for (let index = 0; index < scoreA.length; index += 1) {
      if (scoreA[index] !== scoreB[index]) return scoreA[index] - scoreB[index];
    }
    return 0;
  });
  return options;
}

function partitionWithSizes(pairs, limits, sizes, onPartition) {
  const sorted = [...pairs].sort((a, b) => availableSlots([a], limits).length - availableSlots([b], limits).length);
  let visited = 0;
  const groups = [];

  function fillGroup(groupIndex, remaining) {
    if (groupIndex === sizes.length) return remaining.length === 0;
    const targetSize = sizes[groupIndex];
    const group = [];

    function fillMembers(pool) {
      visited += 1;
      if (visited > 50000) return false;
      if (group.length === targetSize) {
        if (!groupIsCompatible(group, limits)) return false;
        groups.push([...group]);
        if (fillGroup(groupIndex + 1, pool)) return true;
        groups.pop();
        return false;
      }

      const options = pool
        .map((pair, index) => ({ pair, index, slots: availableSlots([pair], limits) }))
        .filter(({ pair, slots }) => slots.length > 0
          && group.every((member) => availableSlots([member, pair], limits).length > 0));
      // Place the most constrained pairs first so flexible pairs can fill later gaps.
      options.sort((a, b) => a.slots.length - b.slots.length);

      for (const option of options) {
        group.push(option.pair);
        const rest = pool.filter((_, index) => index !== option.index);
        if (fillMembers(rest)) return true;
        group.pop();
      }
      return false;
    }

    return fillMembers(remaining);
  }

  return fillGroup(0, sorted) ? groups : null;
}

function partitionCompatiblePairs(pairs, limits, maxGroupSize = 4) {
  for (const sizes of createGroupSizeOptions(pairs.length, maxGroupSize)) {
    const groups = partitionWithSizes(pairs, limits, sizes);
    if (groups) return groups;
  }
  return null;
}

function pairName(pair) {
  return pair.pareja || pair.nombre || 'Pareja';
}

export function buildZoneSchedule(entries, courtCount = 2, generalHours = '') {
  const limits = scheduleLimits(generalHours);
  const byCategory = new Map();
  entries.forEach((entry) => {
    const category = entry.categoria || '4ta Caballeros';
    if (!byCategory.has(category)) byCategory.set(category, []);
    byCategory.get(category).push(entry);
  });

  const groups = [];
  const conflicts = [];
  for (const [category, pairs] of byCategory) {
    if (pairs.length < 2) {
      conflicts.push(`${category}: se necesitan al menos 2 parejas.`);
      continue;
    }
    const withoutZoneAvailability = pairs.filter((pair) => availableSlots([pair], limits).length === 0);
    if (withoutZoneAvailability.length) {
      conflicts.push(`${category}: ${withoutZoneAvailability.map(pairName).join(', ')} no tiene horario válido el viernes o sábado.`);
      continue;
    }
    const assigned = pairs.filter((pair) => String(pair.zonaAsignada || '').trim());
    let categoryGroups;
    if (assigned.length && assigned.length !== pairs.length) {
      conflicts.push(`${category}: completa la zona manual de todas las parejas o deja todas en automático.`);
      continue;
    }
    if (assigned.length) {
      const byZone = new Map();
      pairs.forEach((pair) => {
        const label = String(pair.zonaAsignada).trim().replace(/^zona\s*/i, '').toUpperCase();
        if (!byZone.has(label)) byZone.set(label, []);
        byZone.get(label).push(pair);
      });
      categoryGroups = [...byZone.entries()].sort(([a], [b]) => a.localeCompare(b))
        .map(([label, members]) => ({ label, members }));
      if (categoryGroups.some(({ members }) => members.length < 2 || !groupIsCompatible(members, limits))) {
        conflicts.push(`${category}: alguna zona manual tiene menos de 2 parejas o cruces sin horario común.`);
        continue;
      }
    } else {
      // A single tournament court needs smaller groups so its round-robin can fit.
      const maxGroupSize = courtCount === 1 ? 3 : 4;
      let autoGroups = null;
      const constrainedTriple = findConstrainedTriple(pairs, limits);
      if (constrainedTriple) {
        const remainingPairs = pairs.filter((pair) => !constrainedTriple.includes(pair));
        const remainingGroups = remainingPairs.length
          ? partitionCompatiblePairs(remainingPairs, limits, maxGroupSize)
          : [];
        if (remainingGroups) autoGroups = [constrainedTriple, ...remainingGroups];
      }
      if (!autoGroups) autoGroups = partitionCompatiblePairs(pairs, limits, maxGroupSize);
      if (!autoGroups) {
        conflicts.push(`${category}: no se pudieron formar zonas donde cada pareja tenga un horario común con sus rivales.`);
        continue;
      }
      categoryGroups = autoGroups.map((members, index) => ({
        label: String.fromCharCode(65 + index),
        members
      }));
    }
    categoryGroups.forEach(({ label, members }, index) => {
      const group = {
        id: `${category}-${index + 1}`,
        name: `ZONA ${label} (${category})`,
        category,
        members,
        matches: []
      };
      group.matches = zoneMatchSpecs(group, limits);
      groups.push(group);
    });
  }
  if (conflicts.length && groups.length === 0) return { conflicts };
  const singletonGroups = groups.filter((group) => group.members.length < 2);
  if (singletonGroups.length) {
    return { conflicts: [`No se generó el sorteo: ninguna zona puede quedar con una sola pareja (${singletonGroups.map((group) => group.name).join(', ')}).`] };
  }

  const tasks = groups.flatMap((group) => group.matches.map((match) => ({ ...match, group })));
  const assignments = [];

  function overlaps(startA, startB) {
    // Los intervalos son [inicio, fin): un partido puede comenzar justo
    // cuando termina el anterior de esa pareja o de esa cancha.
    return startA < startB + MATCH_DURATION_MINUTES
      && startB < startA + MATCH_DURATION_MINUTES;
  }

  function canPlace(task, candidate, courtNumber) {
    const startAt = minutes(candidate.start, 0);
    return !assignments.some((assignment) => {
      if (assignment.candidate.dayKey !== candidate.dayKey
        || !overlaps(assignment.startAt, startAt)) return false;
      const sameCourt = assignment.courtNumber === courtNumber;
      const parallelDefinition = task.parallelGroupId
        && assignment.task.parallelGroupId === task.parallelGroupId;
      const samePair = !parallelDefinition && task.participants.some((pair) => assignment.task.participants.includes(pair));
      return sameCourt || samePair;
    });
  }

  function legalPlacements(task) {
    const placements = [];
    const courtNumbers = Array.from({ length: courtCount }, (_, index) => index + 1)
      .sort((a, b) => assignments.filter((assignment) => assignment.courtNumber === a).length
        - assignments.filter((assignment) => assignment.courtNumber === b).length);
    for (const candidate of task.candidates) {
      for (const courtNumber of courtNumbers) {
        if (canPlace(task, candidate, courtNumber)) placements.push({ candidate, courtNumber });
      }
    }
    return placements;
  }

  // Schedule each zone independently, starting with the zones with the fewest
  // available slots. A zone that does not fit stays pending; it does not erase
  // the schedule already found for other zones.
  const orderedGroups = [...groups].sort((a, b) => {
    const score = (group) => tasks
      .filter((task) => task.group === group)
      .reduce((total, task) => total + task.candidates.length, 0);
    return score(a) - score(b);
  });
  for (const group of orderedGroups) {
    const pending = new Set(tasks.filter((task) => task.group === group));
    const initialAssignmentCount = assignments.length;
    let searchNodes = 0;
    const maxSearchNodes = 250000;

    function assignGroup() {
      if (pending.size === 0) return true;
      searchNodes += 1;
      if (searchNodes > maxSearchNodes) return false;
      let task = null;
      let placements = null;
      for (const candidateTask of pending) {
        const dependencies = candidateTask.dependencies || [];
        const dependencyAssignments = dependencies.map((id) => assignments.find((item) => item.task.id === id));
        if (dependencyAssignments.some((item) => !item)) continue;
        const earliestStart = dependencyAssignments.length
          ? Math.max(...dependencyAssignments.map((item) => item.absoluteStart + MATCH_DURATION_MINUTES)) : 0;
        const eligibleTask = { ...candidateTask, candidates: candidateTask.candidates.filter((slot) => {
          const dayOffset = slot.dayKey === 'sabado' ? 1440 : 0;
          return dayOffset + minutes(slot.start, 0) >= earliestStart;
        }) };
        const available = legalPlacements(eligibleTask);
        if (available.length === 0) return false;
        if (!placements || available.length < placements.length) {
          task = candidateTask;
          placements = available;
          if (placements.length === 1) break;
        }
      }
      pending.delete(task);
      for (const { candidate, courtNumber } of placements) {
        assignments.push({ task, candidate, courtNumber, startAt: minutes(candidate.start, 0),
          absoluteStart: (candidate.dayKey === 'sabado' ? 1440 : 0) + minutes(candidate.start, 0) });
        if (assignGroup()) return true;
        assignments.pop();
      }
      pending.add(task);
      return false;
    }

    if (!assignGroup()) {
      assignments.length = initialAssignmentCount;
      conflicts.push(`${group.name}: quedó pendiente porque no se pudieron acomodar todos sus partidos con ${courtCount} ${courtCount === 1 ? 'cancha' : 'canchas'} y los horarios disponibles. Staff puede asignar los horarios manualmente.`);
    }
  }

  const scheduledMatches = assignments
    .sort((a, b) => a.candidate.dayKey.localeCompare(b.candidate.dayKey)
      || a.startAt - b.startAt
      || a.courtNumber - b.courtNumber)
    .map(({ task, candidate, courtNumber }) => ({
      phase: task.group.name,
      category: task.group.category,
      id: task.id,
      rondaZona: task.rondaZona,
      origen1: task.dependencies?.[0] || '',
      origen2: task.dependencies?.[1] || '',
      desenlace: task.outcome || '',
      paraleloId: task.parallelGroupId || '',
      pair1: taskParticipantName(task, 'a'),
      pair2: taskParticipantName(task, 'b'),
      court: `Cancha ${courtNumber}`,
      day: candidate.day,
      start: candidate.start
    }));

  const scheduledByTask = new Map();
  assignments.forEach(({ task, candidate, courtNumber }) => scheduledByTask.set(task, {
    phase: task.group.name,
    category: task.group.category,
    id: task.id,
    rondaZona: task.rondaZona,
    origen1: task.dependencies?.[0] || '',
    origen2: task.dependencies?.[1] || '',
    desenlace: task.outcome || '',
    paraleloId: task.parallelGroupId || '',
    pair1: taskParticipantName(task, 'a'),
    pair2: taskParticipantName(task, 'b'),
    court: `Cancha ${courtNumber}`,
    day: candidate.day,
    start: candidate.start
  }));
  const allTasks = groups.flatMap((group) => tasks.filter((task) => task.group === group));
  const pendingMatches = allTasks.filter((task) => !scheduledByTask.has(task)).map((task) => ({
    phase: task.group.name,
    category: task.group.category,
    id: task.id,
    rondaZona: task.rondaZona,
    origen1: task.dependencies?.[0] || '',
    origen2: task.dependencies?.[1] || '',
    desenlace: task.outcome || '',
    paraleloId: task.parallelGroupId || '',
    pair1: taskParticipantName(task, 'a'),
    pair2: taskParticipantName(task, 'b'),
    court: '',
    day: '',
    start: '',
    pendienteHorario: true
  }));
  const zones = groups.map((group) => ({
    nombreZona: group.name,
    categoria: group.category,
    formatoZona: group.members.length === 4 ? 'cruces_4' : 'round_robin',
    parejas: group.members.map(pairName),
    localidades: group.members.map((pair) => pair.localidad || 'Salto'),
    partidosDetalle: tasks
      .filter((task) => task.group === group)
      .map((task) => {
        const match = scheduledByTask.get(task);
        return {
          partidoId: task.id,
          rondaZona: task.rondaZona,
          origen1: task.dependencies?.[0] || '',
          origen2: task.dependencies?.[1] || '',
          desenlace: task.outcome || '',
          partidoLabel: `${taskParticipantName(task, 'a')} vs. ${taskParticipantName(task, 'b')}`,
          pareja1: taskParticipantName(task, 'a'),
          pareja2: taskParticipantName(task, 'b'),
          diaHs: match ? `${match.day} - ${match.start} HS` : 'Pendiente de horario',
          cancha: match?.court || '',
          pendienteHorario: !match
        };
      })
  }));
  const cronograma = [...scheduledMatches, ...pendingMatches].map((match) => ({
    id: match.id,
    rondaZona: match.rondaZona,
    origen1: match.origen1,
    origen2: match.origen2,
    desenlace: match.desenlace,
    paraleloId: match.paraleloId,
    fase: match.phase,
    categoria: match.category,
    pareja1: match.pair1,
    pareja2: match.pair2,
    cancha: match.court,
    diaHora: match.pendienteHorario ? '' : `${match.day} - ${match.start} HS`,
    resultado: '',
    ...(match.pendienteHorario ? { pendienteHorario: true } : {})
  }));
  return { zones, cronograma, conflicts, scheduledCount: scheduledMatches.length, pendingCount: pendingMatches.length };
}
