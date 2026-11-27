import { db } from "../../firebase/client.js";
import { deleteField, doc, getDoc, collection, getDocs, writeBatch, updateDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { buildZoneSchedule } from "./scheduling.js";

function signupKey(entry) {
    const pair = String(entry.pareja || entry.nombre || '').trim().toLowerCase();
    const category = String(entry.categoria || '4ta Caballeros').trim().toLowerCase();
    return `${category}|${pair}`;
}

// Sincroniza jugadores inscritos en torneos con la colección 'jugadores' (Padrón de Jugadores)
export async function sincronizarJugadoresConPadron(parejaTexto, telefono, localidad, categoria, nombreTorneo = '') {
    if (!parejaTexto) return;
    const rawTel = String(telefono || '').replace(/[^0-9]/g, '');
    const cleanTel = rawTel.length >= 7 ? rawTel : (telefono || '2474000000');

    // Separa si vienen dos jugadores: "Juan Pérez / Carlos Rossi", "Juan Pérez y Carlos Rossi", "Juan Pérez, Carlos Rossi", "Juan Pérez - Carlos Rossi"
    const partes = parejaTexto.split(/\s*[\/\-,]\s*|\s+y\s+/i)
        .map(p => p.trim())
        .filter(p => p.length >= 2);

    const nombres = partes.length > 0 ? partes : [parejaTexto.trim()];

    for (let i = 0; i < nombres.length; i++) {
        const nombreJugador = nombres[i];
        const docId = `torneo_${cleanTel}_${i + 1}`;

        try {
            await setDoc(doc(db, 'jugadores', docId), {
                nombre: nombreJugador,
                telefono: cleanTel,
                email: `${cleanTel}_${i + 1}@club.local`,
                ciudad: localidad || 'Salto',
                categoria: categoria || '7ma Caballeros',
                origen: 'torneo',
                ultimoTorneo: nombreTorneo || 'Torneo',
                actualizadoPorStaff: true,
                actualizadoEn: serverTimestamp()
            }, { merge: true });
        } catch (err) {
            console.warn(`No se pudo sincronizar jugador "${nombreJugador}" en padrón:`, err);
        }
    }
}
window.sincronizarJugadoresConPadron = sincronizarJugadoresConPadron;

// Manejo de subida y previsualización de flyer de torneo
window.manejarSubidaFlyerTorneo = function(event) {
    const file = event?.target?.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
        alert('Por favor selecciona un archivo de imagen válido (PNG, JPG o WEBP).');
        return;
    }

    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            const canvas = document.createElement('canvas');
            const maxDim = 1000;
            let width = img.width;
            let height = img.height;

            if (width > height && width > maxDim) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
            } else if (height > maxDim) {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
            }

            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);

            const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
            const inputFlyer = document.getElementById('torneo_flyer');
            if (inputFlyer) inputFlyer.value = compressedDataUrl;
            window.actualizarPreviewFlyerTorneo(compressedDataUrl);
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
};

window.actualizarPreviewFlyerTorneo = function(url) {
    const container = document.getElementById('previewFlyerContainer');
    const img = document.getElementById('imgPreviewFlyer');
    if (!container || !img) return;

    if (url && (url.startsWith('data:image/') || url.startsWith('http://') || url.startsWith('https://'))) {
        img.src = url;
        container.classList.remove('hidden');
    } else {
        container.classList.add('hidden');
        img.src = '';
    }
};

window.quitarFlyerTorneo = function() {
    const inputFlyer = document.getElementById('torneo_flyer');
    const inputArchivo = document.getElementById('inputFlyerArchivo');
    if (inputFlyer) inputFlyer.value = '';
    if (inputArchivo) inputArchivo.value = '';
    window.actualizarPreviewFlyerTorneo('');
};

// Popula dinámicamente las categorías en el selector de inscripción de parejas
window.poblarSelectorCategoriasTorneo = function(modalidad = '', valorSeleccionado = '') {
    const select = document.getElementById('inputCategoriaParejaStaff');
    if (!select) return;

    const torneoCats = (modalidad || '')
        .split(',')
        .map(c => c.trim())
        .filter(c => c.length > 0);

    const clubCats = (window.categoriasPadelCache || []).map(c => c.nombre);
    const defaultCats = [
        "1era Caballeros", "2da Caballeros", "3era Caballeros", "4ta Caballeros", "5ta Caballeros", "6ta Caballeros", "7ma Caballeros", "Principiantes Caballeros",
        "3era Damas", "4ta Damas", "5ta Damas", "6ta Damas", "7ma Damas", "Principiantes Damas"
    ];
    const todasLasCategorias = [...new Set([...clubCats, ...defaultCats])];

    let html = '';

    if (torneoCats.length > 0) {
        html += '<optgroup label="Categorías de este Torneo">';
        torneoCats.forEach(cat => {
            html += `<option value="${cat}">${cat}</option>`;
        });
        html += '</optgroup>';
    }

    const caballeros = todasLasCategorias.filter(c => c.toLowerCase().includes('caballeros') && !torneoCats.some(tc => tc.toLowerCase() === c.toLowerCase()));
    if (caballeros.length > 0) {
        html += '<optgroup label="Caballeros">';
        caballeros.forEach(c => { html += `<option value="${c}">${c}</option>`; });
        html += '</optgroup>';
    }

    const damas = todasLasCategorias.filter(c => c.toLowerCase().includes('damas') && !torneoCats.some(tc => tc.toLowerCase() === c.toLowerCase()));
    if (damas.length > 0) {
        html += '<optgroup label="Damas">';
        damas.forEach(c => { html += `<option value="${c}">${c}</option>`; });
        html += '</optgroup>';
    }

    const otras = todasLasCategorias.filter(c => !c.toLowerCase().includes('damas') && !c.toLowerCase().includes('caballeros') && !torneoCats.some(tc => tc.toLowerCase() === c.toLowerCase()));
    if (otras.length > 0) {
        html += '<optgroup label="Otras Categorías">';
        otras.forEach(c => { html += `<option value="${c}">${c}</option>`; });
        html += '</optgroup>';
    }

    select.innerHTML = html;

    if (valorSeleccionado) {
        select.value = valorSeleccionado;
    } else if (torneoCats.length > 0) {
        select.value = torneoCats[0];
    }
};

window.switchModalTorneoTab = function(tabName) {
    document.getElementById('modalContentCreador').classList.add('hidden');
    document.getElementById('modalContentInscripcion').classList.add('hidden');
    document.getElementById('modalContentResultados').classList.add('hidden');
    document.getElementById('modalContentLlaves').classList.add('hidden');

    document.getElementById('modalTabCreadorBtn').className = "py-2 px-2 rounded-lg md:rounded-xl text-[11px] font-semibold transition flex items-center justify-center gap-1.5 text-slate-300 hover:text-white cursor-pointer";
    document.getElementById('modalTabInscripcionBtn').className = "py-2 px-2 rounded-lg md:rounded-xl text-[11px] font-semibold transition flex items-center justify-center gap-1.5 text-slate-300 hover:text-white cursor-pointer";
    document.getElementById('modalTabResultadosBtn').className = "py-2 px-2 rounded-lg md:rounded-xl text-[11px] font-semibold transition flex items-center justify-center gap-1.5 text-slate-300 hover:text-white cursor-pointer";
    document.getElementById('modalTabLlavesBtn').className = "py-2 px-2 rounded-lg md:rounded-xl text-[11px] font-semibold transition flex items-center justify-center gap-1.5 text-slate-300 hover:text-white cursor-pointer";

    if (tabName === 'creador') {
        document.getElementById('modalContentCreador').classList.remove('hidden');
        document.getElementById('modalTabCreadorBtn').className = "py-2 px-2 rounded-lg md:rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1.5 bg-sky-600 text-white shadow cursor-pointer";
    } else if (tabName === 'inscripcion') {
        document.getElementById('modalContentInscripcion').classList.remove('hidden');
        document.getElementById('modalTabInscripcionBtn').className = "py-2 px-2 rounded-lg md:rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1.5 bg-sky-600 text-white shadow cursor-pointer";
        window.poblarSelectorCategoriasTorneo(document.getElementById('torneo_modalidad')?.value || window.torneoCacheActual?.modalidad || '');
    } else if (tabName === 'resultados') {
        document.getElementById('modalContentResultados').classList.remove('hidden');
        document.getElementById('modalTabResultadosBtn').className = "py-2 px-2 rounded-lg md:rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1.5 bg-amber-500 text-slate-950 shadow cursor-pointer";
        window.renderResultadosZonasStaffUI();
    } else if (tabName === 'llaves') {
        document.getElementById('modalContentLlaves').classList.remove('hidden');
        document.getElementById('modalTabLlavesBtn').className = "py-2 px-2 rounded-lg md:rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1.5 bg-sky-600 text-white shadow cursor-pointer";
        window.renderLlavesDomingoStaffUI();
    }
};

window.abrirModalCrearTorneo = async function() {
    document.getElementById('formCrearTorneo').reset();
    document.getElementById('torneo_edit_id').value = '';
    document.getElementById('btnEliminarTorneoStaff').classList.add('hidden');
    document.getElementById('inputLocalidadParejaStaff').value = 'Salto';
    window.quitarFlyerTorneo();
    window.poblarSelectorCategoriasTorneo('');
    window.torneoEditandoParejas = [];
    window.torneoTieneInscriptosLegados = 0;
    window.torneoInscriptosOriginalIds = [];
    window.torneoCacheActual = {};
    window.editandoParejaIndexStaff = null;
    document.getElementById('modalCrearTorneo').classList.remove('hidden');
    window.switchModalTorneoTab('creador');
    await window.cargarSelectTorneosAdminStaff();
    window.renderParejasStaffUI();
};

        window.cerrarModalCrearTorneo = function() {
            document.getElementById('modalCrearTorneo').classList.add('hidden');
        };

        window.cargarSelectTorneosAdminStaff = async function() {
            const select = document.getElementById('selectTorneoAdminStaff');
            if (!select) return;
            select.innerHTML = '<option value="">-- Seleccionar Torneo o Crear Nuevo --</option>';
            try {
                const qSnap = await getDocs(collection(db, "torneos_pro"));
                qSnap.forEach(docSnap => {
                    const t = docSnap.data();
                    select.innerHTML += `<option value="${docSnap.id}">${t.nombre} (${t.modalidad || 'General'})</option>`;
                });
            } catch (e) { console.error(e); }
        };

        window.cargarTorneoSeleccionadoParaStaff = async function(torneoId) {
            if (!torneoId) {
                document.getElementById('formCrearTorneo').reset();
                document.getElementById('torneo_edit_id').value = '';
                document.getElementById('btnEliminarTorneoStaff').classList.add('hidden');
                window.quitarFlyerTorneo();
                window.poblarSelectorCategoriasTorneo('');
                window.torneoEditandoParejas = [];
                window.torneoTieneInscriptosLegados = 0;
                window.torneoInscriptosOriginalIds = [];
                window.torneoCacheActual = {};
                window.renderParejasStaffUI();
                return;
            }

            try {
                const docSnap = await getDoc(doc(db, "torneos_pro", torneoId));
                if (docSnap.exists()) {
                    const t = docSnap.data();
                    document.getElementById('torneo_edit_id').value = torneoId;
                    document.getElementById('torneo_nombre').value = t.nombre || '';
                    document.getElementById('torneo_modalidad').value = t.modalidad || '';
                    document.getElementById('torneo_dias').value = 'Viernes y Sábado Zonas; Domingo Llaves';
                    document.getElementById('torneo_horarios').value = t.horarios || '12:00 a 00:00 hs';
                    document.getElementById('torneo_flyer').value = t.flyer || '';
                    document.getElementById('torneo_cant_canchas').value = t.cantCanchas || '2';
                    window.actualizarPreviewFlyerTorneo(t.flyer || '');
                    window.poblarSelectorCategoriasTorneo(t.modalidad || '');
                    const signupSnapshot = await getDocs(collection(db, "torneos_pro", torneoId, "inscriptos"));
                    const privateEntries = signupSnapshot.docs.map((signup) => ({ ...signup.data(), _firestoreId: signup.id }));
                    const legacyEntries = Array.isArray(t.inscriptos) ? t.inscriptos.map((entry) => ({ ...entry, _legacyEntry: true })) : [];
                    const existingKeys = new Set(privateEntries.map(signupKey));
                    const missingLegacyEntries = legacyEntries.filter((entry) => {
                        const key = signupKey(entry);
                        if (existingKeys.has(key)) return false;
                        existingKeys.add(key);
                        return true;
                    });
                    window.torneoEditandoParejas = [...privateEntries, ...missingLegacyEntries];
                    window.torneoTieneInscriptosLegados = missingLegacyEntries.length;
                    const legacyNotice = document.getElementById('avisoInscriptosLegados');
                    if (legacyNotice) legacyNotice.classList.toggle('hidden', missingLegacyEntries.length === 0);
                    window.torneoInscriptosOriginalIds = privateEntries.map((entry) => entry._firestoreId);
                    window.torneoCacheActual = t;
                    document.getElementById('btnEliminarTorneoStaff').classList.remove('hidden');
                    window.renderParejasStaffUI();
                }
            } catch (e) { console.error(e); }
        };

        window.renderParejasStaffUI = function() {
            const container = document.getElementById('listaParejasStaffContainer');
            const badge = document.getElementById('contadorParejasBadge');
            if (!container) return;
            if (badge) badge.innerText = `${window.torneoEditandoParejas.length} parejas`;

            if (window.torneoEditandoParejas.length === 0) {
                container.innerHTML = '<p class="text-slate-500 text-xs text-center py-3 italic">No hay parejas inscriptas aún.</p>';
                return;
            }

            container.innerHTML = '';
            window.torneoEditandoParejas.forEach((par, idx) => {
                container.innerHTML += `
                    <div class="bg-slate-900 p-2.5 rounded-xl border border-slate-800 flex justify-between items-center text-xs gap-2">
                        <div>
                            <p class="font-bold text-white">${idx + 1}. ${par.pareja || par.nombre} <span class="text-[10px] bg-sky-500/10 text-sky-400 px-1.5 py-0.5 rounded border">${par.categoria || '4ta Caballeros'}</span> <span class="text-[10px] bg-amber-500/10 text-amber-400 px-1.5 py-0.5 rounded border">📍 ${par.localidad || 'Salto'}</span> ${par.zonaAsignada ? `<span class="text-[10px] bg-violet-500/10 text-violet-300 px-1.5 py-0.5 rounded border">Zona ${par.zonaAsignada}</span>` : ''}</p>
                            <p class="text-[10px] text-slate-400">Juega: <span class="text-amber-400 font-semibold">${par.diasDisponibles || ''}</span> | ${par.horaDesde || '18:00'} a ${par.horaHasta || '23:00'} hs</p>
                        </div>
                        <div class="flex items-center gap-1.5 shrink-0">
                            <select aria-label="Zona manual" title="Zona manual" onchange="asignarZonaParejaStaff(${idx}, this.value)" class="bg-slate-950 border border-slate-700 text-slate-200 rounded px-1.5 py-1 text-[10px]">
                                <option value="" ${!par.zonaAsignada ? 'selected' : ''}>Auto</option>
                                ${['A','B','C','D','E','F','G','H'].map((zone) => `<option value="${zone}" ${par.zonaAsignada === zone ? 'selected' : ''}>${zone}</option>`).join('')}
                            </select>
                            <button type="button" onclick="prepararEdicionParejaStaff(${idx})" class="bg-sky-500/10 text-sky-400 border border-sky-500/30 px-2 py-1 rounded text-[11px] cursor-pointer"><i class="fa-solid fa-pen"></i></button>
                            <button type="button" onclick="eliminarParejaStaff(${idx})" class="bg-red-500/10 text-red-400 border border-red-500/30 px-2 py-1 rounded text-[11px] cursor-pointer"><i class="fa-solid fa-trash"></i></button>
                        </div>
                    </div>
                `;
            });
        };

        window.asignarZonaParejaStaff = async function(idx, zona) {
            const pair = window.torneoEditandoParejas[idx];
            if (!pair) return;
            const previous = pair.zonaAsignada || '';
            pair.zonaAsignada = zona;
            window.renderParejasStaffUI();
            if (!pair._firestoreId || !document.getElementById('torneo_edit_id').value.trim()) return;
            try {
                await updateDoc(doc(db, 'torneos_pro', document.getElementById('torneo_edit_id').value.trim(), 'inscriptos', pair._firestoreId), { zonaAsignada: zona || deleteField() });
            } catch (error) {
                pair.zonaAsignada = previous;
                window.renderParejasStaffUI();
                console.error('No se pudo guardar la zona manual:', error);
                alert('No se pudo guardar la zona manual. Revisa los permisos y vuelve a intentarlo.');
            }
        };

        window.agregarOActualizarParejaStaff = async function() {
            const nombre = document.getElementById('inputNombreParejaStaff').value.trim();
            const localidad = document.getElementById('inputLocalidadParejaStaff').value.trim() || 'Salto';
            const telefono = document.getElementById('inputTelefonoParejaStaff').value.trim();
            const categoria = document.getElementById('inputCategoriaParejaStaff').value;
            const diasDisponibles = document.getElementById('inputDiasParejaStaff').value;
            const horaDesde = document.getElementById('inputHoraDesdeStaff').value || '18:00';
            const horaHasta = document.getElementById('inputHoraHastaStaff').value || '23:00';
            const zonaAsignada = document.getElementById('inputZonaParejaStaff').value.trim();

            if (!nombre) { alert('Ingrese el nombre de la pareja.'); return; }

            if (window.editandoParejaIndexStaff !== null) {
                const editIndex = window.editandoParejaIndexStaff;
                const previous = window.torneoEditandoParejas[editIndex];
                const updatedPair = {
                    nombre, pareja: nombre, localidad, telefono: telefono || 'S/N', categoria, diasDisponibles, horaDesde, horaHasta, zonaAsignada,
                    ...(previous?._firestoreId ? { _firestoreId: previous._firestoreId } : {}),
                    ...(previous?._legacyEntry ? { _legacyEntry: true } : {})
                };
                window.torneoEditandoParejas[editIndex] = updatedPair;
                window.editandoParejaIndexStaff = null;
                document.getElementById('btnGuardarParejaStaff').innerHTML = '<i class="fa-solid fa-user-plus"></i> Inscribir Pareja';
                document.getElementById('btnCancelarEdicionParejaStaff').classList.add('hidden');

                const editId = document.getElementById('torneo_edit_id').value.trim();
                let pairSaved = false;
                try {
                    if (editId) {
                        const pairData = {
                            nombre, pareja: nombre, localidad, telefono: telefono || 'S/N', categoria,
                            diasDisponibles, horaDesde, horaHasta
                        };
                        if (updatedPair._firestoreId) {
                            await updateDoc(doc(db, 'torneos_pro', editId, 'inscriptos', updatedPair._firestoreId), {
                                ...pairData,
                                zonaAsignada: zonaAsignada || deleteField()
                            });
                        } else {
                            const pairRef = doc(collection(db, 'torneos_pro', editId, 'inscriptos'));
                            const batch = writeBatch(db);
                            batch.set(pairRef, { ...pairData, ...(zonaAsignada ? { zonaAsignada } : {}) });
                            await batch.commit();
                            updatedPair._firestoreId = pairRef.id;
                            delete updatedPair._legacyEntry;
                            window.torneoEditandoParejas[editIndex] = updatedPair;
                            window.torneoInscriptosOriginalIds = [...new Set([...(window.torneoInscriptosOriginalIds || []), pairRef.id])];
                        }
                        pairSaved = true;
                    }

                    const existingZoneSchedule = (window.torneoCacheActual?.zonas || []).length > 0;
                    const hasRecordedResults = (window.torneoCacheActual?.cronograma || [])
                        .some((match) => match.tipo === 'llave' || String(match.resultado || '').trim());
                    if (editId && pairSaved && existingZoneSchedule && !hasRecordedResults) {
                        const courtCount = Number(document.getElementById('torneo_cant_canchas').value
                            || window.torneoCacheActual?.cantCanchas) || 2;
                        const generalHours = document.getElementById('torneo_horarios').value;
                        const result = buildZoneSchedule([...window.torneoEditandoParejas], courtCount, generalHours);
                        if (result.zones?.length) {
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
                            const scheduled = result.scheduledCount || 0;
                            const pending = result.pendingCount || 0;
                            alert(pending
                                ? `Disponibilidad guardada y sorteo actualizado: ${scheduled} partidos quedaron programados y ${pending} siguen pendientes.`
                                : `Disponibilidad guardada. Las zonas y sus ${scheduled} partidos se reprogramaron automáticamente.`);
                            window.renderResultadosZonasStaffUI?.();
                        } else if (result.conflicts?.length) {
                            alert(`Disponibilidad guardada, pero el sorteo actual se conservó porque todavía no se pudieron formar zonas completas.\n\n${result.conflicts.join('\n')}`);
                        }
                    } else if (hasRecordedResults) {
                        alert('Disponibilidad guardada. No reorganicé el sorteo porque ya hay llaves o resultados guardados y eso podría cambiar partidos disputados.');
                    }
                } catch (error) {
                    if (!pairSaved) window.torneoEditandoParejas[editIndex] = previous;
                    console.error('No se pudo guardar o reprogramar la disponibilidad:', error);
                    alert(pairSaved
                        ? 'La disponibilidad quedó guardada, pero no se pudo actualizar el sorteo automáticamente. Abre Zonas y vuelve a proponer el sorteo.'
                        : 'No se pudo guardar la disponibilidad. Revisa la conexión e inténtalo nuevamente.');
                }
            } else {
                const editId = document.getElementById('torneo_edit_id').value.trim();
                const newEntry = { nombre, pareja: nombre, localidad, telefono: telefono || 'S/N', categoria, diasDisponibles, horaDesde, horaHasta, zonaAsignada, fecha: new Date().toISOString() };
                if (editId) {
                    try {
                        const pairRef = doc(collection(db, 'torneos_pro', editId, 'inscriptos'));
                        await setDoc(pairRef, {
                            nombre, pareja: nombre, localidad, telefono: telefono || 'S/N', categoria,
                            diasDisponibles, horaDesde, horaHasta, ...(zonaAsignada ? { zonaAsignada } : {})
                        });
                        newEntry._firestoreId = pairRef.id;
                        window.torneoInscriptosOriginalIds = [...new Set([...(window.torneoInscriptosOriginalIds || []), pairRef.id])];
                    } catch (e) {
                        console.warn('No se pudo guardar la pareja en Firestore inmediatamente:', e);
                    }
                }
                window.torneoEditandoParejas.push(newEntry);
            }

            // Sincronizar jugador/es con el Padrón de Jugadores (para base de datos y ranking)
            const torneoNombreActual = window.torneoCacheActual?.nombre || document.getElementById('torneo_nombre')?.value || 'Torneo';
            await sincronizarJugadoresConPadron(nombre, telefono, localidad, categoria, torneoNombreActual);

            document.getElementById('inputNombreParejaStaff').value = '';
            document.getElementById('inputTelefonoParejaStaff').value = '';
            document.getElementById('inputLocalidadParejaStaff').value = 'Salto';
            document.getElementById('inputZonaParejaStaff').value = '';
            window.renderParejasStaffUI();
        };

        window.prepararEdicionParejaStaff = function(idx) {
            const par = window.torneoEditandoParejas[idx];
            document.getElementById('inputNombreParejaStaff').value = par.pareja || par.nombre || '';
            document.getElementById('inputLocalidadParejaStaff').value = par.localidad || 'Salto';
            document.getElementById('inputTelefonoParejaStaff').value = par.telefono || '';
            window.poblarSelectorCategoriasTorneo(
                document.getElementById('torneo_modalidad')?.value || window.torneoCacheActual?.modalidad || '',
                par.categoria || '7ma Caballeros'
            );
            document.getElementById('inputDiasParejaStaff').value = par.diasDisponibles || 'Viernes, Sábado y Domingo';
            document.getElementById('inputHoraDesdeStaff').value = par.horaDesde || '18:00';
            document.getElementById('inputHoraHastaStaff').value = par.horaHasta || '23:00';
            document.getElementById('inputZonaParejaStaff').value = par.zonaAsignada || '';
            window.editandoParejaIndexStaff = idx;
            document.getElementById('btnGuardarParejaStaff').innerHTML = '<i class="fa-solid fa-check"></i> Actualizar';
            document.getElementById('btnCancelarEdicionParejaStaff').classList.remove('hidden');
        };

        window.cancelarEdicionParejaStaff = function() {
            window.editandoParejaIndexStaff = null;
            document.getElementById('inputNombreParejaStaff').value = '';
            document.getElementById('inputTelefonoParejaStaff').value = '';
            document.getElementById('inputZonaParejaStaff').value = '';
            document.getElementById('btnGuardarParejaStaff').innerHTML = '<i class="fa-solid fa-user-plus"></i> Inscribir Pareja';
            document.getElementById('btnCancelarEdicionParejaStaff').classList.add('hidden');
        };

        window.eliminarParejaStaff = function(idx) {
            if (confirm('¿Eliminar esta pareja?')) {
                window.torneoEditandoParejas.splice(idx, 1);
                window.renderParejasStaffUI();
            }
        };

        window.submitCrearYArmarTorneo = async function(e) {
            e.preventDefault();
            const editId = document.getElementById('torneo_edit_id').value.trim();
            const nombre = document.getElementById('torneo_nombre').value.trim();
            const modalidad = document.getElementById('torneo_modalidad').value.trim();
            const dias = 'Viernes y Sábado Zonas; Domingo Llaves';
            const horarios = document.getElementById('torneo_horarios').value;
            const flyer = document.getElementById('torneo_flyer').value.trim();
            const cantCanchas = parseInt(document.getElementById('torneo_cant_canchas').value) || 2;

            if (!nombre || !modalidad) { alert('Complete nombre y categorías.'); return; }

            const torneoData = {
                nombre, modalidad, dias, horarios, cantCanchas, flyer, publico: true,
                zonas: window.torneoCacheActual?.zonas || [],
                cronograma: window.torneoCacheActual?.cronograma || [],
                actualizado: new Date().toISOString()
            };

            try {
                const tournamentRef = editId ? doc(db, "torneos_pro", editId) : doc(collection(db, "torneos_pro"));
                const idFinal = tournamentRef.id;
                const batch = writeBatch(db);
                const dataToSave = editId
                    ? { ...torneoData, inscriptos: deleteField() }
                    : { ...torneoData, creado: new Date().toISOString() };
                if (editId) batch.update(tournamentRef, dataToSave);
                else batch.set(tournamentRef, dataToSave);

                const desiredEntryIds = new Set(window.torneoEditandoParejas.map((entry) => entry._firestoreId).filter(Boolean));
                for (const existingId of window.torneoInscriptosOriginalIds || []) {
                    if (!desiredEntryIds.has(existingId)) {
                        batch.delete(doc(db, "torneos_pro", idFinal, "inscriptos", existingId));
                    }
                }

                const savedEntries = [];
                for (const entry of window.torneoEditandoParejas) {
                    const { _firestoreId, _legacyEntry, ...entryData } = entry;
                    const entryRef = _firestoreId
                        ? doc(db, "torneos_pro", idFinal, "inscriptos", _firestoreId)
                        : doc(collection(db, "torneos_pro", idFinal, "inscriptos"));
                    batch.set(entryRef, entryData);
                    savedEntries.push({ ...entryData, _firestoreId: entryRef.id });
                }
                await batch.commit();
                window.torneoEditandoParejas = savedEntries;
                window.torneoTieneInscriptosLegados = 0;
                document.getElementById('avisoInscriptosLegados')?.classList.add('hidden');
                window.torneoInscriptosOriginalIds = savedEntries.map((entry) => entry._firestoreId);
                document.getElementById('torneo_edit_id').value = idFinal;
                window.torneoCacheActual = torneoData;
                alert('¡Torneo guardado! Avanzando a la pestaña de Inscripciones.');
                window.switchModalTorneoTab('inscripcion');
                await window.cargarSelectTorneosAdminStaff();
                document.getElementById('selectTorneoAdminStaff').value = idFinal;
            } catch (err) { console.error(err); alert('Error al guardar.'); }
        };


