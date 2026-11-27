import { db } from '../../firebase/client.js';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

export const DEFAULT_CLUB_CONFIG = {
  nombreClub: 'GMT Pro',
  subtitulo: 'Pádel • Reservas y Torneos • Grupo Miguel Tech',
  telefono: '2474470000',
  direccion: 'Salto, Buenos Aires',
  canchas: ['Cancha 1', 'Cancha 2'],
  duracionTurnoMinutos: 90,
  horaApertura: '07:30',
  horaCierre: '22:30'
};

window.clubConfig = { ...DEFAULT_CLUB_CONFIG };
window.administradoresClubCache = [];

function htmlEscape(str = '') {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

// Aplica la configuración en tiempo real en los textos y títulos de la app
export function aplicarConfiguracionEnUI(config) {
  const nombreEl = document.getElementById('headerClubNombre');
  if (nombreEl) {
    const parts = (config.nombreClub || 'GMT Pro').split(' ');
    if (parts.length > 1) {
      nombreEl.innerHTML = `${htmlEscape(parts[0])} <span class="text-amber-400">${htmlEscape(parts.slice(1).join(' '))}</span>`;
    } else {
      nombreEl.textContent = config.nombreClub;
    }
  }

  const subEl = document.getElementById('headerClubSubtitulo');
  if (subEl && config.subtitulo) {
    subEl.textContent = config.subtitulo;
  }

  document.title = `${config.nombreClub || 'GMT Pro'} - Pádel, Reservas y Torneos`;
}

// Carga la configuración del club desde Firestore (o usa los valores por defecto)
export async function cargarConfiguracionClub() {
  try {
    const docRef = doc(db, 'configuracion_club', 'general');
    const snap = await getDoc(docRef);

    if (snap.exists()) {
      window.clubConfig = { ...DEFAULT_CLUB_CONFIG, ...snap.data() };
    } else if (window.isClubAdmin) {
      // Si no existe y el admin está conectado, creamos el documento inicial
      await setDoc(docRef, { ...DEFAULT_CLUB_CONFIG, actualizadoEn: serverTimestamp() });
      window.clubConfig = { ...DEFAULT_CLUB_CONFIG };
    }

    aplicarConfiguracionEnUI(window.clubConfig);
    return window.clubConfig;
  } catch (error) {
    console.warn('Usando configuración local del club:', error);
    aplicarConfiguracionEnUI(window.clubConfig);
    return window.clubConfig;
  }
}

// Guarda los datos del club editados por el Administrador
window.guardarConfiguracionClub = async function(event) {
  event?.preventDefault();
  if (!window.isClubAdmin) {
    alert('Solo el Administrador del club puede modificar los datos generales.');
    return;
  }

  const nombreClub = document.getElementById('cfg_nombre_club')?.value.trim();
  const subtitulo = document.getElementById('cfg_subtitulo_club')?.value.trim();
  const telefono = document.getElementById('cfg_telefono_club')?.value.trim();
  const direccion = document.getElementById('cfg_direccion_club')?.value.trim();
  const canchasRaw = document.getElementById('cfg_canchas_club')?.value.trim();

  if (!nombreClub) {
    alert('Ingresá el nombre del club.');
    return;
  }

  const canchas = canchasRaw
    ? canchasRaw.split(',').map((c) => c.trim()).filter((c) => c.length > 0)
    : ['Cancha 1', 'Cancha 2'];

  const btn = document.getElementById('btnGuardarConfigClub');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Guardando…';
  }

  try {
    const updated = {
      nombreClub,
      subtitulo: subtitulo || 'Pádel • Reservas y Torneos',
      telefono: telefono || '',
      direccion: direccion || '',
      canchas,
      actualizadoEn: serverTimestamp()
    };

    await setDoc(doc(db, 'configuracion_club', 'general'), updated, { merge: true });
    window.clubConfig = { ...window.clubConfig, ...updated };
    aplicarConfiguracionEnUI(window.clubConfig);
    alert('¡Configuración del club guardada con éxito!');
  } catch (err) {
    console.error('Error al guardar configuración:', err);
    alert('No se pudo guardar la configuración: ' + (err.message || 'Revisá las reglas de Firestore.'));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Guardar Configuración del Club';
    }
  }
};

// Carga la lista de administradores autorizados
export async function cargarAdministradoresClub() {
  const container = document.getElementById('listaAdminsContainer');
  if (!container) return [];

  try {
    container.innerHTML = '<p class="text-slate-400 text-xs text-center py-4">Cargando administradores…</p>';
    const snap = await getDocs(collection(db, 'administradores'));
    let admins = [];

    if (snap.empty && window.isClubAdmin) {
      // Sembramos el administrador inicial
      const initialEmail = 'hectormiguel1316@gmail.com';
      const initialAdmin = {
        email: initialEmail,
        nombre: 'Héctor Miguel (Admin Creador)',
        activo: true,
        agregadoEn: serverTimestamp()
      };
      await setDoc(doc(db, 'administradores', initialEmail), initialAdmin);
      admins = [{ id: initialEmail, ...initialAdmin }];
    } else {
      snap.forEach((d) => {
        admins.push({ id: d.id, ...d.data() });
      });
    }

    window.administradoresClubCache = admins;
    renderListaAdmins(admins);
    return admins;
  } catch (err) {
    console.error('Error al cargar administradores:', err);
    container.innerHTML = '<p class="text-red-400 text-xs text-center py-4">Error al cargar administradores.</p>';
    return [];
  }
}

function renderListaAdmins(admins) {
  const container = document.getElementById('listaAdminsContainer');
  if (!container) return;

  if (admins.length === 0) {
    container.innerHTML = '<p class="text-slate-400 text-xs text-center py-4">No hay administradores registrados.</p>';
    return;
  }

  container.innerHTML = admins.map((admin) => {
    const isSuperAdmin = admin.email === 'hectormiguel1316@gmail.com';
    return `
      <div class="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800">
        <div class="min-w-0">
          <p class="text-xs font-bold text-white flex items-center gap-2 truncate">
            ${htmlEscape(admin.nombre || admin.email)}
            ${isSuperAdmin ? '<span class="text-[9px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-1.5 py-0.5 rounded font-black">CREADOR</span>' : '<span class="text-[9px] bg-sky-500/20 text-sky-300 border border-sky-500/40 px-1.5 py-0.5 rounded font-bold">ADMIN</span>'}
          </p>
          <p class="text-[10px] text-slate-400 truncate">${htmlEscape(admin.email)}</p>
        </div>
        ${!isSuperAdmin ? `
          <button type="button" onclick="eliminarAdministradorClub('${htmlEscape(admin.email)}')" class="text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 shrink-0">
            <i class="fa-solid fa-user-xmark"></i> Revocar
          </button>
        ` : '<span class="text-[10px] text-slate-500 italic pr-2">Principal</span>'}
      </div>
    `;
  }).join('');
}

// Agrega un nuevo Administrador con su cuenta de Google
window.agregarAdministradorClub = async function(event) {
  event?.preventDefault();
  if (!window.isClubAdmin) {
    alert('Solo el Administrador principal puede autorizar otros administradores.');
    return;
  }

  const inputEmail = document.getElementById('nuevo_admin_correo');
  const inputNombre = document.getElementById('nuevo_admin_nombre');
  const email = inputEmail?.value.trim().toLowerCase();
  const nombre = inputNombre?.value.trim() || 'Administrador del Club';

  if (!email || !email.includes('@')) {
    alert('Ingresá una dirección de correo válida de Google.');
    return;
  }

  const btn = document.getElementById('btnGuardarNuevoAdmin');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Autorizando…';
  }

  try {
    const adminDoc = {
      email,
      nombre,
      activo: true,
      agregadoEn: serverTimestamp()
    };

    await setDoc(doc(db, 'administradores', email), adminDoc);

    if (inputEmail) inputEmail.value = '';
    if (inputNombre) inputNombre.value = '';

    await cargarAdministradoresClub();
    alert(`¡Administrador ${email} autorizado con éxito! Ahora puede ingresar con su cuenta de Google y administrar el complejo.`);
  } catch (err) {
    console.error('Error al agregar administrador:', err);
    alert('No se pudo autorizar el administrador: ' + (err.message || 'Revisá los permisos.'));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Autorizar Administrador';
    }
  }
};

// Elimina o revoca acceso a un Administrador
window.eliminarAdministradorClub = async function(email) {
  if (!window.isClubAdmin) {
    alert('Solo el Administrador principal puede revocar accesos.');
    return;
  }

  if (email === 'hectormiguel1316@gmail.com') {
    alert('No es posible revocar al Administrador Creador.');
    return;
  }

  if (!confirm(`¿Estás seguro de que deseas revocar los permisos de administrador a ${email}?`)) {
    return;
  }

  try {
    await deleteDoc(doc(db, 'administradores', email));
    await cargarAdministradoresClub();
    alert(`Permisos revocados a ${email}.`);
  } catch (err) {
    console.error('Error al revocar administrador:', err);
    alert('No se pudo revocar el acceso: ' + (err.message || 'Revisá los permisos.'));
  }
};

// Modal de Configuración del Club
window.abrirModalConfiguracionClub = async function() {
  const modal = document.getElementById('modalConfiguracionClub');
  if (!modal) return;

  // Llenar campos con la configuración actual
  const cfg = window.clubConfig || DEFAULT_CLUB_CONFIG;
  const inputNombre = document.getElementById('cfg_nombre_club');
  const inputSubtitulo = document.getElementById('cfg_subtitulo_club');
  const inputTelefono = document.getElementById('cfg_telefono_club');
  const inputDireccion = document.getElementById('cfg_direccion_club');
  const inputCanchas = document.getElementById('cfg_canchas_club');

  if (inputNombre) inputNombre.value = cfg.nombreClub || '';
  if (inputSubtitulo) inputSubtitulo.value = cfg.subtitulo || '';
  if (inputTelefono) inputTelefono.value = cfg.telefono || '';
  if (inputDireccion) inputDireccion.value = cfg.direccion || '';
  if (inputCanchas) inputCanchas.value = (cfg.canchas || ['Cancha 1', 'Cancha 2']).join(', ');

  window.cambiarTabModalConfig('general');
  modal.classList.remove('hidden');

  await cargarAdministradoresClub();
};

window.cerrarModalConfiguracionClub = function() {
  const modal = document.getElementById('modalConfiguracionClub');
  if (modal) modal.classList.add('hidden');
};

window.cambiarTabModalConfig = function(tab) {
  const viewGeneral = document.getElementById('tabConfigGeneralView');
  const viewAdmins = document.getElementById('tabConfigAdminsView');
  const btnGeneral = document.getElementById('btnTabConfigGeneral');
  const btnAdmins = document.getElementById('btnTabConfigAdmins');

  if (tab === 'general') {
    viewGeneral?.classList.remove('hidden');
    viewAdmins?.classList.add('hidden');
    if (btnGeneral) btnGeneral.className = 'px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 text-slate-950 shadow';
    if (btnAdmins) btnAdmins.className = 'px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800/60';
  } else {
    viewGeneral?.classList.add('hidden');
    viewAdmins?.classList.remove('hidden');
    if (btnGeneral) btnGeneral.className = 'px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800/60';
    if (btnAdmins) btnAdmins.className = 'px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 text-slate-950 shadow';
  }
};

// Carga inicial
cargarConfiguracionClub();
