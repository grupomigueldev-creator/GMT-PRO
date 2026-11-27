import { db } from '../../firebase/client.js';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  updateDoc,
  writeBatch,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

const PRODUCTS = 'productos_buffet';
const CATEGORIES = 'categorias_buffet';
const DEFAULT_CATEGORIES = ['Bebidas', 'Alimentos / Snacks', 'Indumentaria / Accesorios', 'Otros'];
let buffetCategories = [...DEFAULT_CATEGORIES];
let customCategories = [];
let categoryRecords = [];
const html = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

function requireStaff() {
  if (!window.currentStaffUser) throw new Error('Inicia sesión con la cuenta administradora para gestionar productos.');
}

window.toggleCatalogoBuffet = function() {
  const content = document.getElementById('catalogoBuffetContenido');
  const button = document.getElementById('btnToggleCatalogoBuffet');
  const text = document.getElementById('textoToggleCatalogoBuffet');
  const icon = document.getElementById('iconToggleCatalogoBuffet');
  if (!content || !button) return;
  const isOpening = content.classList.contains('hidden');
  content.classList.toggle('hidden', !isOpening);
  button.setAttribute('aria-expanded', String(isOpening));
  if (text) text.textContent = isOpening ? 'Ocultar catálogo' : 'Mostrar catálogo';
  if (icon) icon.className = `fa-solid ${isOpening ? 'fa-chevron-up' : 'fa-chevron-down'}`;
};

function showProductMessage(message = '', isError = false) {
  const node = document.getElementById('productFormMessage');
  if (!node) return;
  node.textContent = message;
  node.classList.toggle('hidden', !message);
  node.classList.toggle('text-rose-300', isError);
  node.classList.toggle('text-emerald-300', !isError);
}

function renderProducts(products) {
  const container = document.getElementById('productCatalogAccordionContainer');
  if (!container) return;
  const groups = products.reduce((all, product) => {
    (all[product.categoria || 'Otros'] ||= []).push(product);
    return all;
  }, {});
  buffetCategories.forEach((category) => { groups[category] ||= []; });
  customCategories.forEach((category) => { groups[category.nombre] ||= []; });
  if (!Object.keys(groups).length) {
    container.innerHTML = '<p class="py-5 text-center text-xs italic text-slate-500">Todavía no hay productos ni categorías personalizadas.</p>';
    return;
  }
  container.innerHTML = Object.entries(groups).map(([category, items]) => `
    <section class="overflow-hidden rounded-2xl border border-slate-800">
      <div class="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/70 px-4 py-2">
        <h4 class="truncate text-xs font-bold text-amber-300">${html(category)}</h4>
        ${(customCategories.some((item) => item.nombre === category) || DEFAULT_CATEGORIES.includes(category)) ? `<div class="flex shrink-0 gap-1.5">
          <button type="button" onclick="editarCategoriaBuffet('${html(customCategories.find((item) => item.nombre === category)?.id || `default:${category}`)}')" aria-label="Editar categoría ${html(category)}" class="rounded-md border border-sky-500/30 px-2 py-1 text-[10px] font-bold text-sky-300">Editar</button>
          <button type="button" onclick="eliminarCategoriaBuffet('${html(customCategories.find((item) => item.nombre === category)?.id || `default:${category}`)}')" aria-label="Eliminar categoría ${html(category)}" class="rounded-md border border-rose-500/30 px-2 py-1 text-[10px] font-bold text-rose-300">Eliminar</button>
        </div>` : ''}
      </div>
      <div class="divide-y divide-slate-800">
        ${items.length ? items.map((product) => `
          <div class="flex items-center gap-2 bg-slate-900/60 px-4 py-3">
            <button type="button" onclick="abrirProductoEnCuenta('${html(product.id)}')" class="flex min-w-0 flex-1 items-center justify-between gap-3 text-left">
              <span class="min-w-0 truncate text-xs font-semibold text-white">${html(product.nombre)}</span>
              <span class="shrink-0 font-mono text-xs font-bold text-emerald-300">${Number(product.precio).toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 })}</span>
            </button>
            <button type="button" onclick="editarProductoBuffet('${html(product.id)}')" aria-label="Editar producto ${html(product.nombre)}" class="shrink-0 rounded-md border border-sky-500/30 px-2 py-1.5 text-[10px] font-bold text-sky-300">Editar</button>
            <button type="button" onclick="eliminarProductoBuffet('${html(product.id)}')" aria-label="Eliminar producto ${html(product.nombre)}" class="shrink-0 rounded-md border border-rose-500/30 px-2 py-1.5 text-[10px] font-bold text-rose-300">Eliminar</button>
          </div>`).join('') : '<p class="px-4 py-3 text-[10px] italic text-slate-500">Categoría vacía.</p>'}
      </div>
    </section>`).join('');
}

function renderCategoryOptions(selected = '') {
  const select = document.getElementById('prod_categoria');
  if (!select) return;
  select.innerHTML = buffetCategories.map((category) =>
    `<option value="${html(category)}" ${category === selected ? 'selected' : ''}>${html(category)}</option>`
  ).join('');
}

async function loadCategories() {
  const snapshot = await getDocs(collection(db, CATEGORIES));
  categoryRecords = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  customCategories = categoryRecords
    .filter((category) => category.activo !== false && typeof category.nombre === 'string' && category.nombre.trim());
  const replacedDefaults = new Set(categoryRecords.map((category) => category.origenPredeterminado).filter(Boolean));
  buffetCategories = [...new Set([
    ...DEFAULT_CATEGORIES.filter((category) => !replacedDefaults.has(category)),
    ...customCategories.map((category) => category.nombre.trim())
  ])]
    .sort((a, b) => a.localeCompare(b, 'es'));
  renderCategoryOptions(document.getElementById('prod_categoria')?.value || '');
}

window.cargarCatalogoBuffet = async function() {
  const container = document.getElementById('productCatalogAccordionContainer');
  try {
    requireStaff();
    if (container) container.innerHTML = '<p class="py-5 text-center text-xs text-slate-400">Cargando productos…</p>';
    await loadCategories();
    const snapshot = await getDocs(collection(db, PRODUCTS));
    const products = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
      .filter((product) => product.activo !== false);
    products.sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));
    window.productosBuffetCache = products;
    renderProducts(products);
    return products;
  } catch (error) {
    console.error('No se pudo cargar el catálogo buffet:', error);
    if (container) container.innerHTML = `<p class="py-5 text-center text-xs text-rose-300">No se pudo cargar el catálogo: ${html(error.message || error.code || 'Error de conexión')}</p>`;
    return [];
  }
};

window.openNewProductModal = function() {
  showProductMessage();
  document.getElementById('formNuevoProducto')?.reset();
  document.getElementById('prod_edit_id').value = '';
  document.getElementById('tituloModalProducto').textContent = 'Agregar Producto al Buffet';
  document.getElementById('btnGuardarProducto').textContent = 'Guardar Producto';
  renderCategoryOptions();
  document.getElementById('modalNuevoProducto')?.classList.remove('hidden');
};

window.closeNewProductModal = () => document.getElementById('modalNuevoProducto')?.classList.add('hidden');

window.openNewCategoryModal = function() {
  if (!window.currentStaffUser) return alert('Inicia sesión con la cuenta autorizada para agregar categorías.');
  document.getElementById('formNuevaCategoria')?.reset();
  document.getElementById('cat_edit_id').value = '';
  document.getElementById('tituloModalCategoria').textContent = 'Nueva Categoría de Buffet';
  document.getElementById('btnGuardarCategoria').textContent = 'Guardar Categoría';
  showCategoryMessage();
  document.getElementById('modalNuevaCategoria')?.classList.remove('hidden');
};

window.closeNewCategoryModal = () => document.getElementById('modalNuevaCategoria')?.classList.add('hidden');

function showCategoryMessage(text = '', isError = false) {
  const node = document.getElementById('categoryFormMessage');
  if (!node) return;
  node.textContent = text;
  node.classList.toggle('hidden', !text);
  node.classList.toggle('text-rose-300', isError);
  node.classList.toggle('text-emerald-300', !isError);
}

window.submitNewCategory = async function(event) {
  event?.preventDefault();
  const button = document.getElementById('btnGuardarCategoria');
  const editId = document.getElementById('cat_edit_id').value.trim();
  try {
    requireStaff();
    const nombre = document.getElementById('cat_nombre').value.trim().replace(/\s+/g, ' ');
    if (nombre.length < 2 || nombre.length > 50) throw new Error('El nombre debe tener entre 2 y 50 caracteres.');
    const oldCategory = editId.startsWith('default:')
      ? { nombre: editId.slice('default:'.length), origenPredeterminado: editId.slice('default:'.length) }
      : customCategories.find((item) => item.id === editId);
    if (buffetCategories.some((category) => category.toLocaleLowerCase('es') === nombre.toLocaleLowerCase('es')
      && (!editId || category !== oldCategory?.nombre))) {
      throw new Error('Ya existe una categoría con ese nombre.');
    }
    if (button) { button.disabled = true; button.textContent = editId ? 'Actualizando…' : 'Guardando…'; }
    if (editId) {
      if (!oldCategory) throw new Error('No encontré la categoría para editar. Actualiza el catálogo.');
      const affectedProducts = (window.productosBuffetCache || []).filter((product) => product.categoria === oldCategory.nombre);
      if (editId.startsWith('default:')) {
        const categoryRef = doc(collection(db, CATEGORIES));
        const data = { nombre, origenPredeterminado: oldCategory.origenPredeterminado, activo: true, creadoEn: serverTimestamp(), actualizadoEn: serverTimestamp() };
        if (affectedProducts.length <= 499) {
          const batch = writeBatch(db);
          batch.set(categoryRef, data);
          affectedProducts.forEach((product) => batch.update(doc(db, PRODUCTS, product.id), { categoria: nombre, actualizadoEn: serverTimestamp() }));
          await batch.commit();
        } else {
          await (async () => { const batch = writeBatch(db); batch.set(categoryRef, data); await batch.commit(); })();
          for (let index = 0; index < affectedProducts.length; index += 450) {
            const batch = writeBatch(db);
            affectedProducts.slice(index, index + 450).forEach((product) => batch.update(doc(db, PRODUCTS, product.id), { categoria: nombre, actualizadoEn: serverTimestamp() }));
            await batch.commit();
          }
        }
      } else {
        if (affectedProducts.length <= 499) {
          const batch = writeBatch(db);
          batch.update(doc(db, CATEGORIES, editId), { nombre, actualizadoEn: serverTimestamp() });
          affectedProducts.forEach((product) => batch.update(doc(db, PRODUCTS, product.id), { categoria: nombre, actualizadoEn: serverTimestamp() }));
          await batch.commit();
        } else {
          await updateDoc(doc(db, CATEGORIES, editId), { nombre, actualizadoEn: serverTimestamp() });
          for (let index = 0; index < affectedProducts.length; index += 450) {
            const batch = writeBatch(db);
            affectedProducts.slice(index, index + 450).forEach((product) => batch.update(doc(db, PRODUCTS, product.id), { categoria: nombre, actualizadoEn: serverTimestamp() }));
            await batch.commit();
          }
        }
      }
    } else {
      await addDoc(collection(db, CATEGORIES), {
        nombre,
        activo: true,
        creadoEn: serverTimestamp(),
        actualizadoEn: serverTimestamp()
      });
    }
    document.getElementById('formNuevaCategoria')?.reset();
    document.getElementById('cat_edit_id').value = '';
    document.getElementById('tituloModalCategoria').textContent = 'Nueva Categoría de Buffet';
    document.getElementById('btnGuardarCategoria').textContent = 'Guardar Categoría';
    window.closeNewCategoryModal();
    await window.cargarCatalogoBuffet();
    document.getElementById('prod_categoria').value = nombre;
    alert(editId ? 'Categoría actualizada y productos asociados movidos a la nueva sección.' : 'Categoría guardada correctamente. Ya puedes seleccionarla al crear un producto.');
  } catch (error) {
    console.error('No se pudo guardar la categoría:', error);
    showCategoryMessage(`No se pudo guardar la categoría. ${error.message || error.code || 'Revisa la conexión y las reglas de Firebase.'}`, true);
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = document.getElementById('cat_edit_id').value ? 'Actualizar Categoría' : 'Guardar Categoría';
    }
  }
};

window.submitNewProduct = async function(event) {
  event?.preventDefault();
  const button = document.getElementById('btnGuardarProducto');
  const editId = document.getElementById('prod_edit_id').value.trim();
  try {
    requireStaff();
    const nombre = document.getElementById('prod_nombre').value.trim();
    const categoria = document.getElementById('prod_categoria').value.trim();
    const precio = Number(document.getElementById('prod_precio').value);
    if (!nombre || !categoria || !Number.isFinite(precio) || precio <= 0) {
      throw new Error('Ingresa el nombre, la categoría y un precio mayor que cero.');
    }

    if (button) {
      button.disabled = true;
      button.textContent = 'Guardando…';
    }
    const productData = {
      nombre,
      categoria,
      precio,
      activo: true,
      actualizadoEn: serverTimestamp()
    };
    if (editId) await updateDoc(doc(db, PRODUCTS, editId), productData);
    else await addDoc(collection(db, PRODUCTS), { ...productData, creadoEn: serverTimestamp() });
    await window.cargarCatalogoBuffet();
    document.getElementById('formNuevoProducto')?.reset();
    showProductMessage('Producto guardado correctamente.');
    window.closeNewProductModal();
    alert(editId ? 'Producto actualizado correctamente.' : 'Producto guardado correctamente.');
  } catch (error) {
    console.error('No se pudo guardar el producto:', error);
    showProductMessage(`No se pudo guardar el producto. ${error.message || error.code || 'Revisa la conexión y las reglas de Firebase.'}`, true);
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = document.getElementById('prod_edit_id').value ? 'Actualizar Producto' : 'Guardar Producto';
    }
  }
};

window.editarProductoBuffet = function(productId) {
  const product = (window.productosBuffetCache || []).find((item) => item.id === productId);
  if (!product) return alert('No encontré ese producto. Actualiza el catálogo e inténtalo otra vez.');
  document.getElementById('prod_edit_id').value = product.id;
  document.getElementById('prod_nombre').value = product.nombre || '';
  document.getElementById('prod_precio').value = Number(product.precio || 0);
  renderCategoryOptions(product.categoria || '');
  document.getElementById('tituloModalProducto').textContent = 'Editar Producto';
  document.getElementById('btnGuardarProducto').textContent = 'Actualizar Producto';
  showProductMessage();
  document.getElementById('modalNuevoProducto')?.classList.remove('hidden');
};

window.eliminarProductoBuffet = async function(productId) {
  const product = (window.productosBuffetCache || []).find((item) => item.id === productId);
  if (!product || !confirm(`¿Eliminar el producto “${product.nombre}” del catálogo?`)) return;
  try {
    requireStaff();
    await deleteDoc(doc(db, PRODUCTS, productId));
    await window.cargarCatalogoBuffet();
  } catch (error) {
    console.error('No se pudo eliminar el producto:', error);
    alert(`No se pudo eliminar el producto. ${error.message || error.code || ''}`);
  }
};

window.editarCategoriaBuffet = function(categoryId) {
  const category = categoryId.startsWith('default:')
    ? { id: categoryId, nombre: categoryId.slice('default:'.length) }
    : customCategories.find((item) => item.id === categoryId);
  if (!category) return alert('No encontré esa categoría. Actualiza el catálogo e inténtalo otra vez.');
  document.getElementById('formNuevaCategoria')?.reset();
  document.getElementById('cat_edit_id').value = category.id;
  document.getElementById('cat_nombre').value = category.nombre;
  document.getElementById('tituloModalCategoria').textContent = 'Editar Categoría';
  document.getElementById('btnGuardarCategoria').textContent = 'Actualizar Categoría';
  showCategoryMessage();
  document.getElementById('modalNuevaCategoria')?.classList.remove('hidden');
};

window.eliminarCategoriaBuffet = async function(categoryId) {
  const isDefault = categoryId.startsWith('default:');
  const category = isDefault
    ? { id: categoryId, nombre: categoryId.slice('default:'.length), origenPredeterminado: categoryId.slice('default:'.length) }
    : customCategories.find((item) => item.id === categoryId);
  if (!category || !confirm(`¿Eliminar la categoría “${category.nombre}”?`)) return;
  try {
    requireStaff();
    const products = window.productosBuffetCache || [];
    if (products.some((product) => product.categoria === category.nombre)) {
      throw new Error('Primero cambia de categoría o elimina los productos que todavía pertenecen a esta sección.');
    }
    if (isDefault) {
      await addDoc(collection(db, CATEGORIES), { nombre: category.nombre, origenPredeterminado: category.origenPredeterminado, activo: false, creadoEn: serverTimestamp(), actualizadoEn: serverTimestamp() });
    } else if (category.origenPredeterminado) {
      await updateDoc(doc(db, CATEGORIES, categoryId), { activo: false, actualizadoEn: serverTimestamp() });
    } else {
      await deleteDoc(doc(db, CATEGORIES, categoryId));
    }
    await window.cargarCatalogoBuffet();
  } catch (error) {
    console.error('No se pudo eliminar la categoría:', error);
    alert(`No se pudo eliminar la categoría. ${error.message || error.code || ''}`);
  }
};
