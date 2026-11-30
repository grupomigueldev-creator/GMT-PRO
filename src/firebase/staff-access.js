import { auth, googleProvider, db } from "./client.js";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const adminEmail = (import.meta.env.VITE_GMT_STAFF_EMAIL || "hectormiguel1316@gmail.com").trim().toLowerCase();

window.isClubAdmin = false;
window.currentUser = null;
window.currentStaffUser = null;
window.currentJugadorProfile = null;

// Verifica si el usuario es Administrador o Empleado Staff autorizado
export async function verifyUserStaffRole(user) {
  if (!user || !user.email) return { isAdmin: false, isStaff: false };
  const email = user.email.trim().toLowerCase();

  // 1. Verificación de superadministrador inicial
  if (email === adminEmail || email === 'hectormiguel1316@gmail.com') {
    return { isAdmin: true, isStaff: true };
  }

  // 2. Verificación en la colección 'administradores' de Firestore
  try {
    const adminSnap = await getDoc(doc(db, "administradores", email));
    if (adminSnap.exists() && adminSnap.data().activo !== false) {
      return { isAdmin: true, isStaff: true };
    }
  } catch (err) {
    console.warn("No se pudo verificar en administradores:", err);
  }

  // 3. Verificación en la colección 'empleados_staff' de Firestore
  try {
    const snap = await getDoc(doc(db, "empleados_staff", email));
    if (snap.exists() && snap.data().activo !== false) {
      return { isAdmin: false, isStaff: true };
    }
  } catch (err) {
    console.warn("No se pudo verificar el rol en empleados_staff:", err);
  }

  return { isAdmin: false, isStaff: false };
}

// Oculta o muestra controles exclusivos de Administrador en el panel Staff
function actualizarVisibilidadBotonesAdmin() {
  const btnAdminEmpleados = document.getElementById("itemMenuGestionPersonal") || document.querySelector('[onclick*="abrirModalAdminEmpleados"]');
  if (btnAdminEmpleados) {
    btnAdminEmpleados.classList.toggle("hidden", !window.isClubAdmin);
  }

  const btnConfigClub = document.getElementById("itemMenuConfigClub") || document.querySelector('[onclick*="abrirModalConfiguracionClub"]');
  if (btnConfigClub) {
    btnConfigClub.classList.toggle("hidden", !window.isClubAdmin);
  }
}

// Renderiza el estado del usuario en la barra superior
function renderAuthHeader(user, profile) {
  const container = document.getElementById("googleAuthContainer");
  if (!container) return;

  if (!user) {
    container.innerHTML = `
      <button type="button" onclick="iniciarSesionGoogleJugador()" class="bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-xs px-3.5 py-2.5 rounded-xl transition inline-flex items-center gap-2 shadow-sm cursor-pointer">
        <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24">
          <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"/>
          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.13 0-5.78-2.11-6.73-4.96H1.18v3.15C3.17 21.36 7.23 24 12 24z"/>
          <path fill="#FBBC05" d="M5.27 14.24c-.25-.72-.38-1.49-.38-2.24s.13-1.52.38-2.24V6.6H1.18C.43 8.12 0 9.83 0 12s.43 3.88 1.18 5.4l4.09-3.16z"/>
          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.23 0 3.17 2.64 1.18 6.6l4.09 3.15c.95-2.85 3.6-4.96 6.73-4.96z"/>
        </svg>
        <span>Ingresar con Google</span>
      </button>
    `;
    return;
  }

  const displayName = profile?.nombre || user.displayName || (window.isClubAdmin ? "Administrador" : "Staff GMT");
  let rolBadgeHtml = "";

  if (window.isClubAdmin) {
    rolBadgeHtml = `<span class="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] font-black px-1.5 py-0.5 rounded">ADMIN</span>`;
  } else if (window.currentStaffUser) {
    rolBadgeHtml = `<span class="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[9px] font-black px-1.5 py-0.5 rounded">STAFF</span>`;
  } else {
    rolBadgeHtml = `<span class="text-amber-400 font-semibold text-[10px] truncate max-w-[100px]">${profile?.categoria || "Jugador"}</span>`;
  }

  const photo = user.photoURL || `https://ui-avatars.com/api/?background=f59e0b&color=0f172a&name=${encodeURIComponent(displayName)}`;

  container.innerHTML = `
    <div class="flex items-center gap-2 bg-slate-900/90 border border-slate-800 rounded-2xl px-2.5 py-1.5 shadow-md">
      <img src="${photo}" alt="${displayName}" class="w-8 h-8 rounded-xl object-cover border border-amber-400/50 shadow-inner">
      <div class="text-left leading-tight hidden sm:block max-w-[130px]">
        <span class="block text-xs font-bold text-white truncate">${displayName}</span>
        <div class="block mt-0.5">${rolBadgeHtml}</div>
      </div>
      <div class="flex items-center gap-1 border-l border-slate-800 pl-1.5">
        <button type="button" onclick="abrirModalPerfilJugador(null, true)" title="Editar mi ficha de jugador" class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-400 flex items-center justify-center text-xs transition cursor-pointer">
          <i class="fa-solid fa-user-pen"></i>
        </button>
        <button type="button" onclick="cerrarSesionUsuario()" title="Cerrar sesión" class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-red-500/20 text-slate-300 hover:text-red-400 flex items-center justify-center text-xs transition cursor-pointer">
          <i class="fa-solid fa-right-from-bracket"></i>
        </button>
      </div>
    </div>
  `;
}

// Escuchar cambios de sesión en Firebase Auth
onAuthStateChanged(auth, async (user) => {
  window.currentUser = user;

  if (user) {
    const role = await verifyUserStaffRole(user);
    window.isClubAdmin = role.isAdmin;
    window.currentStaffUser = role.isStaff ? user : null;

    try {
      const snap = await getDoc(doc(db, "jugadores", user.uid));
      if (snap.exists()) {
        window.currentJugadorProfile = snap.data();
        localStorage.setItem("gmt_player_profile", JSON.stringify({
          nombre: window.currentJugadorProfile.nombre,
          telefono: window.currentJugadorProfile.telefono,
          email: window.currentJugadorProfile.email,
          ciudad: window.currentJugadorProfile.ciudad,
          categoria: window.currentJugadorProfile.categoria
        }));
      } else {
        // Si no tiene ficha y es un jugador normal, abrir modal
        if (!window.isClubAdmin) {
          window.abrirModalPerfilJugador(user, false);
        }
      }
    } catch (err) {
      console.warn("No se pudo consultar el perfil del jugador en Firestore:", err);
    }
  } else {
    window.isClubAdmin = false;
    window.currentStaffUser = null;
    window.currentJugadorProfile = null;
  }

  renderAuthHeader(user, window.currentJugadorProfile);
  actualizarVisibilidadBotonesAdmin();
});

function mensajeErrorGoogle(error) {
  const code = error?.code || "auth/unknown";
  const mensajes = {
    "auth/unauthorized-domain": "Firebase está rechazando el dominio de GMT-PRO. Agregá gmt-pro.onrender.com en Firebase Authentication > Configuración > Dominios autorizados.",
    "auth/operation-not-allowed": "El inicio con Google está deshabilitado en Firebase Authentication para GMT-PRO.",
    "auth/popup-blocked": "El navegador bloqueó la ventana de Google. Permití ventanas emergentes para gmt-pro.onrender.com e intentá nuevamente.",
    "auth/popup-closed-by-user": "Se cerró la ventana de Google antes de terminar el ingreso.",
    "auth/cancelled-popup-request": "Ya hay otra ventana de ingreso abierta. Cerrala e intentá nuevamente.",
    "auth/network-request-failed": "No se pudo conectar con Firebase. Revisá la conexión a internet.",
    "auth/invalid-api-key": "La configuración de Firebase de GMT-PRO no es válida."
  };
  const detalle = mensajes[code] || "Firebase no pudo completar el inicio de sesión. El código permite identificar el problema.";
  return `${detalle}\n\nCódigo de diagnóstico: ${code}`;
}

// Iniciar sesión con Google para jugadores o staff
window.iniciarSesionGoogleJugador = async () => {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return cred.user;
  } catch (error) {
    if (error.code !== "auth/popup-closed-by-user") {
      console.error("Error al iniciar sesión con Google:", error);
      alert(mensajeErrorGoogle(error));
    }
    return null;
  }
};

// Acceso directo al Panel Staff
window.solicitarAccesoPanelStaff = async () => {
  if (window.currentStaffUser) {
    await window.switchTab("kiosco");
    return;
  }

  if (window.currentUser) {
    alert(`La cuenta (${window.currentUser.email}) no está registrada como personal de GMT Pro.\n\nSolo el Administrador (${adminEmail}) puede autorizar nuevos empleados desde la Gestión de Personal.`);
    return;
  }

  // Si no ha iniciado sesión, abrimos el modal de login de staff o pedimos autenticar
  const user = await window.iniciarSesionGoogleJugador();
  if (user) {
    const role = await verifyUserStaffRole(user);
    if (role.isStaff) {
      window.isClubAdmin = role.isAdmin;
      window.currentStaffUser = user;
      await window.switchTab("kiosco");
    } else {
      alert(`La cuenta (${user.email}) no tiene permisos de Staff.\n\nPedile al Administrador (${adminEmail}) que te dé de alta en la Gestión de Personal.`);
    }
  }
};

window.loginWithGoogle = window.solicitarAccesoPanelStaff;

window.logoutStaff = async () => {
  await signOut(auth);
  window.isClubAdmin = false;
  window.currentStaffUser = null;
  window.switchTab("reservas");
};

window.cerrarSesionUsuario = async () => {
  await signOut(auth);
  window.currentUser = null;
  window.isClubAdmin = false;
  window.currentStaffUser = null;
  window.currentJugadorProfile = null;
  localStorage.removeItem("gmt_player_profile");
  localStorage.removeItem("gmt_tournament_profile");
  renderAuthHeader(null, null);
  alert("Sesión cerrada correctamente.");
};

// Manejo del Modal de Ficha del Jugador
window.abrirModalPerfilJugador = (userObj = null, isEditing = false) => {
  const modal = document.getElementById("modalPerfilJugador");
  if (!modal) return;

  const user = userObj || window.currentUser;
  const profile = window.currentJugadorProfile;

  const inputNombre = document.getElementById("perfilNombre");
  const inputEmail = document.getElementById("perfilEmail");
  const inputTelefono = document.getElementById("perfilTelefono");
  const inputCiudad = document.getElementById("perfilCiudad");
  const selectCategoria = document.getElementById("perfilCategoria");

  if (inputNombre) inputNombre.value = profile?.nombre || user?.displayName || "";
  if (inputEmail) inputEmail.value = profile?.email || user?.email || "";
  if (inputTelefono) inputTelefono.value = profile?.telefono || "";
  if (inputCiudad) inputCiudad.value = profile?.ciudad || "Salto";
  if (selectCategoria && profile?.categoria) selectCategoria.value = profile.categoria;

  const titulo = document.getElementById("modalPerfilTitulo");
  if (titulo) {
    titulo.textContent = isEditing ? "Mi Ficha de Jugador" : "¡Bienvenido! Completá tu Ficha";
  }

  modal.classList.remove("hidden");
};

window.cerrarModalPerfilJugador = () => {
  const modal = document.getElementById("modalPerfilJugador");
  if (modal) modal.classList.add("hidden");
};

window.seleccionarCiudadRapida = (ciudad) => {
  const input = document.getElementById("perfilCiudad");
  if (input) input.value = ciudad;
};

window.guardarPerfilJugador = async (event) => {
  event?.preventDefault();
  const user = window.currentUser || auth.currentUser;
  if (!user) {
    alert("Debes iniciar sesión con Google primero.");
    return;
  }

  const nombre = document.getElementById("perfilNombre").value.trim();
  const email = document.getElementById("perfilEmail").value.trim();
  const telefono = document.getElementById("perfilTelefono").value.trim();
  const ciudad = document.getElementById("perfilCiudad").value.trim();
  const categoria = document.getElementById("perfilCategoria").value;

  if (!nombre || nombre.length < 2) {
    alert("Por favor ingresá tu nombre completo.");
    return;
  }
  if (!telefono || telefono.length < 7) {
    alert("Por favor ingresá un número de WhatsApp válido.");
    return;
  }
  if (!categoria) {
    alert("Por favor seleccioná tu categoría de pádel.");
    return;
  }

  const submitBtn = document.getElementById("btnGuardarPerfil");
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Guardando en Firestore...";
  }

  try {
    const data = {
      nombre,
      email,
      telefono,
      ciudad,
      categoria,
      foto: user.photoURL || "",
      actualizadoEn: new Date().toISOString()
    };

    await setDoc(doc(db, "jugadores", user.uid), data, { merge: true });

    window.currentJugadorProfile = data;
    localStorage.setItem("gmt_player_profile", JSON.stringify({
      nombre,
      telefono,
      email,
      ciudad,
      categoria
    }));

    const bookName = document.getElementById("bookName");
    const bookPhone = document.getElementById("bookPhone");
    if (bookName) bookName.value = nombre;
    if (bookPhone) bookPhone.value = telefono;

    renderAuthHeader(user, data);
    window.cerrarModalPerfilJugador();
    alert("¡Ficha guardada con éxito! Ya podés reservar e inscribirte en 1 solo clic.");
  } catch (error) {
    console.error("Error al guardar perfil de jugador:", error);
    alert("No se pudo guardar la ficha: " + (error.message || "Revisá las reglas de Firestore."));
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Guardar Ficha de Jugador";
    }
  }
};
