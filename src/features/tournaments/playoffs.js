const SUNDAY_SLOTS = Array.from({ length: 13 }, (_, index) => {
  const startAt = 9 * 60 + index * 60;
  return `${String(Math.floor(startAt / 60)).padStart(2, '0')}:${String(startAt % 60).padStart(2, '0')}`;
});

export function parseMatchScore(value = '') {
  const raw = String(value).trim();
  const superMarker = /(?:\bSTB(?=\s*[:=\-]?\s*\d)|\bsuper\s*tie[\s-]?break\b|\bs[uú]per\s*tie[\s-]?break\b)/i.exec(raw);
  if (superMarker) {
    const regularSets = [...raw.slice(0, superMarker.index).matchAll(/(\d{1,2})\s*[\/-]\s*(\d{1,2})/g)]
      .map((match) => [Number(match[1]), Number(match[2])]);
    const superScore = /[:=\-]?\s*(\d{1,2})\s*[\/-]\s*(\d{1,2})/.exec(raw.slice(superMarker.index + superMarker[0].length));
    if (regularSets.length !== 2 || !superScore) return null;

    let sets1 = 0;
    let sets2 = 0;
    let games1 = 0;
    let games2 = 0;
    for (const [a, b] of regularSets) {
      if (a === b) return null;
      if (a > b) sets1 += 1;
      else sets2 += 1;
      games1 += a;
      games2 += b;
    }
    if (sets1 !== 1 || sets2 !== 1) return null;

    const super1 = Number(superScore[1]);
    const super2 = Number(superScore[2]);
    const superHigh = Math.max(super1, super2);
    const superMargin = Math.abs(super1 - super2);
    if (superHigh < 11 || superMargin < 2) return null;

    // The super tie-break decides the match and its points count toward games difference.
    games1 += super1;
    games2 += super2;
    return {
      sets1,
      sets2,
      games1,
      games2,
      winner: super1 > super2 ? 1 : 2,
      superTieBreak: { points1: super1, points2: super2 }
    };
  }

  const sets = [...raw.matchAll(/(\d{1,2})\s*[\/-]\s*(\d{1,2})/g)]
    .map((match) => [Number(match[1]), Number(match[2])]);
  if (!sets.length) return null;
  let sets1 = 0;
  let sets2 = 0;
  let games1 = 0;
  let games2 = 0;
  for (const [a, b] of sets) {
    if (a === b) return null;
    if (a > b) sets1 += 1;
    else sets2 += 1;
    games1 += a;
    games2 += b;
  }
  if (sets1 === sets2) return null;
  return { sets1, sets2, games1, games2, winner: sets1 > sets2 ? 1 : 2 };
}

function compareStats(a, b) {
  return b.wins - a.wins
    || b.setDiff - a.setDiff
    || b.gameDiff - a.gameDiff;
}

function seedOrder(size) {
  let seeds = [1, 2];
  while (seeds.length < size) {
    const nextSize = seeds.length * 2;
    seeds = seeds.flatMap((seed) => [seed, nextSize + 1 - seed]);
  }
  return seeds;
}

function avoidSameZoneOpening(entrants, size, winnerCount) {
  const order = seedOrder(size);
  const conflicts = () => {
    const result = [];
    for (let index = 0; index < order.length; index += 2) {
      const seed1 = order[index];
      const seed2 = order[index + 1];
      const a = entrants[seed1 - 1];
      const b = entrants[seed2 - 1];
      if (a && b && a.zone === b.zone) result.push([seed1, seed2]);
    }
    return result;
  };

  for (let attempt = 0; attempt < 64; attempt += 1) {
    const current = conflicts();
    if (!current.length) return true;
    let bestSwap = null;
    let bestCount = current.length;
    for (const [seed1, seed2] of current) {
      const runnerSeed = seed1 > winnerCount ? seed1 : seed2 > winnerCount ? seed2 : null;
      if (!runnerSeed || runnerSeed > entrants.length) continue;
      for (let candidate = winnerCount + 1; candidate <= entrants.length; candidate += 1) {
        if (candidate === runnerSeed) continue;
        [entrants[runnerSeed - 1], entrants[candidate - 1]] = [entrants[candidate - 1], entrants[runnerSeed - 1]];
        const count = conflicts().length;
        [entrants[runnerSeed - 1], entrants[candidate - 1]] = [entrants[candidate - 1], entrants[runnerSeed - 1]];
        if (count < bestCount) {
          bestCount = count;
          bestSwap = [runnerSeed, candidate];
        }
      }
    }
    if (!bestSwap) return false;
    [entrants[bestSwap[0] - 1], entrants[bestSwap[1] - 1]] = [entrants[bestSwap[1] - 1], entrants[bestSwap[0] - 1]];
  }
  return conflicts().length === 0;
}

function roundLabel(size) {
  if (size === 32) return '16avos';
  if (size === 16) return '8vos';
  if (size === 8) return '4tos';
  if (size === 4) return 'Semifinal';
  return 'Final';
}

function scheduleMatches(matches, courtCount) {
  const occupancy = new Map();
  const byId = new Map(matches.map((match) => [match.id, match]));
  for (let slotIndex = 0; slotIndex < SUNDAY_SLOTS.length; slotIndex += 1) {
    const ready = matches.filter((match) => {
      if (match.paseLibre || match.slotIndex != null) return false;
      const sourceSlots = [match.origen1, match.origen2].filter(Boolean).map((id) => {
        const source = byId.get(id);
        return source?.paseLibre ? -1 : source?.slotIndex ?? Number.POSITIVE_INFINITY;
      });
      return Math.max(-1, ...sourceSlots) < slotIndex;
    }).sort((a, b) => b.ordenRonda - a.ordenRonda || a.partido - b.partido);

    while (ready.length && (occupancy.get(slotIndex) || 0) < courtCount) {
      const match = ready.shift();
      const courtNumber = (occupancy.get(slotIndex) || 0) + 1;
      occupancy.set(slotIndex, courtNumber);
      match.slotIndex = slotIndex;
      match.cancha = `Cancha ${courtNumber}`;
      match.diaHora = `Domingo - ${SUNDAY_SLOTS[slotIndex]} HS`;
    }
  }
  return matches.every((match) => match.paseLibre || match.slotIndex != null);
}

export function buildSundayBracket(zones, zoneMatches, courtCount = 2) {
  if (!zones?.length || !zoneMatches.some((match) => match.fase.includes('ZONA'))) {
    return { error: 'Primero genera las zonas y sus partidos.' };
  }
  const unresolved = zoneMatches.filter((match) => match.fase.includes('ZONA') && !parseMatchScore(match.resultado));
  if (unresolved.length) {
    return { error: `Faltan resultados válidos en ${unresolved.length} partido(s) de zona.` };
  }

  const categories = new Map();
  for (const zone of zones || []) {
    const category = zone.categoria || '4ta Caballeros';
    if (!categories.has(category)) categories.set(category, []);
    categories.get(category).push(zone);
  }

  const matches = [];
  for (const [category, categoryZones] of categories) {
    const allStats = new Map();
    const headToHead = new Map();
    const key = (name) => `${category}|${name}`;
    for (const zone of categoryZones) {
      (zone.parejas || []).forEach((name) => {
        if (!allStats.has(key(name))) {
          allStats.set(key(name), {
            name, zone: zone.nombreZona, wins: 0, setDiff: 0, gameDiff: 0
          });
        }
      });
    }

    for (const match of zoneMatches.filter((item) => item.fase.includes('ZONA') && item.categoria === category)) {
      const score = parseMatchScore(match.resultado);
      const a = allStats.get(key(match.pareja1));
      const b = allStats.get(key(match.pareja2));
      if (!score || !a || !b) return { error: `No pude interpretar el resultado de ${match.pareja1} vs. ${match.pareja2}.` };
      const winner = score.winner === 1 ? a : b;
      winner.wins += 1;
      a.setDiff += score.sets1 - score.sets2;
      b.setDiff += score.sets2 - score.sets1;
      a.gameDiff += score.games1 - score.games2;
      b.gameDiff += score.games2 - score.games1;
      headToHead.set(`${key(a.name)}|${key(b.name)}`, score.winner === 1 ? 1 : -1);
      headToHead.set(`${key(b.name)}|${key(a.name)}`, score.winner === 2 ? 1 : -1);
    }

    const rankedZones = categoryZones.map((zone) => {
      if (zone.formatoZona === 'cruces_4') {
        const zoneGames = zoneMatches.filter((match) => match.fase === zone.nombreZona && match.categoria === category);
        const winnerGame = zoneGames.find((match) => match.desenlace === 'ganadores');
        const loserGame = zoneGames.find((match) => match.desenlace === 'perdedores');
        const winnerScore = parseMatchScore(winnerGame?.resultado || '');
        const loserScore = parseMatchScore(loserGame?.resultado || '');
        if (!winnerScore || !loserScore || !winnerGame?.pareja1 || !winnerGame?.pareja2
          || !loserGame?.pareja1 || !loserGame?.pareja2
          || winnerGame.pareja1.startsWith('Ganador del') || loserGame.pareja1.startsWith('Perdedor del')) {
          return { zone, error: `Faltan cruces de ganadores o perdedores en ${zone.nombreZona}.` };
        }
        const winnerName = winnerScore.winner === 1 ? winnerGame.pareja1 : winnerGame.pareja2;
        const runnerName = winnerScore.winner === 1 ? winnerGame.pareja2 : winnerGame.pareja1;
        const thirdName = loserScore.winner === 1 ? loserGame.pareja1 : loserGame.pareja2;
        const fourthName = loserScore.winner === 1 ? loserGame.pareja2 : loserGame.pareja1;
        return { zone, standings: [winnerName, runnerName, thirdName, fourthName].map((name) => allStats.get(key(name))) };
      }
      const standings = (zone.parejas || []).map((name) => allStats.get(key(name)));
      standings.sort(compareStats);
      for (let index = 1; index < standings.length; index += 1) {
        if (compareStats(standings[index - 1], standings[index]) !== 0) continue;
        const tied = standings.filter((team) => compareStats(team, standings[index]) === 0);
        if (tied.length === 2) {
          const result = headToHead.get(`${key(tied[0].name)}|${key(tied[1].name)}`);
          if (result === -1) [standings[index - 1], standings[index]] = [standings[index], standings[index - 1]];
          else if (result !== 1) return { zone, error: `Desempate manual necesario en ${zone.nombreZona}.` };
        } else if (tied.length > 1) {
          return { zone, error: `Desempate manual necesario en ${zone.nombreZona}.` };
        }
      }
      return { zone, standings };
    });
    const tie = rankedZones.find((item) => item.error);
    if (tie) return { error: tie.error };

    const qualificationTiers = [0, 1, 2].map((position) => rankedZones
      .filter(({ zone }) => (zone.parejas || []).length === 4 || position < 2)
      .map(({ standings }) => standings[position])
      .filter(Boolean)
      .sort(compareStats));
    if (rankedZones.some(({ standings }) => standings.length < 2)) {
      return { error: `${category}: cada zona debe tener al menos 2 parejas.` };
    }
    // Four-pair zones qualify their top three; other zones qualify their top two.
    const entrants = qualificationTiers.flat();
    if (entrants.length < 2) return { error: `${category}: se necesitan al menos 2 clasificados.` };
    if (entrants.length > 32) return { error: `${category}: hay más de 32 clasificados; divide la categoría en más cuadros.` };

    const size = 2 ** Math.ceil(Math.log2(entrants.length));
    const fourZoneTwelvePairFormat = rankedZones.length === 4
      && rankedZones.every(({ zone, standings }) => (zone.parejas || []).length === 3 && standings.length === 3)
      && entrants.length === 8;
    let slots;
    if (fourZoneTwelvePairFormat) {
      const byZoneLetter = new Map(rankedZones.map((item) => {
        const letter = /ZONA\s+([A-Z])/i.exec(item.zone.nombreZona || '')?.[1]?.toUpperCase();
        return [letter, item.standings];
      }));
      if (['A', 'B', 'C', 'D'].some((letter) => !byZoneLetter.has(letter))) {
        return { error: `${category}: el formato de 12 parejas requiere las zonas A, B, C y D.` };
      }
      // Orden del modelo compartido: 1A–2B, 2C–1D, 1C–2D y 2A–1B.
      slots = [
        byZoneLetter.get('A')[0], byZoneLetter.get('B')[1],
        byZoneLetter.get('C')[1], byZoneLetter.get('D')[0],
        byZoneLetter.get('C')[0], byZoneLetter.get('D')[1],
        byZoneLetter.get('A')[1], byZoneLetter.get('B')[0]
      ];
    } else {
      if (rankedZones.length > 1 && !avoidSameZoneOpening(entrants, size, rankedZones.length)) {
      return { error: `${category}: no pude evitar un cruce entre parejas de la misma zona en la primera ronda.` };
      }
      const order = seedOrder(size);
      slots = order.map((seed) => entrants[seed - 1] || null);
    }
    const categoryMatches = [];
    let previousRound = [];
    let nodeCount = 0;
    const stages = Math.log2(size);

    for (let stage = 0; stage < stages; stage += 1) {
      const roundSize = size / (2 ** stage);
      const label = roundLabel(roundSize);
      const thisRound = [];
      const pairCount = roundSize / 2;
      for (let game = 0; game < pairCount; game += 1) {
        nodeCount += 1;
        const id = `${category}-r${stage + 1}-m${game + 1}`;
        const source1 = stage ? previousRound[game * 2] : null;
        const source2 = stage ? previousRound[game * 2 + 1] : null;
        const entry1 = stage ? null : slots[game * 2];
        const entry2 = stage ? null : slots[game * 2 + 1];
        const bye = !stage && Boolean(entry1) !== Boolean(entry2);
        const directWinner = bye ? (entry1 || entry2).name : '';
        const match = {
          id,
          tipo: 'llave',
          categoria: category,
          fase: label,
          partido: game + 1,
          ordenRonda: stage,
          pareja1: stage ? `Ganador del partido ${source1}` : entry1?.name || 'Pase libre',
          pareja2: stage ? `Ganador del partido ${source2}` : entry2?.name || 'Pase libre',
          origen1: source1,
          origen2: source2,
          resultado: '',
          ganador: directWinner,
          paseLibre: bye,
          diaHora: '',
          cancha: ''
        };
        categoryMatches.push(match);
        thisRound.push(id);
      }
      previousRound = thisRound;
    }
    matches.push(...categoryMatches);
  }

  if (!scheduleMatches(matches, courtCount)) {
    return { error: 'Con 60 minutos por partido, las canchas configuradas y los horarios del domingo no alcanzan para todos los cruces.' };
  }
  refreshBracketWinners(matches);
  return { matches, error: '' };
}

export function refreshBracketWinners(matches) {
  const byId = new Map(matches.filter((match) => match.tipo === 'llave').map((match) => [match.id, match]));
  const ordered = matches.filter((match) => match.tipo === 'llave').sort((a, b) => a.ordenRonda - b.ordenRonda);
  for (const match of ordered) {
    if (match.paseLibre) continue;
    const source1 = match.origen1 ? byId.get(match.origen1) : null;
    const source2 = match.origen2 ? byId.get(match.origen2) : null;
    if (source1) match.pareja1 = source1.ganador || `Ganador del ${source1.fase} ${source1.partido}`;
    if (source2) match.pareja2 = source2.ganador || `Ganador del ${source2.fase} ${source2.partido}`;
  }
  return matches;
}
