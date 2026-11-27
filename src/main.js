import "./firebase/staff-access.js";
import "./features/staff/club-config.js";
import "./features/staff/padel-categories.js";
import "./features/staff/players.js";
import "./features/tournaments/client.js";
import "./features/tournaments/management.js";
import "./features/tournaments/draw.js";
import "./features/tournaments/bracket-print.js";
import "./features/staff/panel.js";
import "./features/staff/employees.js";
import "./features/staff/cash.js";
import "./features/staff/catalog.js";
import "./features/staff/accounts.js";
import "./features/tournaments/signup.js";
import "./features/bookings/bookings.js";
import "./features/bookings/assistant.js";

        window.currentCancha = 'Cancha 1'; 
        window.isCajaAbierta = localStorage.getItem('gmt_caja_abierta') === 'true';
        window.empleadoActivo = localStorage.getItem('gmt_empleado_activo') || '';
        window.currentClientData = null;
        window.currentSelectedTime = '';
        window.productoSeleccionadoActivo = null;
        window.torneoEditandoParejas = [];
        window.editandoParejaIndexStaff = null;
        window.currentTorneoIdSeleccionado = null;
        window.torneoCacheActual = null;
        window.torneosListCache = [];
        window.filtroCategoriaActivo = 'TODAS';

        const canchasPorDisciplina = { 'Padel': ['Cancha 1', 'Cancha 2'] };

        window.onDisciplinaChange = function() {
            const subInfo = document.getElementById('duracionSubtituloInfo');
            if (subInfo) subInfo.innerText = 'Pádel (1h 30m por turno) • 2 canchas';
            const dateInput = document.getElementById('selectedDate');
            if (dateInput && dateInput.value) window.loadBookingsForDate(dateInput.value);
        };

        window.onDropdownCanchaChange = function(canchaNombre) {
            window.currentCancha = canchaNombre;
            const dateInput = document.getElementById('selectedDate');
            if (dateInput && dateInput.value) window.loadBookingsForDate(dateInput.value);
        };

        // --- NAVEGACIÓN ENTRE PESTAÑAS (PANTALLA COMPLETA PARA STAFF) ---
        window.switchTab = async function(tab) {
            if (tab === 'kiosco' && !window.currentStaffUser) {
                window.solicitarAccesoPanelStaff();
                return;
            }
            document.getElementById('sectionReservas').classList.add('hidden');
            document.getElementById('sectionTorneosCliente').classList.add('hidden');
            document.getElementById('sectionKiosco').classList.add('hidden');

            const mainContainer = document.getElementById('mainContentContainer');

            document.getElementById('tabReservasBtn').className = "px-4 py-2.5 rounded-xl text-xs font-semibold transition-all duration-200 text-slate-300 hover:text-white hover:bg-slate-800/60 whitespace-nowrap flex items-center gap-1.5 cursor-pointer";
            document.getElementById('tabTorneosClienteBtn').className = "px-4 py-2.5 rounded-xl text-xs font-semibold transition-all duration-200 text-slate-300 hover:text-white hover:bg-slate-800/60 whitespace-nowrap flex items-center gap-1.5 cursor-pointer";
            document.getElementById('tabInternoBtn').className = "px-4 py-2.5 rounded-xl text-xs font-semibold transition-all duration-200 text-slate-300 hover:text-white hover:bg-slate-800/60 whitespace-nowrap flex items-center gap-1.5 cursor-pointer";

            if (tab === 'reservas') {
                mainContainer.className = "max-w-6xl mx-auto px-4 py-6 w-full flex-grow space-y-6 transition-all duration-300";
                document.getElementById('sectionReservas').classList.remove('hidden');
                document.getElementById('tabReservasBtn').className = "px-4 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25 whitespace-nowrap flex items-center gap-1.5 cursor-pointer";
            } else if (tab === 'torneosCliente') {
                mainContainer.className = "max-w-6xl mx-auto px-4 py-6 w-full flex-grow space-y-6 transition-all duration-300";
                document.getElementById('sectionTorneosCliente').classList.remove('hidden');
                document.getElementById('tabTorneosClienteBtn').className = "px-4 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25 whitespace-nowrap flex items-center gap-1.5 cursor-pointer";
                await window.cargarTorneosEnVistaCliente();
            } else if (tab === 'kiosco') {
                // Pantalla completa para PC del Staff
                mainContainer.className = "w-full px-6 py-6 flex-grow space-y-6 transition-all duration-300";
                document.getElementById('sectionKiosco').classList.remove('hidden');
                document.getElementById('tabInternoBtn').className = "px-4 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 bg-emerald-600 text-white shadow-md whitespace-nowrap flex items-center gap-1.5 cursor-pointer";
                await window.inicializarEstadoCaja?.();
                await window.cargarCatalogoBuffet?.();
                await window.cargarCuentasAbiertas?.();
            }
        };



