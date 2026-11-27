import { db } from "../../firebase/client.js";
import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

function getCourts() {
  return Array.isArray(window.clubConfig?.canchas) && window.clubConfig.canchas.length > 0
    ? window.clubConfig.canchas
    : ["Cancha 1", "Cancha 2"];
}
const OPEN_MINUTES = 7 * 60 + 30;
const CLOSE_MINUTES = 22 * 60 + 30;
const SLOT_MINUTES = 90;
let selectedSlot = null;

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function timeLabel(totalMinutes) {
  const hours = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const minutes = String(totalMinutes % 60).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function slotStarts() {
  const starts = [];
  for (let time = OPEN_MINUTES; time + SLOT_MINUTES <= CLOSE_MINUTES; time += SLOT_MINUTES) {
    starts.push(timeLabel(time));
  }
  return starts;
}

function bookingId(date, court, start) {
  return `${date}_${court.replaceAll(" ", "_")}_${start.replace(":", "")}`;
}

function isPastSlot(date, start) {
  if (date !== localDateString()) return false;
  const [hours, minutes] = start.split(":").map(Number);
  const startAt = new Date();
  startAt.setHours(hours, minutes, 0, 0);
  return startAt <= new Date();
}

function renderSlot(court, start, date, occupied) {
  const end = timeLabel(Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + SLOT_MINUTES);
  const reserved = occupied.has(`${court}|${start}`);
  const past = isPastSlot(date, start);
  const unavailable = reserved || past;
  const style = unavailable
    ? "bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed"
    : "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30 cursor-pointer";
  const status = reserved ? "Reservado" : past ? "Horario pasado" : "Disponible";
  const action = unavailable ? "disabled" : `onclick="openBookingModal('${court}', '${start}')"`;
  return `<button type="button" ${action} class="${style} border rounded-xl px-3 py-3 text-left transition w-full">
    <span class="block font-bold text-xs">${start}–${end}</span>
    <span class="block text-[10px] mt-1">${status}</span>
  </button>`;
}

window.loadBookingsForDate = async (dateString) => {
  const container = document.getElementById("slotsContainer");
  if (!container) return;
  if (!dateString) {
    container.innerHTML = '<p class="text-slate-400 text-xs">Elegí una fecha para consultar disponibilidad.</p>';
    return;
  }

  const today = localDateString();
  if (dateString < today) {
    container.innerHTML = '<p class="text-amber-300 text-xs">Elegí hoy o una fecha futura.</p>';
    return;
  }

  container.innerHTML = '<p class="glass-panel p-4 rounded-2xl border border-slate-800 text-xs text-slate-300">Consultando disponibilidad…</p>';
  try {
    const reservationsQuery = query(collection(db, "reservas_padel"), where("fecha", "==", dateString));
    const snapshot = await getDocs(reservationsQuery);
    const occupied = new Set(snapshot.docs.map((item) => `${item.data().cancha}|${item.data().horaInicio}`));
    container.innerHTML = getCourts().map((court) => `
      <section class="glass-panel border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <h4 class="text-sm font-bold text-white flex items-center gap-2"><i class="fa-solid fa-table-tennis-paddle-ball text-amber-400"></i>${court}</h4>
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">${slotStarts().map((start) => renderSlot(court, start, dateString, occupied)).join("")}</div>
      </section>`).join("");
  } catch (error) {
    console.error("No se pudo consultar la disponibilidad:", error);
    container.innerHTML = '<p class="glass-panel p-4 rounded-2xl border border-red-500/30 text-xs text-red-300">No se pudo consultar Firestore. Revisá la conexión y las reglas de acceso.</p>';
  }
};

window.openBookingModal = (court, start) => {
  const date = document.getElementById("selectedDate").value;
  selectedSlot = { court, start, date };
  const end = timeLabel(Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + SLOT_MINUTES);
  document.getElementById("modalSlotInfo").textContent = `${date} • ${court} • ${start} a ${end}`;
  document.getElementById("bookingModal").classList.remove("hidden");
  document.getElementById("bookName").focus();
};

window.closeModal = () => {
  document.getElementById("bookingModal").classList.add("hidden");
  selectedSlot = null;
};

window.submitBooking = async (event) => {
  event.preventDefault();
  if (!selectedSlot) return;
  const name = document.getElementById("bookName").value.trim();
  const phone = document.getElementById("bookPhone").value.trim();
  if (!name || !phone) return;

  const submit = document.querySelector('#bookingForm button[type="submit"]');
  submit.disabled = true;
  submit.textContent = "Guardando…";
  const slot = selectedSlot;
  const reference = doc(db, "reservas_padel", bookingId(slot.date, slot.court, slot.start));
  const end = timeLabel(Number(slot.start.slice(0, 2)) * 60 + Number(slot.start.slice(3)) + SLOT_MINUTES);
  try {
    await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(reference);
      if (existing.exists()) throw new Error("Ese horario acaba de ser reservado. Elegí otro turno.");
      transaction.set(reference, {
        fecha: slot.date,
        cancha: slot.court,
        horaInicio: slot.start,
        horaFin: end,
        estado: "confirmada"
      });
      transaction.set(doc(db, "reservas_padel_contactos", reference.id), {
        fecha: slot.date,
        cancha: slot.court,
        horaInicio: slot.start,
        horaFin: end,
        cliente: name,
        telefono: phone,
        creadoEn: serverTimestamp()
      });
    });
    window.closeModal();
    document.getElementById("bookingForm").reset();
    alert("Reserva confirmada.");
    await window.loadBookingsForDate(slot.date);
  } catch (error) {
    console.error("No se pudo guardar la reserva:", error);
    alert(error.message || "No se pudo guardar la reserva. Revisá la conexión y los permisos de Firestore.");
  } finally {
    submit.disabled = false;
    submit.textContent = "Confirmar Reserva";
  }
};

// Las acciones interactivas del asistente son implementadas en assistant.js

window.onload = () => {
  const dateInput = document.getElementById("selectedDate");
  dateInput.min = localDateString();
  dateInput.value = localDateString();
  window.onDisciplinaChange("Padel");
  window.cargarTorneosEnVistaCliente();
};
