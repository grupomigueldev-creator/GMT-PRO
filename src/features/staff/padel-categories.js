import { db } from '../../firebase/client.js';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

const CATEGORIAS_COLLECTION = 'categorias_padel';

const DEFAULT_CATEGORIAS = [
  { nombre: '1era Caballeros', tipo: 'Caballeros' },
  { nombre: '2da Caballeros', tipo: 'Caballeros' },
  { nombre: '3era Caballeros', tipo: 'Caballeros' },
  { nombre: '4ta Caballeros', tipo: 'Caballeros' },
  { nombre: '5ta Caballeros', tipo: 'Caballeros' },
  { nombre: '6ta Caballeros', tipo: 'Caballeros' },
  { nombre: '7ma Caballeros', tipo: 'Caballeros' },
  { nombre: 'Principiantes Caballeros', tipo: 'Caballeros' },
  { nombre: '3era Damas', tipo: 'Damas' },
  { nombre: '4ta Damas', tipo: 'Damas' },
  { nombre: '5ta Damas', tipo: 'Damas' },
  { nombre: '6ta Damas', tipo: 'Damas' },
  { nombre: '7ma Damas', tipo: 'Damas' },
  { nombre: 'Principiantes Damas', tipo: 'Damas' }
];

function sanitizeId(text) {
  return text.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

window.categoriasPadelCache = [];

// Carga las categorías desde Firestore (o inicializa las predeterminadas si está vacía)
export async function cargarCategoriasPadel() {
  try {
    const snap = await getDocs(collection(db, CATEGORIAS_COLLECTION));
    let categorias = [];

    if (snap.empty) {
      // Si la colección está vacía en Firestore, sembramos las predeterminadas si el usuario es staff
      if (window.currentStaffUser) {
        for (const cat of DEFAULT_CATEGORIAS) {
          const id = sanitizeId(cat.nombre);
          await setDoc(doc(db, CATEGORIAS_COLLECTION, id), {
            nombre: cat.nombre,
            tipo: cat.tipo,
            creadoEn: serverTimestamp()
          });
        }
        categorias = [...DEFAULT_CATEGORIAS.map(c => ({ id: sanitizeId(c.nombre), ...c }))];
      } else {
        categorias = [...DEFAULT_CATEGORIAS.map(c => ({ id: sanitizeId(c.nombre), ...c }))];
      }
    } else {
      snap.forEach((docSnap) => {
        categorias.push({ id: docSnap.id, ...docSnap.data() });
      });
    }

    // Ordenar: primero Caballeros, luego Damas, luego otras
    categorias.sort((a, b) => {
      if (a.tipo === b.tipo) return a.nombre.localeCompare(b.nombre, 'es');
      if (a.tipo === 'Caballeros') return -1;
      if (b.tipo === 'Caballeros') return 1;
      return a.tipo.localeCompare(b.tipo, 'es');
    });

    window.categoriasPadelCache = categorias;
    renderCategoriasEnSelectores(categorias);
    renderCategoriasEnPanelAdmin(categorias);
    return categorias;
  } catch (error) {
    console.warn('Usando categorías predeterminadas de pádel:', error);
    window.categoriasPadelCache = DEFAULT_CATEGORIAS.map(c => ({ id: sanitizeId(c.nombre), ...c }));
    renderCategoriasEnSelectores(window.categoriasPadelCache);
    return window.categoriasPadelCache;
  }
}

// Actualiza los elementos <select> de categorías en toda la app
export function renderCategoriasEnSelectores(categorias) {
  const selectores = [
    document.getElementById('perfilCategoria'),
    document.getElementById('ins_cliente_categoria'),
    document.getElementById('inputCategoriaParejaStaff'),
    document.getElementById('inputStaffJugadorCategoria')
  ].filter(Boolean);

  selectores.forEach((select) => {
    const currentValue = select.value;
    const tipos = [...new Set(categorias.map(c => c.tipo || 'General'))];

    let html = select.id === 'inputCategoriaParejaStaff'
      ? ''
      : '<option value="" disabled selected>Seleccioná la categoría...</option>';

    tipos.forEach((tipo) => {
      const catsDelTipo = categorias.filter(c => (c.tipo || 'General') === tipo);
      if (catsDelTipo.length > 0) {
        html += `<optgroup label="${tipo}">`;
        catsDelTipo.forEach((c) => {
          html += `<option value="${c.nombre}">${c.nombre}</option>`;
        });
        html += `</optgroup>`;
      }
    });

    select.innerHTML = html;
    if (currentValue && categorias.some(c => c.nombre === currentValue)) {
      select.value = currentValue;
    } else if (select.id === 'inputCategoriaParejaStaff' && categorias.length > 0) {
      select.value = categorias[0].nombre;
    }
  });
}

// Renderiza el listado en el modal de gestión del Staff
function renderCategoriasEnPanelAdmin(categorias) {
  const container = document.getElementById('listaCategoriasPadelAdmin');
  if (!container) return;

  if (categorias.length === 0) {
    container.innerHTML = '<p class="text-slate-400 text-xs text-center py-4">No hay categorías configuradas.</p>';
    return;
  }

  container.innerHTML = categorias.map((cat) => `
    <div class="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800">
      <div>
        <span class="text-xs font-bold text-white">${cat.nombre}</span>
        <span class="ml-2 text-[10px] bg-sky-500/10 text-sky-400 px-2 py-0.5 rounded border border-sky-500/20 font-semibold">${cat.tipo || 'General'}</span>
      </div>
      <button type="button" onclick="eliminarCategoriaPadel('${cat.id}', '${cat.nombre}')" class="text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1">
        <i class="fa-solid fa-trash-can"></i> Eliminar
      </button>
    </div>
  `).join('');
}

// Modales y acciones globales
window.abrirModalAdminCategorias = async () => {
  const modal = document.getElementById('modalAdminCategorias');
  if (modal) modal.classList.remove('hidden');
  await cargarCategoriasPadel();
};

window.cerrarModalAdminCategorias = () => {
  const modal = document.getElementById('modalAdminCategorias');
  if (modal) modal.classList.add('hidden');
};

window.guardarNuevaCategoriaPadel = async (event) => {
  event?.preventDefault();
  if (!window.currentStaffUser) {
    alert('Debes iniciar sesión como Staff para modificar categorías.');
    return;
  }

  const inputNombre = document.getElementById('cat_padel_nombre');
  const selectTipo = document.getElementById('cat_padel_tipo');
  const nombreRaw = inputNombre?.value.trim();
  const tipo = selectTipo?.value || 'Caballeros';

  if (!nombreRaw || nombreRaw.length < 2) {
    alert('Ingresá un nombre válido para la categoría (ej: 5ta, 4ta, Principiantes).');
    return;
  }

  // Si el usuario escribe solo "5ta" y eligió "Damas", guardamos "5ta Damas"
  const nombre = (tipo !== 'General' && !nombreRaw.toLowerCase().includes(tipo.toLowerCase()))
    ? `${nombreRaw} ${tipo}`
    : nombreRaw;

  const id = sanitizeId(`${nombre}_${tipo}`);
  const btn = document.getElementById('btnGuardarCategoriaPadel');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Guardando…';
  }

  try {
    await setDoc(doc(db, CATEGORIAS_COLLECTION, id), {
      nombre,
      tipo,
      creadoEn: serverTimestamp()
    });

    if (inputNombre) inputNombre.value = '';
    await cargarCategoriasPadel();
    alert(`Categoría "${nombre}" agregada con éxito.`);
  } catch (error) {
    console.error('Error al guardar categoría:', error);
    alert('No se pudo guardar la categoría: ' + (error.message || 'Revisá las reglas de Firestore.'));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Agregar Categoría';
    }
  }
};

window.eliminarCategoriaPadel = async (id, nombre) => {
  if (!window.currentStaffUser) {
    alert('Solo el Staff puede eliminar categorías.');
    return;
  }

  if (!confirm(`¿Estás seguro de que deseas eliminar la categoría "${nombre}"?`)) {
    return;
  }

  try {
    await deleteDoc(doc(db, CATEGORIAS_COLLECTION, id));
    await cargarCategoriasPadel();
    alert(`Categoría "${nombre}" eliminada.`);
  } catch (error) {
    console.error('Error al eliminar categoría:', error);
    alert('No se pudo eliminar la categoría: ' + (error.message || 'Revisá los permisos.'));
  }
};

// Carga inicial al importar
cargarCategoriasPadel();
