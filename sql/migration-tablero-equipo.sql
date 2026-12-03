-- =============================================================================
-- MAXIMUS · TABLERO SEMANAL DEL EQUIPO
-- Fecha: 2026-12-03 · Necesita maximus_es_staff() y maximus_usuario_id() (ya aplicadas).
--
-- tablero_equipo(desde, hasta): una fila por asesor activo con lo que hizo en el periodo.
--   · leads            → clientes nuevos asignados
--   · resp_5min        → de esos, cuántos recibieron respuesta en menos de 5 minutos
--   · resp_mediana_min → tiempo típico de primera respuesta (minutos)
--   · contactos        → llamadas, WhatsApp, correos, notas… registrados en la bitácora
--   · visitas          → citas del periodo (sin las canceladas)
--   · colecciones      → colecciones enviadas o creadas
--   · cierres          → cierres registrados (solo el número; sin montos)
--   · es_yo            → la fila del usuario que consulta
--
-- Solo para el equipo (admin, asesores, agentes). No expone dinero, teléfonos ni
-- datos de clientes: cada asesor puede ver el ranking sin ver la cartera de otros.
-- Se puede ejecutar más de una vez.
-- Las comparaciones de ids van como texto: en producción citas.lead_id y otras son TEXT.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.tablero_equipo(p_desde timestamptz, p_hasta timestamptz)
RETURNS TABLE (
    asesor_id        uuid,
    nombre           text,
    avatar_url       text,
    rol              text,
    leads            int,
    resp_5min        int,
    resp_mediana_min numeric,
    contactos        int,
    visitas          int,
    colecciones      int,
    cierres          int,
    es_yo            boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
    IF NOT public.maximus_es_staff() THEN
        RAISE EXCEPTION 'Solo el equipo MAXIMUS puede ver el tablero';
    END IF;

    RETURN QUERY
    WITH equipo AS (
        SELECT u.id, u.id::text AS idt, COALESCE(NULLIF(trim(u.nombre_completo), ''), u.email) AS nombre,
               u.avatar_url, u.rol, lower(u.email) AS email
        FROM public.usuarios u
        WHERE u.rol IN ('admin', 'asesor_maximus', 'asesor_externo', 'agente')
          AND COALESCE(u.activo, true)
    ),
    mis_leads AS (   -- todos los leads de cada asesor (para contactos y visitas)
        SELECT e.id AS asesor, l.id::text AS lead_id, l.created_at, l.primera_respuesta_at
        FROM equipo e
        JOIN public.leads l ON (l.agente_id::text = e.idt OR l.asesor_id::text = e.idt)
    ),
    l_agg AS (
        SELECT asesor,
               count(*) FILTER (WHERE created_at >= p_desde AND created_at < p_hasta)::int AS leads,
               count(*) FILTER (WHERE created_at >= p_desde AND created_at < p_hasta
                                  AND primera_respuesta_at IS NOT NULL
                                  AND primera_respuesta_at - created_at <= interval '5 minutes')::int AS resp_5min,
               round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM primera_respuesta_at - created_at) / 60)
                      FILTER (WHERE created_at >= p_desde AND created_at < p_hasta
                                AND primera_respuesta_at >= created_at))::numeric, 1) AS mediana
        FROM mis_leads GROUP BY asesor
    ),
    a_agg AS (
        SELECT ml.asesor, count(*)::int AS contactos
        FROM mis_leads ml
        JOIN public.lead_actividades a ON a.lead_id::text = ml.lead_id
        WHERE a.created_at >= p_desde AND a.created_at < p_hasta
        GROUP BY ml.asesor
    ),
    c_agg AS (
        SELECT e.id AS asesor, count(DISTINCT c.id)::int AS visitas
        FROM equipo e
        JOIN public.citas c ON (
              c.agente_id::text = e.idt
           OR c.lead_id::text IN (SELECT ml.lead_id FROM mis_leads ml WHERE ml.asesor = e.id)
           OR (c.agente_id IS NULL AND c.lead_id IS NULL AND lower(COALESCE(c.asesor_nombre, '')) = lower(e.nombre)))
        WHERE c.fecha::date >= p_desde::date AND c.fecha::date < p_hasta::date
          AND COALESCE(c.estado, '') NOT ILIKE 'cancel%'
        GROUP BY e.id
    ),
    v_agg AS (
        SELECT e.id AS asesor, count(*)::int AS colecciones
        FROM equipo e
        JOIN public.colecciones_vip v ON (v.asesor_id::text = e.idt OR v.creado_por::text = e.idt
                                          OR lower(COALESCE(v.asesor_email, '')) = e.email)
        WHERE COALESCE(v.enviada_at, v.created_at) >= p_desde AND COALESCE(v.enviada_at, v.created_at) < p_hasta
        GROUP BY e.id
    ),
    z_agg AS (
        SELECT z.asesor_id::text AS asesor, count(*)::int AS cierres
        FROM public.cierres_ventas z
        WHERE z.fecha_cierre::date >= p_desde::date AND z.fecha_cierre::date < p_hasta::date
        GROUP BY z.asesor_id
    )
    SELECT e.id, e.nombre, e.avatar_url, e.rol,
           COALESCE(l.leads, 0), COALESCE(l.resp_5min, 0), l.mediana,
           COALESCE(a.contactos, 0), COALESCE(c.visitas, 0), COALESCE(v.colecciones, 0), COALESCE(z.cierres, 0),
           e.id = public.maximus_usuario_id()
    FROM equipo e
    LEFT JOIN l_agg l ON l.asesor = e.id
    LEFT JOIN a_agg a ON a.asesor = e.id
    LEFT JOIN c_agg c ON c.asesor = e.id
    LEFT JOIN v_agg v ON v.asesor = e.id
    LEFT JOIN z_agg z ON z.asesor = e.idt;
END;
$$;

REVOKE ALL ON FUNCTION public.tablero_equipo(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tablero_equipo(timestamptz, timestamptz) TO authenticated;
