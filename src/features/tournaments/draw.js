import { db } from "../../firebase/client.js";
import { doc, getDoc, updateDoc, collection, getDocs, writeBatch, runTransaction } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { buildZoneSchedule } from "./scheduling.js";
import { buildSundayBracket, parseMatchScore, refreshBracketWinners } from "./playoffs.js";

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));
let filtroResultadosZonasActual = 'Todos';

function repairThreePairZoneMatches(tournament) {
    const normalizeZoneValue = (value = '') => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    for (const zone of tournament?.zonas || []) {
        const pairs = zone.parejas || [];
        if (pairs.length !== 3) continue;
        const zoneMatches = (tournament.cronograma || []).filter((match) =>
            normalizeZoneValue(match.fase) === normalizeZoneValue(zone.nombreZona)
            && normalizeZoneValue(match.categoria) === normalizeZoneValue(zone.categoria));
        if (zoneMatches.length !== 3 || !zoneMatches.some((match) =>
            /(?:Ganador|Perdedor) del partido/i.test(`${match.pareja1} ${match.pareja2}`))) continue;

        const orderedMatches = [...zoneMatches].sort((a, b) => {
            const aNumber = Number(/-m(\d+)$/.exec(a.id || '')?.[1]) || Number.POSITIVE_INFINITY;
            const bNumber = Number(/-m(\d+)$/.exec(b.id || '')?.[1]) || Number.POSITIVE_INFINITY;
            if (aNumber !== bNumber) return aNumber - bNumber;
            const time = (value = '') => Number(value.match(/[0-2][0-9]:[0-5][0-9]/)?.[0].replace(':', '') || 0);
            return time(a.diaHora || '') - time(b.diaHora || '');
        });
        const byNumber = new Map(orderedMatches.map((match, index) => {
            const number = Number(/-m(\d+)$/.exec(match.id || '')?.[1]);
            return [number >= 1 && number <= 3 ? number : index + 1, match];
        }));
        if ([1, 2, 3].some((number) => !byNumber.has(number)) || new Set(byNumber.values()).size !== 3) continue;
        const fixtures = [[pairs[0], pairs[1]], [pairs[1], pairs[2]], [pairs[2], pairs[0]]];
        fixtures.forEach(([pair1, pair2], index) => {
            const match = byNumber.get(index + 1);
            match.pareja1 = pair1;
            match.pareja2 = pair2;
            match.rondaZona = 'todos';
            delete match.origen1;
            delete match.origen2;
            delete match.desenlace;
            delete match.paraleloId;
            const score = parseMatchScore(match.resultado || '');
            if (score) {
                match.ganador = score.winner === 1 ? pair1 : pair2;
                match.perdedor = score.winner === 1 ? pair2 : pair1;
            } else {
                delete match.ganador;
                delete match.perdedor;
            }
            const detail = (zone.partidosDetalle || []).find((item) => item.partidoId === match.id);
            if (detail) {
                detail.pareja1 = pair1;
                detail.pareja2 = pair2;
                detail.partidoLabel = `${pair1} vs. ${pair2}`;
                detail.rondaZona = 'todos';
                detail.resultado = match.resultado || '';
                detail.ganador = match.ganador || '';
            }
        });
        zone.formatoZona = 'round_robin';
    }
}

        // Sorteo determinístico por compatibilidad de días y horarios de zona.
        window.ejecutarSorteoZonasAutomatico = async function() {
            const editId = document.getElementById('torneo_edit_id').value.trim();
            if (!editId) {
                alert('Primero guarda el torneo en la pestaña Creador.');
                window.switchModalTorneoTab('creador');
                return;
            }

            let entries = [...window.torneoEditandoParejas];
            try {
                const signupSnapshot = await getDocs(collection(db, 'torneos_pro', editId, 'inscriptos'));
                if (!signupSnapshot.empty) {
                    const privateEntries = signupSnapshot.docs.map((signup) => ({ ...signup.data(), _firestoreId: signup.id }));
                    const entryKey = (entry) => `${String(entry.categoria || '4ta Caballeros').trim().toLowerCase()}|${String(entry.pareja || entry.nombre || '').trim().toLowerCase()}`;
                    const keys = new Set(privateEntries.map(entryKey));
                    const legacyEntries = (window.torneoCacheActual?.inscriptos || []).filter((entry) => {
                        const key = entryKey(entry);
                        if (keys.has(key)) return false;
                        keys.add(key);
                        return true;
                    }).map((entry) => ({ ...entry, _legacyEntry: true }));
                    const unsavedEntries = window.torneoEditandoParejas.filter((entry) => !entry._firestoreId && !entry._legacyEntry);
                    entries = [...privateEntries, ...legacyEntries, ...unsavedEntries];
                    window.torneoEditandoParejas = entries;
                    window.torneoInscriptosOriginalIds = privateEntries.map((entry) => entry._firestoreId);
                    window.renderParejasStaffUI?.();
                }
            } catch (error) {
                console.error('No se pudieron recargar las disponibilidades guardadas:', error);
                alert('No pude leer la disponibilidad actual de las parejas. Revisa la conexión y vuelve a intentar.');
                return;
            }
            if (entries.length < 2) {
                alert('Agrega al menos 2 parejas para generar los partidos de zona.');
                return;
            }
            const hasPlayedMatches = (window.torneoCacheActual?.cronograma || [])
                .some((match) => match.tipo === 'llave' || String(match.resultado || '').trim());
            if (hasPlayedMatches) {
                alert('No puedo recalcular el sorteo porque ya hay resultados o llaves guardados. Primero tendrías que resolver esos partidos para no perder resultados disputados.');
                return;
            }

            const courtCount = Number(document.getElementById('torneo_cant_canchas').value
                || window.torneoCacheActual?.cantCanchas) || 2;
            const generalHours = document.getElementById('torneo_horarios').value;
            const result = buildZoneSchedule(entries, courtCount, generalHours);
            if (result.conflicts.length && !(result.zones || []).length) {
                alert('No se generó el sorteo. Revisa la disponibilidad de las parejas:\n\n' + result.conflicts.join('\n'));
                return;
            }

            try {
                await updateDoc(doc(db, 'torneos_pro', editId), {
                    zonas: result.zones,
                    cronograma: result.cronograma,
                    cantCanchas: courtCount,
                    horarios: generalHours,
                    dias: 'Viernes y Sábado Zonas; Domingo Llaves'
                });
                window.torneoCacheActual = {
                    ...(window.torneoCacheActual || {}),
                    zonas: result.zones,
                    cronograma: result.cronograma,
                    cantCanchas: courtCount,
                    horarios: generalHours
                };
                const courtsUsed = new Set((result.cronograma || [])
                    .filter((match) => !match.pendienteHorario && match.cancha)
                    .map((match) => match.cancha)).size;
                if (result.pendingCount > 0 || result.conflicts.length) {
                    alert(`Avance guardado: ${result.scheduledCount || 0} partidos ya tienen horario, se utilizaron ${courtsUsed} de ${courtCount} canchas y ${result.pendingCount || 0} quedaron pendientes. Staff puede asignar los pendientes manualmente en Resultados.\n\n${result.conflicts.join('\n')}`);
                } else {
                    alert(`Zonas y partidos programados según la disponibilidad. Se utilizaron ${courtsUsed} de ${courtCount} canchas.`);
                }
                window.switchModalTorneoTab('resultados');
            } catch (error) {
                console.error('Error al guardar zonas y cronograma:', error);
                alert('No se pudo guardar el sorteo. Revisa tu conexión e inténtalo nuevamente.');
            }
        };
        window.renderResultadosZonasStaffUI = function() {
            const container = document.getElementById('staffResultadosPartidosContainer');
            if (!container) return;
            const t = window.torneoCacheActual;
            repairThreePairZoneMatches(t);

            if (!t || !t.cronograma || t.cronograma.length === 0) {
                container.innerHTML = '<p class="text-slate-500 text-xs text-center py-6 italic">Sortee las zonas en la pestaña 2 primero.</p>';
                return;
            }

            const matches = t.cronograma.map((match, index) => ({ match, index }))
                .filter(({ match }) => String(match.fase || '').includes('ZONA'));
            if (!matches.length) {
                container.innerHTML = '<p class="text-slate-500 text-xs text-center py-6 italic">Sortee las zonas en la pestaña 2 primero.</p>';
                return;
            }
            const pendingCount = matches.filter(({ match }) => match.pendienteHorario || !match.diaHora).length;
            const scoredCount = matches.filter(({ match }) => parseMatchScore(match.resultado)).length;
            const filters = [
                ['Todos', matches.length],
                ['Viernes', matches.filter(({ match }) => (match.diaHora || '').startsWith('Viernes')).length],
                ['Sábado', matches.filter(({ match }) => /^(Sábado|Sabado)/.test(match.diaHora || '')).length],
                ['Pendientes', pendingCount]
            ];
            const visible = matches.filter(({ match }) => {
                if (filtroResultadosZonasActual === 'Pendientes') return match.pendienteHorario || !match.diaHora;
                if (filtroResultadosZonasActual === 'Viernes') return (match.diaHora || '').startsWith('Viernes');
                if (filtroResultadosZonasActual === 'Sábado') return /^(Sábado|Sabado)/.test(match.diaHora || '');
                return true;
            });
            const groups = new Map();
            visible.forEach((item) => {
                const key = `${item.match.fase} · ${item.match.categoria || ''}`;
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(item);
            });
            const filterButtons = filters.map(([name, count]) => `
                <button type="button" onclick="filtrarResultadosZonasStaff('${name}')" class="rounded-full px-3 py-1.5 text-[11px] font-bold transition ${filtroResultadosZonasActual === name ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}">
                    ${name} <span class="ml-1 opacity-70">${count}</span>
                </button>`).join('');
            const groupCards = [...groups.entries()].map(([title, groupMatches]) => {
                const zoneTotal = matches.filter(({ match }) => `${match.fase} · ${match.categoria || ''}` === title).length;
                const zoneScored = matches.filter(({ match }) => `${match.fase} · ${match.categoria || ''}` === title && parseMatchScore(match.resultado)).length;
                const [zoneName, zoneCategory = ''] = title.split(' · ');
                const zonePairCount = (t.zonas || []).find((zone) =>
                    zone.nombreZona === zoneName && (zone.categoria || '') === zoneCategory)?.parejas?.length || 0;
                const rows = groupMatches.map(({ match: c, index }, rowIndex) => {
                    const pendienteHorario = Boolean(c.pendienteHorario || !c.diaHora);
                    const [diaActual, horaActualRaw] = (c.diaHora || '').split(' - ');
                    const horaActual = horaActualRaw?.match(/[0-2][0-9]:[0-5][0-9]/)?.[0] || '';
                    const courtCount = Math.min(2, Math.max(1, Number(t.cantCanchas) || 2));
                    const courtOptions = Array.from({ length: courtCount }, (_, courtIndex) => {
                        const court = `Cancha ${courtIndex + 1}`;
                        return `<option value="${court}" ${c.cancha === court ? 'selected' : ''}>${court}</option>`;
                    }).join('');
                    const dayOptions = ['Viernes', 'Sábado'].map((day) =>
                        `<option value="${day}" ${diaActual === day || (day === 'Sábado' && diaActual === 'Sabado') ? 'selected' : ''}>${day}</option>`).join('');
                    const parsedScore = parseMatchScore(c.resultado);
                    const inferredWinner = parsedScore
                        ? (parsedScore.winner === 1 ? c.pareja1 : c.pareja2)
                        : '';
                    const currentWinner = c.ganador || inferredWinner;
                    const completed = Boolean(parsedScore);
                    return `<tr data-match-index="${index}" class="border-t border-slate-800/90 hover:bg-slate-800/40 transition">
                        <td class="px-2 py-3 text-center text-slate-500 font-mono">${rowIndex + 1}</td>
                        <td class="px-2 py-3 min-w-44"><div class="font-semibold text-[11px] text-white">${escapeHtml(c.pareja1)} <span class="text-slate-500">vs</span> ${escapeHtml(c.pareja2)}</div><div class="mt-1 text-[10px] ${completed ? 'text-emerald-400' : pendienteHorario ? 'text-rose-300' : 'text-slate-500'}">${completed ? 'Resultado cargado' : pendienteHorario ? 'Horario pendiente' : 'Esperando resultado'}</div></td>
                        <td class="px-1.5 py-3"><select id="dia_zona_${index}" aria-label="Día del partido ${rowIndex + 1}" class="w-20 bg-slate-950 border border-slate-700 rounded-lg px-1.5 py-2.5 text-[11px] text-white"><option value="" ${!diaActual ? 'selected' : ''}>Día</option>${dayOptions}</select></td>
                        <td class="px-1.5 py-3"><input id="hora_zona_${index}" aria-label="Hora del partido ${rowIndex + 1}" type="time" min="00:00" max="23:00" value="${horaActual}" class="w-20 bg-slate-950 border border-slate-700 rounded-lg px-1.5 py-2.5 text-[11px] text-white font-mono"></td>
                        <td class="px-1.5 py-3"><select id="cancha_zona_${index}" aria-label="Cancha del partido ${rowIndex + 1}" class="w-24 bg-slate-950 border border-slate-700 rounded-lg px-1.5 py-2.5 text-[11px] text-white"><option value="">Cancha</option>${courtOptions}</select></td>
                        <td class="px-1.5 py-3"><input type="text" id="res_partido_${index}" aria-label="Resultado del partido ${rowIndex + 1}" value="${escapeHtml(c.resultado || '')}" placeholder="6/4 3/6 STB 11/9" oninput="actualizarGanadorPartidoStaff(${index})" class="w-28 bg-slate-950 border border-slate-700 rounded-lg px-1.5 py-2.5 text-center text-[11px] text-white font-mono placeholder:text-slate-600"></td>
                        <td class="px-1.5 py-3"><select id="ganador_zona_${index}" aria-label="Ganador del partido ${rowIndex + 1}" class="w-28 bg-slate-950 border border-slate-700 rounded-lg px-1.5 py-2.5 text-[11px] ${currentWinner ? 'text-emerald-300' : 'text-slate-400'}"><option value="" ${!currentWinner ? 'selected' : ''}>Sin definir</option><option value="${escapeHtml(c.pareja1)}" ${currentWinner === c.pareja1 ? 'selected' : ''}>${escapeHtml(c.pareja1)}</option><option value="${escapeHtml(c.pareja2)}" ${currentWinner === c.pareja2 ? 'selected' : ''}>${escapeHtml(c.pareja2)}</option></select></td>
                        <td class="px-2 py-3 text-right"><button type="button" onclick="guardarResultadoPartidoStaff(${index}, event)" class="inline-flex items-center gap-1 rounded-lg ${completed ? 'bg-emerald-700 hover:bg-emerald-600' : 'bg-sky-600 hover:bg-sky-500'} px-2 py-2.5 text-[10px] font-bold text-white transition"><i class="fa-solid fa-floppy-disk"></i><span>Guardar</span></button></td>
                    </tr>`;
                }).join('');
                return `<section class="overflow-hidden rounded-xl md:rounded-2xl border border-slate-700 bg-slate-900/70">
                    <header class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 bg-slate-900 px-3 py-3">
                        <div class="flex flex-wrap items-center gap-2"><span class="rounded-lg bg-amber-400/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-amber-300">${escapeHtml(title)}</span><span class="text-[11px] text-slate-300">${zonePairCount} parejas · ${zoneTotal} ${zoneTotal === 1 ? 'partido' : 'partidos'} · ${zoneScored}/${zoneTotal} resultados</span></div>
                        <div class="h-1.5 w-24 overflow-hidden rounded-full bg-slate-700"><div class="h-full rounded-full bg-emerald-400 transition-all" style="width:${zoneTotal ? Math.round(zoneScored / zoneTotal * 100) : 0}%"></div></div>
                    </header>
                    <div class="overflow-x-auto"><table class="w-full min-w-[780px] border-collapse text-left text-[11px]">
                        <thead class="bg-slate-950/80 text-[10px] uppercase tracking-wide text-slate-400"><tr><th class="w-8 px-2 py-2.5 text-center">#</th><th class="px-2 py-2.5">Enfrentamiento</th><th class="px-1.5 py-2.5">Día</th><th class="px-1.5 py-2.5">Horario</th><th class="px-1.5 py-2.5">Cancha</th><th class="px-1.5 py-2.5">Resultado</th><th class="px-1.5 py-2.5">Ganador</th><th class="px-2 py-2.5 text-right">Acción</th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table></div>
                </section>`;
            }).join('');
            container.innerHTML = `
                <div class="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/95 p-2.5 backdrop-blur">
                    <div><p class="text-[13px] font-bold text-white">Partidos de zona</p><p class="mt-0.5 text-[11px] text-slate-400">${scoredCount} de ${matches.length} resultados cargados · los horarios y resultados se guardan por partido</p></div>
                    <div class="flex flex-wrap gap-1.5">${filterButtons}</div>
                </div>
                ${groupCards || '<p class="rounded-xl border border-slate-800 bg-slate-900 p-5 text-center text-xs text-slate-400">No hay partidos en este filtro.</p>'}`;
        };

        window.filtrarResultadosZonasStaff = function(filter) {
            filtroResultadosZonasActual = filter;
            window.renderResultadosZonasStaffUI();
        };

        window.actualizarGanadorPartidoStaff = function(idx) {
            const scoreInput = document.getElementById(`res_partido_${idx}`);
            const winnerSelect = document.getElementById(`ganador_zona_${idx}`);
            const match = window.torneoCacheActual?.cronograma?.[idx];
            if (!scoreInput || !winnerSelect || !match) return;
            const score = parseMatchScore(scoreInput.value.trim());
            winnerSelect.value = score ? (score.winner === 1 ? match.pareja1 : match.pareja2) : '';
        };

        window.guardarResultadoPartidoStaff = async function(idx, clickEvent) {
            clickEvent?.preventDefault();
            clickEvent?.stopPropagation();
            const row = clickEvent?.currentTarget?.closest('tr[data-match-index]');
            const targetIndex = row ? Number(row.dataset.matchIndex) : Number(idx);
            const fieldValue = (selector, id) => (row?.querySelector(selector)
                || document.getElementById(`${id}_${targetIndex}`))?.value?.trim() || '';
            const editId = document.getElementById('torneo_edit_id')?.value.trim();
            const resInput = fieldValue('input[id^="res_partido_"]', 'res_partido');
            if (!editId || !window.torneoCacheActual) {
                alert('No se pudo guardar: vuelve a seleccionar el torneo en el panel Staff.');
                return;
            }

            const match = window.torneoCacheActual.cronograma[targetIndex];
            if (!match) {
                alert('No encontré este partido en el torneo. Recarga el torneo y vuelve a intentarlo.');
                return;
            }
            const day = fieldValue('select[id^="dia_zona_"]', 'dia_zona');
            const start = fieldValue('input[id^="hora_zona_"]', 'hora_zona');
            const court = fieldValue('select[id^="cancha_zona_"]', 'cancha_zona');
            const selectedWinner = fieldValue('select[id^="ganador_zona_"]', 'ganador_zona');
            if (!day || !court) {
                alert('Selecciona el día y la cancha del partido.');
                return;
            }
            const score = parseMatchScore(resInput);
            if (resInput && !score) {
                alert('Ingresa 2 sets y, si quedan 1-1, el super tie-break a 11 (ganando por 2), por ejemplo: 6/4 3/6 STB 11/9.');
                return;
            }
            if (selectedWinner && !score) {
                alert('Carga un resultado válido para poder guardar el ganador y actualizar las posiciones.');
                return;
            }
            const inferredWinner = score ? (score.winner === 1 ? match.pareja1 : match.pareja2) : '';
            if (score && selectedWinner && selectedWinner !== inferredWinner) {
                alert(`El marcador indica que ganó ${inferredWinner}. Revisa el resultado o el ganador seleccionado.`);
                return;
            }
            const startMinutes = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5));
            if (!start || startMinutes + 60 > 1440) {
                alert('El partido debe empezar antes de las 23:00 para terminar antes de la medianoche.');
                return;
            }

            const [savedDay, savedTimeRaw] = (match.diaHora || '').split(' - ');
            const savedStart = savedTimeRaw?.match(/[0-2][0-9]:[0-5][0-9]/)?.[0] || '';
            const scheduleChanged = savedDay !== day || savedStart !== start || match.cancha !== court;
            // A pre-existing timetable conflict must not block score entry. Recheck
            // availability only when the staff member is actually changing the slot.
            if (scheduleChanged) {
                const conflicts = window.torneoCacheActual.cronograma.some((other, otherIndex) => {
                    if (otherIndex === targetIndex || !String(other.fase || '').includes('ZONA')) return false;
                    const [otherDay, rawTime] = (other.diaHora || '').split(' - ');
                    const otherStart = rawTime?.match(/[0-2][0-9]:[0-5][0-9]/)?.[0];
                    if (otherDay !== day || !otherStart) return false;
                    const otherMinutes = Number(otherStart.slice(0, 2)) * 60 + Number(otherStart.slice(3, 5));
                    const overlaps = startMinutes < otherMinutes + 60 && otherMinutes < startMinutes + 60;
                    const sameCourt = other.cancha === court;
                    const samePair = [other.pareja1, other.pareja2].some((pair) => [match.pareja1, match.pareja2].includes(pair));
                    const parallelDefinition = match.paraleloId && match.paraleloId === other.paraleloId;
                    return overlaps && (sameCourt || (samePair && !parallelDefinition));
                });
                if (conflicts) {
                    alert('Ese horario se superpone con otro partido en la misma cancha o con una de las parejas. Cambia el horario o la cancha para guardar.');
                    return;
                }
            }

            const priorWinner = match.ganador || '';
            const dependentMatches = (window.torneoCacheActual.cronograma || []).filter((item) =>
                item.fase === match.fase && [item.origen1, item.origen2].includes(match.id));
            if (dependentMatches.some((item) => item.resultado) && priorWinner && priorWinner !== inferredWinner) {
                if (!confirm('Cambiar este ganador dejará sin resultado los cruces posteriores de ganadores/perdedores. ¿Continuar?')) return;
                dependentMatches.forEach((item) => {
                    item.resultado = '';
                    delete item.ganador;
                    delete item.perdedor;
                });
            }
            match.resultado = resInput;
            if (inferredWinner) {
                match.ganador = inferredWinner;
                match.perdedor = inferredWinner === match.pareja1 ? match.pareja2 : match.pareja1;
            } else {
                delete match.ganador;
                delete match.perdedor;
            }
            for (const followUp of dependentMatches) {
                const source1 = window.torneoCacheActual.cronograma.find((item) => item.id === followUp.origen1);
                const source2 = window.torneoCacheActual.cronograma.find((item) => item.id === followUp.origen2);
                const selector = followUp.desenlace === 'ganadores' ? 'ganador' : 'perdedor';
                const fallback = followUp.desenlace === 'ganadores' ? 'Ganador' : 'Perdedor';
                followUp.pareja1 = source1?.[selector] || `${fallback} del partido 1`;
                followUp.pareja2 = source2?.[selector] || `${fallback} del partido 2`;
                if (followUp.resultado && ![followUp.pareja1, followUp.pareja2].includes(followUp.ganador)) {
                    followUp.resultado = '';
                    delete followUp.ganador;
                    delete followUp.perdedor;
                }
            }
            match.diaHora = `${day} - ${start} HS`;
            match.cancha = court;
            match.pendienteHorario = false;
            for (const zone of window.torneoCacheActual.zonas || []) {
                if (zone.nombreZona !== match.fase || zone.categoria !== match.categoria) continue;
                const detailsById = new Map((zone.partidosDetalle || []).map((item) => [item.partidoId, item]));
                const affected = [match, ...dependentMatches];
                affected.forEach((affectedMatch) => {
                    const detail = detailsById.get(affectedMatch.id);
                    if (!detail) return;
                    detail.pareja1 = affectedMatch.pareja1;
                    detail.pareja2 = affectedMatch.pareja2;
                    detail.partidoLabel = `${affectedMatch.pareja1} vs. ${affectedMatch.pareja2}`;
                    detail.resultado = affectedMatch.resultado || '';
                    detail.ganador = affectedMatch.ganador || '';
                    detail.diaHs = affectedMatch.diaHora || detail.diaHs;
                    detail.cancha = affectedMatch.cancha || detail.cancha;
                });
                const detail = detailsById.get(match.id);
                if (detail) {
                    detail.diaHs = match.diaHora;
                    detail.cancha = court;
                    detail.pendienteHorario = false;
                    detail.resultado = match.resultado;
                    detail.ganador = match.ganador || '';
                }
            }
            try {
                const tournamentRef = doc(db, 'torneos_pro', editId);
                const matchChanges = [match, ...dependentMatches];
                const committed = await runTransaction(db, async (transaction) => {
                    const snapshot = await transaction.get(tournamentRef);
                    if (!snapshot.exists()) throw new Error('El torneo ya no existe en Firebase.');
                    const latest = snapshot.data();
                    const nextCronograma = JSON.parse(JSON.stringify(latest.cronograma || []));
                    const nextZonas = JSON.parse(JSON.stringify(latest.zonas || []));
                    const locateMatch = (source, isPrimary = false) => {
                        if (source.id) return nextCronograma.find((item) => item.id === source.id);
                        if (isPrimary) {
                            return nextCronograma[targetIndex]?.fase === source.fase
                                ? nextCronograma[targetIndex]
                                : nextCronograma.find((item) => item.fase === source.fase
                                    && item.categoria === source.categoria
                                    && item.pareja1 === source.pareja1 && item.pareja2 === source.pareja2);
                        }
                        return null;
                    };
                    const changedMatches = [];
                    matchChanges.forEach((source, sourceIndex) => {
                        const target = locateMatch(source, sourceIndex === 0);
                        if (!target) return;
                        for (const field of ['pareja1', 'pareja2', 'resultado', 'diaHora', 'cancha', 'pendienteHorario', 'rondaZona', 'origen1', 'origen2', 'desenlace', 'paraleloId']) {
                            if (Object.prototype.hasOwnProperty.call(source, field)) target[field] = source[field];
                            else delete target[field];
                        }
                        for (const field of ['ganador', 'perdedor']) {
                            if (source[field]) target[field] = source[field];
                            else delete target[field];
                        }
                        changedMatches.push(target);
                    });
                    const zone = nextZonas.find((item) => item.nombreZona === match.fase && item.categoria === match.categoria);
                    for (const changed of changedMatches) {
                        const detail = zone?.partidosDetalle?.find((item) => item.partidoId === changed.id);
                        if (!detail) continue;
                        detail.pareja1 = changed.pareja1;
                        detail.pareja2 = changed.pareja2;
                        detail.partidoLabel = `${changed.pareja1} vs. ${changed.pareja2}`;
                        detail.resultado = changed.resultado || '';
                        detail.ganador = changed.ganador || '';
                        detail.diaHs = changed.diaHora || detail.diaHs;
                        detail.cancha = changed.cancha || detail.cancha;
                        detail.pendienteHorario = Boolean(changed.pendienteHorario);
                    }
                    const updatedMatch = locateMatch(match, true);
                    if (!updatedMatch) throw new Error('No encontré el partido en la versión actual del torneo. Recarga el torneo e inténtalo otra vez.');
                    transaction.update(tournamentRef, { cronograma: nextCronograma, zonas: nextZonas });
                    return { cronograma: nextCronograma, zonas: nextZonas };
                });
                window.torneoCacheActual.cronograma = committed.cronograma;
                window.torneoCacheActual.zonas = committed.zonas;
                const savedMatch = match.id
                    ? committed.cronograma.find((item) => item.id === match.id)
                    : committed.cronograma[targetIndex];
                if (!savedMatch || savedMatch.resultado !== match.resultado || savedMatch.ganador !== match.ganador) {
                    throw new Error('Firestore no confirmó el marcador y el ganador de este partido.');
                }
                const resultsContainer = document.getElementById('staffResultadosPartidosContainer');
                const savedScrollTop = resultsContainer?.scrollTop || 0;
                const savedScrollLeft = resultsContainer?.scrollLeft || 0;
                window.renderResultadosZonasStaffUI();
                if (resultsContainer) {
                    resultsContainer.scrollTop = savedScrollTop;
                    resultsContainer.scrollLeft = savedScrollLeft;
                }
                alert(match.ganador
                    ? `Confirmado en Firebase: horario, resultado y ganador (${match.ganador}) guardados.`
                    : 'Horario guardado. Cuando cargues el resultado, se indicará automáticamente el ganador.');
            } catch (e) {
                console.error('No se pudo guardar el resultado de zona:', e);
                const code = e?.code ? `\nCódigo: ${e.code}` : '';
                alert(`No se guardó el resultado en Firebase. Mantengo los datos en pantalla para que puedas reintentar.\n${e?.message || 'Revisa tu conexión y el acceso de Staff.'}${code}`);
            }
        };

        window.renderLlavesDomingoStaffUI = function() {
            const container = document.getElementById('staffLlavesDomingoContainer');
            if (!container) return;
            const t = window.torneoCacheActual;

            if (!t || !t.cronograma) {
                container.innerHTML = '<p class="text-slate-500 text-xs text-center py-6 italic">Sin datos de llaves aún.</p>';
                return;
            }

            container.innerHTML = '';
            let hayPlayoff = false;
            t.cronograma.forEach((c, idx) => {
                if (c.tipo === 'llave') {
                    hayPlayoff = true;
                    if (c.paseLibre) {
                        container.innerHTML += `
                            <div class="bg-slate-900 p-3 rounded-xl border border-slate-800 text-xs">
                                <span class="text-sky-300 font-bold">${c.categoria} · ${c.fase}</span>
                                <p class="text-white mt-1">${c.ganador} avanza con pase libre.</p>
                            </div>`;
                        return;
                    }
                    const [_, rawTime] = (c.diaHora || 'Domingo - 09:00 HS').split(' - ');
                    const time = rawTime?.match(/[0-2][0-9]:[0-5][0-9]/)?.[0] || '09:00';
                    const courtCount = Math.min(2, Math.max(1, Number(t.cantCanchas) || 2));
                    const courtOptions = Array.from({ length: courtCount }, (_, courtIndex) => {
                        const court = `Cancha ${courtIndex + 1}`;
                        return `<option value="${court}" ${c.cancha === court ? 'selected' : ''}>${court}</option>`;
                    }).join('');
                    const ready = !String(c.pareja1).startsWith('Ganador del')
                        && !String(c.pareja2).startsWith('Ganador del');
                    const scoreForWinner = parseMatchScore(c.resultado || '');
                    const scoredWinner = scoreForWinner
                        ? (scoreForWinner.winner === 1 ? c.pareja1 : c.pareja2)
                        : '';
                    const selectedWinner = [c.pareja1, c.pareja2].includes(c.ganador) ? c.ganador : scoredWinner;
                    const nextMatch = t.cronograma.find((item) => item.tipo === 'llave' && (item.origen1 === c.id || item.origen2 === c.id));
                    const nextLabel = nextMatch ? `${nextMatch.fase} · Partido ${nextMatch.partido}` : 'Final del torneo';
                    container.innerHTML += `
                        <div class="bg-slate-900 p-3 rounded-xl border border-sky-500/30 space-y-2 text-xs">
                            <div class="flex justify-between gap-2"><span class="text-[10px] bg-sky-500/10 text-sky-400 font-bold px-2 py-0.5 rounded border">${c.categoria} · ${c.fase} ${c.partido}</span><span class="text-white font-semibold">${c.pareja1} vs ${c.pareja2}</span></div>
                            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                                <label class="text-[10px] text-slate-400">Domingo · hora (desde 09:00)<input id="hora_playoff_${idx}" type="time" min="09:00" max="21:00" step="3600" value="${time}" ${ready ? '' : 'disabled'} class="mt-1 w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white font-mono"></label>
                                <label class="text-[10px] text-slate-400">Cancha<select id="cancha_playoff_${idx}" ${ready ? '' : 'disabled'} class="mt-1 w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-white">${courtOptions}</select></label>
                                <label class="text-[10px] text-slate-400">Resultado<input type="text" id="res_playoff_${idx}" oninput="actualizarGanadorPlayoffStaff(${idx})" value="${c.resultado || ''}" placeholder="6/4 3/6 STB 11/9" ${ready ? '' : 'disabled'} class="mt-1 w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-center text-white font-mono"></label>
                                <label class="text-[10px] text-slate-400">Ganador que avanza<select id="ganador_playoff_${idx}" ${ready ? '' : 'disabled'} class="mt-1 w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-white">
                                    <option value="">${scoreForWinner ? 'Elige quién avanza' : 'Carga el resultado primero'}</option>
                                    <option value="${escapeHtml(c.pareja1)}" ${selectedWinner === c.pareja1 ? 'selected' : ''}>${escapeHtml(c.pareja1)}</option>
                                    <option value="${escapeHtml(c.pareja2)}" ${selectedWinner === c.pareja2 ? 'selected' : ''}>${escapeHtml(c.pareja2)}</option>
                                </select></label>
                                <button type="button" onclick="guardarResultadoPlayoffStaff(${idx})" ${ready ? '' : 'disabled'} class="bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold px-3 py-2 rounded-lg text-[11px] cursor-pointer">Guardar y avanzar</button>
                            </div>
                            <p class="text-[10px] text-slate-400">${c.ganador ? `<span class="font-bold text-emerald-300">Avanza: ${escapeHtml(c.ganador)}</span> · ` : 'Ganador pendiente · '}${escapeHtml(nextLabel)}</p>
                        </div>
                    `;
                }
            });

            if (!hayPlayoff) {
                container.innerHTML = '<p class="text-slate-500 text-xs text-center py-6 italic">Aún no se generaron los cruces de playoff.</p>';
            }
        };

        window.actualizarGanadorPlayoffStaff = function(idx) {
            const match = window.torneoCacheActual?.cronograma?.[idx];
            const resultInput = document.getElementById(`res_playoff_${idx}`);
            const winnerSelect = document.getElementById(`ganador_playoff_${idx}`);
            if (!match || !resultInput || !winnerSelect) return;
            const score = parseMatchScore(resultInput.value.trim());
            if (!score) {
                winnerSelect.value = '';
                return;
            }
            winnerSelect.value = score.winner === 1 ? match.pareja1 : match.pareja2;
        };

        window.guardarResultadoPlayoffStaff = async function(idx) {
            const editId = document.getElementById('torneo_edit_id').value.trim();
            const resInput = document.getElementById(`res_playoff_${idx}`).value.trim();
            if (!editId || !window.torneoCacheActual) return;

            const match = window.torneoCacheActual.cronograma[idx];
            const score = parseMatchScore(resInput);
            if (!score) {
                alert('Ingresa 2 sets y, si quedan 1-1, el super tie-break a 11 (ganando por 2), por ejemplo: 6/4 3/6 STB 11/9.');
                return;
            }
            const selectedWinner = document.getElementById(`ganador_playoff_${idx}`)?.value || '';
            const scoreWinner = score.winner === 1 ? match.pareja1 : match.pareja2;
            if (!selectedWinner) {
                alert('Selecciona la pareja ganadora; esa pareja avanzará al siguiente cruce.');
                return;
            }
            if (selectedWinner !== scoreWinner) {
                alert('El ganador seleccionado no coincide con el resultado. Corrige el resultado antes de avanzar la llave.');
                return;
            }
            const start = document.getElementById(`hora_playoff_${idx}`).value;
            const court = document.getElementById(`cancha_playoff_${idx}`).value;
            const startMinutes = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5));
            if (!start || startMinutes < 540 || startMinutes + 60 > 1320) {
                alert('Los cruces del domingo deben comenzar entre 09:00 y 21:00 para terminar antes de las 22:00.');
                return;
            }
            for (const sourceId of [match.origen1, match.origen2].filter(Boolean)) {
                const source = window.torneoCacheActual.cronograma.find((item) => item.id === sourceId);
                if (!source || source.paseLibre) continue;
                const sourceTime = source.diaHora?.split(' - ')[1]?.match(/[0-2][0-9]:[0-5][0-9]/)?.[0];
                if (!sourceTime) continue;
                const sourceMinutes = Number(sourceTime.slice(0, 2)) * 60 + Number(sourceTime.slice(3, 5));
                if (startMinutes < sourceMinutes + 60) {
                    alert('Este cruce debe programarse después de sus partidos previos.');
                    return;
                }
            }
            const conflicts = window.torneoCacheActual.cronograma.some((other, otherIndex) => {
                if (otherIndex === idx || other.tipo !== 'llave' || other.paseLibre) return false;
                const rawTime = other.diaHora?.split(' - ')[1] || '';
                const otherStart = rawTime.match(/[0-2][0-9]:[0-5][0-9]/)?.[0];
                if (!otherStart) return false;
                const otherMinutes = Number(otherStart.slice(0, 2)) * 60 + Number(otherStart.slice(3, 5));
                const overlaps = startMinutes < otherMinutes + 60 && otherMinutes < startMinutes + 60;
                const sameCourt = other.cancha === court;
                const samePair = [other.pareja1, other.pareja2].some((pair) => [match.pareja1, match.pareja2].includes(pair));
                return overlaps && (sameCourt || samePair);
            });
            if (conflicts) {
                alert('Ese horario se superpone con otro cruce en la misma cancha o con una de las parejas.');
                return;
            }

            const cronogramaAnterior = window.torneoCacheActual.cronograma.map((item) => ({ ...item }));
            match.resultado = resInput;
            match.ganador = selectedWinner;
            match.diaHora = `Domingo - ${start} HS`;
            match.cancha = court;
            refreshBracketWinners(window.torneoCacheActual.cronograma);
            try {
                await updateDoc(doc(db, "torneos_pro", editId), { cronograma: window.torneoCacheActual.cronograma });
                window.renderLlavesDomingoStaffUI();
                alert('Resultado guardado y ganador avanzado a la siguiente ronda.');
            } catch (e) {
                console.error('No se pudo guardar el resultado del cruce:', e);
                window.torneoCacheActual.cronograma = cronogramaAnterior;
                window.renderLlavesDomingoStaffUI();
                alert(`No se guardó el resultado ni avanzó la llave. ${e?.message || e?.code || 'Revisa la conexión y vuelve a intentar.'}`);
            }
        };

        window.generarLlavesPlayoffDomingo = async function() {
            const editId = document.getElementById('torneo_edit_id').value.trim();
            const tournament = window.torneoCacheActual;
            if (!editId || !tournament) return;
            const zoneMatches = (tournament.cronograma || []).filter((match) => match.fase.includes('ZONA'));
            const courtCount = Math.min(2, Math.max(1, Number(document.getElementById('torneo_cant_canchas').value
                || tournament.cantCanchas) || 2));
            const result = buildSundayBracket(tournament.zonas || [], zoneMatches, courtCount);
            if (result.error) {
                alert(result.error);
                return;
            }
            const existingBracket = (tournament.cronograma || []).some((match) => match.tipo === 'llave');
            if (existingBracket && !confirm('Esto volverá a generar la llave y quitará los resultados de cruces cargados. ¿Continuar?')) return;
            const cronograma = [...zoneMatches, ...result.matches];
            try {
                await updateDoc(doc(db, 'torneos_pro', editId), {
                    cronograma,
                    cantCanchas: courtCount,
                    dias: 'Viernes y Sábado Zonas; Domingo Llaves'
                });
                tournament.cronograma = cronograma;
                tournament.cantCanchas = courtCount;
                window.renderLlavesDomingoStaffUI();
                alert('Llaves del domingo generadas según el formato y la clasificación de cada zona.');
            } catch (error) {
                console.error('Error al guardar llaves:', error);
                alert('No se pudo guardar la llave. Revisa tu conexión.');
            }
        };

        window.eliminarTorneoActualStaff = async function() {
            const editId = document.getElementById('torneo_edit_id').value.trim();
            if (!editId) return;
            if (confirm('¿Eliminar este torneo?')) {
                const signupSnapshot = await getDocs(collection(db, "torneos_pro", editId, "inscriptos"));
                const batch = writeBatch(db);
                signupSnapshot.docs.forEach((signup) => batch.delete(signup.ref));
                batch.delete(doc(db, "torneos_pro", editId));
                await batch.commit();
                alert('Torneo eliminado.');
                window.cerrarModalCrearTorneo();
            }
        };

        window.descargarPdfPorCategoria = async function() {
            const editId = document.getElementById('torneo_edit_id').value.trim();
            if (!editId) { alert('Seleccione o guarde un torneo primero.'); return; }

            const docSnap = await getDoc(doc(db, "torneos_pro", editId));
            if (docSnap.exists()) {
                window.torneoPdfCache = docSnap.data();
                const t = window.torneoPdfCache;
                document.getElementById('pdfTituloTorneo').innerText = t.nombre || 'Torneo GMT Pro';
                
                const selectCatPdf = document.getElementById('selectCategoriaPdfModal');
                selectCatPdf.innerHTML = '';
                let categorias = [];
                (t.zonas || []).forEach(z => { if (z.categoria && !categorias.includes(z.categoria)) categorias.push(z.categoria); });
                if (categorias.length === 0) categorias = ['4ta Caballeros'];

                categorias.forEach(cat => { selectCatPdf.innerHTML += `<option value="${cat}">${cat}</option>`; });
                document.getElementById('modalPdfCategoria').classList.remove('hidden');
                window.actualizarContenidoPdfModal(categorias[0]);
            }
        };

        window.cerrarModalPdfCategoria = () => document.getElementById('modalPdfCategoria').classList.add('hidden');

        window.actualizarContenidoPdfModal = function(catSel) {
            const t = window.torneoPdfCache;
            if (!t) return;
            document.getElementById('pdfSubtituloCategoria').innerText = `Categoría: ${catSel}`;
            const zonasCont = document.getElementById('pdfZonasContainer');
            const cronoCont = document.getElementById('pdfCronogramaContainer');
            zonasCont.innerHTML = '';
            cronoCont.innerHTML = '';

            const zonasF = (t.zonas || []).filter(z => (z.categoria || '').toLowerCase() === catSel.toLowerCase());
            zonasF.forEach(z => {
                let filas = '';
                (z.parejas || []).forEach((p, i) => {
                    filas += `<tr class="border-b border-slate-700 text-xs"><td class="py-2 px-3 text-white font-bold">${i+1}. ${p}</td><td class="py-2 px-2 text-center text-amber-400">${z.localidades?.[i]||'Salto'}</td><td class="py-2 px-3 text-center text-slate-400 font-mono">___ / ___</td></tr>`;
                });
                zonasCont.innerHTML += `<div class="bg-slate-900 rounded-xl p-3 border border-slate-700 mb-3"><h5 class="text-xs font-bold text-amber-400 mb-2">${z.nombreZona}</h5><table class="w-full"><thead><tr class="text-[10px] text-slate-400 border-b border-slate-700"><th class="text-left py-1">Parejas</th><th class="text-center py-1">Localidad</th><th class="text-center py-1">Resultado</th></tr></thead><tbody>${filas}</tbody></table></div>`;
            });

            const cronoF = (t.cronograma || []).filter(c => (c.categoria || '').toLowerCase() === catSel.toLowerCase() || c.fase.includes('FINAL'));
            cronoF.forEach(c => {
                cronoCont.innerHTML += `<div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800 text-xs flex justify-between"><div><span class="text-amber-400 font-bold">${c.fase}</span><p class="text-white">${c.pareja1} vs ${c.pareja2}</p></div><div class="text-right text-sky-400"><b>${c.diaHora}</b></div></div>`;
            });
        };


