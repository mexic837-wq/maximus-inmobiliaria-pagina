/**
 * MAXIMUS · Recorrido guiado del panel para asesores (primer ingreso).
 *
 * Sale una sola vez por navegador (clave maximus_tour_asesor_v1) cuando un miembro del equipo
 * abre el panel. Se puede repetir con el botón «Recorrido» de «Hoy te toca» o con
 * TourAsesor.iniciar(true). Si un paso señala algo que no se ve (p. ej. el menú en el móvil),
 * la tarjeta sale centrada sin resaltar nada.
 * Estilos en línea: no depende de clases nuevas de Tailwind.
 */
(function () {
    'use strict';

    const CLAVE = 'maximus_tour_asesor_v1';

    const PASOS = [
        {
            sel: '#hoy-te-toca > div:first-child',
            titulo: 'Tu día empieza aquí',
            texto: '«Hoy te toca» junta lo que debes hacer hoy: clientes por responder, visitas, seguimientos y inmuebles nuevos que le sirven a tus clientes. Cada tarea tiene su botón de WhatsApp con el mensaje listo.'
        },
        {
            sel: '#nav-bandeja-leads',
            titulo: 'Bandeja de leads',
            texto: 'Cada consulta nueva llega aquí con un cronómetro. Regla del equipo: responder en menos de 5 minutos. Si pasan 5 y 30 minutos sin respuesta, te llega un aviso por WhatsApp.'
        },
        {
            sel: '#nav-mis-clientes',
            titulo: 'Mis clientes',
            texto: 'Tu cartera. Registra aquí a todo cliente, aunque te haya llegado por fuera, y anota cada llamada o visita: así el sistema te recuerda los seguimientos.'
        },
        {
            sel: '[data-target="view-colecciones"].nav-link',
            titulo: 'Colecciones para clientes',
            texto: 'En vez de mandar fotos sueltas, arma una colección y envía el enlace o el QR. El cliente marca «Me interesa» y tú ves qué le gustó y cuándo la abrió.'
        },
        {
            sel: '[data-target="view-agenda"].nav-link',
            titulo: 'Agenda de visitas',
            texto: 'Todas tus visitas ordenadas por día. Agenda desde la ficha del cliente y confirma por WhatsApp el mismo día.'
        },
        {
            sel: '#nav-tablero-equipo',
            titulo: 'Tablero del equipo',
            texto: 'El ranking de la semana: respuestas rápidas, visitas, colecciones y cierres. Solo cuenta lo que registras en el panel, así que regístralo todo.'
        },
        {
            sel: '[data-target="view-tutoriales"].nav-link',
            titulo: 'Material informativo',
            texto: 'Guías, formatos y videos cortos del equipo. Si tienes dudas sobre cómo usar algo, empieza por aquí.'
        },
        {
            sel: null,
            titulo: '¡Listo para trabajar!',
            texto: 'Tu rutina: abre el panel en la mañana, vacía «Hoy te toca» y registra cada cierre. Puedes repetir este recorrido con el botón «Recorrido».'
        }
    ];

    let paso = 0;
    let capa = null, foco = null, tarjeta = null, reloj = null;

    function visible(el) {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    }

    function crear() {
        capa = document.createElement('div');
        capa.setAttribute('role', 'dialog');
        capa.setAttribute('aria-modal', 'true');
        capa.style.cssText = 'position:fixed;inset:0;z-index:9998;';
        capa.addEventListener('click', (e) => { if (e.target === capa) cerrar(); });

        foco = document.createElement('div');
        foco.style.cssText = 'position:fixed;border-radius:16px;box-shadow:0 0 0 9999px rgba(4,30,26,.62);transition:all .25s ease;pointer-events:none;z-index:9999;outline:3px solid #10B981;outline-offset:2px;';

        tarjeta = document.createElement('div');
        tarjeta.style.cssText = 'position:fixed;z-index:10000;width:min(340px,calc(100vw - 32px));background:#fff;color:#111827;border-radius:18px;padding:18px;box-shadow:0 20px 50px -10px rgba(0,0,0,.35);font-family:inherit;transition:top .25s ease,left .25s ease;';

        document.body.append(capa, foco, tarjeta);
        window.addEventListener('resize', posicionar);
        document.addEventListener('keydown', teclas);
        // El contenido resaltado puede terminar de cargar después (Hoy te toca): reajustar
        reloj = setInterval(posicionar, 500);
    }

    function teclas(e) {
        if (e.key === 'Escape') cerrar();
        if (e.key === 'ArrowRight' || e.key === 'Enter') ir(1);
        if (e.key === 'ArrowLeft') ir(-1);
    }

    function pintar() {
        const p = PASOS[paso];
        const ultimo = paso === PASOS.length - 1;
        tarjeta.innerHTML = `
            <p style="margin:0 0 4px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#10B981">Paso ${paso + 1} de ${PASOS.length}</p>
            <p style="margin:0 0 6px;font-size:17px;font-weight:800;color:#0B4A3F">${p.titulo}</p>
            <p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#4B5563">${p.texto}</p>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                <button type="button" data-t="saltar" style="background:none;border:0;color:#9CA3AF;font-size:12px;font-weight:700;cursor:pointer;padding:6px 0">${ultimo ? '' : 'Saltar recorrido'}</button>
                <div style="display:flex;gap:6px">
                    ${paso > 0 ? '<button type="button" data-t="atras" style="height:36px;padding:0 14px;border-radius:10px;border:1px solid #E5E7EB;background:#fff;color:#374151;font-size:13px;font-weight:700;cursor:pointer">Atrás</button>' : ''}
                    <button type="button" data-t="siguiente" style="height:36px;padding:0 16px;border-radius:10px;border:0;background:#0B4A3F;color:#fff;font-size:13px;font-weight:700;cursor:pointer">${ultimo ? 'Empezar' : 'Siguiente'}</button>
                </div>
            </div>`;
        tarjeta.querySelector('[data-t="siguiente"]').onclick = () => ir(1);
        const atras = tarjeta.querySelector('[data-t="atras"]');
        if (atras) atras.onclick = () => ir(-1);
        tarjeta.querySelector('[data-t="saltar"]').onclick = cerrar;
        const el = p.sel ? document.querySelector(p.sel) : null;
        if (visible(el)) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        posicionar();
        tarjeta.querySelector('[data-t="siguiente"]').focus();
    }

    function posicionar() {
        if (!tarjeta) return;
        const p = PASOS[paso];
        const el = p.sel ? document.querySelector(p.sel) : null;
        const vw = window.innerWidth, vh = window.innerHeight;
        if (!visible(el)) {
            foco.style.cssText += ';top:50%;left:50%;width:0;height:0;';
            tarjeta.style.top = Math.max(16, (vh - tarjeta.offsetHeight) / 2) + 'px';
            tarjeta.style.left = Math.max(16, (vw - tarjeta.offsetWidth) / 2) + 'px';
            return;
        }
        const r = el.getBoundingClientRect();
        const pad = 6;
        // Un bloque muy alto (Hoy te toca) se resalta solo en su parte visible
        const alto = Math.min(r.height, vh - Math.max(r.top, 8) - 16);
        Object.assign(foco.style, {
            top: (Math.max(r.top, 8) - pad) + 'px', left: (r.left - pad) + 'px',
            width: (r.width + pad * 2) + 'px', height: (alto + pad * 2) + 'px'
        });
        const tw = tarjeta.offsetWidth, th = tarjeta.offsetHeight;
        let top, left;
        if (r.right + 16 + tw < vw && r.width < vw / 2) {          // a la derecha (menú lateral)
            left = r.right + 16; top = Math.min(Math.max(16, r.top), vh - th - 16);
        } else if (Math.max(r.top, 8) + alto + 16 + th < vh) {     // debajo
            top = Math.max(r.top, 8) + alto + 16; left = Math.min(Math.max(16, r.left), vw - tw - 16);
        } else {                                                    // encima o centrada
            top = Math.max(16, r.top - th - 16); left = Math.min(Math.max(16, r.left), vw - tw - 16);
        }
        tarjeta.style.top = top + 'px';
        tarjeta.style.left = left + 'px';
    }

    function ir(d) {
        const n = paso + d;
        if (n < 0) return;
        if (n >= PASOS.length) return cerrar();
        paso = n;
        pintar();
    }

    function cerrar() {
        try { localStorage.setItem(CLAVE, new Date().toISOString()); } catch (_) {}
        clearInterval(reloj);
        window.removeEventListener('resize', posicionar);
        document.removeEventListener('keydown', teclas);
        [capa, foco, tarjeta].forEach(n => n && n.remove());
        capa = foco = tarjeta = null;
    }

    function esEquipo() {
        try {
            const u = typeof getUsuarioActualCRM === 'function' ? getUsuarioActualCRM() : null;
            const r = String((u && (u.role || u.rol)) || '').toLowerCase();
            return !!u && r !== 'cliente' && r !== 'usuario' && r !== '';
        } catch (_) { return false; }
    }

    function iniciar(forzar) {
        if (tarjeta) return;
        if (!forzar) {
            let visto = null;
            try { visto = localStorage.getItem(CLAVE); } catch (_) {}
            if (visto || !esEquipo()) return;
            const res = document.getElementById('view-resumen');
            if (!res || !res.classList.contains('active')) return;
        }
        if (typeof activateTab === 'function') {
            const res = document.getElementById('view-resumen');
            if (res && !res.classList.contains('active')) activateTab('view-resumen', false);
        }
        paso = 0;
        crear();
        pintar();
    }

    window.TourAsesor = { iniciar };
    window.addEventListener('load', () => setTimeout(() => iniciar(false), 3000));
})();
