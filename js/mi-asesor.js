/**
 * MAXIMUS · Vista "Mi asesor" del cliente (Fase 2, uso interno).
 *
 * El cliente ve, en un solo lugar:
 *   - su asesor MAXIMUS (con WhatsApp),
 *   - el estado de su operación (etapa del CRM),
 *   - sus próximas visitas (agenda),
 *   - las colecciones de inmuebles que su asesor le preparó.
 *
 * El vínculo cliente ↔ asesor es el correo: el cliente aparece en el CRM (leads),
 * la agenda (citas.cliente_email) y las colecciones (colecciones_vip.email)
 * con el mismo correo de su cuenta. Los permisos de la base de datos
 * (sql/migration-fase2-cliente-asesor.sql) hacen que cada cliente solo
 * pueda leer sus propias filas.
 */
(function () {
    'use strict';

    const WHATSAPP_OFICINA = '584247835697';

    const ETAPAS = [
        { id: 'nuevo',           nombre: 'Recibimos tu solicitud' },
        { id: 'contactado',      nombre: 'Tu asesor te contactó' },
        { id: 'visita_agendada', nombre: 'Visitas' },
        { id: 'en_negociacion',  nombre: 'Negociación' },
        { id: 'en_tramite',      nombre: 'Trámites' },
        { id: 'cerrado',         nombre: 'Operación cerrada' }
    ];

    // «Mi proceso»: qué pasa en cada etapa, qué hace el asesor y qué le toca al cliente.
    // Según la operación del lead: compra, alquiler o venta (el cliente es el propietario).
    const DOCS = {
        compra: ['Cédula de identidad y RIF vigentes', 'Comprobante de fondos o referencia bancaria', 'Si compras a nombre de una empresa: acta constitutiva y RIF de la empresa'],
        alquiler: ['Cédula de identidad y RIF vigentes', 'Constancia de trabajo o de ingresos', 'Referencias personales o bancarias', 'Datos del fiador, si el propietario lo pide'],
        venta: ['Documento de propiedad registrado', 'Cédula de identidad y RIF de los propietarios', 'Ficha o cédula catastral', 'Solvencias de condominio y servicios']
    };
    const GUIAS = {
        compra: {
            nombres: { nuevo: 'Recibimos tu solicitud', contactado: 'Buscando opciones', visita_agendada: 'Visitas', en_negociacion: 'Oferta y negociación', en_tramite: 'Documentos y notaría', cerrado: 'Entrega de llaves' },
            pasos: {
                nuevo: ['Tu asesor revisa lo que buscas y te escribe en las próximas horas.', 'Ten claro tu presupuesto, la zona y el tipo de inmueble.'],
                contactado: ['Tu asesor te prepara una selección de inmuebles que encajan contigo.', 'Revisa tus colecciones y marca «Me interesa» en los que quieras visitar.'],
                visita_agendada: ['Tu asesor coordina las visitas con los propietarios.', 'Confirma cada visita y lleva tus preguntas: estado, servicios, condominio, papeles.'],
                en_negociacion: ['Tu asesor presenta tu oferta y negocia precio y condiciones.', 'Ten listos los documentos de abajo para no perder el inmueble.'],
                en_tramite: ['Tu asesor coordina la revisión de papeles y la cita de firma.', 'Entrega los documentos que te pidan y aparta la fecha de la firma.'],
                cerrado: ['¡Felicidades por tu nuevo inmueble!', 'Cuéntale a tu asesor cómo te fue: tu opinión nos ayuda mucho.']
            },
            docsDesde: 'en_negociacion'
        },
        alquiler: {
            nombres: { nuevo: 'Recibimos tu solicitud', contactado: 'Buscando opciones', visita_agendada: 'Visitas', en_negociacion: 'Aprobación del propietario', en_tramite: 'Contrato', cerrado: 'Mudanza' },
            pasos: {
                nuevo: ['Tu asesor revisa lo que buscas y te escribe en las próximas horas.', 'Ten claro tu presupuesto mensual, la zona y cuándo quieres mudarte.'],
                contactado: ['Tu asesor te prepara opciones disponibles.', 'Revisa tus colecciones y marca «Me interesa» en las que quieras ver.'],
                visita_agendada: ['Tu asesor coordina las visitas.', 'Confirma cada visita y pregunta por el depósito, los servicios y el condominio.'],
                en_negociacion: ['Tu asesor presenta tu solicitud al propietario.', 'Envía los documentos de abajo: con eso el propietario decide.'],
                en_tramite: ['Se prepara el contrato de arrendamiento.', 'Revisa el contrato y prepara el depósito y el primer mes.'],
                cerrado: ['¡Listo para mudarte!', 'Cuéntale a tu asesor cómo te fue: tu opinión nos ayuda mucho.']
            },
            docsDesde: 'visita_agendada'
        },
        venta: {
            nombres: { nuevo: 'Recibimos tu inmueble', contactado: 'Valoración y publicación', visita_agendada: 'Visitas de compradores', en_negociacion: 'Ofertas', en_tramite: 'Documentos y notaría', cerrado: 'Venta cerrada' },
            pasos: {
                nuevo: ['Tu asesor revisa los datos de tu inmueble y te contacta.', 'Ten a mano fotos recientes y los metros de construcción y terreno.'],
                contactado: ['Tu asesor propone un precio según el mercado y publica tu inmueble.', 'Reúne los documentos de abajo: un inmueble con papeles al día se vende antes.'],
                visita_agendada: ['Tu asesor lleva compradores interesados a ver tu inmueble.', 'Mantén el inmueble ordenado y avisa si cambia tu disponibilidad.'],
                en_negociacion: ['Tu asesor te presenta las ofertas y negocia por ti.', 'Decide con tu asesor qué oferta aceptar.'],
                en_tramite: ['Tu asesor coordina la revisión de papeles y la cita de firma.', 'Entrega los documentos que falten y aparta la fecha de la firma.'],
                cerrado: ['¡Felicidades por tu venta!', 'Cuéntale a tu asesor cómo te fue: tu opinión nos ayuda mucho.']
            },
            docsDesde: 'contactado'
        }
    };
    function tipoOperacion(lead) {
        const op = String((lead && (lead.operacion || lead.tipo_operacion)) || 'compra').toLowerCase();
        return op.includes('alquil') ? 'alquiler' : op.includes('venta') || op.includes('vender') ? 'venta' : 'compra';
    }

    const esc = (v) => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    const $ = (id) => document.getElementById(id);

    function usuarioActual() {
        try {
            if (window.AuthService && typeof AuthService.getCurrentUser === 'function') {
                const u = AuthService.getCurrentUser();
                if (u) return u;
            }
            const raw = localStorage.getItem('maximus_user') || sessionStorage.getItem('maximus_user');
            return raw ? JSON.parse(raw) : null;
        } catch (_) { return null; }
    }

    function sb() {
        try {
            if (window.APP_CONFIG && APP_CONFIG.USE_MOCK_DATA) return null;
            return typeof window.getSupabase === 'function' ? window.getSupabase() : null;
        } catch (_) { return null; }
    }

    function tabla(nombre, porDefecto) {
        return (window.APP_CONFIG && APP_CONFIG.TABLES && APP_CONFIG.TABLES[nombre]) || porDefecto;
    }

    function soloDigitos(tel) {
        let d = String(tel || '').replace(/\D/g, '');
        if (d.startsWith('0')) d = '58' + d.slice(1);
        return d;
    }

    function hoyISO() {
        const d = new Date();
        return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    }

    function fechaBonita(fecha, hora) {
        try {
            const d = new Date(fecha + 'T' + (hora || '00:00'));
            const f = d.toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long' });
            const h = hora ? d.toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' }) : '';
            return f.charAt(0).toUpperCase() + f.slice(1) + (h ? ' · ' + h : '');
        } catch (_) { return [fecha, hora].filter(Boolean).join(' '); }
    }

    function tituloInmueble(id) {
        try {
            if (typeof INMUEBLES_DETALLE_DATA !== 'undefined' && INMUEBLES_DETALLE_DATA[id]) {
                return INMUEBLES_DETALLE_DATA[id].titulo || 'Inmueble';
            }
        } catch (_) {}
        return 'Inmueble';
    }

    // ---------- Datos ----------

    async function leerLeads(email) {
        const cliente = sb();
        if (cliente) {
            try {
                const r = await cliente.from(tabla('LEADS', 'leads')).select('*')
                    .ilike('email', email).order('updated_at', { ascending: false });
                if (!r.error && Array.isArray(r.data)) return r.data;
            } catch (_) {}
        }
        // Respaldo local (modo demo / sin conexión)
        try {
            const raw = JSON.parse(localStorage.getItem('maximus_crm_leads') || '[]');
            return raw.filter(l => String(l.email || '').toLowerCase() === email);
        } catch (_) { return []; }
    }

    async function leerCitas(email) {
        const cliente = sb();
        if (!cliente) return [];
        try {
            const r = await cliente.from(tabla('CITAS', 'citas')).select('*')
                .ilike('cliente_email', email).gte('fecha', hoyISO())
                .order('fecha', { ascending: true }).order('hora', { ascending: true }).limit(10);
            return (!r.error && Array.isArray(r.data)) ? r.data.filter(c => c.estado !== 'cancelada') : [];
        } catch (_) { return []; }
    }

    async function leerColecciones(email) {
        const cliente = sb();
        if (!cliente) return [];
        try {
            const r = await cliente.from(tabla('COLECCIONES_VIP', 'colecciones_vip')).select('*')
                .ilike('email', email).order('created_at', { ascending: false }).limit(10);
            return (!r.error && Array.isArray(r.data)) ? r.data : [];
        } catch (_) { return []; }
    }

    async function leerAsesor(lead) {
        const base = {
            nombre: lead && lead.asesor_nombre ? lead.asesor_nombre : 'Equipo MAXIMUS',
            telefono: '', avatar: '', titulo: 'Asesor MAXIMUS'
        };
        const id = lead && (lead.asesor_id || lead.agente_id);
        const cliente = sb();
        if (!id || !cliente) return base;
        // 1) Función segura del SQL de la Fase 2 (solo devuelve datos de contacto del asesor)
        try {
            const r = await cliente.rpc('mi_asesor_cliente');
            const d = r && !r.error ? (Array.isArray(r.data) ? r.data[0] : r.data) : null;
            if (d && d.nombre) {
                return { nombre: d.nombre, telefono: d.telefono || '', avatar: d.avatar_url || '', titulo: d.titulo || base.titulo };
            }
        } catch (_) {}
        // 2) Respaldo mientras el SQL no esté aplicado
        try {
            const r = await cliente.from(tabla('USUARIOS', 'usuarios'))
                .select('nombre_completo, telefono, avatar_url, titulo').eq('id', id).maybeSingle();
            if (!r.error && r.data) {
                return {
                    nombre: r.data.nombre_completo || base.nombre,
                    telefono: r.data.telefono || '',
                    avatar: r.data.avatar_url || '',
                    titulo: r.data.titulo || base.titulo
                };
            }
        } catch (_) {}
        return base;
    }

    // ---------- Pintar ----------

    function pintarAsesor(asesor, lead) {
        const el = $('mi-asesor-card');
        if (!el) return;
        const tel = soloDigitos(asesor.telefono) || WHATSAPP_OFICINA;
        const texto = encodeURIComponent('Hola ' + asesor.nombre.split(' ')[0] + ', te escribo desde el portal de MAXIMUS.');
        const iniciales = asesor.nombre.split(/\s+/).slice(0, 2).map(p => p.charAt(0)).join('').toUpperCase();
        const foto = asesor.avatar
            ? `<img src="${esc(asesor.avatar)}" alt="" class="w-16 h-16 rounded-2xl object-cover">`
            : `<div class="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-maximus-dark text-white flex items-center justify-center text-xl font-extrabold">${esc(iniciales)}</div>`;
        el.innerHTML = `
            <div class="flex items-center gap-4">
                ${foto}
                <div class="min-w-0 flex-1">
                    <p class="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">${lead ? 'Tu asesor' : 'Te atiende'}</p>
                    <p class="text-lg font-extrabold text-maximus-dark dark:text-white truncate">${esc(asesor.nombre)}</p>
                    <p class="text-xs text-gray-500 dark:text-gray-400 truncate">${esc(asesor.titulo)}</p>
                </div>
            </div>
            <a href="https://wa.me/${esc(tel)}?text=${texto}" target="_blank" rel="noopener"
               class="mt-4 w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold flex items-center justify-center gap-2 transition">
                <i class="ph-fill ph-whatsapp-logo text-lg"></i> Escribir por WhatsApp
            </a>`;
    }

    function pintarEstado(lead, citas) {
        const el = $('mi-asesor-estado');
        if (!el) return;
        if (!lead) {
            el.innerHTML = `<p class="text-sm text-gray-500 dark:text-gray-400">Todavía no tienes una operación abierta. Cuando tu asesor te registre, verás aquí cada paso.</p>`;
            return;
        }
        if (lead.estatus === 'descartado') {
            el.innerHTML = `<p class="text-sm text-gray-500 dark:text-gray-400">Esta búsqueda está en pausa. Escríbele a tu asesor cuando quieras retomarla.</p>`;
            return;
        }
        const idx = Math.max(0, ETAPAS.findIndex(e => e.id === lead.estatus));
        const op = tipoOperacion(lead);
        const guia = GUIAS[op];
        const interes = lead.inmueble_interes_titulo
            ? `<p class="text-xs text-gray-500 dark:text-gray-400 mb-3">Interés: <strong class="text-maximus-dark dark:text-white">${esc(lead.inmueble_interes_titulo)}</strong></p>` : '';
        el.innerHTML = interes + `<ol class="space-y-2.5">` + ETAPAS.map((e, i) => {
            const hecho = i < idx, actual = i === idx;
            const punto = hecho
                ? '<span class="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center"><i class="ph-bold ph-check text-xs"></i></span>'
                : actual
                    ? '<span class="w-6 h-6 rounded-full border-2 border-emerald-500 bg-emerald-50 dark:bg-emerald-950 flex items-center justify-center"><span class="w-2 h-2 rounded-full bg-emerald-500"></span></span>'
                    : '<span class="w-6 h-6 rounded-full border-2 border-gray-200 dark:border-gray-700"></span>';
            const clase = actual ? 'font-bold text-maximus-dark dark:text-white' : (hecho ? 'text-gray-700 dark:text-gray-300' : 'text-gray-400');
            return `<li class="flex items-center gap-3 text-sm ${clase}">${punto}<span>${esc(guia.nombres[e.id] || e.nombre)}</span>${actual ? '<span class="ml-auto text-[10px] font-bold uppercase text-emerald-700 bg-emerald-50 dark:bg-emerald-950 dark:text-emerald-300 px-2 py-0.5 rounded-full">Ahora</span>' : ''}</li>`;
        }).join('') + `</ol>` + queSigue(lead, guia, ETAPAS[idx].id, idx, citas || []);
    }

    function queSigue(lead, guia, etapa, idx, citas) {
        const [asesorHace, teToca] = guia.pasos[etapa] || [];
        const desde = ETAPAS.findIndex(e => e.id === guia.docsDesde);
        const docs = idx >= desde && etapa !== 'cerrado' ? DOCS[tipoOperacion(lead)] : [];
        const prox = citas[0];
        return `
        <div class="mt-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900 p-4 space-y-3">
            <p class="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Qué sigue</p>
            ${asesorHace ? `<p class="text-sm text-gray-700 dark:text-gray-200 flex gap-2"><i class="ph-bold ph-user-circle text-emerald-600 mt-0.5"></i><span>${esc(asesorHace)}</span></p>` : ''}
            ${teToca ? `<p class="text-sm font-semibold text-maximus-dark dark:text-white flex gap-2"><i class="ph-bold ph-hand-pointing text-emerald-600 mt-0.5"></i><span>${esc(teToca)}</span></p>` : ''}
            ${prox && etapa !== 'cerrado' ? `<p class="text-sm text-gray-700 dark:text-gray-200 flex gap-2"><i class="ph-bold ph-calendar-check text-emerald-600 mt-0.5"></i><span>Próxima visita: <strong>${esc(fechaBonita(prox.fecha, String(prox.hora || '').slice(0, 5)))}</strong></span></p>` : ''}
            ${docs.length ? `<div>
                <p class="text-xs font-bold text-gray-600 dark:text-gray-300 mb-1.5">Ten listos estos documentos</p>
                <ul class="space-y-1">${docs.map(d => `<li class="text-xs text-gray-600 dark:text-gray-300 flex gap-2"><i class="ph ph-file-text text-emerald-600"></i>${esc(d)}</li>`).join('')}</ul>
                <p class="text-[11px] text-gray-400 mt-1.5">Tu asesor te confirmará la lista exacta para tu caso.</p>
            </div>` : ''}
        </div>`;
    }

    function pintarCitas(citas) {
        const el = $('mi-asesor-citas');
        if (!el) return;
        if (!citas.length) {
            el.innerHTML = `<p class="text-sm text-gray-500 dark:text-gray-400">No tienes visitas próximas. Pídele a tu asesor que agende una.</p>`;
            return;
        }
        el.innerHTML = citas.map(c => `
            <div class="flex items-start gap-3 p-3 rounded-xl bg-gray-50 dark:bg-[#0D2822]">
                <span class="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center flex-shrink-0"><i class="ph-fill ph-calendar-check"></i></span>
                <div class="min-w-0">
                    <p class="text-sm font-bold text-maximus-dark dark:text-white">${esc(fechaBonita(c.fecha, String(c.hora || '').slice(0, 5)))}</p>
                    <p class="text-xs text-gray-600 dark:text-gray-300 truncate">${esc(c.inmueble_titulo || c.titulo || 'Visita')}</p>
                    ${c.ubicacion ? `<p class="text-[11px] text-gray-400 truncate"><i class="ph ph-map-pin"></i> ${esc(c.ubicacion)}</p>` : ''}
                </div>
            </div>`).join('');
    }

    function pintarColecciones(cols) {
        const el = $('mi-asesor-colecciones');
        if (!el) return;
        if (!cols.length) {
            el.innerHTML = `<p class="text-sm text-gray-500 dark:text-gray-400">Cuando tu asesor te prepare una selección de inmuebles, aparecerá aquí.</p>`;
            return;
        }
        el.innerHTML = cols.map(c => {
            const ids = Array.isArray(c.inmuebles) ? c.inmuebles : [];
            const chips = ids.slice(0, 8).map(id => tituloInmueble(id) === 'Inmueble' ? '' : `
                <button type="button" data-inmueble="${esc(id)}" class="mi-asesor-inm text-left text-xs font-semibold px-3 py-2 rounded-lg bg-white dark:bg-[#0A1F1B] border border-gray-200 dark:border-emerald-950 hover:border-emerald-400 transition truncate max-w-full">
                    <i class="ph ph-house-line text-emerald-600"></i> ${esc(tituloInmueble(id))}
                </button>`).join('');
            return `
            <div class="p-4 rounded-xl bg-gray-50 dark:bg-[#0D2822]">
                <p class="text-sm font-extrabold text-maximus-dark dark:text-white">${esc(c.titulo || 'Selección de inmuebles')}</p>
                <p class="text-[11px] text-gray-400 mb-2">${esc([c.asesor_nombre, c.fecha || c.fecha_str].filter(Boolean).join(' · '))} · ${ids.length} inmueble${ids.length === 1 ? '' : 's'}</p>
                ${c.nota ? `<p class="text-xs text-gray-600 dark:text-gray-300 mb-3 leading-relaxed">${esc(c.nota)}</p>` : ''}
                <div class="flex flex-wrap gap-2">${chips || '<p class="text-xs text-gray-400">Tu asesor te enviará los detalles por WhatsApp.</p>'}</div>
            </div>`;
        }).join('');
        el.querySelectorAll('.mi-asesor-inm').forEach(b => b.addEventListener('click', () => {
            if (typeof abrirDetalleInmuebleAirbnb === 'function') {
                abrirDetalleInmuebleAirbnb(b.getAttribute('data-inmueble'), 'view-mi-asesor');
            }
        }));
    }

    let cargando = false;
    async function cargar() {
        if (cargando) return;
        cargando = true;
        try {
            const u = usuarioActual();
            const email = String((u && u.email) || '').toLowerCase().trim();
            const saludo = $('mi-asesor-saludo');
            if (saludo) {
                const nombre = String((u && (u.nombre || u.nombre_completo || u.name)) || '').split(' ')[0];
                saludo.textContent = nombre ? `Hola, ${nombre}` : 'Mi asesor';
            }
            if (!email) return;
            const [leads, citas, cols] = await Promise.all([leerLeads(email), leerCitas(email), leerColecciones(email)]);
            const lead = leads.find(l => l.estatus !== 'descartado') || leads[0] || null;
            pintarAsesor(await leerAsesor(lead), lead);
            pintarEstado(lead, citas);
            pintarCitas(citas);
            pintarColecciones(cols);
        } finally {
            cargando = false;
        }
    }

    window.MiAsesor = { cargar };
})();
