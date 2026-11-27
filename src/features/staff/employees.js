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
import { createPinCredential } from './pin.js';

const EMPLOYEES = 'empleados_staff';
const html = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

function requireAdmin() {
  if (!window.isClubAdmin) {
    throw new Error('Solo el Administrador del club puede dar de alta, editar o eliminar personal.');
  }
}

function setEmployeeButton(busy, label = '') {
  const button = document.getElementById('btnGuardarEmpleado');
  if (!button) return;
  button.disabled = busy;
  button.textContent = busy ? 'Guardando…' : label || (document.getElementById('emp_edit_id')?.value ? 'Actualizar Empleado' : 'Guardar Empleado');
  button.classList.toggle('opacity-60', busy);
  button.classList.toggle('cursor-wait', busy);
}

function renderEmployees(employees) {
  const container = document.getElementById('listaEmpleadosContainer');
  const openingSelect = document.getElementById('selectEmpleadoApertura');
  if (!container || !openingSelect) return;
  window.staffEmployeesCache = employees;
  if (!employees.length) {
    container.innerHTML = '<p class="text-slate-500 text-xs text-center py-4 italic">No hay empleados registrados.</p>';
    openingSelect.innerHTML = '<option value="">No hay personal activo</option>';
    return;
  }
  container.innerHTML = employees.map((employee) => `
    <div class="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3">
      <div class="min-w-0">
        <p class="truncate text-xs font-bold text-white">${html(employee.nombre)}${employee.activo === false ? ' <span class="text-rose-400">· Inactivo</span>' : ''}</p>
        <p class="truncate text-[10px] text-slate-400">${html(employee.correo)} · ${html(employee.telefono)}</p>
      </div>
      <div class="flex shrink-0 gap-1.5">
        <button type="button" onclick="editarEmpleadoStaff('${html(employee.id)}')" class="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-[10px] font-bold text-sky-300">Editar</button>
        <button type="button" onclick="eliminarEmpleadoStaff('${html(employee.id)}')" class="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[10px] font-bold text-rose-300">Eliminar</button>
      </div>
    </div>`).join('');
  openingSelect.innerHTML = '<option value="">Seleccioná tu usuario</option>' + employees
    .filter((employee) => employee.activo !== false)
    .map((employee) => `<option value="${html(employee.id)}">${html(employee.nombre)}</option>`).join('');
}

window.cargarEmpleadosStaff = async function() {
  const container = document.getElementById('listaEmpleadosContainer');
  const openingSelect = document.getElementById('selectEmpleadoApertura');
  try {
    requireAdmin();
    if (container) container.innerHTML = '<p class="py-4 text-center text-xs text-slate-400">Cargando personal…</p>';
    if (openingSelect) openingSelect.innerHTML = '<option value="">Cargando empleados…</option>';
    const snapshot = await getDocs(collection(db, EMPLOYEES));
    const employees = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
      .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));
    renderEmployees(employees);
    return employees;
  } catch (error) {
    console.error('No se pudo cargar el personal:', error);
    if (container) container.innerHTML = `<p class="py-4 text-center text-xs text-rose-300">No se pudo cargar el personal: ${html(error.message || error.code || 'Error de conexión')}</p>`;
    if (openingSelect) openingSelect.innerHTML = '<option value="">No se pudo cargar el personal</option>';
    return [];
  }
};

window.abrirModalAdminEmpleados = async function() {
  document.getElementById('modalAdminEmpleados')?.classList.remove('hidden');
  await window.cargarEmpleadosStaff();
};

window.guardarOActualizarEmpleado = async function(event) {
  event?.preventDefault();
  try {
    requireAdmin();
    const id = document.getElementById('emp_edit_id').value.trim();
    const nombre = document.getElementById('emp_nombre').value.trim();
    const correo = document.getElementById('emp_correo').value.trim().toLowerCase();
    const telefono = document.getElementById('emp_telefono').value.trim();
    const pin = document.getElementById('emp_pin').value.trim();
    if (!nombre || !correo || !telefono || (!id && !pin)) throw new Error('Completa todos los campos y define un PIN de 4 dígitos.');
    if (pin && !/^\d{4}$/.test(pin)) throw new Error('El PIN debe tener exactamente 4 números.');

    setEmployeeButton(true);
    const emailKey = correo.trim().toLowerCase();
    const data = { nombre, correo: emailKey, telefono, activo: true, actualizadoEn: serverTimestamp() };
    if (pin) Object.assign(data, await createPinCredential(pin));
    
    if (id && id !== emailKey) {
      await deleteDoc(doc(db, EMPLOYEES, id));
    }
    await setDoc(doc(db, EMPLOYEES, emailKey), data, { merge: true });
    document.getElementById('formCrearEmpleado').reset();
    document.getElementById('emp_edit_id').value = '';
    document.getElementById('formEmpleadoTitulo').textContent = 'Agregar Nuevo Empleado';
    document.getElementById('btnCancelarEdicion').classList.add('hidden');
    await window.cargarEmpleadosStaff();
    alert(id ? 'Empleado actualizado correctamente.' : 'Empleado guardado correctamente.');
  } catch (error) {
    console.error('No se pudo guardar el empleado:', error);
    alert(`No se pudo guardar el empleado. ${error.message || error.code || 'Revisa la conexión y las reglas de Firebase.'}`);
  } finally {
    setEmployeeButton(false);
  }
};

window.editarEmpleadoStaff = function(id) {
  const employee = (window.staffEmployeesCache || []).find((item) => item.id === id);
  if (!employee) return alert('No encontré ese empleado. Actualiza la lista e inténtalo otra vez.');
  document.getElementById('emp_edit_id').value = employee.id;
  document.getElementById('emp_nombre').value = employee.nombre || '';
  document.getElementById('emp_correo').value = employee.correo || '';
  document.getElementById('emp_telefono').value = employee.telefono || '';
  document.getElementById('emp_pin').value = '';
  document.getElementById('formEmpleadoTitulo').textContent = 'Editar empleado';
  document.getElementById('btnCancelarEdicion').classList.remove('hidden');
  document.getElementById('btnGuardarEmpleado').textContent = 'Actualizar Empleado';
};

window.cancelarEdicionEmpleado = function() {
  document.getElementById('formCrearEmpleado')?.reset();
  document.getElementById('emp_edit_id').value = '';
  document.getElementById('formEmpleadoTitulo').textContent = 'Agregar Nuevo Empleado';
  document.getElementById('btnCancelarEdicion').classList.add('hidden');
  setEmployeeButton(false);
};

window.eliminarEmpleadoStaff = async function(id) {
  if (window.cashShiftActual?.empleadoId === id) {
    alert('No puedes eliminar al empleado que tiene la caja abierta. Cierra el turno primero.');
    return;
  }
  if (!confirm('¿Eliminar este empleado?')) return;
  try {
    requireAdmin();
    await deleteDoc(doc(db, EMPLOYEES, id));
    await window.cargarEmpleadosStaff();
  } catch (error) {
    console.error('No se pudo eliminar el empleado:', error);
    alert(`No se pudo eliminar el empleado. ${error.message || error.code || ''}`);
  }
};

