import { db } from "../../firebase/client.js";
import { collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

        window.cargarTorneosEnVistaCliente = async function() {
            const container = document.getElementById('listaTorneosClienteContainer');
            if (!container) return;
            container.innerHTML = '<p class="text-slate-500 text-xs text-center py-6 italic">Cargando torneos activos...</p>';
            
            try {
                const qSnap = await getDocs(query(
                    collection(db, "torneos_pro"),
                    where("publico", "==", true)
                ));
                window.torneosListCache = [];
                qSnap.forEach(docSnap => {
                    window.torneosListCache.push({ id: docSnap.id, ...docSnap.data() });
                });

                if (window.torneosListCache.length === 0) {
                    container.innerHTML = '<p class="text-slate-500 text-xs text-center py-6 italic">No hay torneos creados actualmente.</p>';
                    return;
                }

                container.innerHTML = '';
                window.torneosListCache.forEach((t, idx) => {
                    const activoCls = (window.currentTorneoIdSeleccionado === t.id || (!window.currentTorneoIdSeleccionado && idx === 0)) ? 'border-amber-500 bg-slate-900/90 shadow-lg' : 'border-slate-800 bg-slate-950/60';
                    if (!window.currentTorneoIdSeleccionado && idx === 0) {
                        window.currentTorneoIdSeleccionado = t.id;
                    }
                    container.innerHTML += `
                        <div onclick="seleccionarTorneoCliente('${t.id}')" class="p-3.5 rounded-2xl border ${activoCls} cursor-pointer transition hover:border-amber-400 space-y-1">
                            <span class="text-[10px] bg-sky-500/10 text-sky-400 font-bold px-2 py-0.5 rounded border border-sky-500/20">${t.modalidad || 'Torneo General'}</span>
                            <h4 class="text-xs font-bold text-white mt-1">${t.nombre}</h4>
                            <p class="text-[11px] text-slate-400">${t.dias || 'Viernes a Domingo'} • ${t.horarios || ''}</p>
                        </div>
                    `;
                });

                if (window.currentTorneoIdSeleccionado) {
                    window.mostrarDetalleTorneoCliente(window.currentTorneoIdSeleccionado);
                }
            } catch (e) {
                console.error("Error detallado al cargar torneos:", e);
                container.innerHTML = '<p class="text-amber-400 text-xs text-center py-4">Aún no hay torneos sincronizados o revisa las reglas de Firestore.</p>';
            }
        };

        window.seleccionarTorneoCliente = function(id) {
            window.currentTorneoIdSeleccionado = id;
            window.cargarTorneosEnVistaCliente();
        };

        window.mostrarDetalleTorneoCliente = function(id) {
            const t = window.torneosListCache.find(x => x.id === id);
            if (!t) return;

            document.getElementById('badgeModalidadCliente').innerText = t.modalidad || 'Torneo';
            document.getElementById('nombreTorneoClienteSeleccionado').innerText = t.nombre;
            document.getElementById('fechaTorneoClienteSeleccionado').innerText = `${t.dias || ''} (${t.horarios || ''})`;

            const btnIns = document.getElementById('btnInscribirseCliente');
            btnIns.disabled = false;
            btnIns.className = "bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs px-5 py-3 rounded-2xl transition flex items-center gap-2 cursor-pointer shadow-lg shadow-sky-600/20";

            const flyerBox = document.getElementById('flyerClienteContainer');
            const flyerImg = document.getElementById('flyerClienteImg');
            if (t.flyer) {
                flyerImg.src = t.flyer;
                flyerBox.classList.remove('hidden');
            } else {
                flyerBox.classList.add('hidden');
            }

            window.renderZonasYCronogramaCliente(t, window.filtroCategoriaActivo);
        };

        window.aplicarFiltroCategoriaCliente = function(cat) {
            window.filtroCategoriaActivo = cat;
            if (window.currentTorneoIdSeleccionado) {
                const t = window.torneosListCache.find(x => x.id === window.currentTorneoIdSeleccionado);
                if (t) window.renderZonasYCronogramaCliente(t, cat);
            }
        };

        window.renderZonasYCronogramaCliente = function(t, filtroCat) {
            const zonasContainer = document.getElementById('listaZonasClienteBody');
            const cronoContainer = document.getElementById('listaCronogramaClienteBody');
            if (!zonasContainer || !cronoContainer) return;

            const zonas = t.zonas || [];
            const zonasF = filtroCat === 'TODAS' ? zonas : zonas.filter(z => (z.categoria || '').toLowerCase() === filtroCat.toLowerCase());

            if (zonasF.length === 0) {
                zonasContainer.innerHTML = '<p class="text-slate-500 text-xs text-center py-4 italic sm:col-span-2">No hay zonas sorteadas para esta categoría aún.</p>';
            } else {
                zonasContainer.innerHTML = '';
                zonasF.forEach(z => {
                    let partidosHtml = '';
                    if (z.partidosDetalle && z.partidosDetalle.length > 0) {
                        z.partidosDetalle.forEach(pd => {
                            const p1Nombre = pd.pareja1 || z.parejas[0] || 'Pareja 1';
                            const p2Nombre = pd.pareja2 || z.parejas[1] || 'Pareja 2';
                            partidosHtml += `
                                <div class="bg-slate-950/80 p-2 rounded-xl border border-slate-800/80 text-[11px] flex justify-between items-center mt-1.5">
                                    <div>
                                        <span class="text-amber-400 font-extrabold mr-1.5">[${pd.partidoLabel}]</span>
                                        <span class="text-slate-200 font-semibold">${p1Nombre} vs ${p2Nombre}</span>
                                    </div>
                                    <span class="flex flex-col items-end text-right"><span class="text-sky-400 font-mono font-bold">${pd.diaHs || 'Viernes 18:00'} · ${pd.cancha || 'Cancha a confirmar'}</span>${pd.resultado ? `<span class="mt-1 text-slate-300 font-mono">Resultado: ${pd.resultado}</span>` : ''}${pd.ganador ? `<span class="text-emerald-400 font-semibold">Ganó: ${pd.ganador}</span>` : ''}</span>
                                </div>
                            `;
                        });
                    }

                    zonasContainer.innerHTML += `
                        <div class="bg-slate-900/90 p-4 rounded-2xl border border-slate-800 space-y-3 shadow-lg">
                            <div class="flex justify-between items-center border-b border-slate-800 pb-2">
                                <span class="text-xs font-black text-amber-400">${z.nombreZona}</span>
                                <span class="flex items-center gap-1.5"><span class="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded border border-slate-700 font-bold">${(z.parejas || []).length} parejas</span><span class="text-[10px] bg-sky-500/10 text-sky-400 px-2 py-0.5 rounded border border-sky-500/20 font-bold">${z.categoria || ''}</span></span>
                            </div>
                            <div class="pt-1 space-y-1">
                                <p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Enfrentamientos y Horarios:</p>
                                ${partidosHtml}
                            </div>
                        </div>
                    `;
                });
            }

            const cronograma = t.cronograma || [];
            const cronoF = filtroCat === 'TODAS' ? cronograma : cronograma.filter(c => (c.categoria || '').toLowerCase() === filtroCat.toLowerCase() || c.fase.includes('FINAL') || c.fase.includes('Semifinal'));

            if (cronoF.length === 0) {
                cronoContainer.innerHTML = '<p class="text-slate-500 text-xs text-center py-6 italic">Sin cronograma asignado aún.</p>';
            } else {
                cronoContainer.innerHTML = '';
                cronoF.forEach(c => {
                    const esPlayoff = !c.fase.includes('ZONA');
                    const badgeCls = esPlayoff ? 'bg-sky-500/10 text-sky-400 border-sky-500/30' : 'bg-amber-500/10 text-amber-400 border-amber-500/30';
                    cronoContainer.innerHTML += `
                        <div class="bg-slate-900/90 p-3.5 rounded-2xl border border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 text-xs">
                            <div class="space-y-1">
                                <div class="flex items-center gap-2">
                                    <span class="text-[10px] font-bold px-2 py-0.5 rounded border ${badgeCls}">${c.fase}</span>
                                    <span class="text-slate-400 text-[11px]"><i class="fa-solid fa-location-dot text-amber-400"></i> ${c.cancha || 'Cancha 1'}</span>
                                </div>
                                <p class="text-white font-bold text-sm">${c.pareja1} <span class="text-slate-500 font-normal">vs</span> ${c.pareja2}</p>
                            </div>
                            <div class="text-right sm:text-right w-full sm:w-auto flex sm:flex-col justify-between items-center sm:items-end">
                                <span class="text-emerald-400 font-extrabold">${c.diaHora || ''}</span>
                                <span class="text-slate-300 font-mono font-bold bg-slate-950 px-2.5 py-1 rounded-lg border border-slate-800 mt-1">${c.resultado ? 'Resultado: ' + c.resultado : 'Pendiente'}</span>
                                ${c.ganador ? `<span class="mt-1 text-emerald-400 font-bold">Ganó: ${c.ganador}</span>` : ''}
                            </div>
                        </div>
                    `;
                });
            }
        };

