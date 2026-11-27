import { db } from '../../firebase/client.js';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

window.padronJugadoresCache = [];
let jugadorEditandoId = null;

function htmlEscape(str = '') {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

function limpiarTelefono(tel = '') {
  return String(tel).replace(/[^0-9]/g, '');
}

// Carga el padrón completo de jugadores desde Firestore
export async function cargarPadronJugadores() {
  const container = document.getElementById('listaPadronJugadores');
  if (container) {
    container.innerHTML = `
      <div class="p-8 text-center text-slate-400 text-xs">
        <i class="fa-solid fa-spinner fa-spin text-amber-400 mr-2 text-sm"></i>
        Cargando padrón de jugadores...
      </div>
    `;
  }

  try {
    const snap = await getDocs(collection(db, 'jugadores'));
    const jugadores = [];
    snap.forEach((d) => {
      jugadores.push({ id: d.id, ...d.data() });
    });

    // Ordenar alfabéticamente por nombre
    jugadores.sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'));
    window.padronJugadoresCache = jugadores;

    actualizarContadorJugadores(jugadores.length);
    poblarFiltroCategoriasPadron();
    renderPadronJugadores(jugadores);
    return jugadores;
  } catch (error) {
    console.error('Error al cargar padrón de jugadores:', error);
    if (container) {
      container.innerHTML = `
        <div class="p-6 text-center text-red-400 text-xs space-y-1">
          <p><i class="fa-solid fa-triangle-exclamation mr-1"></i> No se pudo cargar el padrón de jugadores.</p>
          <p class="text-slate-500 text-[11px]">${htmlEscape(error.message || '')}</p>
        </div>
      `;
    }
    return [];
  }
}

function actualizarContadorJugadores(total) {
  const el = document.getElementById('totalJugadoresBadge');
  if (el) {
    el.textContent = `${total} ${total === 1 ? 'jugador' : 'jugadores'}`;
  }
}

function poblarFiltroCategoriasPadron() {
  const select = document.getElementById('filtroCategoriaPadron');
  if (!select) return;

  const currentVal = select.value;
  const cats = Array.isArray(window.categoriasPadelCache) ? window.categoriasPadelCache : [];

  let html = '<option value="">Todas las categorías</option>';
  cats.forEach((c) => {
    html += `<option value="${htmlEscape(c.nombre)}">${htmlEscape(c.nombre)}</option>`;
  });

  select.innerHTML = html;
  if (currentVal) select.value = currentVal;
}

// Renderiza las tarjetas o filas de jugadores en el modal
export function renderPadronJugadores(jugadores = []) {
  const container = document.getElementById('listaPadronJugadores');
  if (!container) return;

  if (jugadores.length === 0) {
    container.innerHTML = `
      <div class="p-8 text-center text-slate-500 text-xs space-y-2">
        <i class="fa-solid fa-user-slash text-2xl text-slate-600 block mb-1"></i>
        <p class="font-bold text-slate-400">No se encontraron jugadores</p>
        <p class="text-[11px]">Podés registrar un nuevo jugador manualmente con el botón "Cargar Jugador".</p>
      </div>
    `;
    return;
  }

  container.innerHTML = jugadores.map((j) => {
    const rawTel = limpiarTelefono(j.telefono);
    const waLink = rawTel ? `https://wa.me/${rawTel.startsWith('54') ? rawTel : '549' + rawTel}` : null;
    const catBadge = j.categoria
      ? `<span class="bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[10px] font-bold px-2 py-0.5 rounded-full">${htmlEscape(j.categoria)}</span>`
      : `<span class="text-slate-500 text-[10px] italic">Sin categoría</span>`;

    return `
      <div class="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl p-3.5 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-400 text-sm font-bold shrink-0">
            ${htmlEscape((j.nombre || 'J').charAt(0).toUpperCase())}
          </div>
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-xs sm:text-sm font-bold text-white truncate">${htmlEscape(j.nombre || 'Sin nombre')}</span>
              ${catBadge}
            </div>
            <div class="flex items-center gap-3 text-[11px] text-slate-400 flex-wrap">
              <span><i class="fa-solid fa-phone text-slate-500 text-[10px] mr-1"></i>${htmlEscape(j.telefono || '-')}</span>
              <span><i class="fa-solid fa-location-dot text-slate-500 text-[10px] mr-1"></i>${htmlEscape(j.ciudad || 'Salto')}</span>
              ${j.email && !j.email.endsWith('@club.local') ? `<span class="text-slate-500 truncate max-w-[180px]"><i class="fa-solid fa-envelope text-[10px] mr-1"></i>${htmlEscape(j.email)}</span>` : ''}
            </div>
          </div>
        </div>

        <div class="flex items-center gap-1.5 self-end sm:self-center shrink-0">
          ${waLink ? `
            <a href="${waLink}" target="_blank" title="Enviar WhatsApp" class="h-8 px-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 text-xs font-bold flex items-center gap-1 transition">
              <i class="fa-brands fa-whatsapp text-sm"></i> <span class="hidden sm:inline">WhatsApp</span>
            </a>
          ` : ''}
          <button type="button" onclick="editarJugadorStaff('${htmlEscape(j.id)}')" title="Editar jugador" class="h-8 w-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-400 flex items-center justify-center text-xs transition cursor-pointer">
            <i class="fa-solid fa-user-pen"></i>
          </button>
          <button type="button" onclick="eliminarJugadorStaff('${htmlEscape(j.id)}', '${htmlEscape(j.nombre)}')" title="Eliminar del padrón" class="h-8 w-8 rounded-xl bg-slate-800 hover:bg-red-500/20 text-slate-400 hover:text-red-400 flex items-center justify-center text-xs transition cursor-pointer">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

// Filtra la lista en tiempo real por búsqueda y categoría
window.filtrarPadronJugadores = function() {
  const query = (document.getElementById('buscarJugadorPadron')?.value || '').toLowerCase().trim();
  const catFilter = document.getElementById('filtroCategoriaPadron')?.value || '';

  const filtrados = (window.padronJugadoresCache || []).filter((j) => {
    const matchCat = !catFilter || j.categoria === catFilter;
    if (!matchCat) return false;

    if (!query) return true;
    const nombre = (j.nombre || '').toLowerCase();
    const tel = (j.telefono || '').toLowerCase();
    const ciudad = (j.ciudad || '').toLowerCase();
    const email = (j.email || '').toLowerCase();

    return nombre.includes(query) || tel.includes(query) || ciudad.includes(query) || email.includes(query);
  });

  renderPadronJugadores(filtrados);
};

// Abre y cierra el modal del padrón
window.abrirModalAdminJugadores = async function() {
  const modal = document.getElementById('modalAdminJugadores');
  if (modal) modal.classList.remove('hidden');
  cancelarFormularioNuevoJugadorStaff();
  await cargarPadronJugadores();
};

window.cerrarModalAdminJugadores = function() {
  const modal = document.getElementById('modalAdminJugadores');
  if (modal) modal.classList.add('hidden');
  cancelarFormularioNuevoJugadorStaff();
};

// Muestra/oculta el formulario para agregar o editar un jugador
window.mostrarFormularioNuevoJugadorStaff = function() {
  const formBox = document.getElementById('boxFormNuevoJugadorStaff');
  const btnToggle = document.getElementById('btnToggleFormJugadorStaff');
  if (!formBox) return;

  poblarSelectorCategoriasFormJugador();
  formBox.classList.remove('hidden');
  if (btnToggle) btnToggle.classList.add('hidden');

  document.getElementById('inputStaffJugadorNombre')?.focus();
};

window.cancelarFormularioNuevoJugadorStaff = function() {
  const formBox = document.getElementById('boxFormNuevoJugadorStaff');
  const btnToggle = document.getElementById('btnToggleFormJugadorStaff');
  const form = document.getElementById('formStaffNuevoJugador');

  jugadorEditandoId = null;
  if (form) form.reset();

  const titleEl = document.getElementById('tituloFormJugadorStaff');
  if (titleEl) titleEl.textContent = 'Cargar Nuevo Jugador';
  const submitBtn = document.getElementById('btnSubmitFormJugadorStaff');
  if (submitBtn) submitBtn.textContent = 'Guardar Jugador';

  if (formBox) formBox.classList.add('hidden');
  if (btnToggle) btnToggle.classList.remove('hidden');
};

function poblarSelectorCategoriasFormJugador(valorSeleccionado = '') {
  const select = document.getElementById('inputStaffJugadorCategoria');
  if (!select) return;

  const cats = Array.isArray(window.categoriasPadelCache) ? window.categoriasPadelCache : [];
  const tipos = [...new Set(cats.map(c => c.tipo || 'General'))];

  let html = '<option value="" disabled selected>Seleccioná la categoría...</option>';
  tipos.forEach((tipo) => {
    const catsDelTipo = cats.filter(c => (c.tipo || 'General') === tipo);
    if (catsDelTipo.length > 0) {
      html += `<optgroup label="${htmlEscape(tipo)}">`;
      catsDelTipo.forEach((c) => {
        html += `<option value="${htmlEscape(c.nombre)}">${htmlEscape(c.nombre)}</option>`;
      });
      html += `</optgroup>`;
    }
  });

  select.innerHTML = html;
  if (valorSeleccionado) select.value = valorSeleccionado;
}

// Guarda o actualiza un jugador en Firestore
window.guardarJugadorStaff = async function(event) {
  event?.preventDefault();
  if (!window.currentStaffUser) {
    alert('Debes tener sesión de Staff activa para gestionar jugadores.');
    return;
  }

  const nombre = document.getElementById('inputStaffJugadorNombre')?.value.trim();
  const telefono = document.getElementById('inputStaffJugadorTelefono')?.value.trim();
  const emailInput = document.getElementById('inputStaffJugadorEmail')?.value.trim();
  const ciudad = document.getElementById('inputStaffJugadorCiudad')?.value.trim() || 'Salto';
  const categoria = document.getElementById('inputStaffJugadorCategoria')?.value || '';

  if (!nombre || nombre.length < 2) {
    alert('Ingresá el nombre completo del jugador.');
    return;
  }
  if (!telefono || telefono.length < 7) {
    alert('Ingresá un número de teléfono o WhatsApp válido.');
    return;
  }
  if (!categoria) {
    alert('Seleccioná la categoría de pádel del jugador.');
    return;
  }

  const email = emailInput || `${limpiarTelefono(telefono)}@club.local`;
  const submitBtn = document.getElementById('btnSubmitFormJugadorStaff');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Guardando...';
  }

  try {
    const targetId = jugadorEditandoId || `manual_${limpiarTelefono(telefono)}`;
    const docRef = doc(db, 'jugadores', targetId);

    await setDoc(docRef, {
      nombre,
      telefono,
      email,
      ciudad,
      categoria,
      actualizadoPorStaff: true,
      actualizadoEn: serverTimestamp()
    }, { merge: true });

    alert(`Jugador "${nombre}" (${categoria}) guardado correctamente.`);
    cancelarFormularioNuevoJugadorStaff();
    await cargarPadronJugadores();
  } catch (error) {
    console.error('Error al guardar jugador:', error);
    alert('No se pudo guardar el jugador: ' + (error.message || 'Error de permisos.'));
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = jugadorEditandoId ? 'Actualizar Ficha' : 'Guardar Jugador';
    }
  }
};

// Edita la ficha de un jugador existente
window.editarJugadorStaff = function(id) {
  const jugador = (window.padronJugadoresCache || []).find(j => j.id === id);
  if (!jugador) return;

  jugadorEditandoId = id;
  mostrarFormularioNuevoJugadorStaff();

  const titleEl = document.getElementById('tituloFormJugadorStaff');
  if (titleEl) titleEl.textContent = `Editar Jugador: ${jugador.nombre}`;
  const submitBtn = document.getElementById('btnSubmitFormJugadorStaff');
  if (submitBtn) submitBtn.textContent = 'Actualizar Ficha';

  document.getElementById('inputStaffJugadorNombre').value = jugador.nombre || '';
  document.getElementById('inputStaffJugadorTelefono').value = jugador.telefono || '';
  document.getElementById('inputStaffJugadorEmail').value = (jugador.email && !jugador.email.endsWith('@club.local')) ? jugador.email : '';
  document.getElementById('inputStaffJugadorCiudad').value = jugador.ciudad || 'Salto';
  poblarSelectorCategoriasFormJugador(jugador.categoria || '');
};

// Elimina un jugador de la base de datos
window.eliminarJugadorStaff = async function(id, nombre) {
  if (!window.currentStaffUser) {
    alert('Solo el Staff puede eliminar registros.');
    return;
  }

  if (!confirm(`¿Eliminar al jugador "${nombre}" del padrón?`)) {
    return;
  }

  try {
    await deleteDoc(doc(db, 'jugadores', id));
    alert(`Jugador "${nombre}" eliminado del padrón.`);
    await cargarPadronJugadores();
  } catch (error) {
    console.error('Error al eliminar jugador:', error);
    alert('No se pudo eliminar: ' + (error.message || 'Error de permisos.'));
  }
};

// Sincroniza todas las parejas inscriptas en torneos existentes con el padrón
window.sincronizarTodosLosInscriptosDeTorneos = async function() {
  if (!window.currentStaffUser) {
    alert('Debes tener sesión de Staff para sincronizar.');
    return;
  }

  const btn = document.getElementById('btnSincronizarTorneosPadron');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sincronizando...';
  }

  try {
    const torneosSnap = await getDocs(collection(db, 'torneos_pro'));
    let totalSincronizados = 0;

    for (const torneoDoc of torneosSnap.docs) {
      const tData = torneoDoc.data();
      const inscriptosSnap = await getDocs(collection(db, 'torneos_pro', torneoDoc.id, 'inscriptos'));

      for (const insDoc of inscriptosSnap.docs) {
        const ins = insDoc.data();
        const pareja = ins.pareja || ins.nombre;
        const tel = ins.telefono;
        const ciudad = ins.localidad || 'Salto';
        const cat = ins.categoria || '7ma Caballeros';

        if (pareja && window.sincronizarJugadoresConPadron) {
          await window.sincronizarJugadoresConPadron(pareja, tel, ciudad, cat, tData.nombre || 'Torneo');
          totalSincronizados++;
        }
      }

      // También revisar inscriptos en el documento legado
      if (Array.isArray(tData.inscriptos)) {
        for (const ins of tData.inscriptos) {
          const pareja = ins.pareja || ins.nombre;
          const tel = ins.telefono;
          const ciudad = ins.localidad || 'Salto';
          const cat = ins.categoria || '7ma Caballeros';
          if (pareja && window.sincronizarJugadoresConPadron) {
            await window.sincronizarJugadoresConPadron(pareja, tel, ciudad, cat, tData.nombre || 'Torneo');
            totalSincronizados++;
          }
        }
      }
    }

    alert(`¡Sincronización exitosa! Se procesaron las inscripciones y se añadieron al padrón de jugadores.`);
    await cargarPadronJugadores();
  } catch (error) {
    console.error('Error al sincronizar torneos con el padrón:', error);
    alert('Error al sincronizar: ' + (error.message || 'Revisá la conexión.'));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-rotate"></i> Sincronizar con Torneos';
    }
  }
};

