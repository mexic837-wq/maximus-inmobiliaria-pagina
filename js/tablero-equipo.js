/**
 * MAXIMUS · Tablero semanal del equipo (vista view-tablero-equipo, solo equipo).
 *
 * Ranking de asesores por actividad del periodo (esta semana, la pasada o el mes), con datos
 * de la función SQL tablero_equipo() (sql/migration-tablero-equipo.sql). Solo cuenta
 * actividad: no muestra montos ni datos de clientes.
 *
 * Puntos: cierre 10 · visita 3 · colección 2 · respuesta en < 5 min 2 · contacto registrado 1.
 * «Copiar para WhatsApp» arma el resumen para pegarlo en el grupo del equipo.
 */
(function () {
    'use strict';

    const PUNTOS = { cierres: 10, visitas: 3, colecciones: 2, resp_5min: 2, contactos: 1 };
    let periodo = 'semana';
    let filas = [];
    let cargando = false;

    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    // ---------- Periodos ----------
    function lunes(d) {
        const x = new Date(d); x.setHours(0, 0, 0, 0);
        const dia = (x.getDay() + 6) % 7;            // lunes = 0
        x.setDate(x.getDate() - dia);
        return x;
    }
    function rango(p) {
        const hoy = new Date();
        if (p === 'pasada') {
            const fin = lunes(hoy);
            const ini = new Date(fin); ini.setDate(ini.getDate() - 7);
            return { ini, fin, texto: 'la semana pasada' };
        }
        if (p === 'mes') {
            const ini = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
            const fin = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1);
            return { ini, fin, texto: 'este mes' };
        }
        const ini = lunes(hoy);
        const fin = new Date(ini); fin.setDate(fin.getDate() + 7);
        return { ini, fin, texto: 'esta semana' };
    }
    const fechaCorta = (d) => d.toLocaleDateString('es-VE', { day: 'numeric', month: 'short' });

    // ---------- Datos ----------
    const puntos = (f) => Object.keys(PUNTOS).reduce((s, k) => s + (Number(f[k]) || 0) * PUNTOS[k], 0);

    async function traer() {
        const sb = (typeof getSupabase === 'function') ? getSupabase() : null;
        if (!sb) return { error: 'sin-conexion' };
        const { ini, fin } = rango(periodo);
        const r = await sb.rpc('tablero_equipo', { p_desde: ini.toISOString(), p_hasta: fin.toISOString() });
        if (r.error) {
            const msg = String(r.error.message || '');
            // Solo «falta el SQL» si la función no existe; cualquier otro error se muestra tal cual
            if (r.error.code === 'PGRST202' || /function public.tablero_equipo.*does not exist|Could not find the function public.tablero_equipo/i.test(msg)) return { error: 'sin-sql' };
            if (/Solo el equipo/i.test(msg) || r.error.code === '42501') return { error: 'sin-permiso' };
            return { error: msg || 'error' };
        }
        return { data: (r.data || []).map(f => ({ ...f, puntos: puntos(f) })) };
    }

    // ---------- Pintar ----------
    const MEDALLAS = ['🥇', '🥈', '🥉'];

    function avatar(f) {
        const ini = String(f.nombre || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0] || '').join('').toUpperCase();
        return f.avatar_url
            ? `<img src="${esc(f.avatar_url)}" alt="" class="w-9 h-9 rounded-full object-cover shrink-0" loading="lazy">`
            : `<span class="w-9 h-9 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold flex items-center justify-center shrink-0">${esc(ini)}</span>`;
    }

    function celda(v, extra) {
        return `<td class="px-2 py-2.5 text-center text-[13px] font-bold ${v ? 'text-gray-800 dark:text-gray-100' : 'text-gray-300 dark:text-gray-600'} ${extra || ''}">${v}</td>`;
    }

    function pintarAviso(tipo) {
        const cont = $('tablero-contenido');
        if (!cont) return;
        const textos = {
            'sin-sql': ['Falta activar el tablero', 'El administrador debe ejecutar sql/migration-tablero-equipo.sql en Supabase.'],
            'sin-permiso': ['Inicia sesión con tu cuenta del equipo', 'El tablero solo se ve con una sesión real de asesor o administrador.'],
            'sin-conexion': ['Sin conexión con la base de datos', 'Revisa tu conexión y pulsa Actualizar.']
        };
        const [t, d] = textos[tipo] || ['No se pudo cargar el tablero', 'Detalle para el administrador: ' + tipo];
        cont.innerHTML = `<div class="bg-white dark:bg-[#0A1F1B] rounded-3xl border border-gray-100 dark:border-emerald-950/60 p-10 text-center">
            <div class="w-14 h-14 mx-auto rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-2xl"><i class="ph-fill ph-warning-circle"></i></div>
            <p class="mt-3 text-lg font-extrabold text-maximus-dark dark:text-white">${esc(t)}</p>
            <p class="text-sm text-gray-500 dark:text-gray-400">${esc(d)}</p></div>`;
    }

    function pintar() {
        const cont = $('tablero-contenido');
        if (!cont) return;
        const { ini, fin } = rango(periodo);
        const finVis = new Date(Math.min(fin.getTime() - 1, Date.now()));
        const sub = $('tablero-subtitulo');
        if (sub) sub.textContent = `Del ${fechaCorta(ini)} al ${fechaCorta(finVis)} · se actualiza solo con lo que registras en el panel`;

        const orden = [...filas].sort((a, b) => b.puntos - a.puntos || b.cierres - a.cierres || String(a.nombre).localeCompare(String(b.nombre)));
        const tot = orden.reduce((s, f) => {
            ['leads', 'resp_5min', 'contactos', 'visitas', 'colecciones', 'cierres'].forEach(k => { s[k] = (s[k] || 0) + (Number(f[k]) || 0); });
            return s;
        }, {});
        const pct5 = tot.leads ? Math.round(100 * tot.resp_5min / tot.leads) + '%' : '–';

        const kpi = (valor, etiqueta, icono) => `
            <div class="bg-white dark:bg-[#0A1F1B] rounded-2xl p-4 border border-gray-100 dark:border-emerald-950/60 shadow-sm">
                <p class="text-2xl sm:text-3xl font-extrabold text-maximus-dark dark:text-white leading-none">${valor}</p>
                <p class="mt-1.5 text-xs text-gray-500 flex items-center gap-1"><i class="ph-bold ${icono} text-emerald-600"></i> ${etiqueta}</p>
            </div>`;

        const yo = orden.findIndex(f => f.es_yo);
        const miPuesto = yo >= 0 ? `<p class="text-xs font-bold text-emerald-700 dark:text-emerald-400">Vas en el puesto ${yo + 1} de ${orden.length} con ${orden[yo].puntos} puntos.</p>` : '';

        cont.innerHTML = `
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
            ${kpi(tot.leads || 0, 'Leads nuevos del equipo', 'ph-user-plus')}
            ${kpi(pct5, 'Respondidos en &lt; 5 min', 'ph-timer')}
            ${kpi(tot.visitas || 0, 'Visitas', 'ph-calendar-check')}
            ${kpi(tot.cierres || 0, 'Cierres', 'ph-handshake')}
        </div>

        <div class="bg-white dark:bg-[#0A1F1B] rounded-2xl border border-gray-100 dark:border-emerald-950/60 shadow-sm overflow-hidden">
            <div class="px-4 pt-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <p class="text-sm font-extrabold text-maximus-dark dark:text-white flex items-center gap-2"><i class="ph-fill ph-trophy text-amber-500"></i> Ranking</p>
                ${miPuesto}
            </div>
            ${orden.length ? `
            <div class="overflow-x-auto">
            <table class="w-full min-w-[640px]">
                <thead>
                    <tr class="text-[11px] uppercase tracking-wide text-gray-400 whitespace-nowrap">
                        <th class="px-3 py-2 text-left font-bold">Asesor</th>
                        <th class="px-2 py-2 font-bold" title="Clientes nuevos asignados">Leads</th>
                        <th class="px-2 py-2 font-bold" title="Respondidos en menos de 5 minutos">&lt; 5 min</th>
                        <th class="px-2 py-2 font-bold" title="Tiempo típico de primera respuesta">Respuesta</th>
                        <th class="px-2 py-2 font-bold" title="Llamadas, WhatsApp y notas en la bitácora">Contactos</th>
                        <th class="px-2 py-2 font-bold">Visitas</th>
                        <th class="px-2 py-2 font-bold">Colecciones</th>
                        <th class="px-2 py-2 font-bold">Cierres</th>
                        <th class="px-3 py-2 font-bold text-right">Puntos</th>
                    </tr>
                </thead>
                <tbody>
                ${orden.map((f, i) => `
                    <tr class="border-t border-gray-100 dark:border-emerald-950/60 ${f.es_yo ? 'bg-emerald-50/70 dark:bg-emerald-950/40' : ''}">
                        <td class="px-3 py-2.5">
                            <div class="flex items-center gap-2.5 min-w-0">
                                <span class="w-6 text-center text-sm font-extrabold text-gray-400 shrink-0">${MEDALLAS[i] && f.puntos > 0 ? MEDALLAS[i] : i + 1}</span>
                                ${avatar(f)}
                                <span class="text-[13px] font-bold text-gray-900 dark:text-white truncate">${esc(f.nombre)}${f.es_yo ? ' <span class="text-[10px] font-bold text-emerald-700">(tú)</span>' : ''}</span>
                            </div>
                        </td>
                        ${celda(f.leads)}
                        ${celda(f.resp_5min)}
                        <td class="px-2 py-2.5 text-center text-[12px] font-semibold ${f.resp_mediana_min == null ? 'text-gray-300 dark:text-gray-600' : Number(f.resp_mediana_min) <= 5 ? 'text-emerald-600' : 'text-amber-600'}">${f.resp_mediana_min == null ? '–' : esc(formatoMin(f.resp_mediana_min))}</td>
                        ${celda(f.contactos)}
                        ${celda(f.visitas)}
                        ${celda(f.colecciones)}
                        ${celda(f.cierres)}
                        <td class="px-3 py-2.5 text-right text-[15px] font-extrabold text-maximus-dark dark:text-white">${f.puntos}</td>
                    </tr>`).join('')}
                </tbody>
            </table>
            </div>` : '<p class="px-4 pb-6 text-sm text-gray-400">No hay asesores activos.</p>'}
            <p class="px-4 py-3 text-[11px] text-gray-400 border-t border-gray-100 dark:border-emerald-950/60">
                Puntos: cierre ${PUNTOS.cierres} · visita ${PUNTOS.visitas} · colección ${PUNTOS.colecciones} · respuesta en menos de 5 min ${PUNTOS.resp_5min} · contacto registrado ${PUNTOS.contactos}.
                Lo que no se registra en el panel no cuenta.
            </p>
        </div>`;
    }

    function formatoMin(m) {
        const v = Number(m);
        if (v < 1) return '< 1 min';
        if (v < 60) return Math.round(v) + ' min';
        const h = v / 60;
        return h < 24 ? (Math.round(h * 10) / 10) + ' h' : Math.round(h / 24) + ' d';
    }

    // ---------- Resumen para WhatsApp ----------
    function resumenTexto() {
        const { texto } = rango(periodo);
        const orden = [...filas].sort((a, b) => b.puntos - a.puntos);
        const tot = (k) => orden.reduce((s, f) => s + (Number(f[k]) || 0), 0);
        const leads = tot('leads');
        const pct = leads ? Math.round(100 * tot('resp_5min') / leads) + '%' : '–';
        const lineas = [
            `🏆 *Tablero MAXIMUS — ${texto}*`,
            '',
            `📥 Leads: ${leads} · ⚡ Respondidos en < 5 min: ${pct}`,
            `🏠 Visitas: ${tot('visitas')} · 📂 Colecciones: ${tot('colecciones')} · 🤝 Cierres: ${tot('cierres')}`,
            ''
        ];
        orden.filter(f => f.puntos > 0).forEach((f, i) => {
            lineas.push(`${MEDALLAS[i] || (i + 1) + '.'} ${f.nombre} — ${f.puntos} pts (${f.visitas} ${f.visitas === 1 ? "visita" : "visitas"}, ${f.cierres} ${f.cierres === 1 ? "cierre" : "cierres"})`);
        });
        if (!orden.some(f => f.puntos > 0)) lineas.push('Aún no hay actividad registrada en el periodo.');
        lineas.push('', '¡A vaciar «Hoy te toca» todos los días! 💪');
        return lineas.join('\n');
    }

    async function copiar() {
        if (!filas.length) return;
        const txt = resumenTexto();
        try {
            await navigator.clipboard.writeText(txt);
            if (typeof mostrarToastNotificacion === 'function') mostrarToastNotificacion('📋 Resumen copiado: pégalo en el grupo del equipo');
        } catch (_) {
            window.prompt('Copia el resumen:', txt);
        }
    }

    // ---------- Carga ----------
    async function cargar() {
        enlazar();
        const cont = $('tablero-contenido');
        if (!cont || cargando) return;
        cargando = true;
        cont.innerHTML = '<p class="text-sm text-gray-400 text-center py-10"><i class="ph ph-spinner animate-spin"></i> Calculando el tablero…</p>';
        document.querySelectorAll('#view-tablero-equipo [data-periodo]').forEach(b => {
            const on = b.getAttribute('data-periodo') === periodo;
            b.classList.toggle('bg-emerald-50', on);
            b.classList.toggle('text-maximus-dark', on);
            b.classList.toggle('text-gray-500', !on);
        });
        let r;
        try { r = await traer(); } catch (e) { r = { error: String(e && e.message || e) }; }
        cargando = false;
        if (r.error) { filas = []; return pintarAviso(r.error); }
        filas = r.data;
        pintar();
    }

    function enlazar() {
        const vista = $('view-tablero-equipo');
        if (!vista || vista._enlazada) return;
        vista._enlazada = true;
        vista.addEventListener('click', (e) => {
            const p = e.target.closest('[data-periodo]');
            if (p) { periodo = p.getAttribute('data-periodo'); cargar(); return; }
            if (e.target.closest('#tablero-refrescar')) cargar();
            if (e.target.closest('#tablero-copiar')) copiar();
        });
    }

    window.TableroEquipo = { cargar };
})();
