        window.abrirModalAdminEmpleados = () => document.getElementById('modalAdminEmpleados').classList.remove('hidden');
        window.cerrarModalAdminEmpleados = () => document.getElementById('modalAdminEmpleados').classList.add('hidden');
        window.solicitarPinAperturaCaja = () => document.getElementById('pinAperturaCajaModal').classList.remove('hidden');
        window.closePinAperturaModal = () => document.getElementById('pinAperturaCajaModal').classList.add('hidden');
        window.solicitarPinCierreCaja = () => document.getElementById('pinCierreCajaModal').classList.remove('hidden');
        window.closePinCierreModal = () => document.getElementById('pinCierreCajaModal').classList.add('hidden');
        window.cerrarSesionStaffExpliciita = async () => {
            window.isCajaAbierta = false;
            window.empleadoActivo = '';
            localStorage.removeItem('gmt_caja_abierta');
            localStorage.removeItem('gmt_empleado_activo');
            await window.logoutStaff?.();
        };
        window.abrirModalHistorialVentas = () => document.getElementById('modalHistorialVentas').classList.remove('hidden');
        window.cerrarModalHistorialVentas = () => document.getElementById('modalHistorialVentas').classList.add('hidden');
        window.openNewCategoryModal = () => document.getElementById('modalNuevaCategoria').classList.remove('hidden');
        window.closeNewCategoryModal = () => document.getElementById('modalNuevaCategoria').classList.add('hidden');
        window.openNewProductModal = () => document.getElementById('modalNuevoProducto').classList.remove('hidden');
        window.closeNewProductModal = () => document.getElementById('modalNuevoProducto').classList.add('hidden');
        window.closeModalAgregarACuenta = () => document.getElementById('modalAgregarACuenta').classList.add('hidden');
        window.closeModalCobrar = () => document.getElementById('modalCobrarCuenta').classList.add('hidden');
        window.openInscripcionClienteModal = () => document.getElementById('modalInscripcionCliente').classList.remove('hidden');
        window.cerrarModalInscripcionCliente = () => document.getElementById('modalInscripcionCliente').classList.add('hidden');
        window.solicitarAccesoPanelStaff = () => {
            if (window.currentStaffUser) {
                window.switchTab('kiosco');
                return;
            }
            document.getElementById('internalLoginModal').classList.remove('hidden');
        };
        window.closeInternalLoginModal = () => document.getElementById('internalLoginModal').classList.add('hidden');
        window.validarPinAccesoStaff = () => window.loginWithGoogle();
        window.toggleChatWidget = () => document.getElementById('aiChatBody').classList.toggle('hidden');

        // --- MENÚS DESPLEGABLES AGRUPADOS STAFF ---
        window.toggleMenuStaffTorneos = function(event) {
            event?.stopPropagation();
            const menuTorneos = document.getElementById('dropdownMenuStaffTorneos');
            const menuConfig = document.getElementById('dropdownMenuStaffConfig');
            const arrowTorneos = document.getElementById('arrowMenuStaffTorneos');
            const arrowConfig = document.getElementById('arrowMenuStaffConfig');

            if (menuConfig) menuConfig.classList.add('hidden');
            if (arrowConfig) arrowConfig.classList.remove('rotate-180');

            if (menuTorneos) {
                const isHidden = menuTorneos.classList.toggle('hidden');
                if (arrowTorneos) arrowTorneos.classList.toggle('rotate-180', !isHidden);
            }
        };

        window.toggleMenuStaffConfig = function(event) {
            event?.stopPropagation();
            const menuTorneos = document.getElementById('dropdownMenuStaffTorneos');
            const menuConfig = document.getElementById('dropdownMenuStaffConfig');
            const arrowTorneos = document.getElementById('arrowMenuStaffTorneos');
            const arrowConfig = document.getElementById('arrowMenuStaffConfig');

            if (menuTorneos) menuTorneos.classList.add('hidden');
            if (arrowTorneos) arrowTorneos.classList.remove('rotate-180');

            if (menuConfig) {
                const isHidden = menuConfig.classList.toggle('hidden');
                if (arrowConfig) arrowConfig.classList.toggle('rotate-180', !isHidden);
            }
        };

        window.cerrarMenusStaff = function() {
            document.getElementById('dropdownMenuStaffTorneos')?.classList.add('hidden');
            document.getElementById('dropdownMenuStaffConfig')?.classList.add('hidden');
            document.getElementById('arrowMenuStaffTorneos')?.classList.remove('rotate-180');
            document.getElementById('arrowMenuStaffConfig')?.classList.remove('rotate-180');
        };

        if (typeof document !== 'undefined') {
            document.addEventListener('click', (e) => {
                if (!e.target.closest('#btnMenuStaffTorneos') && !e.target.closest('#dropdownMenuStaffTorneos') &&
                    !e.target.closest('#btnMenuStaffConfig') && !e.target.closest('#dropdownMenuStaffConfig')) {
                    window.cerrarMenusStaff?.();
                }
            });
        }
