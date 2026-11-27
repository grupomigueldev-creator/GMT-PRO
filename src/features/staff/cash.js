import { auth, db } from '../../firebase/client.js';
import {
  collection,
  doc,
  runTransaction,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { verifyPinCredential } from './pin.js';

const STATE_REF = doc(db, 'caja_estado', 'actual');
const EMPLOYEES = 'empleados_staff';

function setButtonBusy(button, busy, normalText) {
  if (!button) return;
  button.disabled = busy;
  button.textContent = busy ? 'Procesando…' : normalText;
  button.classList.toggle('opacity-60', busy);
  button.classList.toggle('cursor-wait', busy);
}

function showError(id, message) {
  const node = document.getElementById(id);
  if (!node) return;
  node.textContent = message;
  node.classList.remove('hidden');
}

function renderCashState(isOpen, shift = null) {
  window.isCajaAbierta = Boolean(isOpen);
  window.cashShiftActual = isOpen ? shift : null;
  const icon = document.getElementById('staffStatusIcon');
  const welcome = document.getElementById('staffSessionWelcome');
  const sub = document.getElementById('staffSessionSub');
  const enabledAreas = [
    document.getElementById('kioscoCatalogAndAccountsArea'),
    document.getElementById('kioscoOpenAccountsArea')
  ].filter(Boolean);
  const openButton = document.querySelector('[onclick="solicitarPinAperturaCaja()"]');
  const closeButton = document.querySelector('[onclick="solicitarPinCierreCaja()"]');
  if (icon) {
    icon.className = isOpen
      ? 'w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 text-xl shrink-0 shadow-inner'
      : 'w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xl shrink-0 shadow-inner';
    icon.innerHTML = `<i class="fa-solid ${isOpen ? 'fa-lock-open' : 'fa-lock'}"></i>`;
  }
  if (welcome) welcome.textContent = isOpen ? `Caja Abierta · ${shift?.empleadoNombre || 'Personal'}` : 'Caja Cerrada / Sin Turno Activo';
  if (sub) sub.textContent = isOpen
    ? `Turno iniciado ${shift?.abiertaEn?.toDate ? `· ${shift.abiertaEn.toDate().toLocaleString('es-AR')}` : ''}`
    : 'Utilice los botones de apertura o cierre de caja según corresponda.';
  enabledAreas.forEach((content) => {
    content.classList.toggle('opacity-50', !isOpen);
    content.classList.toggle('pointer-events-none', !isOpen);
    content.setAttribute('aria-disabled', String(!isOpen));
  });
  if (openButton) openButton.disabled = isOpen;
  if (closeButton) closeButton.disabled = !isOpen;
}

function requireAdmin() {
  if (!window.currentStaffUser) throw new Error('Inicia sesión con Google como personal autorizado.');
}

window.inicializarEstadoCaja = async function() {
  try {
    requireAdmin();
    const shift = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(STATE_REF);
      if (!snapshot.exists()) return null;
      const data = snapshot.data();
      return data.abierta ? data : null;
    });
    renderCashState(Boolean(shift), shift);
    if (shift) {
      localStorage.setItem('gmt_caja_abierta', 'true');
      localStorage.setItem('gmt_empleado_activo', shift.empleadoNombre || '');
      localStorage.setItem('gmt_turno_caja_id', shift.turnoId || '');
    } else {
      localStorage.removeItem('gmt_caja_abierta');
      localStorage.removeItem('gmt_empleado_activo');
      localStorage.removeItem('gmt_turno_caja_id');
    }
  } catch (error) {
    console.error('No se pudo consultar el estado de caja:', error);
    const sub = document.getElementById('staffSessionSub');
    if (sub) sub.textContent = `No se pudo consultar Caja: ${error.code || error.message || 'error de conexión'}`;
  }
};

window.solicitarPinAperturaCaja = async function() {
  document.getElementById('aperturaPinError')?.classList.add('hidden');
  document.getElementById('pinAperturaInput').value = '';
  document.getElementById('pinAperturaCajaModal').classList.remove('hidden');
  const employees = await window.cargarEmpleadosStaff?.();
  const select = document.getElementById('selectEmpleadoApertura');
  if (select && !employees?.some((employee) => employee.activo !== false)) {
    select.innerHTML = '<option value="">No hay personal activo disponible</option>';
    showError('aperturaPinError', 'No se pudo cargar el personal. Cierra este cuadro e inténtalo de nuevo.');
  }
};

window.validarAperturaConPin = async function() {
  const button = document.querySelector('#pinAperturaCajaModal button[onclick="validarAperturaConPin()"]');
  const pin = document.getElementById('pinAperturaInput').value.trim();
  const employeeId = document.getElementById('selectEmpleadoApertura').value;
  const employee = (window.staffEmployeesCache || []).find((item) => item.id === employeeId);
  const errorNode = document.getElementById('aperturaPinError');
  errorNode?.classList.add('hidden');
  if (!employeeId || !employee) return showError('aperturaPinError', 'Selecciona un empleado activo.');
  if (!/^\d{4}$/.test(pin)) return showError('aperturaPinError', 'Ingresa el PIN de 4 dígitos.');
  if (employee.activo === false) return showError('aperturaPinError', 'Este empleado está inactivo.');

  try {
    requireAdmin();
    setButtonBusy(button, true, 'Confirmar Apertura');
    const employeeRef = doc(db, EMPLOYEES, employeeId);
    const shiftRef = doc(collection(db, 'caja_turnos'));
    const shift = await runTransaction(db, async (transaction) => {
      const [stateSnapshot, employeeSnapshot] = await Promise.all([
        transaction.get(STATE_REF), transaction.get(employeeRef)
      ]);
      if (stateSnapshot.exists() && stateSnapshot.data().abierta) throw new Error('Ya hay un turno de caja abierto.');
      if (!employeeSnapshot.exists() || employeeSnapshot.data().activo === false) throw new Error('El empleado no existe o está inactivo.');
      if (!await verifyPinCredential(pin, employeeSnapshot.data())) throw new Error('PIN incorrecto para el empleado seleccionado.');
      const openedAt = serverTimestamp();
      const shiftData = {
        empleadoId: employeeId,
        empleadoNombre: employeeSnapshot.data().nombre,
        estado: 'abierta',
        abiertaEn: openedAt,
        abiertaPor: auth.currentUser?.uid || ''
      };
      transaction.set(shiftRef, shiftData);
      transaction.set(STATE_REF, { ...shiftData, abierta: true, turnoId: shiftRef.id });
      return { ...shiftData, abierta: true, turnoId: shiftRef.id };
    });
    renderCashState(true, shift);
    localStorage.setItem('gmt_caja_abierta', 'true');
    localStorage.setItem('gmt_empleado_activo', shift.empleadoNombre);
    localStorage.setItem('gmt_turno_caja_id', shift.turnoId);
    await window.cargarCatalogoBuffet?.();
    await window.cargarCuentasAbiertas?.();
    document.getElementById('pinAperturaInput').value = '';
    window.closePinAperturaModal();
  } catch (error) {
    console.error('No se pudo abrir la caja:', error);
    showError('aperturaPinError', error.message || error.code || 'No se pudo abrir la caja.');
  } finally {
    setButtonBusy(button, false, 'Confirmar Apertura');
  }
};

window.validarCierreConPin = async function() {
  const button = document.querySelector('#pinCierreCajaModal button[onclick="validarCierreConPin()"]');
  const pin = document.getElementById('pinCierreInput').value.trim();
  const shift = window.cashShiftActual;
  document.getElementById('cierrePinError')?.classList.add('hidden');
  if (!/^\d{4}$/.test(pin)) return showError('cierrePinError', 'Ingresa el PIN de 4 dígitos.');
  if (!shift?.turnoId || !shift?.empleadoId) return showError('cierrePinError', 'No encontré un turno abierto. Actualiza el estado de caja.');

  try {
    requireAdmin();
    setButtonBusy(button, true, 'Confirmar Cierre');
    const employeeRef = doc(db, EMPLOYEES, shift.empleadoId);
    const shiftRef = doc(db, 'caja_turnos', shift.turnoId);
    await runTransaction(db, async (transaction) => {
      const [stateSnapshot, employeeSnapshot, shiftSnapshot] = await Promise.all([
        transaction.get(STATE_REF), transaction.get(employeeRef), transaction.get(shiftRef)
      ]);
      if (!stateSnapshot.exists() || !stateSnapshot.data().abierta || stateSnapshot.data().turnoId !== shift.turnoId) {
        throw new Error('El turno ya está cerrado o cambió. Actualiza la pantalla.');
      }
      if (!employeeSnapshot.exists() || !await verifyPinCredential(pin, employeeSnapshot.data())) throw new Error('PIN incorrecto.');
      transaction.update(shiftRef, { estado: 'cerrada', cerradaEn: serverTimestamp(), cerradaPor: auth.currentUser?.uid || '' });
      transaction.update(STATE_REF, { abierta: false, turnoId: '', empleadoId: '', empleadoNombre: '', cerradaEn: serverTimestamp() });
    });
    renderCashState(false);
    localStorage.removeItem('gmt_caja_abierta');
    localStorage.removeItem('gmt_empleado_activo');
    localStorage.removeItem('gmt_turno_caja_id');
    document.getElementById('pinCierreInput').value = '';
    window.closePinCierreModal();
  } catch (error) {
    console.error('No se pudo cerrar la caja:', error);
    showError('cierrePinError', error.message || error.code || 'No se pudo cerrar la caja.');
  } finally {
    setButtonBusy(button, false, 'Confirmar Cierre');
  }
};
