import { auth, db } from '../../firebase/client.js';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

const ACCOUNTS = 'cuentas_buffet';
const pesos = (amount) => `$${Number(amount || 0).toLocaleString('es-AR')}`;
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

let selectedProduct = null;
let selectedAccount = null;
let allClosedAccounts = [];

function requireStaffAndOpenCash() {
  if (!window.currentStaffUser) throw new Error('Inicia sesión con la cuenta autorizada.');
  if (!window.isCajaAbierta) throw new Error('Primero debes abrir la caja para operar cuentas y mesas.');
}

function message(id, text = '', isError = false) {
  const node = document.getElementById(id);
  if (!node) return;
  node.textContent = text;
  node.classList.toggle('hidden', !text);
  node.classList.toggle('text-rose-300', isError);
  node.classList.toggle('text-emerald-300', !isError);
}

function activeEmployeeName() {
  return window.cashShiftActual?.empleadoNombre || localStorage.getItem('gmt_empleado_activo') || 'Staff';
}

function totalItems(items = []) {
  return items.reduce((sum, item) => sum + Number(item.precio || 0) * Number(item.cantidad || 0), 0);
}

function renderOpenAccounts(accounts) {
  const container = document.getElementById('openAccountsList');
  if (!container) return;
  window.cuentasAbiertasCache = accounts;
  if (!accounts.length) {
    container.innerHTML = '<p class="py-6 text-center text-xs italic text-slate-500">No hay cuentas abiertas.</p>';
    return;
  }
  container.innerHTML = accounts.map((account) => {
    const itemCount = (account.items || []).reduce((sum, item) => sum + Number(item.cantidad || 0), 0);
    const lines = (account.items || []).map((item) => `${Number(item.cantidad || 0)} × ${escapeHtml(item.nombre)}`).join(' · ');
    return `<article class="space-y-2 rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="truncate text-xs font-bold text-white">${escapeHtml(account.cliente)}</p>
          <p class="text-[10px] text-slate-400">${escapeHtml(account.telefono)} · ${itemCount} producto${itemCount === 1 ? '' : 's'}</p>
          <p class="mt-1 break-words text-[10px] text-slate-500">${lines || 'Sin productos cargados'}</p>
        </div>
        <span class="shrink-0 font-mono text-xs font-bold text-emerald-300">${pesos(account.total)}</span>
      </div>
      <button type="button" onclick="abrirCobroCuenta('${escapeHtml(account.id)}')" class="w-full rounded-lg bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white transition hover:bg-emerald-500">Cobrar cuenta</button>
    </article>`;
  }).join('');
}

window.cargarCuentasAbiertas = async function() {
  const container = document.getElementById('openAccountsList');
  try {
    requireStaffAndOpenCash();
    if (container) container.innerHTML = '<p class="py-5 text-center text-xs text-slate-400">Cargando cuentas…</p>';
    const snapshot = await getDocs(collection(db, ACCOUNTS));
    const accounts = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
      .filter((account) => account.estado === 'abierta')
      .sort((a, b) => (b.abiertaEn?.toMillis?.() || 0) - (a.abiertaEn?.toMillis?.() || 0));
    renderOpenAccounts(accounts);
    return accounts;
  } catch (error) {
    console.error('No se pudieron cargar las cuentas abiertas:', error);
    if (container) container.innerHTML = `<p class="py-5 text-center text-xs text-rose-300">No se pudieron cargar las cuentas: ${escapeHtml(error.message || error.code || 'Error de conexión')}</p>`;
    return [];
  }
};

window.abrirModalNuevaCuentaLocal = function() {
  try {
    requireStaffAndOpenCash();
    message('accountOpenMessage');
    document.getElementById('formAbrirCuenta')?.reset();
    document.getElementById('modalAbrirCuentaLocal')?.classList.remove('hidden');
  } catch (error) {
    alert(error.message);
  }
};

window.closeModalAbrirCuenta = () => document.getElementById('modalAbrirCuentaLocal')?.classList.add('hidden');

window.submitAbrirCuenta = async function(event) {
  event?.preventDefault();
  const button = document.getElementById('btnAbrirCuenta');
  try {
    requireStaffAndOpenCash();
    const cliente = document.getElementById('cuentaCliente').value.trim();
    const telefono = document.getElementById('cuentaTelefono').value.trim();
    if (cliente.length < 2 || telefono.length < 7) throw new Error('Ingresa el nombre del titular y un teléfono válido.');
    if (button) { button.disabled = true; button.textContent = 'Abriendo…'; }
    const employee = activeEmployeeName();
    await addDoc(collection(db, ACCOUNTS), {
      cliente,
      telefono,
      estado: 'abierta',
      items: [],
      total: 0,
      empleadoApertura: employee,
      empleadoId: window.cashShiftActual?.empleadoId || '',
      creadaEn: serverTimestamp(),
      abiertaEn: serverTimestamp()
    });
    window.closeModalAbrirCuenta();
    await window.cargarCuentasAbiertas();
  } catch (error) {
    console.error('No se pudo abrir la cuenta:', error);
    message('accountOpenMessage', `No se pudo abrir la cuenta. ${error.message || error.code || ''}`, true);
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Abrir Cuenta'; }
  }
};

window.abrirProductoEnCuenta = async function(productId) {
  try {
    requireStaffAndOpenCash();
    selectedProduct = (window.productosBuffetCache || []).find((product) => product.id === productId);
    if (!selectedProduct) throw new Error('No encontré el producto. Recarga el catálogo.');
    document.getElementById('infoProductoSeleccionadoModal').textContent = `${selectedProduct.nombre} · ${pesos(selectedProduct.precio)}`;
    document.getElementById('cantidadProducto').value = '1';
    message('accountProductMessage');
    const select = document.getElementById('selectCuentaDestino');
    select.innerHTML = '<option value="">Cargando cuentas abiertas…</option>';
    await window.cargarCuentasAbiertas();
    const accounts = window.cuentasAbiertasCache || [];
    select.innerHTML = accounts.length
      ? '<option value="">Selecciona una cuenta</option>' + accounts.map((account) => `<option value="${escapeHtml(account.id)}">${escapeHtml(account.cliente)} · ${pesos(account.total)}</option>`).join('')
      : '<option value="">No hay cuentas abiertas</option>';
    document.getElementById('modalAgregarACuenta').classList.remove('hidden');
  } catch (error) {
    alert(error.message || 'No se pudo abrir el formulario para cargar el producto.');
  }
};

window.closeModalAgregarACuenta = () => document.getElementById('modalAgregarACuenta')?.classList.add('hidden');

window.submitAgregarProductoACuenta = async function(event) {
  event?.preventDefault();
  const button = document.querySelector('#formAgregarACuenta button[type="submit"]');
  try {
    requireStaffAndOpenCash();
    const accountId = document.getElementById('selectCuentaDestino').value;
    const quantity = Number(document.getElementById('cantidadProducto').value);
    if (!selectedProduct) throw new Error('Selecciona nuevamente el producto.');
    if (!accountId) throw new Error('Selecciona una cuenta abierta.');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) throw new Error('La cantidad debe ser un número entero mayor que cero.');
    if (button) { button.disabled = true; button.textContent = 'Cargando…'; }
    const accountRef = doc(db, ACCOUNTS, accountId);
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(accountRef);
      if (!snapshot.exists() || snapshot.data().estado !== 'abierta') throw new Error('La cuenta ya no está abierta. Actualiza la lista.');
      const data = snapshot.data();
      const items = [...(data.items || [])];
      const existing = items.find((item) => item.productoId === selectedProduct.id);
      if (existing) existing.cantidad = Number(existing.cantidad || 0) + quantity;
      else items.push({
        productoId: selectedProduct.id,
        nombre: selectedProduct.nombre,
        precio: Number(selectedProduct.precio),
        cantidad: quantity
      });
      transaction.update(accountRef, { items, total: totalItems(items), actualizadoEn: serverTimestamp() });
    });
    window.closeModalAgregarACuenta();
    await window.cargarCuentasAbiertas();
  } catch (error) {
    console.error('No se pudo cargar el producto a la cuenta:', error);
    message('accountProductMessage', `No se pudo cargar el producto. ${error.message || error.code || ''}`, true);
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Confirmar y Cargar'; }
  }
};

window.abrirCobroCuenta = function(accountId) {
  const account = (window.cuentasAbiertasCache || []).find((item) => item.id === accountId);
  if (!account) return alert('No encontré la cuenta. Actualiza las cuentas abiertas.');
  selectedAccount = account;
  document.getElementById('cobrarCuentaId').value = account.id;
  document.getElementById('cobrarClienteInfo').textContent = `${account.cliente} · ${account.telefono}`;
  document.getElementById('cobrarTotalInfo').textContent = pesos(account.total);
  document.getElementById('pagaConInput').value = '';
  document.getElementById('vueltoCalculado').textContent = pesos(0);
  document.getElementById('selectFormaPago').value = 'Efectivo';
  message('accountPaymentMessage');
  window.onFormaPagoChange('Efectivo');
  document.getElementById('modalCobrarCuenta').classList.remove('hidden');
};

window.onFormaPagoChange = function(method) {
  document.getElementById('seccionEfectivo')?.classList.toggle('hidden', method !== 'Efectivo');
};

window.calcularVuelto = function() {
  const paid = Number(document.getElementById('pagaConInput')?.value || 0);
  const total = Number(selectedAccount?.total || 0);
  document.getElementById('vueltoCalculado').textContent = pesos(Math.max(0, paid - total));
};

window.confirmarCobroCuenta = async function() {
  const button = document.querySelector('#modalCobrarCuenta button[onclick="confirmarCobroCuenta()"]');
  try {
    requireStaffAndOpenCash();
    const accountId = document.getElementById('cobrarCuentaId').value;
    const method = document.getElementById('selectFormaPago').value;
    const paid = method === 'Efectivo' ? Number(document.getElementById('pagaConInput').value || 0) : Number(selectedAccount?.total || 0);
    const accountRef = doc(db, ACCOUNTS, accountId);
    if (!accountId) throw new Error('No encontré la cuenta que quieres cobrar.');
    if (method === 'Efectivo' && paid < Number(selectedAccount?.total || 0)) throw new Error('El monto recibido no alcanza para cubrir el total.');
    if (button) { button.disabled = true; button.textContent = 'Guardando cobro…'; }
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(accountRef);
      if (!snapshot.exists() || snapshot.data().estado !== 'abierta') throw new Error('La cuenta ya fue cerrada. Actualiza la lista.');
      const total = Number(snapshot.data().total || 0);
      if (method === 'Efectivo' && paid < total) throw new Error('El monto recibido no alcanza para cubrir el total.');
      transaction.update(accountRef, {
        estado: 'cerrada',
        formaPago: method,
        recibido: method === 'Efectivo' ? paid : total,
        vuelto: method === 'Efectivo' ? paid - total : 0,
        totalCobrado: total,
        empleadoCierre: activeEmployeeName(),
        empleadoCierreId: window.cashShiftActual?.empleadoId || '',
        cobradaPor: auth.currentUser?.uid || '',
        cerradaEn: serverTimestamp(),
        actualizadoEn: serverTimestamp()
      });
    });
    window.closeModalCobrar();
    await window.cargarCuentasAbiertas();
  } catch (error) {
    console.error('No se pudo cerrar/cobrar la cuenta:', error);
    message('accountPaymentMessage', `No se pudo cobrar la cuenta. ${error.message || error.code || ''}`, true);
  } finally {
    if (button) { button.disabled = false; button.textContent = 'Confirmar Cobro y Cerrar'; }
  }
};

window.closeModalCobrar = () => document.getElementById('modalCobrarCuenta')?.classList.add('hidden');

function toDate(value) {
  if (value?.toDate) return value.toDate();
  if (value instanceof Date) return value;
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function renderSalesHistory() {
  const container = document.getElementById('listaHistorialVentasContainer');
  const from = document.getElementById('filtroFechaDesde').value;
  const to = document.getElementById('filtroFechaHasta').value;
  const employee = document.getElementById('filtroEmpleado').value;
  const client = document.getElementById('filtroCliente').value.trim().toLocaleLowerCase('es-AR');
  const filtered = allClosedAccounts.filter((account) => {
    const closedAt = toDate(account.cerradaEn);
    const date = closedAt ? `${closedAt.getFullYear()}-${String(closedAt.getMonth() + 1).padStart(2, '0')}-${String(closedAt.getDate()).padStart(2, '0')}` : '';
    return (!from || (date && date >= from)) && (!to || (date && date <= to))
      && (!employee || account.empleadoCierre === employee)
      && (!client || String(account.cliente || '').toLocaleLowerCase('es-AR').includes(client));
  });
  document.getElementById('totalRecaudadoHistorial').textContent = pesos(filtered.reduce((sum, account) => sum + Number(account.totalCobrado || account.total || 0), 0));
  if (!container) return;
  if (!filtered.length) {
    container.innerHTML = '<p class="py-6 text-center text-xs italic text-slate-500">No hay cuentas cobradas con esos filtros.</p>';
    return;
  }
  container.innerHTML = filtered.map((account) => {
    const when = toDate(account.cerradaEn)?.toLocaleString('es-AR') || 'Fecha no disponible';
    const summary = (account.items || []).map((item) => `${item.cantidad} × ${escapeHtml(item.nombre)}`).join(' · ') || 'Sin productos';
    return `<article class="flex flex-col gap-1 rounded-xl border border-slate-800 bg-slate-900 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="min-w-0"><p class="truncate text-xs font-bold text-white">${escapeHtml(account.cliente)} · ${escapeHtml(when)}</p><p class="text-[10px] text-slate-400">${summary}</p><p class="text-[10px] text-slate-500">${escapeHtml(account.empleadoCierre || 'Staff')} · ${escapeHtml(account.formaPago || '')}</p></div>
      <strong class="shrink-0 font-mono text-xs text-emerald-300">${pesos(account.totalCobrado || account.total)}</strong>
    </article>`;
  }).join('');
}

window.abrirModalHistorialVentas = async function() {
  document.getElementById('modalHistorialVentas')?.classList.remove('hidden');
  const container = document.getElementById('listaHistorialVentasContainer');
  try {
    if (!window.currentStaffUser) throw new Error('Inicia sesión con la cuenta autorizada.');
    if (container) container.innerHTML = '<p class="py-5 text-center text-xs text-slate-400">Cargando historial…</p>';
    await window.cargarEmpleadosStaff?.();
    const select = document.getElementById('filtroEmpleado');
    const employees = window.staffEmployeesCache || [];
    if (select) select.innerHTML = '<option value="">Todos los empleados</option>' + [...new Set(employees.map((item) => item.nombre).filter(Boolean))].map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    const snapshot = await getDocs(collection(db, ACCOUNTS));
    allClosedAccounts = snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).filter((account) => account.estado === 'cerrada');
    renderSalesHistory();
  } catch (error) {
    console.error('No se pudo cargar el historial:', error);
    if (container) container.innerHTML = `<p class="py-5 text-center text-xs text-rose-300">No se pudo cargar el historial: ${escapeHtml(error.message || error.code || '')}</p>`;
  }
};

window.aplicarFiltrosHistorial = renderSalesHistory;
window.cerrarModalHistorialVentas = () => document.getElementById('modalHistorialVentas')?.classList.add('hidden');
