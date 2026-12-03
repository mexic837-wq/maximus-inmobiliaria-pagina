/**
 * MAXIMUS · "Hoy te toca": la lista de trabajo del día del asesor (arriba de Panorama).
 *
 *   1. Responder ya       → leads sin primera respuesta (los mismos de la Bandeja de leads).
 *   2. Visitas de hoy     → citas de hoy, con botón para confirmar por WhatsApp.
 *   3. Seguimientos       → clientes activos (contactado, visita, negociación) sin contacto
 *                           desde hace 3 días o más.
 *   4. Oportunidades      → inmuebles publicados en los últimos 7 días que encajan con lo que
 *                           busca alguno de tus clientes (operación, tipo, presupuesto, zona).
 *
 * Cada tarea tiene una acción de un toque (WhatsApp con mensaje listo) y "Listo", que la quita
 * por hoy y deja constancia en la bitácora del cliente cuando corresponde.
 * El asesor ve lo suyo; el admin ve lo de todo el equipo.
 */
(function () {
    'use strict';

    const MIN = 60000;
    const DIA = 24 * 60 * MIN;
    const DIAS_SEGUIMIENTO = 3;
    const ACTIVOS = ['contactado', 'visita_agendada', 'visita', 'en_negociacion', 'negociacion', 'calificado'];
    const MAX_POR_BLOQUE = 6;

    let datos = { responder: [], visitas: [], seguimientos: [], oportunidades: [] };
    let cargando = false;

    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    // ---------- Usuario ----------
    function usuario() {
        try { return typeof getUsuarioActualCRM === 'function' ? getUsuarioActualCRM() : null; } catch (_) { return null; }
    }
    function esAdmin() {
        try { return typeof esUsuarioAdminCRM === 'function' && esUsuarioAdminCRM(); } catch (_) { return false; }
    }
    function esEquipo() {
        const u = usuario();
        const r = String((u && (u.role || u.rol)) || '').toLowerCase();
        return !!u && r !== 'cliente' && r !== 'usuario' && r !== '';
    }
    function esMio(l) {
        if (esAdmin()) return true;
        try { return typeof leadPerteneceAUsuarioCRM === 'function' ? leadPerteneceAUsuarioCRM(l, usuario()) : true; } catch (_) { return true; }
    }
    function nombreAsesor() {
        const u = usuario() || {};
        return u.name || u.nombre || 'tu asesor de MAXIMUS';
    }

    // ---------- "Listo por hoy" (se guarda en este navegador y se limpia cada día) ----------
    const CLAVE_HECHOS = 'maximus_hoy_te_toca_hechos';
    const hoyClave = () => new Date().toISOString().slice(0, 10);
    function hechos() {
        try {
            const r = JSON.parse(localStorage.getItem(CLAVE_HECHOS) || '{}');
            return r && r.dia === hoyClave() && Array.isArray(r.ids) ? r : { dia: hoyClave(), ids: [] };
        } catch (_) { return { dia: hoyClave(), ids: [] }; }
    }
    function marcarHecho(clave) {
        const h = hechos();
        if (!h.ids.includes(clave)) h.ids.push(clave);
        try { localStorage.setItem(CLAVE_HECHOS, JSON.stringify(h)); } catch (_) {}
    }
    const estaHecho = (clave) => hechos().ids.includes(clave);

    // ---------- Utilidades ----------
    function telDigitos(t) {
        let d = String(t || '').replace(/\D/g, '');
        if (d.startsWith('0')) d = '58' + d.slice(1);
        return d;
    }
    const primerNombre = (n) => String(n || '').trim().split(' ')[0] || '';
    function hace(ms) {
        const m = Math.max(0, Math.floor(ms / MIN));
        if (m < 60) return m <= 1 ? 'hace 1 min' : `hace ${m} min`;
        const h = Math.floor(m / 60);
        if (h < 24) return `hace ${h} h`;
        const d = Math.floor(h / 24);
        return d === 1 ? 'hace 1 día' : `hace ${d} días`;
    }
    function precioNum(v) {
        if (typeof v === 'number') return v;
        return parseFloat(String(v == null ? '' : v).replace(/[^0-9.]/g, '')) || 0;
    }
    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    function fechaHoraCita(c) {
        try { if (typeof agendaFechaHora === 'function') return agendaFechaHora(c); } catch (_) {}
        const f = c.fecha || c.fecha_hora || c.start;
        if (!f) return null;
        const d = new Date(String(f).length <= 10 ? `${f}T${(c.hora || '09:00').slice(0, 5)}:00` : f);
        return isNaN(d) ? null : d;
    }

    // ---------- Datos ----------
    async function traerActividadReciente(ids) {
        const mapa = {};
        const sb = (typeof getSupabase === 'function') ? getSupabase() : null;
        const uuids = ids.filter(id => /^[0-9a-f-]{36}$/i.test(String(id)));
        if (!sb || !uuids.length || (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.USE_MOCK_DATA)) return mapa;
        try {
            const desde = new Date(Date.now() - 30 * DIA).toISOString();
            const r = await sb.from('lead_actividades').select('lead_id,created_at')
                .in('lead_id', uuids.slice(0, 300)).gte('created_at', desde)
                .order('created_at', { ascending: false }).limit(2000);
            if (r && !r.error && Array.isArray(r.data)) {
                r.data.forEach(a => {
                    const t = new Date(a.created_at).getTime();
                    if (!mapa[a.lead_id] || t > mapa[a.lead_id]) mapa[a.lead_id] = t;
                });
            }
        } catch (_) {}
        return mapa;
    }

    function ultimoContacto(l, actividad) {
        return Math.max(
            new Date(l.created_at || 0).getTime() || 0,
            new Date(l.updated_at || 0).getTime() || 0,
            new Date(l.primera_respuesta_at || 0).getTime() || 0,
            actividad[l.id] || 0
        );
    }

    // ¿El inmueble encaja con lo que busca el cliente?
    function encaja(inm, l) {
        const opL = norm(l.operacion || l.tipo_operacion);
        const opI = norm(inm.operacion);
        if (opL && opI) {
            const quiereAlquilar = opL.includes('alquil');
            const esAlquiler = opI.includes('alquil');
            if (quiereAlquilar !== esAlquiler) return false;
        }
        const tipoL = norm(l.tipo_inmueble || l.tipo_inmueble_interes);
        const tipoI = norm(inm.tipo || inm.tipo_inmueble);
        if (tipoL && tipoI && tipoL !== 'cualquiera' && !tipoI.includes(tipoL) && !tipoL.includes(tipoI)) return false;
        const max = Number(l.presupuesto_max || l.presupuesto || 0);
        const precio = precioNum(inm.precio);
        if (max > 0 && precio > 0 && precio > max * 1.1) return false;
        const zonas = (Array.isArray(l.zonas_interes) ? l.zonas_interes : [l.zonas_interes]).map(norm).filter(Boolean);
        if (zonas.length) {
            const donde = norm([inm.ubicacion, inm.zona, inm.sector, inm.ciudad, inm.direccion].filter(Boolean).join(' '));
            if (donde && !zonas.some(z => donde.includes(z))) return false;
        }
        // Sin ningún criterio no se sugiere nada (evita listas sin sentido)
        return !!(opL || tipoL || max > 0 || zonas.length);
    }

    async function calcular() {
        let leads = [], citas = [], inmuebles = [];
        try { const r = await LeadService.getAll(); leads = (r && r.data) || []; } catch (_) {}
        try { const r = await CitaService.getAll(); citas = (r && r.data) || []; } catch (_) {}
        try { const r = await InmuebleService.getAll(); inmuebles = (r && r.data) || []; } catch (_) {}

        const mios = leads.filter(esMio);
        const ahora = Date.now();

        // 1. Responder ya
        const responder = mios
            .filter(l => !l.primera_respuesta_at && String(l.estatus || 'nuevo') === 'nuevo' && (ahora - new Date(l.created_at || ahora).getTime()) < 7 * DIA)
            .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
            .map(l => ({ clave: 'r-' + l.id, lead: l }));

        // 2. Visitas de hoy
        const inicio = new Date(); inicio.setHours(0, 0, 0, 0);
        const fin = new Date(inicio.getTime() + DIA);
        const idsMios = new Set(mios.map(l => String(l.id)));
        const nombreU = norm(nombreAsesor());
        const visitas = citas
            .filter(c => esAdmin() || idsMios.has(String(c.lead_id)) || (nombreU && norm(c.asesor_nombre).includes(nombreU)))
            .map(c => ({ c, dt: fechaHoraCita(c) }))
            .filter(x => x.dt && x.dt >= inicio && x.dt < fin && !/cancel/i.test(String(x.c.estado || x.c.estatus || '')))
            .sort((a, b) => a.dt - b.dt)
            .map(x => ({ clave: 'v-' + x.c.id, cita: x.c, dt: x.dt }));

        // 3. Seguimientos
        const activos = mios.filter(l => ACTIVOS.includes(String(l.estatus || '').toLowerCase()));
        const actividad = await traerActividadReciente(activos.map(l => l.id));
        const seguimientos = activos
            .map(l => ({ l, ult: ultimoContacto(l, actividad) }))
            .filter(x => ahora - x.ult >= DIAS_SEGUIMIENTO * DIA)
            .sort((a, b) => a.ult - b.ult)
            .map(x => ({ clave: 's-' + x.l.id, lead: x.l, ult: x.ult }));

        // 4. Oportunidades: inmuebles nuevos x clientes activos (incluye nuevos ya respondidos)
        const buscando = mios.filter(l => !['cerrado', 'perdido', 'descartado', 'ganado'].includes(String(l.estatus || '').toLowerCase()));
        const recientes = inmuebles.filter(i =>
            String(i.estatus || 'disponible').toLowerCase() === 'disponible' &&
            (ahora - new Date(i.created_at || 0).getTime()) < 7 * DIA);
        const oportunidades = [];
        recientes.forEach(inm => {
            buscando.forEach(l => {
                if (String(l.inmueble_interes_id || '') === String(inm.id)) return; // ya lo conoce
                if (encaja(inm, l)) oportunidades.push({ clave: `o-${l.id}-${inm.id}`, lead: l, inm });
            });
        });

        const pendientes = (arr) => arr.filter(x => !estaHecho(x.clave));
        datos = {
            responder: pendientes(responder),
            visitas: pendientes(visitas),
            seguimientos: pendientes(seguimientos),
            oportunidades: pendientes(oportunidades)
        };
        datos._total = responder.length + visitas.length + seguimientos.length + oportunidades.length;
    }

    // ---------- Pintar ----------
    const BTN = 'h-8 px-3 rounded-lg text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors';
    const BTN_WA = BTN + ' bg-[#25D366] hover:bg-[#1ebe5b] text-white';
    const BTN_SEC = BTN + ' border border-gray-200 dark:border-emerald-900 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-[#0D2822]';

    function item({ clave, icono, color, titulo, detalle, botones }) {
        return `
        <li class="flex flex-col gap-2 py-2.5 border-t border-gray-100 dark:border-emerald-950/60 first:border-t-0" data-clave="${esc(clave)}">
            <div class="flex items-start gap-2.5 min-w-0 flex-1">
                <span class="w-8 h-8 rounded-lg ${color} flex items-center justify-center shrink-0"><i class="ph-bold ${icono}"></i></span>
                <div class="min-w-0">
                    <p class="text-[13px] font-bold text-gray-900 dark:text-white truncate">${titulo}</p>
                    <p class="text-[11px] text-gray-500 dark:text-gray-400 truncate">${detalle}</p>
                </div>
            </div>
            <div class="flex flex-wrap gap-1.5 pl-[42px]">${botones}</div>
        </li>`;
    }

    function bloque(id, titulo, icono, lista, filaFn, vacio, verTodo) {
        const extra = lista.length > MAX_POR_BLOQUE ? lista.length - MAX_POR_BLOQUE : 0;
        return `
        <div class="bg-white dark:bg-[#0A1F1B] rounded-2xl border border-gray-100 dark:border-emerald-950/60 shadow-sm p-4" data-bloque="${id}">
            <div class="flex items-center justify-between gap-2 mb-1">
                <p class="text-sm font-extrabold text-maximus-dark dark:text-white flex items-center gap-2">
                    <i class="ph-bold ${icono} text-emerald-600"></i> ${titulo}
                    <span class="min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center ${lista.length ? 'bg-red-500 text-white' : 'bg-gray-100 dark:bg-emerald-950/50 text-gray-500'}">${lista.length}</span>
                </p>
                ${verTodo ? `<button type="button" data-ir="${verTodo}" class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer">Ver todo</button>` : ''}
            </div>
            ${lista.length
                ? `<ul>${lista.slice(0, MAX_POR_BLOQUE).map(filaFn).join('')}</ul>${extra ? `<p class="text-[11px] text-gray-400 pt-1">y ${extra} más…</p>` : ''}`
                : `<p class="text-xs text-gray-400 py-3 flex items-center gap-1.5"><i class="ph-bold ph-check-circle text-emerald-500"></i> ${vacio}</p>`}
        </div>`;
    }

    function filaResponder(x) {
        const l = x.lead;
        const ms = Date.now() - new Date(l.created_at || Date.now()).getTime();
        const color = ms < 5 * MIN ? 'bg-emerald-50 text-emerald-600' : ms < 30 * MIN ? 'bg-amber-50 text-amber-600' : 'bg-red-50 text-red-600';
        const tel = telDigitos(l.telefono);
        return item({
            clave: x.clave, icono: 'ph-chat-circle-dots', color,
            titulo: esc(l.nombre || 'Sin nombre'),
            detalle: `Escribió ${esc(hace(ms))}${l.inmueble_interes_titulo ? ' · ' + esc(l.inmueble_interes_titulo) : ''}`,
            botones: `${tel ? `<button type="button" data-accion="responder-wa" class="${BTN_WA}"><i class="ph-bold ph-whatsapp-logo"></i> Responder</button>` : ''}
                <button type="button" data-accion="listo" class="${BTN_SEC}"><i class="ph-bold ph-check"></i> Listo</button>`
        });
    }

    function filaVisita(x) {
        const c = x.cita;
        const hh = String(x.dt.getHours()).padStart(2, '0') + ':' + String(x.dt.getMinutes()).padStart(2, '0');
        const titulo = c.inmueble_titulo || String(c.titulo || 'Visita').replace(/^Visita Guiada:\s*/i, '');
        const pasada = x.dt.getTime() < Date.now();
        return item({
            clave: x.clave, icono: 'ph-calendar-check', color: pasada ? 'bg-gray-100 text-gray-500' : 'bg-sky-50 text-sky-600',
            titulo: `${hh} · ${esc(c.cliente_nombre || 'Cliente')}`,
            detalle: esc(titulo),
            botones: `${telDigitos(c.cliente_telefono) && !pasada ? `<button type="button" data-accion="confirmar-wa" class="${BTN_WA}"><i class="ph-bold ph-whatsapp-logo"></i> Confirmar</button>` : ''}
                <button type="button" data-accion="listo" class="${BTN_SEC}"><i class="ph-bold ph-check"></i> ${pasada ? 'Hecha' : 'Listo'}</button>`
        });
    }

    const ETAPAS = { contactado: 'Contactado', visita_agendada: 'Visita agendada', visita: 'Visitó', en_negociacion: 'En negociación', negociacion: 'En negociación', calificado: 'Calificado' };
    function filaSeguimiento(x) {
        const l = x.lead;
        const tel = telDigitos(l.telefono);
        return item({
            clave: x.clave, icono: 'ph-arrow-bend-up-right', color: 'bg-amber-50 text-amber-600',
            titulo: esc(l.nombre || 'Sin nombre'),
            detalle: `${esc(ETAPAS[String(l.estatus).toLowerCase()] || l.estatus || '')} · último contacto ${esc(hace(Date.now() - x.ult))}`,
            botones: `${tel ? `<button type="button" data-accion="seguir-wa" class="${BTN_WA}"><i class="ph-bold ph-whatsapp-logo"></i> Escribir</button>` : ''}
                <button type="button" data-accion="ficha" class="${BTN_SEC}" title="Ver ficha del cliente"><i class="ph-bold ph-identification-card"></i></button>
                <button type="button" data-accion="listo" class="${BTN_SEC}"><i class="ph-bold ph-check"></i> Listo</button>`
        });
    }

    function filaOportunidad(x) {
        const { lead: l, inm } = x;
        const tel = telDigitos(l.telefono);
        return item({
            clave: x.clave, icono: 'ph-sparkle', color: 'bg-violet-50 text-violet-600',
            titulo: `${esc(inm.titulo || 'Inmueble nuevo')}${inm.precio ? ' · ' + esc(inm.precio) : ''}`,
            detalle: `Puede servirle a <b class="text-gray-700 dark:text-gray-200">${esc(l.nombre || 'tu cliente')}</b>${inm.ubicacion ? ' · ' + esc(inm.ubicacion) : ''}`,
            botones: `${tel ? `<button type="button" data-accion="ofrecer-wa" class="${BTN_WA}"><i class="ph-bold ph-whatsapp-logo"></i> Ofrecer</button>` : ''}
                <button type="button" data-accion="ver-inmueble" class="${BTN_SEC}" title="Ver inmueble"><i class="ph-bold ph-house-line"></i></button>
                <button type="button" data-accion="listo" class="${BTN_SEC}" title="No le interesa / ya se lo envié"><i class="ph-bold ph-x"></i></button>`
        });
    }

    function pintar() {
        const cont = $('hoy-te-toca');
        if (!cont) return;
        const pend = datos.responder.length + datos.visitas.length + datos.seguimientos.length + datos.oportunidades.length;
        const total = Math.max(datos._total || 0, pend);
        const hechas = total - pend;
        const pct = total ? Math.round(100 * hechas / total) : 100;

        cont.innerHTML = `
        <div class="bg-gradient-to-br from-maximus-dark to-[#07362e] rounded-2xl p-4 sm:p-5 text-white shadow-sm">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <p class="text-lg sm:text-xl font-extrabold tracking-tight flex items-center gap-2"><i class="ph-fill ph-lightning text-emerald-300"></i> Hoy te toca</p>
                    <p class="text-xs text-emerald-100/80">${pend ? `Tienes ${pend} ${pend === 1 ? 'tarea pendiente' : 'tareas pendientes'}. Empieza por responder: cada minuto cuenta.` : '¡Todo al día! Aprovecha para captar o mover tu cartera.'}</p>
                </div>
                <div class="flex items-center gap-3">
                    <div class="min-w-[150px]">
                        <div class="flex justify-between text-[11px] font-bold text-emerald-100 mb-1"><span>${hechas} de ${total} hechas</span><span>${pct}%</span></div>
                        <div class="h-2 rounded-full bg-white/15 overflow-hidden"><div class="h-full rounded-full bg-emerald-400 transition-all" style="width:${pct}%"></div></div>
                    </div>
                    <button type="button" data-accion="tour" class="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-[12px] font-bold flex items-center gap-1.5 cursor-pointer" title="Ver el recorrido del panel"><i class="ph-bold ph-compass"></i> <span class="hidden sm:inline">Recorrido</span></button>
                    <button type="button" data-accion="refrescar" class="h-9 w-9 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer" title="Actualizar" aria-label="Actualizar"><i class="ph-bold ph-arrows-clockwise"></i></button>
                </div>
            </div>
        </div>
        <div class="grid grid-cols-1 xl:grid-cols-2 gap-3 sm:gap-4">
            ${bloque('responder', 'Responder ya', 'ph-chat-circle-dots', datos.responder, filaResponder, 'Nadie espera respuesta.', 'view-bandeja-leads')}
            ${bloque('visitas', 'Visitas de hoy', 'ph-calendar-check', datos.visitas, filaVisita, 'No tienes visitas hoy.', 'view-agenda')}
            ${bloque('seguimientos', 'Seguimientos pendientes', 'ph-arrow-bend-up-right', datos.seguimientos, filaSeguimiento, `Todos tus clientes activos tuvieron contacto en los últimos ${DIAS_SEGUIMIENTO} días.`, 'view-mis-clientes')}
            ${bloque('oportunidades', 'Inmuebles nuevos para tus clientes', 'ph-sparkle', datos.oportunidades, filaOportunidad, 'Sin coincidencias nuevas esta semana.', null)}
        </div>`;
    }

    // ---------- Acciones ----------
    function buscar(clave) {
        for (const k of ['responder', 'visitas', 'seguimientos', 'oportunidades']) {
            const x = datos[k].find(i => i.clave === clave);
            if (x) return { tipo: k, x };
        }
        return null;
    }
    function quitar(clave) {
        marcarHecho(clave);
        for (const k of ['responder', 'visitas', 'seguimientos', 'oportunidades']) datos[k] = datos[k].filter(i => i.clave !== clave);
        pintar();
    }
    const abrirWA = (tel, msg) => window.open(`https://wa.me/${telDigitos(tel)}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
    async function bitacora(leadId, tipo, titulo, descripcion) {
        try { if (window.LeadService) await LeadService.addActividad(leadId, { tipo, titulo, descripcion, autor: nombreAsesor() }); } catch (_) {}
    }
    function urlInmueble(inm) {
        return window.location.origin + '/property-detail.html?id=' + encodeURIComponent(inm.id);
    }

    async function accion(btn) {
        const tipoAccion = btn.getAttribute('data-accion');
        if (tipoAccion === 'refrescar') return cargar(true);
        if (tipoAccion === 'tour') { if (window.TourAsesor) TourAsesor.iniciar(true); return; }
        const li = btn.closest('[data-clave]');
        const enc = li && buscar(li.getAttribute('data-clave'));
        if (!enc) return;
        const { x } = enc;
        const yo = nombreAsesor();

        if (tipoAccion === 'responder-wa') {
            const l = x.lead;
            const sobre = l.inmueble_interes_titulo ? ` sobre ${l.inmueble_interes_titulo}` : '';
            abrirWA(l.telefono, `Hola ${primerNombre(l.nombre)} 👋 Te saluda ${yo}, de MAXIMUS Inmobiliaria. Recibí tu consulta${sobre}. ¿Te puedo ayudar con más información o agendar una visita?`);
            quitar(x.clave);
            await bitacora(l.id, 'whatsapp', 'WhatsApp enviado', 'Primera respuesta desde «Hoy te toca».');
            try { if (window.BandejaLeads) BandejaLeads.refrescar(); } catch (_) {}
            return;
        }
        if (tipoAccion === 'confirmar-wa') {
            const c = x.cita;
            const hh = String(x.dt.getHours()).padStart(2, '0') + ':' + String(x.dt.getMinutes()).padStart(2, '0');
            const titulo = c.inmueble_titulo || String(c.titulo || 'el inmueble').replace(/^Visita Guiada:\s*/i, '');
            abrirWA(c.cliente_telefono, `Hola ${primerNombre(c.cliente_nombre)}, te escribe ${yo} de MAXIMUS para confirmar nuestra visita de hoy a "${titulo}" a las ${hh}. ¿Te sigue funcionando?`);
            quitar(x.clave);
            if (c.lead_id) await bitacora(c.lead_id, 'whatsapp', 'Visita confirmada', `Confirmación por WhatsApp de la visita de las ${hh}.`);
            return;
        }
        if (tipoAccion === 'seguir-wa') {
            const l = x.lead;
            abrirWA(l.telefono, `Hola ${primerNombre(l.nombre)}, ¿cómo estás? Te escribe ${yo} de MAXIMUS. Quería saber cómo vas con tu búsqueda y si te muestro algunas opciones nuevas que entraron esta semana.`);
            quitar(x.clave);
            await bitacora(l.id, 'whatsapp', 'Seguimiento', 'Seguimiento por WhatsApp desde «Hoy te toca».');
            return;
        }
        if (tipoAccion === 'ofrecer-wa') {
            const { lead: l, inm } = x;
            abrirWA(l.telefono, `Hola ${primerNombre(l.nombre)} 👋 Te escribe ${yo} de MAXIMUS. Acaba de entrar este inmueble que encaja con lo que buscas: ${inm.titulo || ''}${inm.precio ? ' (' + inm.precio + ')' : ''}.\n${urlInmueble(inm)}\n¿Te gustaría verlo?`);
            quitar(x.clave);
            await bitacora(l.id, 'whatsapp', 'Inmueble ofrecido', `Se le ofreció «${inm.titulo || inm.id}» desde «Hoy te toca».`);
            return;
        }
        if (tipoAccion === 'ver-inmueble') {
            if (typeof abrirDetalleInmuebleAirbnb === 'function') abrirDetalleInmuebleAirbnb(x.inm.id);
            else window.open(urlInmueble(x.inm), '_blank', 'noopener');
            return;
        }
        if (tipoAccion === 'ficha') {
            if (typeof activateTab === 'function') activateTab('view-mis-clientes', true);
            if (typeof abrirModalFichaCliente360 === 'function') setTimeout(() => abrirModalFichaCliente360(x.lead.id), 150);
            return;
        }
        if (tipoAccion === 'listo') {
            quitar(x.clave);
            if (enc.tipo === 'responder') {
                try { await LeadService.marcarRespondido(x.lead.id); } catch (_) {}
                try { if (window.BandejaLeads) BandejaLeads.refrescar(); } catch (_) {}
            } else if (enc.tipo === 'seguimientos') {
                await bitacora(x.lead.id, 'nota', 'Seguimiento hecho', 'Marcado como hecho desde «Hoy te toca».');
            }
        }
    }

    function enlazar() {
        const cont = $('hoy-te-toca');
        if (!cont || cont._enlazado) return;
        cont._enlazado = true;
        cont.addEventListener('click', (e) => {
            const ir = e.target.closest('[data-ir]');
            if (ir) { if (typeof activateTab === 'function') activateTab(ir.getAttribute('data-ir'), true); return; }
            const btn = e.target.closest('button[data-accion]');
            if (btn) accion(btn);
        });
    }

    async function cargar(forzar) {
        const cont = $('hoy-te-toca');
        if (!cont) return;
        if (!esEquipo()) { cont.classList.add('hidden'); return; }
        cont.classList.remove('hidden');
        enlazar();
        if (cargando) return;
        if (!cont.dataset.listo || forzar) {
            cont.innerHTML = '<div class="bg-white dark:bg-[#0A1F1B] rounded-2xl border border-gray-100 dark:border-emerald-950/60 p-6 text-center text-sm text-gray-400"><i class="ph ph-spinner animate-spin"></i> Preparando tu día…</div>';
        }
        cargando = true;
        try { await calcular(); } catch (e) { console.warn('Hoy te toca:', e); }
        finally { cargando = false; }
        cont.dataset.listo = '1';
        pintar();
    }

    window.HoyTeToca = { cargar };
})();
