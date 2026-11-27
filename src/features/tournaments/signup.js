import { db } from "../../firebase/client.js";
import { collection, doc, setDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

function selectedTournament() {
  return (window.torneosListCache || []).find((t) => t.id === window.currentTorneoIdSeleccionado);
}

async function privateSignupId(tournamentId, phone, category) {
  const normalized = phone.replace(/\D/g, "");
  const source = new TextEncoder().encode(`${tournamentId}|${normalized}|${category}`);
  const digest = await crypto.subtle.digest("SHA-256", source);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

window.openInscripcionClienteModal = () => {
  const tournament = selectedTournament();
  if (!tournament) {
    alert("Primero elegí un torneo.");
    return;
  }
  document.getElementById("inscripcionTorneoTituloModal").textContent = tournament.nombre || "Torneo";
  document.getElementById("modalInscripcionCliente").classList.remove("hidden");
};

window.confirmarInscripcionClienteConDisponibilidad = async (event) => {
  event.preventDefault();
  const tournament = selectedTournament();
  if (!tournament) {
    alert("No encontramos el torneo seleccionado. Volvé a elegirlo.");
    return;
  }

  const entry = {
    pareja: document.getElementById("ins_cliente_nombre").value.trim(),
    localidad: document.getElementById("ins_cliente_localidad").value.trim(),
    telefono: document.getElementById("ins_cliente_telefono").value.trim(),
    categoria: document.getElementById("ins_cliente_categoria").value,
    diasDisponibles: document.getElementById("ins_cliente_dias").value,
    horaDesde: document.getElementById("ins_hora_desde").value,
    horaHasta: document.getElementById("ins_hora_hasta").value,
    creado: new Date().toISOString()
  };
  if (!entry.pareja || !entry.telefono) return;
  if (entry.horaDesde > entry.horaHasta) {
    alert("La hora «Desde» debe ser anterior a la hora «Hasta».");
    return;
  }

  const submit = document.querySelector('#formInscripcionCliente button[type="submit"]');
  submit.disabled = true;
  submit.textContent = "Enviando inscripción…";
  try {
    const signupId = await privateSignupId(tournament.id, entry.telefono, entry.categoria);
    await setDoc(doc(collection(db, "torneos_pro", tournament.id, "inscriptos"), signupId), entry);
    document.getElementById("formInscripcionCliente").reset();
    document.getElementById("ins_cliente_localidad").value = "Salto";
    document.getElementById("ins_hora_desde").value = "18:00";
    document.getElementById("ins_hora_hasta").value = "23:00";
    window.cerrarModalInscripcionCliente();
    alert("¡Inscripción enviada! El equipo del torneo puede verla en el panel.");
  } catch (error) {
    console.error("No se pudo registrar la inscripción:", error);
    alert(error.code === "permission-denied"
      ? "No se pudo guardar: puede que ya exista una inscripción para este teléfono y categoría, o que el club deba revisar las reglas de Firestore."
      : "No se pudo enviar la inscripción. Revisá la conexión y los permisos de Firestore.");
  } finally {
    submit.disabled = false;
    submit.textContent = "Enviar inscripción";
  }
};
