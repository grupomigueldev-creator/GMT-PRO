import { db } from "../../firebase/client.js";
import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

function getCourts() {
  return Array.isArray(window.clubConfig?.canchas) && window.clubConfig.canchas.length > 0
    ? window.clubConfig.canchas
    : ["Cancha 1", "Cancha 2"];
}
const OPEN_MINUTES = 7 * 60 + 30; // 07:30
const CLOSE_MINUTES = 22 * 60 + 30; // 22:30
const SLOT_MINUTES = 90;

function getCategoriasPadel() {
  if (Array.isArray(window.categoriasPadelCache) && window.categoriasPadelCache.length > 0) {
    return window.categoriasPadelCache.map((c) => c.nombre);
  }
  return [
    "7ma Caballeros", "6ta Caballeros", "5ta Caballeros", "4ta Caballeros", "3era Caballeros", "2da Caballeros", "1era Caballeros", "Principiantes Caballeros",
    "7ma Damas", "6ta Damas", "5ta Damas", "4ta Damas", "3era Damas", "Principiantes Damas"
  ];
}

const LOCALIDADES_COMUNES = ["Salto", "Pergamino", "Arrecifes", "Rojas", "Inés Indart"];

const DIAS_DISPONIBLES = [
  "Viernes a Domingo",
  "Sábado y Domingo",
  "Viernes desde las 19:00",
  "Solo Sábados",
  "Solo Domingos"
];

const FRANJAS_HORARIAS = [
  { label: "18:00 a 23:00 (Noche)", desde: "18:00", hasta: "23:00" },
  { label: "14:00 a 23:00 (Tarde y Noche)", desde: "14:00", hasta: "23:00" },
  { label: "09:00 a 23:00 (Todo el día)", desde: "09:00", hasta: "23:00" },
  { label: "19:30 a 23:00 (Tarde noche)", desde: "19:30", hasta: "23:00" }
];

// Estado de flujos interactivos
const state = {
  booking: {
    date: null,
    court: null,
    start: null,
    end: null,
    name: null,
    phone: null
  },
  tournament: {
    id: null,
    nombre: null,
    modalidad: null,
    categoria: null,
    diasDisponibles: null,
    horaDesde: null,
    horaHasta: null,
    localidad: null,
    pareja: null,
    telefono: null
  }
};

// Historial para chat opcional con backend
const history = [];

// Utilidades de Fechas y Horas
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

function isPastSlot(date, start) {
  if (date !== localDateString()) return false;
  const [hours, minutes] = start.split(":").map(Number);
  const startAt = new Date();
  startAt.setHours(hours, minutes, 0, 0);
  return startAt <= new Date();
}

function formatDisplayDate(dateStr) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const dias = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const meses = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  return `${dias[dt.getDay()]} ${d} de ${meses[dt.getMonth()]}`;
}

function bookingId(date, court, start) {
  return `${date}_${court.replaceAll(" ", "_")}_${start.replace(":", "")}`;
}

async function computeSignupId(tournamentId, phone, category) {
  const normalized = phone.replace(/\D/g, "");
  const source = new TextEncoder().encode(`${tournamentId}|${normalized}|${category}`);
  const digest = await crypto.subtle.digest("SHA-256", source);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Perfil del Jugador en localStorage o Firestore (Cero Tipeo)
function getSavedPlayerProfile() {
  if (window.currentJugadorProfile && window.currentJugadorProfile.nombre && window.currentJugadorProfile.telefono) {
    return window.currentJugadorProfile;
  }
  try {
    const raw = localStorage.getItem("gmt_player_profile");
    if (raw) return JSON.parse(raw);
  } catch {}
  const nameEl = document.getElementById("bookName");
  const phoneEl = document.getElementById("bookPhone");
  if (nameEl?.value && phoneEl?.value) {
    return { nombre: nameEl.value.trim(), telefono: phoneEl.value.trim() };
  }
  return null;
}

function savePlayerProfile(nombre, telefono) {
  try {
    localStorage.setItem("gmt_player_profile", JSON.stringify({ nombre, telefono }));
    const nameEl = document.getElementById("bookName");
    const phoneEl = document.getElementById("bookPhone");
    if (nameEl) nameEl.value = nombre;
    if (phoneEl) phoneEl.value = telefono;
  } catch {}
}

function getSavedTournamentProfile() {
  try {
    const raw = localStorage.getItem("gmt_tournament_profile");
    if (raw) return JSON.parse(raw);
  } catch {}
  const player = getSavedPlayerProfile();
  if (player) {
    return {
      pareja: `${player.nombre} / Pareja`,
      telefono: player.telefono,
      localidad: player.ciudad || "Salto",
      categoria: player.categoria || ""
    };
  }
  return null;
}

function saveTournamentProfile(pareja, telefono, localidad = "Salto") {
  try {
    localStorage.setItem("gmt_tournament_profile", JSON.stringify({ pareja, telefono, localidad }));
  } catch {}
}

// Renderizado de Mensajes y Chips Interactivas
function addMessage(content, role = "assistant", options = {}) {
  const containers = [
    document.getElementById("aiReservasMessages"),
    document.getElementById("aiChatMessages")
  ].filter(Boolean);

  containers.forEach((container) => {
    const row = document.createElement("div");
    row.className = role === "user" ? "flex justify-end" : "flex justify-start";

    const bubble = document.createElement("div");
    bubble.className = role === "user"
      ? "bg-amber-500 text-slate-950 font-bold text-xs px-4 py-2.5 rounded-2xl rounded-tr-sm max-w-[85%] whitespace-pre-wrap shadow-md"
      : "bg-slate-900 text-slate-100 text-xs px-4 py-3.5 rounded-2xl rounded-tl-sm border border-slate-800 shadow-xl max-w-[92%] leading-relaxed space-y-3";

    if (options.isHtml) {
      const contentWrapper = document.createElement("div");
      contentWrapper.innerHTML = content;
      bubble.appendChild(contentWrapper);
    } else {
      const textP = document.createElement("p");
      textP.textContent = content;
      bubble.appendChild(textP);
    }

    if (options.chips && options.chips.length > 0) {
      const chipsContainer = document.createElement("div");
      chipsContainer.className = "flex flex-wrap gap-2 pt-1";

      options.chips.forEach((chip) => {
        const btn = document.createElement("button");
        btn.type = "button";

        const baseStyle = "text-xs font-bold px-3 py-2 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-sm ";
        if (chip.variant === "primary") {
          btn.className = baseStyle + "bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 shadow-amber-500/20";
        } else if (chip.variant === "sky") {
          btn.className = baseStyle + "bg-gradient-to-r from-sky-600 to-sky-500 hover:from-sky-500 hover:to-sky-400 text-white shadow-sky-600/20";
        } else if (chip.variant === "emerald") {
          btn.className = baseStyle + "bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white shadow-emerald-600/20";
        } else if (chip.variant === "danger") {
          btn.className = baseStyle + "bg-slate-950 hover:bg-red-500/20 text-red-300 border border-red-500/40";
        } else {
          btn.className = baseStyle + "bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-700/80 hover:border-amber-400/60";
        }

        btn.innerHTML = `${chip.icon ? `<i class="${chip.icon}"></i>` : ""}<span>${chip.label}</span>`;
        btn.onclick = () => {
          chipsContainer.querySelectorAll("button").forEach((b) => {
            b.disabled = true;
            b.classList.add("opacity-50", "pointer-events-none");
          });
          addMessage(chip.userEcho || chip.label, "user");
          chip.onClick();
        };
        chipsContainer.appendChild(btn);
      });

      bubble.appendChild(chipsContainer);
    }

    row.appendChild(bubble);
    container.appendChild(row);
    container.scrollTop = container.scrollHeight;
  });
}

window.aiAddMessage = (text, role) => addMessage(text, role);

// Estado de la IA / Spark
async function refreshAssistantStatus() {
  const badge = document.getElementById("aiAssistantStatus");
  if (!badge) return;
  try {
    const response = await fetch("/api/health");
    const status = await response.json();
    if (status.assistantConfigured) {
      badge.textContent = "En línea • IA + Spark";
      badge.className = "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1";
      return;
    }
  } catch {}
  // En plan Spark o sin servidor Express: el asistente interactivo funciona al 100% nativo con Firestore
  badge.textContent = "En línea • Modo Spark (100% Interactivo)";
  badge.className = "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1";
}

refreshAssistantStatus();

// ----------------------------------------------------
// 1. MENÚ PRINCIPAL
// ----------------------------------------------------
function mostrarMenuPrincipal() {
  const profile = getSavedPlayerProfile();
  const perfilText = profile ? ` (Jugador: ${profile.nombre})` : "";
  addMessage(
    `<p class="font-medium">¿En qué te colaboro hoy? Podés reservar tu cancha o inscribirte a torneos de pádel 100% con los botones inferiores:</p>`,
    "assistant",
    {
      isHtml: true,
      chips: [
        { label: "Reservar Cancha", icon: "fa-solid fa-calendar-check", variant: "primary", onClick: iniciarFlujoReservaCancha },
        { label: "Inscribirme a Torneo", icon: "fa-solid fa-trophy", variant: "sky", onClick: iniciarFlujoInscripcionTorneo },
        { label: "Ver Disponibilidad Hoy", icon: "fa-solid fa-clock", onClick: consultarDisponibilidadHoy },
        { label: `Mi Perfil${perfilText}`, icon: "fa-solid fa-user", onClick: gestionarPerfilJugador }
      ]
    }
  );
}

// ----------------------------------------------------
// 2. FLUJO: RESERVA DE CANCHA (100% INTERACTIVO)
// ----------------------------------------------------
function iniciarFlujoReservaCancha() {
  state.booking = { date: null, court: null, start: null, end: null, name: null, phone: null };

  const today = new Date();
  const dates = [];
  for (let i = 0; i < 5; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const dateStr = localDateString(d);
    let label = formatDisplayDate(dateStr);
    if (i === 0) label = `Hoy (${label})`;
    else if (i === 1) label = `Mañana (${label})`;
    dates.push({ label, dateStr });
  }

  const chips = dates.map((d, idx) => ({
    label: d.label,
    icon: "fa-solid fa-calendar-day",
    variant: idx === 0 ? "primary" : undefined,
    userEcho: `📅 ${d.label}`,
    onClick: () => seleccionarFechaReserva(d.dateStr)
  }));

  chips.push({
    label: "Otra fecha...",
    icon: "fa-solid fa-calendar-plus",
    userEcho: "Elegir otra fecha",
    onClick: () => {
      const picker = document.getElementById("selectedDate");
      if (picker) {
        picker.scrollIntoView({ behavior: "smooth", block: "center" });
        picker.showPicker ? picker.showPicker() : picker.focus();
        picker.onchange = () => {
          if (picker.value) seleccionarFechaReserva(picker.value);
        };
      }
    }
  });

  addMessage(
    `<p class="font-medium">🎾 <strong>Reserva de Cancha de Pádel</strong>.<br>Elegí la fecha para consultar disponibilidad en tiempo real:</p>`,
    "assistant",
    { isHtml: true, chips }
  );
}

function seleccionarFechaReserva(dateStr) {
  state.booking.date = dateStr;
  const picker = document.getElementById("selectedDate");
  if (picker) picker.value = dateStr;

  const chips = [
    { label: "Cualquier cancha libre", icon: "fa-solid fa-bolt", variant: "primary", userEcho: "Cualquiera disponible", onClick: () => seleccionarCanchaReserva("any") }
  ];

  getCourts().forEach((c) => {
    chips.push({
      label: c,
      icon: "fa-solid fa-table-tennis-paddle-ball",
      userEcho: c,
      onClick: () => seleccionarCanchaReserva(c)
    });
  });

  chips.push({
    label: "Cambiar fecha",
    icon: "fa-solid fa-arrow-left",
    variant: "danger",
    userEcho: "Cambiar fecha",
    onClick: iniciarFlujoReservaCancha
  });

  addMessage(
    `<p>Fecha seleccionada: <strong class="text-amber-400">${formatDisplayDate(dateStr)}</strong>.<br>¿Preferís alguna cancha en particular o buscamos en todas?</p>`,
    "assistant",
    {
      isHtml: true,
      chips
    }
  );
}

async function seleccionarCanchaReserva(courtChoice) {
  state.booking.court = courtChoice;
  const dateStr = state.booking.date;

  addMessage(
    `<p class="text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-1.5 text-amber-400"></i> Consultando turnos disponibles en Firestore para el <strong>${formatDisplayDate(dateStr)}</strong>...</p>`,
    "assistant",
    { isHtml: true }
  );

  try {
    const q = query(collection(db, "reservas_padel"), where("fecha", "==", dateStr));
    const snapshot = await getDocs(q);
    const occupied = new Set(snapshot.docs.map((d) => `${d.data().cancha}|${d.data().horaInicio}`));

    const targetCourts = courtChoice === "any" ? getCourts() : [courtChoice];
    const availableSlots = [];

    targetCourts.forEach((court) => {
      slotStarts().forEach((start) => {
        const key = `${court}|${start}`;
        const reserved = occupied.has(key);
        const past = isPastSlot(dateStr, start);
        if (!reserved && !past) {
          const startMinutes = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
          const end = timeLabel(startMinutes + SLOT_MINUTES);
          availableSlots.push({ court, start, end });
        }
      });
    });

    if (availableSlots.length === 0) {
      addMessage(
        `<p class="text-amber-300">⚠️ No quedan turnos disponibles en <strong>${courtChoice === "any" ? "ninguna cancha" : courtChoice}</strong> para el <strong>${formatDisplayDate(dateStr)}</strong>.</p><p class="text-xs text-slate-400">Probá seleccionando otra fecha o la otra cancha:</p>`,
        "assistant",
        {
          isHtml: true,
          chips: [
            { label: "Elegir otra fecha", icon: "fa-solid fa-calendar-days", variant: "primary", onClick: iniciarFlujoReservaCancha },
            { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
          ]
        }
      );
      return;
    }

    const chips = availableSlots.map((slot) => ({
      label: `${slot.court === "Cancha 1" ? "C1" : "C2"}: ${slot.start} a ${slot.end}`,
      icon: "fa-solid fa-clock",
      variant: "emerald",
      userEcho: `${slot.court} de ${slot.start} a ${slot.end}`,
      onClick: () => seleccionarTurnoReserva(slot.court, slot.start, slot.end)
    }));

    chips.push({
      label: "Volver a elegir cancha",
      icon: "fa-solid fa-arrow-left",
      variant: "danger",
      userEcho: "Volver",
      onClick: () => seleccionarFechaReserva(dateStr)
    });

    addMessage(
      `<p>🎉 ¡Encontré <strong>${availableSlots.length} turnos libres</strong> en Firestore! Tocá el horario que quieras reservar:</p>`,
      "assistant",
      { isHtml: true, chips }
    );
  } catch (err) {
    console.error("Error al consultar Firestore:", err);
    addMessage(
      `<p class="text-red-300">No se pudo consultar Firestore. Revisá la conexión a Internet o los permisos.</p>`,
      "assistant",
      {
        isHtml: true,
        chips: [
          { label: "Reintentar", icon: "fa-solid fa-rotate", onClick: () => seleccionarCanchaReserva(courtChoice) },
          { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
        ]
      }
    );
  }
}

function seleccionarTurnoReserva(court, start, end) {
  state.booking.court = court;
  state.booking.start = start;
  state.booking.end = end;

  const profile = getSavedPlayerProfile();

  if (profile && profile.nombre && profile.telefono) {
    state.booking.name = profile.nombre;
    state.booking.phone = profile.telefono;

    const catBadge = profile.categoria ? `<span class="bg-amber-500/10 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded text-[10px] font-bold">${profile.categoria}</span>` : "";
    const ciudadText = profile.ciudad ? ` • ${profile.ciudad}` : "";

    addMessage(
      `<div class="space-y-2">
        <p>Turno seleccionado: <strong class="text-emerald-400">${court} • ${start} a ${end}</strong> (${formatDisplayDate(state.booking.date)}).</p>
        <div class="bg-slate-950 p-3 rounded-xl border border-slate-800 text-[11px] space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-slate-400 font-semibold">Ficha oficial del jugador:</span>
            ${catBadge}
          </div>
          <p class="text-white font-bold flex items-center gap-2"><i class="fa-solid fa-user-check text-emerald-400"></i> ${profile.nombre}${ciudadText}</p>
          <p class="text-slate-300 flex items-center gap-2"><i class="fa-brands fa-whatsapp text-emerald-400"></i> ${profile.telefono}</p>
        </div>
      </div>`,
      "assistant",
      {
        isHtml: true,
        chips: [
          { label: `Confirmar como ${profile.nombre.split(" ")[0]}`, icon: "fa-solid fa-check", variant: "primary", userEcho: `Confirmar como ${profile.nombre}`, onClick: () => mostrarConfirmacionReserva() },
          { label: "Editar mi ficha", icon: "fa-solid fa-user-pen", userEcho: "Editar ficha", onClick: () => window.abrirModalPerfilJugador?.(null, true) },
          { label: "Cambiar horario", icon: "fa-solid fa-arrow-left", variant: "danger", userEcho: "Cambiar horario", onClick: () => seleccionarCanchaReserva(state.booking.court) }
        ]
      }
    );
  } else {
    if (window.currentUser) {
      addMessage(
        `<div class="space-y-2">
          <p>Turno: <strong class="text-emerald-400">${court} • ${start} a ${end}</strong> (${formatDisplayDate(state.booking.date)}).</p>
          <p class="text-amber-300 font-medium">¡Hola <strong>${window.currentUser.displayName || "Jugador"}</strong>! Completá tu ficha de jugador (WhatsApp, Ciudad y Categoría) para confirmar reservas en 1 solo clic:</p>
        </div>`,
        "assistant",
        {
          isHtml: true,
          chips: [
            { label: "Completar mi Ficha", icon: "fa-solid fa-id-card", variant: "primary", onClick: () => window.abrirModalPerfilJugador?.(window.currentUser, false) },
            { label: "Cargar datos temporales", icon: "fa-solid fa-pen", onClick: solicitarDatosJugadorReserva }
          ]
        }
      );
    } else {
      addMessage(
        `<div class="space-y-2">
          <p>Turno: <strong class="text-emerald-400">${court} • ${start} a ${end}</strong> (${formatDisplayDate(state.booking.date)}).</p>
          <p class="text-slate-300">Iniciá sesión con Google para guardar tus datos y reservar en 1 solo clic:</p>
        </div>`,
        "assistant",
        {
          isHtml: true,
          chips: [
            {
              label: "Ingresar con Google (Recomendado)",
              icon: "fa-brands fa-google",
              variant: "primary",
              onClick: async () => {
                const user = await window.iniciarSesionGoogleJugador?.();
                if (user) {
                  seleccionarTurnoReserva(court, start, end);
                }
              }
            },
            { label: "Cargar datos manualmente", icon: "fa-solid fa-pen", onClick: solicitarDatosJugadorReserva }
          ]
        }
      );
    }
  }
}

function solicitarDatosJugadorReserva() {
  const containerId = `playerForm_${Date.now()}`;
  addMessage(
    `<div id="${containerId}" class="space-y-3 bg-slate-950/90 p-4 rounded-2xl border border-amber-500/40">
      <div class="flex items-center gap-2 text-amber-400 font-bold">
        <i class="fa-solid fa-id-card"></i> Datos del Jugador (se guardan para siempre):
      </div>
      <div class="space-y-2">
        <input type="text" id="${containerId}_name" placeholder="Tu Nombre y Apellido" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500">
        <input type="tel" id="${containerId}_phone" placeholder="WhatsApp (Ej: 2474470000)" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500">
      </div>
      <div class="flex gap-2">
        <button type="button" id="${containerId}_btn" class="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2 rounded-xl text-xs transition cursor-pointer shadow">
          Guardar y Continuar
        </button>
        <button type="button" id="${containerId}_quick" class="bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold px-3 py-2 rounded-xl text-xs transition cursor-pointer">
          Perfil Rápido (Demo)
        </button>
      </div>
    </div>`,
    "assistant",
    { isHtml: true }
  );

  setTimeout(() => {
    const btn = document.getElementById(`${containerId}_btn`);
    const btnQuick = document.getElementById(`${containerId}_quick`);
    const inputName = document.getElementById(`${containerId}_name`);
    const inputPhone = document.getElementById(`${containerId}_phone`);

    if (btn) {
      btn.onclick = () => {
        const name = inputName.value.trim();
        const phone = inputPhone.value.trim();
        if (!name || name.length < 2) {
          alert("Por favor ingresá un nombre válido.");
          inputName.focus();
          return;
        }
        if (!phone || phone.length < 7) {
          alert("Por favor ingresá un teléfono válido.");
          inputPhone.focus();
          return;
        }
        savePlayerProfile(name, phone);
        state.booking.name = name;
        state.booking.phone = phone;
        addMessage(`👤 Titular registrado: ${name} (${phone})`, "user");
        mostrarConfirmacionReserva();
      };
    }

    if (btnQuick) {
      btnQuick.onclick = () => {
        const quickName = "Jugador GMT";
        const quickPhone = "2474470000";
        savePlayerProfile(quickName, quickPhone);
        state.booking.name = quickName;
        state.booking.phone = quickPhone;
        addMessage(`👤 Usar perfil rápido: ${quickName}`, "user");
        mostrarConfirmacionReserva();
      };
    }
  }, 100);
}

function mostrarConfirmacionReserva() {
  const b = state.booking;
  addMessage(
    `<div class="space-y-3 bg-slate-950/90 p-4 rounded-2xl border border-amber-500/50 shadow-lg">
      <div class="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <span class="font-bold text-amber-400 flex items-center gap-1.5"><i class="fa-solid fa-calendar-check"></i> Resumen de Reserva</span>
        <span class="text-[10px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded font-bold">Pádel 90m</span>
      </div>
      <div class="grid grid-cols-2 gap-2.5 text-[11px]">
        <div><span class="text-slate-400 block text-[10px]">Cancha:</span><strong class="text-white">${b.court}</strong></div>
        <div><span class="text-slate-400 block text-[10px]">Fecha:</span><strong class="text-white">${b.date}</strong></div>
        <div><span class="text-slate-400 block text-[10px]">Horario:</span><strong class="text-amber-300 font-mono">${b.start} a ${b.end}</strong></div>
        <div><span class="text-slate-400 block text-[10px]">Titular:</span><strong class="text-white">${b.name}</strong></div>
        <div class="col-span-2"><span class="text-slate-400 block text-[10px]">WhatsApp:</span><strong class="text-emerald-400 font-mono">${b.phone}</strong></div>
      </div>
      <p class="text-[10px] text-slate-400 pt-1 border-t border-slate-800/80">Al confirmar, se guardará directamente en Firestore respetando las reglas de seguridad.</p>
    </div>`,
    "assistant",
    {
      isHtml: true,
      chips: [
        { label: "Confirmar Reserva Ahora", icon: "fa-solid fa-check-double", variant: "primary", userEcho: "Confirmar Reserva", onClick: () => ejecutarReservaFirestore() },
        { label: "Cancelar", icon: "fa-solid fa-xmark", variant: "danger", userEcho: "Cancelar reserva", onClick: mostrarMenuPrincipal }
      ]
    }
  );
}

async function ejecutarReservaFirestore() {
  const b = state.booking;
  const id = bookingId(b.date, b.court, b.start);
  const bookingRef = doc(db, "reservas_padel", id);
  const contactRef = doc(db, "reservas_padel_contactos", id);

  addMessage(
    `<p class="text-amber-400 font-semibold"><i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Procesando reserva atómica en Firestore...</p>`,
    "assistant",
    { isHtml: true }
  );

  try {
    await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(bookingRef);
      if (existing.exists()) {
        throw new Error("Ese horario acaba de ser reservado por otro jugador. Por favor elegí otro turno.");
      }
      transaction.set(bookingRef, {
        fecha: b.date,
        cancha: b.court,
        horaInicio: b.start,
        horaFin: b.end,
        estado: "confirmada"
      });
      transaction.set(contactRef, {
        fecha: b.date,
        cancha: b.court,
        horaInicio: b.start,
        horaFin: b.end,
        cliente: b.name,
        telefono: b.phone,
        creadoEn: serverTimestamp()
      });
    });

    // Actualizar la grilla de fondo si está visible
    if (typeof window.loadBookingsForDate === "function") {
      window.loadBookingsForDate(b.date);
    }

    const shareText = encodeURIComponent(
      `¡Hola! Reservé turno de pádel en GMT Pro 🎾\n📅 Fecha: ${b.date}\n📍 Cancha: ${b.court}\n⏰ Horario: ${b.start} a ${b.end}\n👤 Titular: ${b.name}`
    );

    addMessage(
      `<div class="space-y-3 bg-emerald-950/40 border border-emerald-500/50 p-4 rounded-2xl text-emerald-200">
        <div class="flex items-center gap-2 font-bold text-emerald-400 text-sm">
          <i class="fa-solid fa-circle-check text-lg"></i> ¡Turno Reservado con Éxito!
        </div>
        <p class="text-xs text-slate-200">
          Tu reserva para <strong>${b.court}</strong> el <strong>${formatDisplayDate(b.date)}</strong> de <strong>${b.start} a ${b.end}</strong> ya está confirmada en Firestore.
        </p>
      </div>`,
      "assistant",
      {
        isHtml: true,
        chips: [
          {
            label: "Compartir en WhatsApp",
            icon: "fa-brands fa-whatsapp",
            variant: "emerald",
            userEcho: "Compartir",
            onClick: () => window.open(`https://wa.me/?text=${shareText}`, "_blank")
          },
          { label: "Reservar Otro Turno", icon: "fa-solid fa-calendar-plus", variant: "primary", onClick: iniciarFlujoReservaCancha },
          { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
        ]
      }
    );
  } catch (error) {
    console.error("Error al guardar reserva:", error);
    addMessage(
      `<div class="space-y-2 bg-red-950/40 border border-red-500/40 p-4 rounded-2xl text-red-200">
        <p class="font-bold text-red-400 flex items-center gap-1.5"><i class="fa-solid fa-triangle-exclamation"></i> No se pudo confirmar la reserva</p>
        <p class="text-xs text-slate-300">${error.message || "Revisá las reglas de Firestore o la conexión."}</p>
      </div>`,
      "assistant",
      {
        isHtml: true,
        chips: [
          { label: "Elegir otro horario", icon: "fa-solid fa-clock", variant: "primary", onClick: () => seleccionarCanchaReserva(b.court) },
          { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
        ]
      }
    );
  }
}

// ----------------------------------------------------
// 3. FLUJO: INSCRIPCIÓN A TORNEOS (100% INTERACTIVO)
// ----------------------------------------------------
async function iniciarFlujoInscripcionTorneo() {
  state.tournament = {
    id: null,
    nombre: null,
    modalidad: null,
    categoria: null,
    diasDisponibles: null,
    horaDesde: null,
    horaHasta: null,
    localidad: null,
    pareja: null,
    telefono: null
  };

  addMessage(
    `<p class="text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-1.5 text-sky-400"></i> Consultando torneos abiertos en Firestore...</p>`,
    "assistant",
    { isHtml: true }
  );

  try {
    const q = query(collection(db, "torneos_pro"), where("publico", "==", true));
    const snapshot = await getDocs(q);

    const torneos = [];
    snapshot.forEach((docSnap) => {
      torneos.push({ id: docSnap.id, ...docSnap.data() });
    });

    if (torneos.length === 0) {
      addMessage(
        `<p class="text-slate-300">Actualmente no hay torneos públicos con inscripción abierta en GMT Pro.</p>`,
        "assistant",
        {
          isHtml: true,
          chips: [
            { label: "Reservar Turno de Cancha", icon: "fa-solid fa-calendar-check", variant: "primary", onClick: iniciarFlujoReservaCancha },
            { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
          ]
        }
      );
      return;
    }

    const chips = torneos.map((t) => ({
      label: `${t.nombre} (${t.modalidad || "Pádel"})`,
      icon: "fa-solid fa-trophy",
      variant: "sky",
      userEcho: `Torneo: ${t.nombre}`,
      onClick: () => seleccionarTorneoParaInscripcion(t)
    }));

    chips.push({
      label: "Menú Principal",
      icon: "fa-solid fa-house",
      userEcho: "Volver",
      onClick: mostrarMenuPrincipal
    });

    addMessage(
      `<p>🏆 <strong>Torneos Disponibles</strong>.<br>Seleccioná en cuál deseás inscribirte con tu pareja:</p>`,
      "assistant",
      { isHtml: true, chips }
    );
  } catch (err) {
    console.error("Error al cargar torneos:", err);
    addMessage(
      `<p class="text-red-300">No se pudieron cargar los torneos de Firestore. Revisá las reglas de seguridad.</p>`,
      "assistant",
      {
        isHtml: true,
        chips: [{ label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }]
      }
    );
  }
}

function seleccionarTorneoParaInscripcion(torneo) {
  state.tournament.id = torneo.id;
  state.tournament.nombre = torneo.nombre;
  state.tournament.modalidad = torneo.modalidad || "Pádel";

  const availableCats = getCategoriasPadel();
  const profile = getSavedPlayerProfile();
  const chips = [];

  if (profile?.categoria && availableCats.includes(profile.categoria)) {
    chips.push({
      label: `Mi categoría: ${profile.categoria}`,
      icon: "fa-solid fa-star",
      variant: "primary",
      userEcho: `Categoría: ${profile.categoria}`,
      onClick: () => seleccionarCategoriaTorneo(profile.categoria)
    });
  }

  availableCats.forEach((cat) => {
    if (cat !== profile?.categoria) {
      chips.push({
        label: cat,
        icon: "fa-solid fa-table-tennis-paddle-ball",
        variant: cat.includes("Caballeros") ? "sky" : "emerald",
        userEcho: `Categoría: ${cat}`,
        onClick: () => seleccionarCategoriaTorneo(cat)
      });
    }
  });

  chips.push({
    label: "Cambiar torneo",
    icon: "fa-solid fa-arrow-left",
    variant: "danger",
    userEcho: "Cambiar torneo",
    onClick: iniciarFlujoInscripcionTorneo
  });

  addMessage(
    `<p>Elegiste el torneo <strong>${torneo.nombre}</strong>.<br>Seleccioná la <strong>categoría</strong> de la pareja:</p>`,
    "assistant",
    { isHtml: true, chips }
  );
}

function seleccionarCategoriaTorneo(cat) {
  state.tournament.categoria = cat;

  const chips = DIAS_DISPONIBLES.map((dias) => ({
    label: dias,
    icon: "fa-solid fa-calendar-check",
    userEcho: `Días: ${dias}`,
    onClick: () => seleccionarDiasTorneo(dias)
  }));

  chips.push({
    label: "Cambiar categoría",
    icon: "fa-solid fa-arrow-left",
    variant: "danger",
    userEcho: "Volver",
    onClick: () => seleccionarTorneoParaInscripcion({ id: state.tournament.id, nombre: state.tournament.nombre, modalidad: state.tournament.modalidad })
  });

  addMessage(
    `<p>Categoría: <strong class="text-sky-400">${cat}</strong>.<br>¿Qué <strong>días tienen disponibilidad</strong> para jugar?</p>`,
    "assistant",
    { isHtml: true, chips }
  );
}

function seleccionarDiasTorneo(dias) {
  state.tournament.diasDisponibles = dias;

  const chips = FRANJAS_HORARIAS.map((f) => ({
    label: f.label,
    icon: "fa-solid fa-clock",
    userEcho: `Horario: ${f.label}`,
    onClick: () => seleccionarFranjaHorariaTorneo(f.desde, f.hasta, f.label)
  }));

  chips.push({
    label: "Cambiar días",
    icon: "fa-solid fa-arrow-left",
    variant: "danger",
    userEcho: "Volver",
    onClick: () => seleccionarCategoriaTorneo(state.tournament.categoria)
  });

  addMessage(
    `<p>Días elegidos: <strong>${dias}</strong>.<br>¿En qué <strong>franja horaria</strong> pueden presentarse?</p>`,
    "assistant",
    { isHtml: true, chips }
  );
}

function seleccionarFranjaHorariaTorneo(desde, hasta, label) {
  state.tournament.horaDesde = desde;
  state.tournament.horaHasta = hasta;

  const chips = LOCALIDADES_COMUNES.map((loc) => ({
    label: loc,
    icon: "fa-solid fa-location-dot",
    userEcho: `Localidad: ${loc}`,
    onClick: () => seleccionarLocalidadTorneo(loc)
  }));

  chips.push({
    label: "Cambiar horarios",
    icon: "fa-solid fa-arrow-left",
    variant: "danger",
    userEcho: "Volver",
    onClick: () => seleccionarDiasTorneo(state.tournament.diasDisponibles)
  });

  addMessage(
    `<p>Horario: <strong>${label}</strong>.<br>¿De qué <strong>localidad</strong> representan a la pareja?</p>`,
    "assistant",
    { isHtml: true, chips }
  );
}

function seleccionarLocalidadTorneo(loc) {
  state.tournament.localidad = loc;

  const pairProfile = getSavedTournamentProfile();

  if (pairProfile && pairProfile.pareja && pairProfile.telefono) {
    state.tournament.pareja = pairProfile.pareja;
    state.tournament.telefono = pairProfile.telefono;

    addMessage(
      `<div class="space-y-2">
        <p>Localidad: <strong class="text-sky-300">${loc}</strong>.</p>
        <div class="bg-slate-950 p-3 rounded-xl border border-slate-800 text-[11px] space-y-1">
          <span class="text-slate-400 block font-semibold">Pareja guardada:</span>
          <p class="text-white font-bold flex items-center gap-2"><i class="fa-solid fa-user-group text-sky-400"></i> ${pairProfile.pareja}</p>
          <p class="text-slate-300 flex items-center gap-2"><i class="fa-brands fa-whatsapp text-sky-400"></i> ${pairProfile.telefono}</p>
        </div>
      </div>`,
      "assistant",
      {
        isHtml: true,
        chips: [
          { label: `Inscribir como ${pairProfile.pareja}`, icon: "fa-solid fa-check", variant: "sky", userEcho: `Usar ${pairProfile.pareja}`, onClick: () => mostrarConfirmacionTorneo() },
          { label: "Usar otra pareja", icon: "fa-solid fa-user-pen", userEcho: "Cambiar pareja", onClick: () => solicitarDatosParejaTorneo() },
          { label: "Cambiar localidad", icon: "fa-solid fa-arrow-left", variant: "danger", userEcho: "Volver", onClick: () => seleccionarFranjaHorariaTorneo(state.tournament.horaDesde, state.tournament.horaHasta, `${state.tournament.horaDesde} a ${state.tournament.horaHasta}`) }
        ]
      }
    );
  } else {
    solicitarDatosParejaTorneo();
  }
}

function solicitarDatosParejaTorneo() {
  const containerId = `pairForm_${Date.now()}`;
  addMessage(
    `<div id="${containerId}" class="space-y-3 bg-slate-950/90 p-4 rounded-2xl border border-sky-500/40">
      <div class="flex items-center gap-2 text-sky-400 font-bold">
        <i class="fa-solid fa-trophy"></i> Datos de la Pareja (se guardan para futuros torneos):
      </div>
      <div class="space-y-2">
        <input type="text" id="${containerId}_pair" placeholder="Nombre Pareja (Ej: Juan Pérez / Martín Gómez)" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-sky-500">
        <input type="tel" id="${containerId}_phone" placeholder="WhatsApp de Contacto (Ej: 2474470000)" class="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-sky-500">
      </div>
      <div class="flex gap-2">
        <button type="button" id="${containerId}_btn" class="bg-sky-600 hover:bg-sky-500 text-white font-bold px-4 py-2 rounded-xl text-xs transition cursor-pointer shadow">
          Guardar y Continuar
        </button>
        <button type="button" id="${containerId}_quick" class="bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold px-3 py-2 rounded-xl text-xs transition cursor-pointer">
          Pareja Rápida (Demo)
        </button>
      </div>
    </div>`,
    "assistant",
    { isHtml: true }
  );

  setTimeout(() => {
    const btn = document.getElementById(`${containerId}_btn`);
    const btnQuick = document.getElementById(`${containerId}_quick`);
    const inputPair = document.getElementById(`${containerId}_pair`);
    const inputPhone = document.getElementById(`${containerId}_phone`);

    if (btn) {
      btn.onclick = () => {
        const pair = inputPair.value.trim();
        const phone = inputPhone.value.trim();
        if (!pair || pair.length < 2) {
          alert("Por favor ingresá los nombres de la pareja.");
          inputPair.focus();
          return;
        }
        if (!phone || phone.length < 7) {
          alert("Por favor ingresá un teléfono válido.");
          inputPhone.focus();
          return;
        }
        saveTournamentProfile(pair, phone, state.tournament.localidad);
        state.tournament.pareja = pair;
        state.tournament.telefono = phone;
        addMessage(`👥 Pareja: ${pair} (${phone})`, "user");
        mostrarConfirmacionTorneo();
      };
    }

    if (btnQuick) {
      btnQuick.onclick = () => {
        const quickPair = "Pérez / González";
        const quickPhone = "2474470000";
        saveTournamentProfile(quickPair, quickPhone, state.tournament.localidad);
        state.tournament.pareja = quickPair;
        state.tournament.telefono = quickPhone;
        addMessage(`👥 Pareja rápida: ${quickPair}`, "user");
        mostrarConfirmacionTorneo();
      };
    }
  }, 100);
}

function mostrarConfirmacionTorneo() {
  const t = state.tournament;
  addMessage(
    `<div class="space-y-3 bg-slate-950/90 p-4 rounded-2xl border border-sky-500/50 shadow-lg">
      <div class="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <span class="font-bold text-sky-400 flex items-center gap-1.5"><i class="fa-solid fa-trophy"></i> Resumen de Inscripción</span>
        <span class="text-[10px] bg-sky-500/20 text-sky-300 border border-sky-500/30 px-2 py-0.5 rounded font-bold">${t.categoria}</span>
      </div>
      <div class="grid grid-cols-2 gap-2 text-[11px]">
        <div><span class="text-slate-400 block text-[10px]">Torneo:</span><strong class="text-white">${t.nombre}</strong></div>
        <div><span class="text-slate-400 block text-[10px]">Pareja:</span><strong class="text-white">${t.pareja}</strong></div>
        <div><span class="text-slate-400 block text-[10px]">WhatsApp:</span><strong class="text-sky-300 font-mono">${t.telefono}</strong></div>
        <div><span class="text-slate-400 block text-[10px]">Localidad:</span><strong class="text-white">${t.localidad}</strong></div>
        <div class="col-span-2"><span class="text-slate-400 block text-[10px]">Disponibilidad:</span><strong class="text-emerald-400">${t.diasDisponibles} (${t.horaDesde} a ${t.horaHasta})</strong></div>
      </div>
    </div>`,
    "assistant",
    {
      isHtml: true,
      chips: [
        { label: "Enviar Inscripción Oficial", icon: "fa-solid fa-paper-plane", variant: "sky", userEcho: "Enviar Inscripción", onClick: () => ejecutarInscripcionFirestore() },
        { label: "Cancelar", icon: "fa-solid fa-xmark", variant: "danger", userEcho: "Cancelar", onClick: mostrarMenuPrincipal }
      ]
    }
  );
}

async function ejecutarInscripcionFirestore() {
  const t = state.tournament;
  addMessage(
    `<p class="text-sky-400 font-semibold"><i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Registrando inscripción en Firestore...</p>`,
    "assistant",
    { isHtml: true }
  );

  try {
    const signupId = await computeSignupId(t.id, t.telefono, t.categoria);
    const entry = {
      pareja: t.pareja,
      localidad: t.localidad,
      telefono: t.telefono,
      categoria: t.categoria,
      diasDisponibles: t.diasDisponibles,
      horaDesde: t.horaDesde,
      horaHasta: t.horaHasta,
      creado: new Date().toISOString()
    };

    await setDoc(doc(collection(db, "torneos_pro", t.id, "inscriptos"), signupId), entry);

    if (typeof window.cargarTorneosEnVistaCliente === "function") {
      window.cargarTorneosEnVistaCliente();
    }

    addMessage(
      `<div class="space-y-3 bg-emerald-950/40 border border-emerald-500/50 p-4 rounded-2xl text-emerald-200">
        <div class="flex items-center gap-2 font-bold text-emerald-400 text-sm">
          <i class="fa-solid fa-circle-check text-lg"></i> ¡Inscripción Enviada con Éxito!
        </div>
        <p class="text-xs text-slate-200">
          La pareja <strong>${t.pareja}</strong> quedó inscripta en <strong>${t.nombre} (${t.categoria})</strong>. El organizador ya puede verla en el panel de Staff.
        </p>
      </div>`,
      "assistant",
      {
        isHtml: true,
        chips: [
          { label: "Ver Cartelera de Torneos", icon: "fa-solid fa-trophy", variant: "sky", onClick: () => window.switchTab("torneosCliente") },
          { label: "Reservar Turno de Cancha", icon: "fa-solid fa-calendar-check", variant: "primary", onClick: iniciarFlujoReservaCancha },
          { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
        ]
      }
    );
  } catch (error) {
    console.error("Error al registrar inscripción:", error);
    addMessage(
      `<div class="space-y-2 bg-red-950/40 border border-red-500/40 p-4 rounded-2xl text-red-200">
        <p class="font-bold text-red-400 flex items-center gap-1.5"><i class="fa-solid fa-triangle-exclamation"></i> No se pudo registrar la inscripción</p>
        <p class="text-xs text-slate-300">
          ${error.code === "permission-denied"
            ? "Puede que ya exista una inscripción para este teléfono y categoría, o que el torneo no esté activo."
            : error.message || "Revisá los permisos de Firestore."}
        </p>
      </div>`,
      "assistant",
      {
        isHtml: true,
        chips: [
          { label: "Reintentar", icon: "fa-solid fa-rotate", variant: "sky", onClick: ejecutarInscripcionFirestore },
          { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
        ]
      }
    );
  }
}

// ----------------------------------------------------
// 4. CONSULTA RÁPIDA DE DISPONIBILIDAD HOY
// ----------------------------------------------------
async function consultarDisponibilidadHoy() {
  const today = localDateString();
  addMessage(
    `<p class="text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-1.5 text-amber-400"></i> Consultando turnos libres de hoy en Firestore...</p>`,
    "assistant",
    { isHtml: true }
  );

  try {
    const q = query(collection(db, "reservas_padel"), where("fecha", "==", today));
    const snapshot = await getDocs(q);
    const occupied = new Set(snapshot.docs.map((d) => `${d.data().cancha}|${d.data().horaInicio}`));

    let libres = 0;
    const detalles = [];

    getCourts().forEach((court) => {
      const courtFree = [];
      slotStarts().forEach((start) => {
        if (!occupied.has(`${court}|${start}`) && !isPastSlot(today, start)) {
          libres++;
          courtFree.push(start);
        }
      });
      detalles.push({ court, free: courtFree });
    });

    const infoHtml = detalles.map((d) => `
      <div class="bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-[11px] space-y-1">
        <span class="font-bold text-amber-400">${d.court}</span>:
        <span class="text-slate-300">${d.free.length > 0 ? d.free.join(" • ") : '<span class="text-slate-500 italic">Sin turnos disponibles hoy</span>'}</span>
      </div>
    `).join("");

    addMessage(
      `<div class="space-y-2">
        <p>Hoy quedan <strong>${libres} turnos libres</strong> en total:</p>
        ${infoHtml}
      </div>`,
      "assistant",
      {
        isHtml: true,
        chips: [
          { label: "Reservar un turno", icon: "fa-solid fa-calendar-check", variant: "primary", onClick: () => seleccionarFechaReserva(today) },
          { label: "Elegir otra fecha", icon: "fa-solid fa-calendar-days", onClick: iniciarFlujoReservaCancha },
          { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
        ]
      }
    );
  } catch (err) {
    console.error("Error al consultar hoy:", err);
    addMessage(`<p class="text-red-300">No se pudo consultar la disponibilidad de hoy.</p>`, "assistant", {
      isHtml: true,
      chips: [{ label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }]
    });
  }
}

// ----------------------------------------------------
// 5. GESTIÓN DE PERFIL DEL JUGADOR
// ----------------------------------------------------
function gestionarPerfilJugador() {
  const profile = getSavedPlayerProfile();
  if (profile) {
    addMessage(
      `<div class="space-y-2 bg-slate-950/90 p-3.5 rounded-2xl border border-slate-800">
        <div class="flex items-center justify-between border-b border-slate-800 pb-2">
          <p class="font-bold text-amber-400 flex items-center gap-1.5"><i class="fa-solid fa-id-card"></i> Ficha Oficial de Jugador</p>
          <span class="text-[10px] bg-amber-500/10 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded font-bold">${profile.categoria || "Sin categoría"}</span>
        </div>
        <p class="text-white text-xs"><strong>Nombre:</strong> ${profile.nombre}</p>
        <p class="text-slate-300 text-xs"><strong>WhatsApp:</strong> ${profile.telefono}</p>
        <p class="text-slate-300 text-xs"><strong>Ciudad:</strong> ${profile.ciudad || "Salto"}</p>
        ${profile.email ? `<p class="text-slate-400 text-xs"><strong>Correo:</strong> ${profile.email}</p>` : ""}
        <p class="text-[10px] text-emerald-400 font-semibold pt-1">✅ Vinculada a tu cuenta de Google. Tus reservas y torneos se completan en 1 solo clic.</p>
      </div>`,
      "assistant",
      {
        isHtml: true,
        chips: [
          { label: "Editar Ficha", icon: "fa-solid fa-user-pen", onClick: () => window.abrirModalPerfilJugador?.(null, true) },
          { label: "Reservar Turno", icon: "fa-solid fa-calendar-check", variant: "primary", onClick: iniciarFlujoReservaCancha },
          { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
        ]
      }
    );
  } else {
    if (window.currentUser) {
      window.abrirModalPerfilJugador?.(window.currentUser, false);
    } else {
      addMessage(
        `<p class="text-slate-300">Iniciá sesión con Google para registrar tu ficha de jugador (Nombre, Teléfono, Ciudad y Categoría) en la base de datos de GMT Pro:</p>`,
        "assistant",
        {
          isHtml: true,
          chips: [
            {
              label: "Ingresar con Google",
              icon: "fa-brands fa-google",
              variant: "primary",
              onClick: () => window.iniciarSesionGoogleJugador?.()
            },
            { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
          ]
        }
      );
    }
  }
}

// ----------------------------------------------------
// 6. ENTRADA DE TEXTO LIBRE (HÍBRIDO / SPARK RESILIENTE)
// ----------------------------------------------------
window.enviarMensajeIAReservas = async () => {
  const input = document.getElementById("aiReservasInput");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  addMessage(text, "user");

  const lower = text.toLowerCase();
  if (lower.includes("reserva") || lower.includes("turno") || lower.includes("cancha") || lower.includes("padel")) {
    iniciarFlujoReservaCancha();
    return;
  }
  if (lower.includes("torneo") || lower.includes("inscri") || lower.includes("anota") || lower.includes("campeonato")) {
    iniciarFlujoInscripcionTorneo();
    return;
  }
  if (lower.includes("hoy") || lower.includes("disponib") || lower.includes("horario")) {
    consultarDisponibilidadHoy();
    return;
  }
  if (lower.includes("perfil") || lower.includes("nombre") || lower.includes("telefono") || lower.includes("whatsapp")) {
    gestionarPerfilJugador();
    return;
  }
  if (lower.includes("hola") || lower.includes("buenas") || lower.includes("menu") || lower.includes("inicio")) {
    mostrarMenuPrincipal();
    return;
  }

  // Intento de fallback al servidor Express si está activo
  history.push({ role: "user", content: text });
  while (history.length > 12) history.shift();

  try {
    const response = await fetch("/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Servidor no disponible");
    history.push({ role: "assistant", content: payload.reply });
    addMessage(payload.reply, "assistant", {
      chips: [
        { label: "Reservar Cancha", icon: "fa-solid fa-calendar-check", variant: "primary", onClick: iniciarFlujoReservaCancha },
        { label: "Inscribirme a Torneo", icon: "fa-solid fa-trophy", variant: "sky", onClick: iniciarFlujoInscripcionTorneo },
        { label: "Menú Principal", icon: "fa-solid fa-house", onClick: mostrarMenuPrincipal }
      ]
    });
  } catch {
    addMessage(
      `¡Hola! Soy el asistente interactivo de GMT Pro. Podés gestionar tus reservas e inscripciones fácilmente con los botones:`,
      "assistant",
      {
        chips: [
          { label: "Reservar Cancha", icon: "fa-solid fa-calendar-check", variant: "primary", onClick: iniciarFlujoReservaCancha },
          { label: "Inscribirme a Torneo", icon: "fa-solid fa-trophy", variant: "sky", onClick: iniciarFlujoInscripcionTorneo },
          { label: "Disponibilidad Hoy", icon: "fa-solid fa-clock", onClick: consultarDisponibilidadHoy }
        ]
      }
    );
  }
};

// ----------------------------------------------------
// 7. WIDGET FLOTANTE DE IA (#aiChatWidget)
// ----------------------------------------------------
window.toggleChatWidget = () => {
  const body = document.getElementById("aiChatBody");
  if (!body) return;
  const isHidden = body.classList.contains("hidden");
  if (isHidden) {
    body.classList.remove("hidden");
    body.classList.add("flex");
    const container = document.getElementById("aiChatMessages");
    if (container && container.children.length <= 1) {
      mostrarMenuPrincipal();
    }
  } else {
    body.classList.add("hidden");
    body.classList.remove("flex");
  }
};

window.enviarMensajeIA = () => {
  const input = document.getElementById("aiChatInput");
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  const mainInput = document.getElementById("aiReservasInput");
  if (mainInput) mainInput.value = text;
  window.enviarMensajeIAReservas();
};

// ----------------------------------------------------
// 8. EXPOSICIÓN GLOBAL PARA BOTONES EN EL HTML
// ----------------------------------------------------
window.iniciarReservaPorChat = iniciarFlujoReservaCancha;
window.iniciarInscripcionTorneoPorChat = iniciarFlujoInscripcionTorneo;
window.mostrarMenuPrincipalChat = mostrarMenuPrincipal;
