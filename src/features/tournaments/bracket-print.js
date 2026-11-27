const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

function cleanTeam(value, match, side) {
  const name = String(value || '').trim();
  if (!name || name === 'Pase libre') return name || 'Por definir';
  if (name.startsWith('Ganador del partido')) {
    const sourceId = side === 1 ? match.origen1 : match.origen2;
    const source = (window.torneoCacheActual?.cronograma || []).find((item) => item.id === sourceId);
    return source ? `Ganador · ${source.fase} ${source.partido}` : name;
  }
  return name;
}

function cardSvg(match, x, centerY, width, height) {
  const y = centerY - height / 2;
  const pair1 = escapeHtml(cleanTeam(match.pareja1, match, 1));
  const pair2 = escapeHtml(cleanTeam(match.pareja2, match, 2));
  const winner = String(match.ganador || '');
  const schedule = [match.diaHora?.replace(/\s*HS\s*$/i, ''), match.cancha].filter(Boolean).join(' · ')
    || 'Día · Horario · Cancha: __________________';
  const score = String(match.resultado || '').trim();
  const title = `${match.fase || 'Partido'} · ${match.partido || ''}`;
  const fontFor = (text) => Math.max(12, 18 - Math.max(0, text.length - 23) * 0.25);
  return `<g>
    <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" fill="#d6ffd3" stroke="#17261a" stroke-width="2" />
    <text x="${x + 13}" y="${y + 20}" font-family="Arial,sans-serif" font-size="13" font-weight="700" fill="#233326">${escapeHtml(title)}</text>
    <line x1="${x + 8}" y1="${y + 48}" x2="${x + width - 8}" y2="${y + 48}" stroke="#78927b" stroke-width="1" />
    <text x="${x + 14}" y="${y + 43}" font-family="Arial,sans-serif" font-size="${fontFor(pair1)}" font-weight="${winner && winner === match.pareja1 ? '700' : '500'}" fill="#111">${pair1}</text>
    <text x="${x + 14}" y="${y + 68}" font-family="Arial,sans-serif" font-size="${fontFor(pair2)}" font-weight="${winner && winner === match.pareja2 ? '700' : '500'}" fill="#111">${pair2}</text>
    <text x="${x + width - 12}" y="${y + 43}" text-anchor="end" font-family="Arial,sans-serif" font-size="13" font-weight="700" fill="#17261a">${escapeHtml(score)}</text>
    <text x="${x + 14}" y="${y + height - 7}" font-family="Arial,sans-serif" font-size="10" fill="#445649">${escapeHtml(schedule)}</text>
  </g>`;
}

function bracketSvg(tournament, category, matches) {
  const rounds = [...new Set(matches.map((match) => Number(match.ordenRonda) || 0))]
    .sort((a, b) => a - b)
    .map((order) => matches.filter((match) => (Number(match.ordenRonda) || 0) === order)
      .sort((a, b) => Number(a.partido || 0) - Number(b.partido || 0)));
  if (!rounds.length || !rounds[0].length) return '';

  const cardWidth = 300;
  const cardHeight = 94;
  const columnStep = 370;
  const marginX = 40;
  const firstCount = rounds[0].length;
  const slotGap = firstCount <= 4 ? 150 : Math.max(104, 610 / firstCount);
  const startY = 145;
  const chartHeight = Math.max(620, startY + slotGap * (firstCount - 1) + cardHeight + 90);
  const chartWidth = marginX * 2 + cardWidth + columnStep * (rounds.length - 1);
  const positions = new Map();
  const matchMap = new Map(matches.map((match) => [match.id, match]));
  const cards = [];

  rounds.forEach((round, roundIndex) => {
    const x = marginX + columnStep * roundIndex;
    round.forEach((match, index) => {
      const sourceYs = [match.origen1, match.origen2].filter(Boolean)
        .map((sourceId) => positions.get(sourceId)?.centerY).filter(Number.isFinite);
      const centerY = roundIndex === 0
        ? startY + index * slotGap
        : sourceYs.length ? sourceYs.reduce((sum, value) => sum + value, 0) / sourceYs.length
          : startY + (index + 0.5) * (slotGap * 2 ** roundIndex);
      positions.set(match.id, { x, centerY });
      cards.push(cardSvg(match, x, centerY, cardWidth, cardHeight));
    });
  });

  const connectors = [];
  rounds.slice(1).flat().forEach((child) => {
    const childPosition = positions.get(child.id);
    const sources = [child.origen1, child.origen2].filter(Boolean)
      .map((sourceId) => ({ match: matchMap.get(sourceId), position: positions.get(sourceId) }))
      .filter((source) => source.match && source.position);
    if (sources.length < 2) return;
    const elbowX = sources[0].position.x + cardWidth + 28;
    const ys = sources.map((source) => source.position.centerY);
    connectors.push(`<path d="M ${sources[0].position.x + cardWidth} ${ys[0]} H ${elbowX} M ${sources[1].position.x + cardWidth} ${ys[1]} H ${elbowX} M ${elbowX} ${Math.min(...ys)} V ${Math.max(...ys)} H ${childPosition.x}" fill="none" stroke="#1a2d1d" stroke-width="2" />`);
  });

  const roundHeadings = rounds.map((round, index) => {
    const label = round[0]?.fase || `Ronda ${index + 1}`;
    return `<text x="${marginX + columnStep * index + cardWidth / 2}" y="108" text-anchor="middle" font-family="Arial,sans-serif" font-size="17" font-weight="700" fill="#243729">${escapeHtml(label)}</text>`;
  }).join('');
  const title = `${tournament.nombre || 'Torneo GMT Pro'} · ${category}`;
  return `<section class="bracket-page">
    <svg viewBox="0 0 ${chartWidth} ${chartHeight}" role="img" aria-label="Llave de ${escapeHtml(category)}">
      <rect x="0" y="0" width="${chartWidth}" height="${chartHeight}" fill="#d6ffd3" />
      <text x="${chartWidth / 2}" y="42" text-anchor="middle" font-family="Arial,sans-serif" font-size="27" font-weight="800" fill="#1d2b20">${escapeHtml(tournament.nombre || 'Torneo GMT Pro')}</text>
      <text x="${chartWidth / 2}" y="72" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" font-weight="700" fill="#293a2c">${escapeHtml(category.toUpperCase())} · LLAVE ELIMINATORIA</text>
      <text x="${chartWidth - marginX}" y="45" text-anchor="end" font-family="Arial,sans-serif" font-size="15" font-weight="700" fill="#293a2c">${firstCount * 2} PAREJAS CLASIFICADAS</text>
      ${roundHeadings}
      ${connectors.join('')}
      ${cards.join('')}
    </svg>
  </section>`;
}

window.descargarLlaveImprimible = function() {
  const tournament = window.torneoCacheActual;
  const matches = (tournament?.cronograma || []).filter((match) => match.tipo === 'llave');
  if (!tournament || !matches.length) {
    alert('Primero genera y guarda las llaves del torneo.');
    return;
  }
  const categories = [...new Set(matches.map((match) => match.categoria || 'Categoría'))];
  const pages = categories.map((category) => bracketSvg(tournament, category,
    matches.filter((match) => (match.categoria || 'Categoría') === category))).filter(Boolean);
  if (!pages.length) {
    alert('No encontré llaves imprimibles para las categorías del torneo.');
    return;
  }
  let root = document.getElementById('printableBracketRoot');
  if (!root) {
    root = document.createElement('div');
    root.id = 'printableBracketRoot';
    document.body.append(root);
  }
  root.innerHTML = pages.join('');
  if (!document.getElementById('printableBracketStyles')) {
    const style = document.createElement('style');
    style.id = 'printableBracketStyles';
    style.textContent = `
      #printableBracketRoot{display:none}
      @page{size:A4 landscape;margin:8mm}
      @media print{
        body.printable-bracket-mode>*:not(#printableBracketRoot){display:none!important}
        body.printable-bracket-mode{margin:0!important;background:#d6ffd3!important}
        body.printable-bracket-mode #printableBracketRoot{display:block!important;position:static!important;width:100%!important;background:#d6ffd3!important;color:#111!important}
        #printableBracketRoot .bracket-page{width:100%;height:190mm;overflow:hidden;page-break-after:always;break-after:page}
        #printableBracketRoot .bracket-page:last-child{page-break-after:auto;break-after:auto}
        #printableBracketRoot svg{display:block;width:100%;height:auto;max-height:190mm}
      }`;
    document.head.append(style);
  }
  document.body.classList.add('printable-bracket-mode');
  window.print();
  document.body.classList.remove('printable-bracket-mode');
  root.innerHTML = '';
};
