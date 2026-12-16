"use client";

/**
 * AppointmentDrawer.jsx
 * Panel lateral derecho con información completa de una reserva.
 * Reemplaza al popup flotante draggable (que queda comentado en calendario/page.jsx).
 *
 * ESTRUCTURA: todo vive en UNA sola función React (AppointmentDrawer). El
 * formulario usa la estructura clásica de React: un useState por campo, con
 * cada input amarrado directo — value={nombre} onChange={(e) => setNombre(e.target.value)} —
 * sin objetos de formulario intermedios. Los datos viajan al padre al momento
 * de agendar:
 *   - onConfirmar(datos) / onActualizar(datos): reciben todo el formulario.
 *   - onCambiarEstado(estado, { tipoDocumento }).
 * El prop popupForm llega SOLO como valores iniciales (el padre lo arma al
 * abrir el drawer); el padre ya no recibe cambios en vivo.
 *
 * Props:
 *   - reserva: objeto reserva del backend (resource del evento)
 *   - start: Date
 *   - end: Date
 *   - mode: 'view' | 'create' | 'edit'
 *   - onClose: () => void
 *   - onConfirmar: (datos) => Promise<void>
 *   - onActualizar: (datos) => Promise<void>
 *   - onCambiarEstado: (estado, formulario) => Promise<void>
 *   - onEliminar: () => Promise<void>
 *   - onBloquear: (motivo) => Promise<void>
 *   - onVerFichaClinica: (reserva) => Promise<void>
 *   - listaProfesionales: array
 *   - id_profesional: string
 *   - selectionDraft: { start, end, profesional }
 *   - popupForm: valores INICIALES del formulario (el padre los arma al abrir)
 *   - actualizarHora: (campo, hora) => void
 *   - actualizarFecha: (fecha) => void
 *   - formatHora: (date) => string
 *   - formatFecha: (date) => string
 *   - formatFechaLarga: (date) => string
 */

import { fetchConCarga as fetch } from "@/lib/fetchConCarga";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { StatusBadge } from "@/Componentes/StatusBadge";
import { AvatarInitials } from "@/Componentes/AvatarInitials";
import { RutInput } from "@/Componentes/RutInput";
import { PhoneInput } from "@/Componentes/PhoneInput";
import { RutDisplay } from "@/Componentes/RutDisplay";
import { RecordatorioPaciente } from "@/Componentes/RecordatorioPaciente";
import { getStateTokens } from "@/lib/designTokens";
import { useRouter } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { canAccessFichasClinicas, getDashboardRoleFromUser } from "@/lib/dashboard-access";
import { Calendar } from "@/components/ui/calendar";
import { es } from "date-fns/locale";
import { format } from "date-fns";
import {ComboboxBasic} from "@/Componentes/combobox";

export function AppointmentDrawer({
  reserva,
  start,
  end,
  mode = "view",
  onClose,
  onConfirmar,
  onActualizar,
  onCambiarEstado,
  onEliminar,
  onBloquear,
  onVerFichaClinica,
  cargandoFichaClinica = false,
  listaProfesionales = [],
  // listaPrestaciones: array de servicios del sistema para el dropdown de tipo de consulta.
  // Se obtiene del endpoint GET /serviciosProfesionales/seleccionarTodosServiciosProfesionales
  // y se pasa desde calendario/page.jsx.
  listaPrestaciones = [],
  listaTarifasProfesional = [],
  id_profesional,
  selectionDraft,
  // popupForm ya NO es el estado del formulario: son los valores con los que
  // el formulario arranca cada vez que el drawer se abre.
  popupForm = { nombrePaciente: "", apellidoPaciente: "", rut: "", tipoDocumento: "rut", paisDocumento: "", telefono: "", email: "", comentario: "", motivoBloqueo: "", prestacion: "", modalidad: "presencial", fechasRepeticion: [], confirmacionFechasRepeticion: false },
  actualizarHora,
  actualizarFecha,
  formatHora,
  formatFechaLarga,
  // Rango horario permitido por la agenda, en horas (ej: 8 y 23). Viene de
  // calendario/page.jsx para que el selector de hora apague las opciones que
  // igual serian rechazadas. Sin estas props no se restringe nada.
  horaMinima,
  horaMaxima,
}) {
  // ─── Constantes ───────────────────────────────────────────────────────────────

  const ACCIONES_ESTADO = [
    { valor: "confirmada", etiqueta: "Confirmar" },
    { valor: "asiste", etiqueta: "Asiste" },
    { valor: "no asiste", etiqueta: "No asiste" },
    { valor: "finalizado", etiqueta: "Finalizar" },
    { valor: "anulada", etiqueta: "Anular" },
  ];

  // Catálogo de pacientes para el selector por nombre (se carga del backend
  // al abrir el formulario; ver el efecto de carga más abajo).
  const [pacienteData, setPacienteData] = useState([]);
  // Nombre elegido en el selector de paciente (controlado; null = vacío).
  const [pacienteSeleccionado, setPacienteSeleccionado] = useState(null);

  const TODOS_LOS_MINUTOS = Array.from({ length: 60 }, (_, m) => m);

  // ─── Ayudas puras ─────────────────────────────────────────────────────────────

  const dosDigitos = (n) => String(n).padStart(2, "0");

  function partesDesde24(valor24) {
    const [h, m] = String(valor24 ?? "").split(":").map(Number);
    if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return { hora: h, minuto: m };
  }

  function getEstadoActionStyle(estado) {
    const token = getStateTokens(estado);

    return {
      backgroundColor: token.bg,
      color: token.text,
      border: `1px solid ${token.border}`,
      borderLeft: `4px solid ${token.accent}`,
      boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.55)",
    };
  }

  const formatLocal = (d) => {
    if (!d) return "";
    try {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    } catch {
      return "";
    }
  };

  const formatTimeVal = (d) => {
    if (!d) return "";
    try {
      return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    } catch {
      return "";
    }
  };

  // ─── ESTADO: un useState clásico por cada campo del formulario ────────────────
  // Cada uno arranca con el valor que trae popupForm al abrirse el drawer y se
  // cambia únicamente desde el onChange de su input.

  const [nombre, setNombre] = useState(popupForm.nombrePaciente ?? "");
  const [apellido, setApellido] = useState(popupForm.apellidoPaciente ?? "");
  const [rut, setRut] = useState(popupForm.rut ?? "");
  const [tipoDocumento, setTipoDocumento] = useState(popupForm.tipoDocumento || "rut");
  const [paisDocumento, setPaisDocumento] = useState(popupForm.paisDocumento ?? "");
  const [telefono, setTelefono] = useState(popupForm.telefono ?? "");
  const [email, setEmail] = useState(popupForm.email ?? "");
  const [comentario, setComentario] = useState(popupForm.comentario ?? "");
  const [motivoBloqueo, setMotivoBloqueo] = useState(popupForm.motivoBloqueo ?? "");
  const [motivoReserva, setMotivoReserva] = useState(popupForm.motivo_reserva ?? "");
  const [montoReserva, setMontoReserva] = useState(popupForm.monto_reserva ?? "");
  const [fechasRepeticion, setFechasRepeticion] = useState(
    Array.isArray(popupForm.fechasRepeticion) ? popupForm.fechasRepeticion : []
  );
  const [confirmacionFechasRepeticion, setConfirmacionFechasRepeticion] = useState(
    !!popupForm.confirmacionFechasRepeticion
  );

  // Estado general del drawer.
  const [mounted, setMounted] = useState(false);
  const drawerRef = useRef(null);
  const router = useRouter();
  const { user, isLoaded } = useUser();
  const dashboardRole = getDashboardRoleFromUser(user);
  const canSeeFichasClinicas = isLoaded && canAccessFichasClinicas(dashboardRole);

  // Panel de repetición de citas abierto/cerrado.
  const [repetirAbierto, setRepetirAbierto] = useState(false);

  // Búsqueda automática del paciente por RUT.
  const [pacienteCoincidente, setPacienteCoincidente] = useState(null);
  const [buscandoPaciente, setBuscandoPaciente] = useState(false);
  const [errorBusquedaPaciente, setErrorBusquedaPaciente] = useState("");

  // Cada campo numérico del selector de hora es un input independiente con SU
  // PROPIO estado:
  //  - *Abierto: si la lista de opciones de ese input está desplegada.
  //  - *Texto: el texto a medio escribir en ese input (null = mostrar el valor
  //    real; mientras se teclea "14", acá vive el "1" intermedio).

  // ── Inicio: hora ──
  const [inicioHoraAbierto, setInicioHoraAbierto] = useState(false);
  const [inicioHoraTexto, setInicioHoraTexto] = useState(null);
  const inicioHoraCajaRef = useRef(null);
  const inicioHoraListaRef = useRef(null);

  // ── Inicio: minutos ──
  const [inicioMinutoAbierto, setInicioMinutoAbierto] = useState(false);
  const [inicioMinutoTexto, setInicioMinutoTexto] = useState(null);
  const inicioMinutoCajaRef = useRef(null);
  const inicioMinutoListaRef = useRef(null);

  // ── Término: hora ──
  const [terminoHoraAbierto, setTerminoHoraAbierto] = useState(false);
  const [terminoHoraTexto, setTerminoHoraTexto] = useState(null);
  const terminoHoraCajaRef = useRef(null);
  const terminoHoraListaRef = useRef(null);

  // ── Término: minutos ──
  const [terminoMinutoAbierto, setTerminoMinutoAbierto] = useState(false);
  const [terminoMinutoTexto, setTerminoMinutoTexto] = useState(null);
  const terminoMinutoCajaRef = useRef(null);
  const terminoMinutoListaRef = useRef(null);

  // ─── Valores derivados ────────────────────────────────────────────────────────

  // text-[16px] en movil no es capricho: iOS Safari hace zoom automatico al
  // enfocar un input con letra menor a 16px, y ese zoom descuadra el panel.
  // Desde sm vuelve a 13px. h-11 = 44px, el objetivo tactil minimo de Apple.
  const inputClass =
    "h-11 w-full appearance-none rounded-xl border border-slate-200 bg-white px-3.5 text-[16px] sm:text-[13px] text-slate-800 outline-none transition-shadow placeholder:text-slate-400 focus:border-violet-300 focus:ring-4 focus:ring-violet-100/70";
  const labelClass = "block text-[11px] font-medium text-slate-500 mb-1.5";
  const selectClass = `${inputClass} cursor-pointer pr-8`;

  // Reglas de que horas se pueden elegir. Son las mismas que ya valida
  // calendario/page.jsx; aca solo se usan para apagar las opciones imposibles,
  // que es el punto del cambio: que no se pueda elegir mal, en vez de elegir
  // mal y recibir un error.
  const minutosAgenda = (d) =>
    d instanceof Date && !Number.isNaN(d.getTime()) ? d.getHours() * 60 + d.getMinutes() : null;
  // Defaults (0 y 24) que no restringen: si las props no llegan, se comporta
  // como antes.
  const horaMinimaAgenda = horaMinima ?? 0;
  const horaMaximaAgenda = horaMaxima ?? 24;
  const limiteInferior = horaMinimaAgenda * 60;
  const limiteSuperior = horaMaximaAgenda * 60;
  const inicioEnMinutos = minutosAgenda(selectionDraft?.start);

  const inicioValido = (total) => total >= limiteInferior && total < limiteSuperior;
  const terminoValido = (total) =>
    total <= limiteSuperior && (inicioEnMinutos === null || total > inicioEnMinutos);

  // Horas que ofrecen las listas: exactamente la ventana de la agenda.
  const horasDeAgenda = [];
  for (let h = horaMinimaAgenda; h <= Math.min(horaMaximaAgenda, 23); h += 1) horasDeAgenda.push(h);
  const topeHoras = horasDeAgenda.length ? horasDeAgenda[horasDeAgenda.length - 1] : 23;

  const estiloSelect = {
    colorScheme: "light",
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%2394a3b8' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 8l4 4 4-4'/%3E%3C/svg%3E\")",
    backgroundRepeat: "no-repeat",
    backgroundPosition: "right 0.55rem center",
    backgroundSize: "15px",
  };

  const API = process.env.NEXT_PUBLIC_API_URL;
  const esDocumentoExtranjero = tipoDocumento === "otro";
  const esRutDesconocido = !esDocumentoExtranjero && String(rut ?? "")
    .replace(/\s/g, "")
    .toUpperCase() === "RUTDESCONOCIDO";

  // Hora y minuto que muestran los campos numéricos de cada selector (el valor
  // real vive en selectionDraft, que es lo que dibuja el calendario).
  const valorInicio = formatTimeVal(selectionDraft?.start);
  const valorTermino = formatTimeVal(selectionDraft?.end);
  const partesInicio = partesDesde24(valorInicio);
  const partesTermino = partesDesde24(valorTermino);
  const inicioHoraValor = partesInicio ? partesInicio.hora : null;
  const inicioMinutoValor = partesInicio ? partesInicio.minuto : null;
  const terminoHoraValor = partesTermino ? partesTermino.hora : null;
  const terminoMinutoValor = partesTermino ? partesTermino.minuto : null;

  // Si hay fechas de repetición, exige revisar el checkbox de confirmación
  // antes de poder agendar — evita crear varias citas reales por un clic
  // apurado o un día mal seleccionado en el mini-calendario.
  const requiereConfirmarRepeticion = fechasRepeticion.length > 0 && !confirmacionFechasRepeticion;

  // ─── Selector de paciente por nombre ──────────────────────────────────────────
  // La etiqueta que se muestra y se busca es "Nombre Apellido" (o el documento
  // si el paciente no tiene nombre registrado). Si dos pacientes comparten la
  // misma etiqueta (homónimos), se les agrega el documento entre paréntesis
  // para que las opciones del selector sean únicas — el combobox exige claves
  // únicas y así además se sabe a cuál de los dos se está agendando.
  const etiquetaPaciente = (p) => {
    const etiqueta = `${String(p?.nombre ?? "").trim()} ${String(p?.apellido ?? "").trim()}`.trim();
    return etiqueta || String(p?.rut ?? "").trim();
  };

  const etiquetasPacienteBase = pacienteData.map(etiquetaPaciente).filter(Boolean);
  const etiquetasPacienteRepetidas = new Set(
    etiquetasPacienteBase.filter((etiqueta, indice) => etiquetasPacienteBase.indexOf(etiqueta) !== indice)
  );

  const etiquetaPacienteUnica = (p) => {
    const etiqueta = etiquetaPaciente(p);
    if (!etiqueta) return "";
    if (etiquetasPacienteRepetidas.has(etiqueta) && String(p?.rut ?? "").trim()) {
      return `${etiqueta} (${String(p.rut).trim()})`;
    }
    return etiqueta;
  };

  const opcionesPaciente = pacienteData.map(etiquetaPacienteUnica).filter(Boolean);
  const mapaPacientesPorEtiqueta = Object.fromEntries(
    pacienteData
      .map((p) => [etiquetaPacienteUnica(p), p])
      .filter(([etiqueta]) => etiqueta)
  );

  // ─── Efectos ──────────────────────────────────────────────────────────────────

  useEffect(() => {
    setMounted(true);
  }, []);

  // Cerrar con Esc
  useEffect(() => {
    function handleKey(e) {
      if (e.key === "Escape") onClose?.();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  // Bloquear scroll del body
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);

  // Si el padre reemplaza popupForm (ej: con el drawer abierto, el usuario
  // clicó otro hueco u otra reserva del calendario), el formulario se recarga
  // con esos valores — igual que hacía el componente controlado de antes.
  useEffect(() => {
    setPacienteSeleccionado(null);
    setNombre(popupForm.nombrePaciente ?? "");
    setApellido(popupForm.apellidoPaciente ?? "");
    setRut(popupForm.rut ?? "");
    setTipoDocumento(popupForm.tipoDocumento || "rut");
    setPaisDocumento(popupForm.paisDocumento ?? "");
    setTelefono(popupForm.telefono ?? "");
    setEmail(popupForm.email ?? "");
    setComentario(popupForm.comentario ?? "");
    setMotivoBloqueo(popupForm.motivoBloqueo ?? "");
    setMotivoReserva(popupForm.motivo_reserva ?? "");
    setMontoReserva(popupForm.monto_reserva ?? "");
    setFechasRepeticion(Array.isArray(popupForm.fechasRepeticion) ? popupForm.fechasRepeticion : []);
    setConfirmacionFechasRepeticion(!!popupForm.confirmacionFechasRepeticion);
  }, [popupForm]);

  // ── Efectos propios de cada campo numérico. Cada input tiene los suyos:
  //    cierre al hacer clic fuera de su caja y auto-scroll de su lista hasta
  //    la opción elegida.

  // ── Inicio: hora ──
  useEffect(() => {
    if (!inicioHoraAbierto) return;
    const alClicarFuera = (e) => {
      if (!inicioHoraCajaRef.current?.contains(e.target)) {
        setInicioHoraAbierto(false);
        setInicioHoraTexto(null);
      }
    };
    document.addEventListener("mousedown", alClicarFuera);
    return () => document.removeEventListener("mousedown", alClicarFuera);
  }, [inicioHoraAbierto]);

  // Al abrir —o al cambiar su valor— dejar a la vista la opcion elegida: si
  // esta "mas abajo", la lista aparece ya scrolleada hasta ella.
  useEffect(() => {
    if (!inicioHoraAbierto) return;
    const elegido = inicioHoraListaRef.current?.querySelector('[data-elegido="si"]');
    if (elegido) elegido.scrollIntoView({ block: "center" });
  }, [inicioHoraAbierto, inicioHoraValor]);

  // ── Inicio: minutos ──
  useEffect(() => {
    if (!inicioMinutoAbierto) return;
    const alClicarFuera = (e) => {
      if (!inicioMinutoCajaRef.current?.contains(e.target)) {
        setInicioMinutoAbierto(false);
        setInicioMinutoTexto(null);
      }
    };
    document.addEventListener("mousedown", alClicarFuera);
    return () => document.removeEventListener("mousedown", alClicarFuera);
  }, [inicioMinutoAbierto]);

  useEffect(() => {
    if (!inicioMinutoAbierto) return;
    const elegido = inicioMinutoListaRef.current?.querySelector('[data-elegido="si"]');
    if (elegido) elegido.scrollIntoView({ block: "center" });
  }, [inicioMinutoAbierto, inicioMinutoValor]);

  // ── Término: hora ──
  useEffect(() => {
    if (!terminoHoraAbierto) return;
    const alClicarFuera = (e) => {
      if (!terminoHoraCajaRef.current?.contains(e.target)) {
        setTerminoHoraAbierto(false);
        setTerminoHoraTexto(null);
      }
    };
    document.addEventListener("mousedown", alClicarFuera);
    return () => document.removeEventListener("mousedown", alClicarFuera);
  }, [terminoHoraAbierto]);

  useEffect(() => {
    if (!terminoHoraAbierto) return;
    const elegido = terminoHoraListaRef.current?.querySelector('[data-elegido="si"]');
    if (elegido) elegido.scrollIntoView({ block: "center" });
  }, [terminoHoraAbierto, terminoHoraValor]);

  // ── Término: minutos ──
  useEffect(() => {
    if (!terminoMinutoAbierto) return;
    const alClicarFuera = (e) => {
      if (!terminoMinutoCajaRef.current?.contains(e.target)) {
        setTerminoMinutoAbierto(false);
        setTerminoMinutoTexto(null);
      }
    };
    document.addEventListener("mousedown", alClicarFuera);
    return () => document.removeEventListener("mousedown", alClicarFuera);
  }, [terminoMinutoAbierto]);

  useEffect(() => {
    if (!terminoMinutoAbierto) return;
    const elegido = terminoMinutoListaRef.current?.querySelector('[data-elegido="si"]');
    if (elegido) elegido.scrollIntoView({ block: "center" });
  }, [terminoMinutoAbierto, terminoMinutoValor]);

  // Carga la lista de pacientes para el selector por nombre (solo fuera del
  // modo lectura). Si falla, el selector queda vacío y el ingreso manual de
  // los datos sigue funcionando igual.
  useEffect(() => {
    if (mode === "view") return;
    const controlador = new AbortController();
    fetch(`${API}/pacientes`, {
      headers: { Accept: "application/json" },
      mode: "cors",
      signal: controlador.signal,
    })
      .then(async (respuesta) => {
        if (!respuesta.ok) return;
        const datos = await respuesta.json();
        if (!controlador.signal.aborted && Array.isArray(datos)) {
          setPacienteData(datos);
        }
      })
      .catch(() => {
        if (!controlador.signal.aborted) setPacienteData([]);
      });
    return () => controlador.abort();
  }, [API, mode]);

  // Búsqueda automática del paciente por RUT, con debounce de 350 ms. En modo
  // lectura el formulario no existe, así que la búsqueda se omite.
  useEffect(() => {
    const rutBusqueda = String(rut ?? "")
      .replace(/[^0-9kK]/g, "")
      .toUpperCase();

    setPacienteCoincidente(null);
    setErrorBusquedaPaciente("");

    if (mode === "view") {
      setBuscandoPaciente(false);
      return;
    }

    if (esDocumentoExtranjero || esRutDesconocido || (rutBusqueda.length !== 8 && rutBusqueda.length !== 9)) {
      setBuscandoPaciente(false);
      return;
    }

    const controlador = new AbortController();
    const temporizador = window.setTimeout(async () => {
      try {
        setBuscandoPaciente(true);
        const respuesta = await fetch(`${API}/pacientes/buscarRutEspecifico`, {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({ rut: rutBusqueda }),
          mode: "cors",
          signal: controlador.signal,
        });

        if (!respuesta.ok) {
          throw new Error("No fue posible consultar el RUT.");
        }

        const datos = await respuesta.json();
        const pacientes = Array.isArray(datos) ? datos : datos ? [datos] : [];
        const coincidenciaExacta = pacientes.find((paciente) =>
          String(paciente?.rut ?? "")
            .replace(/[^0-9kK]/g, "")
            .toUpperCase() === rutBusqueda
        );

        if (!controlador.signal.aborted) {
          setPacienteCoincidente(coincidenciaExacta || null);
          if (coincidenciaExacta) {
            // Paciente encontrado: completa los campos con sus datos.
            setNombre(coincidenciaExacta.nombre ?? "");
            setApellido(coincidenciaExacta.apellido ?? "");
            setTelefono(coincidenciaExacta.telefono ?? "");
            setEmail(coincidenciaExacta.correo ?? "");
          }
        }
      } catch (error) {
        if (error.name !== "AbortError") {
          setErrorBusquedaPaciente("No fue posible consultar los datos del paciente.");
        }
      } finally {
        if (!controlador.signal.aborted) {
          setBuscandoPaciente(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(temporizador);
      controlador.abort();
    };
  }, [API, esDocumentoExtranjero, esRutDesconocido, rut, mode]);

  // ─── Manejadores de los campos numéricos de horario ───────────────────────────
  // Al cambiar la hora o el minuto se avisa al padre con actualizarHora(), por
  // que el valor real vive en selectionDraft y con él el calendario dibuja la
  // reserva. Cada campo tiene sus propias funciones — nada se comparte.

  // ── Inicio: hora ──
  const inicioFueraDeRango =
    inicioHoraValor !== null && !inicioValido(inicioHoraValor * 60 + inicioMinutoValor);

  function inicioHoraHabilitada(h) {
    return TODOS_LOS_MINUTOS.some((m) => inicioValido(h * 60 + m));
  }

  function elegirInicioHora(h) {
    const minuto = inicioMinutoValor ?? 0;
    if (inicioValido(h * 60 + minuto)) {
      actualizarHora("start", `${dosDigitos(h)}:${dosDigitos(minuto)}`);
      return;
    }
    // Si el minuto actual ya no sirve para la hora elegida (las 23 con minuto
    // 30, por ejemplo) se baja al primer minuto que sí sirve. Así no salta el
    // toast de horario inválido.
    const primerMinutoValido = TODOS_LOS_MINUTOS.find((m) => inicioValido(h * 60 + m));
    actualizarHora("start", `${dosDigitos(h)}:${dosDigitos(primerMinutoValido ?? 0)}`);
  }

  function escribirInicioHora(bruto) {
    // Solo dígitos, máximo 2. Letras y signos no entran.
    const digitos = bruto.replace(/\D/g, "").slice(0, 2);
    if (digitos === "") {
      setInicioHoraTexto("");
      return;
    }
    const n = Number(digitos);
    // Un número que no puede existir se ignora: la tecla no entra y queda lo
    // anterior.
    if (n > topeHoras) return;
    setInicioHoraTexto(digitos);
    // Los valores intermedios (el "1" mientras se escribe "14") se muestran
    // pero no se emiten.
    if (horasDeAgenda.includes(n) && inicioHoraHabilitada(n)) elegirInicioHora(n);
  }

  function cerrarInicioHora() {
    setInicioHoraTexto(null);
    setInicioHoraAbierto(false);
  }

  // ── Inicio: minutos ──
  const inicioMinutoHabilitado = (m) =>
    inicioHoraValor !== null && inicioValido(inicioHoraValor * 60 + m);

  function escribirInicioMinuto(bruto) {
    const digitos = bruto.replace(/\D/g, "").slice(0, 2);
    if (digitos === "") {
      setInicioMinutoTexto("");
      return;
    }
    const n = Number(digitos);
    if (n > 59) return;
    setInicioMinutoTexto(digitos);
    if (TODOS_LOS_MINUTOS.includes(n) && inicioMinutoHabilitado(n)) {
      actualizarHora("start", `${dosDigitos(inicioHoraValor)}:${dosDigitos(n)}`);
    }
  }

  function cerrarInicioMinuto() {
    setInicioMinutoTexto(null);
    setInicioMinutoAbierto(false);
  }

  // ── Término: hora ──
  const terminoFueraDeRango =
    terminoHoraValor !== null && !terminoValido(terminoHoraValor * 60 + terminoMinutoValor);

  function terminoHoraHabilitada(h) {
    return TODOS_LOS_MINUTOS.some((m) => terminoValido(h * 60 + m));
  }

  function elegirTerminoHora(h) {
    const minuto = terminoMinutoValor ?? 0;
    if (terminoValido(h * 60 + minuto)) {
      actualizarHora("end", `${dosDigitos(h)}:${dosDigitos(minuto)}`);
      return;
    }
    const primerMinutoValido = TODOS_LOS_MINUTOS.find((m) => terminoValido(h * 60 + m));
    actualizarHora("end", `${dosDigitos(h)}:${dosDigitos(primerMinutoValido ?? 0)}`);
  }

  function escribirTerminoHora(bruto) {
    const digitos = bruto.replace(/\D/g, "").slice(0, 2);
    if (digitos === "") {
      setTerminoHoraTexto("");
      return;
    }
    const n = Number(digitos);
    if (n > topeHoras) return;
    setTerminoHoraTexto(digitos);
    if (horasDeAgenda.includes(n) && terminoHoraHabilitada(n)) elegirTerminoHora(n);
  }

  function cerrarTerminoHora() {
    setTerminoHoraTexto(null);
    setTerminoHoraAbierto(false);
  }

  // ── Término: minutos ──
  const terminoMinutoHabilitado = (m) =>
    terminoHoraValor !== null && terminoValido(terminoHoraValor * 60 + m);

  function escribirTerminoMinuto(bruto) {
    const digitos = bruto.replace(/\D/g, "").slice(0, 2);
    if (digitos === "") {
      setTerminoMinutoTexto("");
      return;
    }
    const n = Number(digitos);
    if (n > 59) return;
    setTerminoMinutoTexto(digitos);
    if (TODOS_LOS_MINUTOS.includes(n) && terminoMinutoHabilitado(n)) {
      actualizarHora("end", `${dosDigitos(terminoHoraValor)}:${dosDigitos(n)}`);
    }
  }

  function cerrarTerminoMinuto() {
    setTerminoMinutoTexto(null);
    setTerminoMinutoAbierto(false);
  }

  // ─── Repetir cita en más fechas ───────────────────────────────────────────────
  // Calendario chico para elegir días adicionales donde agendar al mismo
  // paciente, a la misma hora. La validación de choques (citas + bloqueos) y
  // el envío real ocurren en calendario/page.jsx — acá solo se guardan las
  // fechas elegidas. Cualquier cambio invalida una confirmación previa.
  const hoyRepeticion = new Date();
  hoyRepeticion.setHours(0, 0, 0, 0);
  const limiteRepeticion = new Date(hoyRepeticion);
  limiteRepeticion.setMonth(limiteRepeticion.getMonth() + 3);

  const diasDeshabilitadosRepeticion = [{ before: hoyRepeticion }, { after: limiteRepeticion }];
  if (selectionDraft?.start) diasDeshabilitadosRepeticion.push(selectionDraft.start);

  function actualizarFechasRepeticion(nuevasFechas) {
    setFechasRepeticion(nuevasFechas);
    setConfirmacionFechasRepeticion(false);
  }

  // ─── Selector de paciente: carga sus datos al elegirlo por nombre ─────────────
  function elegirPaciente(etiqueta) {
    setPacienteSeleccionado(etiqueta);
    if (!etiqueta) return; // se limpió el selector (la X): no borra los campos
    const paciente = mapaPacientesPorEtiqueta[etiqueta];
    if (!paciente) return;

    setNombre(paciente.nombre ?? "");
    setApellido(paciente.apellido ?? "");
    const documento = String(paciente.rut ?? "").trim();
    setRut(documento);
    // Si el documento no es un RUT chileno (8 o 9 dígitos con dígito
    // verificador) el paciente es extranjero: se cambia el tipo de documento y
    // con ello el input del documento y el del teléfono pasan a su versión de
    // texto libre.
    const limpio = documento.replace(/[^0-9kK]/g, "").toUpperCase();
    setTipoDocumento(!documento || limpio.length === 8 || limpio.length === 9 ? "rut" : "otro");
    setTelefono(paciente.telefono ?? "");
    setEmail(paciente.correo ?? "");
  }

  // ─── Botón "Limpiar formulario" ───────────────────────────────────────────────
  // Vacía todos los campos del formulario cuando el usuario lo estime
  // conveniente. No toca el horario: ese viene del hueco seleccionado en el
  // calendario.
  function limpiarFormulario() {
    setPacienteSeleccionado(null);
    setNombre("");
    setApellido("");
    setRut("");
    setTipoDocumento("rut");
    setPaisDocumento("");
    setTelefono("");
    setEmail("");
    setComentario("");
    setMotivoBloqueo("");
    setMotivoReserva("");
    setMontoReserva("");
    setFechasRepeticion([]);
    setConfirmacionFechasRepeticion(false);
    setPacienteCoincidente(null);
    setErrorBusquedaPaciente("");
    setBuscandoPaciente(false);
  }

  // ─── Datos que viajan al padre al agendar / actualizar ────────────────────────

  const datosFormulario = {
    nombrePaciente: nombre,
    apellidoPaciente: apellido,
    rut,
    tipoDocumento,
    paisDocumento,
    telefono,
    email,
    comentario,
    motivoBloqueo,
    prestacion: popupForm.prestacion ?? "",
    modalidad: popupForm.modalidad ?? "presencial",
    monto_reserva: montoReserva,
    motivo_reserva: motivoReserva,
    fechasRepeticion,
    confirmacionFechasRepeticion,
  };

  // ─── Datos de la reserva mostrados en modo lectura ────────────────────────────

  const nombreReserva = (reserva?.nombrePaciente ?? "").trim();
  const apellidoReserva = (reserva?.apellidoPaciente ?? "").trim();
  const nombreCompletoReserva = [nombreReserva, apellidoReserva].filter(Boolean).join(" ");
  const rutReservaTexto = String(reserva?.rut ?? "").trim();
  const rutReservaLimpio = rutReservaTexto.replace(/[^0-9kK]/g, "").toUpperCase();
  const esRutReserva = /^RUT\s*DESCONOCIDO$/i.test(rutReservaTexto)
    || rutReservaLimpio.length === 8
    || rutReservaLimpio.length === 9;
  const prestacionReserva = reserva?.nombrePrestacion ?? reserva?.prestacion ?? reserva?.nombre_prestacion ?? "";
  const modalidadReserva = (reserva?.modalidad ?? "").toLowerCase().trim();

  // ─── Render ───────────────────────────────────────────────────────────────────

  const isViewMode = mode === "view";
  const title = mode === "create" ? "Nueva reserva" : mode === "edit" ? "Editar reserva" : "Detalle de reserva";

  if (!mounted) return null;

  return createPortal(
    <>
      {/* Overlay semitransparente */}
      <div
        className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[2px] transition-opacity duration-200"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Panel lateral */}
      <aside
        ref={drawerRef}
        data-tour="reserva-drawer"
        className="fixed right-2.5 top-2.5 bottom-2.5 z-50 flex w-[calc(100%-1.25rem)] max-w-[420px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_70px_rgba(15,23,42,0.16)]"
        style={{ animation: "slideInRight 0.22s cubic-bezier(0.16, 1, 0.3, 1)" }}
      >
        {/* Header del drawer */}
        <div className="flex items-start justify-between border-b border-slate-100 bg-white px-5 py-4 flex-shrink-0">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-500">
              Agenda Clínica
            </p>
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-slate-900 leading-snug mt-0.5">
              {title}
            </h2>
            {mode === "edit" && canSeeFichasClinicas && (
              <button
                type="button"
                onClick={() => onVerFichaClinica?.({ ...reserva, rut })}
                disabled={cargandoFichaClinica}
                className="mt-3 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-violet-200 bg-violet-50 px-3 text-[11px] font-bold text-violet-700 transition-colors hover:border-violet-300 hover:bg-violet-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 disabled:cursor-wait disabled:opacity-60"
              >
                {cargandoFichaClinica ? (
                  <svg className="h-4 w-4 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                )}
                {cargandoFichaClinica ? "Buscando ficha..." : "Ver ficha clínica"}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-700 transition-colors"
            aria-label="Cerrar panel"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Cuerpo desplazable */}
        <div className="flex-1 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]">
          {isViewMode ? (
            /* ═══ MODO LECTURA: detalle de la reserva ═══ */
            <div className="flex flex-col gap-5 p-5">
              {/* Paciente */}
              <div className="flex items-start gap-3">
                <AvatarInitials name={nombreCompletoReserva} size="lg" />
                <div className="flex-1 min-w-0">
                  <p className="text-[15px] font-bold text-slate-900 leading-snug truncate">
                    {nombreCompletoReserva || "Sin nombre"}
                  </p>
                  {reserva?.rut && (
                    <p className="text-[12px] text-slate-500 mt-0.5">
                      {esRutReserva ? <RutDisplay rut={reserva.rut} /> : `Documento: ${rutReservaTexto}`}
                    </p>
                  )}
                  {reserva?.telefono && (
                    <p className="text-[12px] text-slate-500">{reserva.telefono}</p>
                  )}
                  {reserva?.email && (
                    <p className="text-[12px] text-slate-400 truncate">{reserva.email}</p>
                  )}
                </div>
              </div>

              {/* Estado + Pago */}
              <div className="flex flex-wrap gap-2">
                <StatusBadge estado={reserva?.estadoReserva ?? ""} size="md" />
                {(reserva?.estadoPago ?? "") && <StatusBadge estado={reserva.estadoPago} size="md" />}
              </div>

              {/* Fecha / Hora */}
              <div className="rounded-xl bg-slate-50 border border-slate-100 px-4 py-3 space-y-1.5">
                {start && (
                  <p className="text-[13px] font-semibold text-slate-800 capitalize">
                    {formatFechaLarga ? formatFechaLarga(start) : start.toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" })}
                  </p>
                )}
                {start && end && (
                  <p className="text-[12px] text-slate-500">
                    {formatHora ? formatHora(start) : ""} – {formatHora ? formatHora(end) : ""}
                  </p>
                )}
              </div>

              {/* Tipo de consulta + Modalidad */}
              {(prestacionReserva || modalidadReserva) && (
                <div className="rounded-xl bg-slate-50 border border-slate-100 px-4 py-3 space-y-2">
                  {prestacionReserva && (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400 mb-0.5">
                        Tipo de consulta
                      </p>
                      <p className="text-[13px] font-semibold text-slate-800">{prestacionReserva}</p>
                    </div>
                  )}
                  {modalidadReserva && (
                    <div className="flex items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        modalidadReserva === "online"
                          ? "bg-blue-50 text-blue-600 border border-blue-200"
                          : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      }`}>
                        {modalidadReserva === "online" ? (
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/>
                          </svg>
                        ) : (
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/>
                          </svg>
                        )}
                        {modalidadReserva === "online" ? "Online" : "Presencial"}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Accesos rápidos */}
              {esRutReserva && reserva?.rut && canSeeFichasClinicas && (
                <div className="flex flex-col gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    Accesos rápidos
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        // Navega a ficha clínica (búsqueda por rut existente en dashboard/page.jsx)
                        router.push(`/dashboard?rut=${encodeURIComponent(reserva.rut)}`);
                      }}
                      className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-violet-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      Ver ficha
                    </button>
                    <button
                      type="button"
                      onClick={() => router.push(`/dashboard/FichasPacientes?rut=${encodeURIComponent(reserva.rut)}`)}
                      className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-violet-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                      </svg>
                      Carpeta
                    </button>
                  </div>
                </div>
              )}

              {/* Recordatorio (correo / WhatsApp) */}
              {(reserva?.email || reserva?.telefono) && (
                <RecordatorioPaciente
                  // key fuerza el remonte al cambiar de paciente: sin esto, si el usuario
                  // pasa de una reserva a otra sin cerrar el drawer, React reutiliza la
                  // misma instancia y el asunto/mensaje editados a mano para el paciente
                  // anterior quedan pegados aunque email/telefono ya cambiaron por props.
                  key={reserva?.rut || reserva?.email || reserva?.telefono}
                  email={reserva?.email}
                  telefono={reserva?.telefono}
                  nombreProfesional={reserva?.nombreProfesional}
                  compact
                />
              )}

              {/* Acciones clínicas rápidas */}
              <div className="flex flex-col gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  Cambiar estado
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {ACCIONES_ESTADO.map((accion) => (
                    <button
                      key={accion.valor}
                      type="button"
                      // onCambiarEstado viene del prop del padre
                      data-estado={accion.valor}
                      className="w-full rounded-xl px-4 py-2.5 text-[13px] font-semibold transition-all duration-150 hover:brightness-[0.98] active:scale-[0.99]"
                      style={getEstadoActionStyle(accion.valor)}
                    >
                      {accion.etiqueta}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* ═══ MODO FORMULARIO: crear / editar ═══ */
            <div className="flex flex-col gap-3.5 p-4 sm:p-5">
              {/* Rango de fecha/hora */}
              {selectionDraft && (
                <div data-tour="reserva-horario" className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-4 space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 mb-2.5">
                    Horario
                  </p>
                  <div>
                    <label className={labelClass}>Fecha</label>
                    <input
                      type="date"
                      value={formatLocal(selectionDraft.start)}
                      onChange={(e) => actualizarFecha(e.target.value)}
                      className={inputClass} style={{ colorScheme: "light" }}
                    />
                  </div>

                  {/* ── Inicio: hora ── */}
                  {partesInicio && (
                    <div>
                      <label className={labelClass}>Inicio</label>
                      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                        <div ref={inicioHoraCajaRef} className="relative">
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            aria-label="Inicio: hora"
                            value={inicioHoraTexto !== null ? inicioHoraTexto : dosDigitos(inicioHoraValor)}
                            onChange={(e) => escribirInicioHora(e.target.value)}
                            onFocus={() => setInicioHoraAbierto(true)}
                            onClick={() => setInicioHoraAbierto(true)}
                            onBlur={() => setInicioHoraTexto(null)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") { e.preventDefault(); cerrarInicioHora(); }
                              if (e.key === "Escape") cerrarInicioHora();
                            }}
                            className={`${inputClass} pr-7 text-center`}
                            style={{ colorScheme: "light" }}
                          />
                          <span
                            aria-hidden
                            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                          >
                            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>

                          {inicioHoraAbierto && (
                            <ul
                              ref={inicioHoraListaRef}
                              role="listbox"
                              aria-label="Inicio: hora"
                              className="absolute z-30 mt-1 max-h-[184px] w-full overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white py-1 shadow-[0_12px_28px_rgba(15,23,42,0.14)]"
                            >
                              {horasDeAgenda.map((h) => {
                                const habilitada = h === inicioHoraValor || inicioHoraHabilitada(h);
                                const elegido = h === inicioHoraValor;
                                return (
                                  <li key={h}>
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={elegido}
                                      data-elegido={elegido ? "si" : "no"}
                                      disabled={!habilitada}
                                      // onMouseDown y no onClick: el blur del input ocurre antes que
                                      // el click y cerraria la lista antes de alcanzar a elegir.
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        elegirInicioHora(h);
                                        cerrarInicioHora();
                                      }}
                                      className={`w-full px-3 py-1.5 text-left text-[13px] tabular-nums transition-colors ${
                                        elegido
                                          ? "bg-violet-50 font-semibold text-violet-700"
                                          : habilitada
                                            ? "text-slate-700 hover:bg-slate-50"
                                            : "cursor-not-allowed text-slate-300"
                                      }`}
                                    >
                                      {dosDigitos(h)}
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                        <span aria-hidden className="text-[15px] font-semibold text-slate-400">:</span>

                        {/* ── Inicio: minutos ── */}
                        <div ref={inicioMinutoCajaRef} className="relative">
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            aria-label="Inicio: minutos"
                            value={inicioMinutoTexto !== null ? inicioMinutoTexto : dosDigitos(inicioMinutoValor)}
                            onChange={(e) => escribirInicioMinuto(e.target.value)}
                            onFocus={() => setInicioMinutoAbierto(true)}
                            onClick={() => setInicioMinutoAbierto(true)}
                            onBlur={() => setInicioMinutoTexto(null)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") { e.preventDefault(); cerrarInicioMinuto(); }
                              if (e.key === "Escape") cerrarInicioMinuto();
                            }}
                            className={`${inputClass} pr-7 text-center`}
                            style={{ colorScheme: "light" }}
                          />
                          <span
                            aria-hidden
                            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                          >
                            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>

                          {inicioMinutoAbierto && (
                            <ul
                              ref={inicioMinutoListaRef}
                              role="listbox"
                              aria-label="Inicio: minutos"
                              className="absolute z-30 mt-1 max-h-[184px] w-full overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white py-1 shadow-[0_12px_28px_rgba(15,23,42,0.14)]"
                            >
                              {TODOS_LOS_MINUTOS.map((m) => {
                                const habilitada = m === inicioMinutoValor || inicioMinutoHabilitado(m);
                                const elegido = m === inicioMinutoValor;
                                return (
                                  <li key={m}>
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={elegido}
                                      data-elegido={elegido ? "si" : "no"}
                                      disabled={!habilitada}
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        actualizarHora("start", `${dosDigitos(inicioHoraValor)}:${dosDigitos(m)}`);
                                        cerrarInicioMinuto();
                                      }}
                                      className={`w-full px-3 py-1.5 text-left text-[13px] tabular-nums transition-colors ${
                                        elegido
                                          ? "bg-violet-50 font-semibold text-violet-700"
                                          : habilitada
                                            ? "text-slate-700 hover:bg-slate-50"
                                            : "cursor-not-allowed text-slate-300"
                                      }`}
                                    >
                                      {dosDigitos(m)}
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      </div>

                      {inicioFueraDeRango && (
                        <p className="mt-1.5 text-[11px] font-medium text-amber-600">
                          Ese horario queda fuera del horario de la agenda.
                        </p>
                      )}
                    </div>
                  )}

                  {/* ── Término: hora + minutos ── */}
                  {partesTermino && (
                    <div>
                      <label className={labelClass}>Término</label>
                      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                        <div ref={terminoHoraCajaRef} className="relative">
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            aria-label="Término: hora"
                            value={terminoHoraTexto !== null ? terminoHoraTexto : dosDigitos(terminoHoraValor)}
                            onChange={(e) => escribirTerminoHora(e.target.value)}
                            onFocus={() => setTerminoHoraAbierto(true)}
                            onClick={() => setTerminoHoraAbierto(true)}
                            onBlur={() => setTerminoHoraTexto(null)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") { e.preventDefault(); cerrarTerminoHora(); }
                              if (e.key === "Escape") cerrarTerminoHora();
                            }}
                            className={`${inputClass} pr-7 text-center`}
                            style={{ colorScheme: "light" }}
                          />
                          <span
                            aria-hidden
                            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                          >
                            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>

                          {terminoHoraAbierto && (
                            <ul
                              ref={terminoHoraListaRef}
                              role="listbox"
                              aria-label="Término: hora"
                              className="absolute z-30 mt-1 max-h-[184px] w-full overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white py-1 shadow-[0_12px_28px_rgba(15,23,42,0.14)]"
                            >
                              {horasDeAgenda.map((h) => {
                                const habilitada = h === terminoHoraValor || terminoHoraHabilitada(h);
                                const elegido = h === terminoHoraValor;
                                return (
                                  <li key={h}>
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={elegido}
                                      data-elegido={elegido ? "si" : "no"}
                                      disabled={!habilitada}
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        elegirTerminoHora(h);
                                        cerrarTerminoHora();
                                      }}
                                      className={`w-full px-3 py-1.5 text-left text-[13px] tabular-nums transition-colors ${
                                        elegido
                                          ? "bg-violet-50 font-semibold text-violet-700"
                                          : habilitada
                                            ? "text-slate-700 hover:bg-slate-50"
                                            : "cursor-not-allowed text-slate-300"
                                      }`}
                                    >
                                      {dosDigitos(h)}
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                        <span aria-hidden className="text-[15px] font-semibold text-slate-400">:</span>

                        {/* ── Término: minutos ── */}
                        <div ref={terminoMinutoCajaRef} className="relative">
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            aria-label="Término: minutos"
                            value={terminoMinutoTexto !== null ? terminoMinutoTexto : dosDigitos(terminoMinutoValor)}
                            onChange={(e) => escribirTerminoMinuto(e.target.value)}
                            onFocus={() => setTerminoMinutoAbierto(true)}
                            onClick={() => setTerminoMinutoAbierto(true)}
                            onBlur={() => setTerminoMinutoTexto(null)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") { e.preventDefault(); cerrarTerminoMinuto(); }
                              if (e.key === "Escape") cerrarTerminoMinuto();
                            }}
                            className={`${inputClass} pr-7 text-center`}
                            style={{ colorScheme: "light" }}
                          />
                          <span
                            aria-hidden
                            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                          >
                            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8">
                              <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>

                          {terminoMinutoAbierto && (
                            <ul
                              ref={terminoMinutoListaRef}
                              role="listbox"
                              aria-label="Término: minutos"
                              className="absolute z-30 mt-1 max-h-[184px] w-full overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white py-1 shadow-[0_12px_28px_rgba(15,23,42,0.14)]"
                            >
                              {TODOS_LOS_MINUTOS.map((m) => {
                                const habilitada = m === terminoMinutoValor || terminoMinutoHabilitado(m);
                                const elegido = m === terminoMinutoValor;
                                return (
                                  <li key={m}>
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={elegido}
                                      data-elegido={elegido ? "si" : "no"}
                                      disabled={!habilitada}
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        actualizarHora("end", `${dosDigitos(terminoHoraValor)}:${dosDigitos(m)}`);
                                        cerrarTerminoMinuto();
                                      }}
                                      className={`w-full px-3 py-1.5 text-left text-[13px] tabular-nums transition-colors ${
                                        elegido
                                          ? "bg-violet-50 font-semibold text-violet-700"
                                          : habilitada
                                            ? "text-slate-700 hover:bg-slate-50"
                                            : "cursor-not-allowed text-slate-300"
                                      }`}
                                    >
                                      {dosDigitos(m)}
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      </div>

                      {terminoFueraDeRango && (
                        <p className="mt-1.5 text-[11px] font-medium text-amber-600">
                          Ese horario queda fuera del horario de la agenda.
                        </p>
                      )}
                    </div>
                  )}

                  {selectionDraft.profesional && (
                    <p className="text-[12px] text-slate-500">
                      Profesional: <span className="font-semibold text-slate-700">{selectionDraft.profesional}</span>
                    </p>
                  )}
                </div>
              )}

              {/* Datos del paciente */}
              {mode !== "bloqueo" && (
                <div data-tour="reserva-paciente" className="rounded-2xl border border-violet-100 bg-violet-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-violet-500">
                      Datos del paciente
                    </p>
                    <button
                      type="button"
                      onClick={limpiarFormulario}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-500 transition-colors hover:border-slate-300 hover:text-slate-700"
                    >
                      Limpiar formulario
                    </button>
                  </div>

                  {/* Selector de paciente registrado: al elegir por nombre se
                      cargan sus datos directo en el formulario. */}
                  <div>
                    <label className={labelClass}>Paciente registrado (opcional)</label>
                    <ComboboxBasic
                      opciones={opcionesPaciente}
                      valor={pacienteSeleccionado}
                      onSeleccion={elegirPaciente}
                      placeholder="Buscar paciente por nombre..."
                      textoVacio="Sin resultados para esa búsqueda."
                      // Mismo look que inputClass (los demás inputs del
                      // formulario): h-11 = 44px, esquinas 12px, borde y letra
                      // iguales. [&_input] ajusta el input interno de shadcn,
                      // que por defecto es más bajo (h-9) y usa otra tipografía.
                      className="h-11 rounded-xl border-slate-200 bg-white shadow-none [&_input]:h-full [&_input]:py-0 [&_input]:px-3.5 [&_input]:text-[16px] sm:[&_input]:text-[13px] [&_input]:placeholder:text-slate-400"
                    />
                  </div>
                  {/* Tipo de documento + casilla RUT desconocido (la casilla solo
                      existe para RUT nacional) */}
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="tipo-documento-paciente" className="block text-[11px] font-semibold text-slate-500">Tipo de documento</label>
                    {!esDocumentoExtranjero && (
                      <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-600">
                        <input
                          type="checkbox"
                          checked={esRutDesconocido}
                          onChange={(e) => setRut(e.target.checked ? "RUT DESCONOCIDO" : "")}
                          className="h-4 w-4 rounded border-slate-300 text-violet-600 accent-violet-600 focus:ring-2 focus:ring-violet-200"
                        />
                        RUT desconocido
                      </label>
                    )}
                  </div>

                  <select
                    id="tipo-documento-paciente"
                    value={tipoDocumento}
                    onChange={(evento) => {
                      setTipoDocumento(evento.target.value);
                      setRut("");
                      setPaisDocumento("");
                    }}
                    className={selectClass}
                    style={estiloSelect}
                  >
                    <option value="rut">RUT nacional</option>
                    <option value="otro">Otro documento</option>
                  </select>
                  {esDocumentoExtranjero ? (
                    <div>
                      <label htmlFor="numero-documento-paciente" className={labelClass}>Número de documento</label>
                      <input
                        id="numero-documento-paciente"
                        type="text"
                        value={rut || ""}
                        onChange={(e) => setRut(e.target.value)}
                        autoComplete="off"
                        placeholder="Pasaporte, DNI, cédula u otro identificador"
                        className={inputClass}
                      />
                    </div>
                  ) : esRutDesconocido ? (
                    <input
                      type="text"
                      value="RUT DESCONOCIDO"
                      disabled
                      className="h-11 w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3.5 text-[16px] sm:text-[13px] font-semibold text-slate-500 outline-none"
                      aria-label="RUT desconocido"
                    />
                  ) : (
                    <RutInput
                      value={rut}
                      onChange={(clean) => setRut(clean)}
                      className="h-11! rounded-xl! text-[16px]! sm:text-[13px]!"
                    />
                  )}
                  {buscandoPaciente && (
                    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white/80 px-3 py-2 text-[11px] font-medium text-slate-500">
                      <svg className="h-3.5 w-3.5 animate-spin text-violet-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      Buscando paciente...
                    </div>
                  )}
                  {errorBusquedaPaciente && (
                    <p className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[11px] font-medium text-red-600">
                      {errorBusquedaPaciente}
                    </p>
                  )}
                  {pacienteCoincidente && (
                    <p className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-600">
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                      Paciente encontrado
                    </p>
                  )}
                  <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
                    <div>
                      <label className={labelClass}>Nombre</label>
                      <input
                        value={nombre}
                        onChange={(e) => setNombre(e.target.value)}
                        className={inputClass} style={{ colorScheme: "light" }}
                        placeholder="Nombre"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Apellido</label>
                      <input
                        value={apellido}
                        onChange={(e) => setApellido(e.target.value)}
                        className={inputClass} style={{ colorScheme: "light" }}
                        placeholder="Apellido"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="telefono-paciente" className={labelClass}>
                      {esDocumentoExtranjero ? "Teléfono extranjero" : "Teléfono"}
                    </label>
                    {esDocumentoExtranjero ? (
                      <input
                        id="telefono-paciente"
                        type="text"
                        inputMode="text"
                        autoComplete="tel"
                        value={telefono || ""}
                        onChange={(e) => setTelefono(e.target.value)}
                        maxLength={50}
                        placeholder="Ej: +1 555 123-4567 ext. 20"
                        className={inputClass}
                      />
                    ) : (
                      <PhoneInput
                        value={telefono}
                        onChange={(full) => setTelefono(full)}
                        className="h-11! text-[16px]! sm:text-[13px]!"
                      />
                    )}
                  </div>
                  <div>
                    <label className={labelClass}>Correo (opcional)</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={inputClass} style={{ colorScheme: "light" }}
                      placeholder="No indicado"
                    />
                  </div>




                  <div>
                    <label htmlFor="comentario-reserva" className={labelClass}>Comentario (opcional)</label>
                    <textarea
                      id="comentario-reserva"
                      value={comentario}
                      onChange={(e) => setComentario(e.target.value)}
                      rows={3}
                      maxLength={1000}
                      className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-[16px] text-slate-800 outline-none transition-shadow placeholder:text-slate-400 focus:border-violet-300 focus:ring-4 focus:ring-violet-100/70 sm:text-[13px]"
                      placeholder="Agrega un comentario para esta reserva"
                    />
                  </div>

                </div>
              )}

              {/* Selector de tarifa / servicio del profesional */}
              {mode !== "bloqueo" && listaTarifasProfesional.length > 0 && (
                <div data-tour="reserva-servicio" className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-4 space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 mb-2.5">
                    Servicio
                  </p>
                  <div>
                    <label className={labelClass}>Tipo de atenci&oacute;n</label>
                    <select
                      value={motivoReserva}
                      onChange={(e) => {
                        const selectedValue = e.target.value;
                        if (!selectedValue) {
                          setMotivoReserva("");
                          setMontoReserva("");
                          return;
                        }
                        const tarifa = listaTarifasProfesional.find(
                          (t) => t.nombreServicio === selectedValue
                        );
                        if (tarifa) {
                          setMotivoReserva(tarifa.nombreServicio);
                          setMontoReserva(tarifa.precio);
                        }
                      }}
                      className={selectClass}
                      style={estiloSelect}
                    >
                      <option value="">— Seleccione un servicio —</option>
                      {listaTarifasProfesional.map((t) => (
                        <option key={t.id_tarifaProfesional} value={t.nombreServicio}>
                          {t.nombreServicio} - ${Number(t.precio).toLocaleString("es-CL")}
                        </option>
                      ))}
                    </select>
                  </div>
                  {montoReserva && (
                    <p className="text-[12px] text-slate-500">
                      Monto: <span className="font-semibold text-slate-700">${Number(montoReserva).toLocaleString("es-CL")}</span>
                    </p>
                  )}
                </div>
              )}

              {/* Repetir cita en más fechas — agenda al mismo paciente, mismo horario y mismo
                  profesional/servicio en días adicionales (ej: todos los martes del mes). */}
              {mode === "create" && (
                <div className="rounded-2xl border border-slate-200/70 bg-slate-50/70 overflow-hidden">
                  <button
                    type="button"
                    data-tour="reserva-repetir"
                    onClick={() => setRepetirAbierto((prev) => !prev)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left"
                  >
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-600">
                      Repetir cita en más fechas (opcional)
                      {fechasRepeticion.length > 0 && (
                        <span className="ml-2 inline-flex items-center justify-center rounded-full bg-violet-100 text-[#6E56CF] text-[10px] font-bold px-1.5 py-0.5 normal-case tracking-normal">
                          {fechasRepeticion.length}
                        </span>
                      )}
                    </span>
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${repetirAbierto ? "rotate-180" : ""}`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {repetirAbierto && (
                    <div data-tour="reserva-repetir-panel" className="px-3 pb-3 space-y-2">
                      <p className="text-[11px] text-slate-400 mb-1">
                        Agenda al mismo paciente en otros días, a la misma hora{selectionDraft?.start && selectionDraft?.end ? ` (${formatHora ? formatHora(selectionDraft.start) : ""}–${formatHora ? formatHora(selectionDraft.end) : ""})` : ""}. Haz clic con cuidado: cada día que selecciones acá crea una reserva real.
                      </p>

                      {/* Tamaño natural del calendario (sin escalar) para que las celdas de día
                          sean del mismo tamaño que en bloqueosAgenda y no se preste a un clic
                          en el día equivocado por un objetivo demasiado pequeño. */}
                      <div className="rounded-xl border border-slate-200 bg-white flex justify-center py-1 overflow-x-auto">
                        <Calendar
                          mode="multiple"
                          selected={fechasRepeticion}
                          onSelect={(dias) => actualizarFechasRepeticion(dias ?? [])}
                          locale={es}
                          disabled={diasDeshabilitadosRepeticion}
                          showOutsideDays={false}
                          className="rounded-xl"
                        />
                      </div>

                      {fechasRepeticion.length > 0 && (
                        <>
                          <div className="flex items-center justify-between ml-1">
                            <span className="text-[11px] text-slate-400 font-medium">
                              {fechasRepeticion.length} fecha(s) adicional(es)
                            </span>
                            <button
                              type="button"
                              onClick={() => actualizarFechasRepeticion([])}
                              className="text-[10px] font-semibold text-rose-400 hover:text-rose-600 transition-colors"
                            >
                              Limpiar
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[...fechasRepeticion].sort((a, b) => a - b).map((dia) => (
                              <span
                                key={dia.toISOString()}
                                className="inline-flex items-center gap-1 bg-violet-100 text-[#6E56CF] text-[11px] font-semibold px-2.5 py-1 rounded-full"
                              >
                                {format(dia, "EEE d MMM", { locale: es })}
                                <button
                                  type="button"
                                  onClick={() => actualizarFechasRepeticion(fechasRepeticion.filter((d) => d.toISOString() !== dia.toISOString()))}
                                  className="hover:text-rose-500 transition-colors ml-0.5"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>

                          {/* Confirmación obligatoria: el botón "Agendar" del footer queda deshabilitado
                              hasta que se marque esta casilla — última barrera antes de crear varias
                              reservas reales de una sola vez. */}
                          <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={confirmacionFechasRepeticion}
                              onChange={(e) => setConfirmacionFechasRepeticion(e.target.checked)}
                              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-violet-600 accent-violet-600 focus:ring-2 focus:ring-violet-200"
                            />
                            <span className="text-[11px] font-semibold text-slate-600 leading-snug">
                              Revisé la lista de arriba y son las fechas correctas. Se creará 1 reserva el día principal + {fechasRepeticion.length} más. Si alguna fecha ya tiene una cita o un bloqueo, esa fecha no se agenda y se avisa al finalizar.
                            </span>
                          </label>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ── Tipo de consulta + Modalidad ── PENDIENTE BD ──
                  Descomentar cuando estén aplicadas las migraciones:
                  1. ALTER TABLE reservaciones ADD COLUMN nombre_prestacion VARCHAR(255) NULL;
                  2. ALTER TABLE reservaciones ADD COLUMN modalidad VARCHAR(20) DEFAULT 'presencial';
                  3. Actualizar endpoints insertarReserva y actualizarReservacion para aceptar estos campos.
                  4. Retornar ambos campos en todos los SELECTs de reservas.

              {mode !== "bloqueo" && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                    Consulta
                  </p>

                  <div>
                    <label className={labelClass}>Tipo de consulta</label>
                    {listaPrestaciones.length > 0 ? (
                      <select
                        value={popupForm.prestacion ?? ""}
                        onChange={(e) => onPopupFormChange("prestacion", e.target.value)}
                        className={inputClass}
                        style={{ colorScheme: "light" }}
                      >
                        <option value="">— Sin especificar —</option>
                        {listaPrestaciones.map((s) => (
                          <option key={s.id_servicioProfesional} value={s.nombreServicio}>
                            {s.nombreServicio}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        value={popupForm.prestacion ?? ""}
                        onChange={(e) => onPopupFormChange("prestacion", e.target.value)}
                        className={inputClass}
                        style={{ colorScheme: "light" }}
                        placeholder="Ej: Consulta inicial, Control, Evaluación..."
                      />
                    )}
                  </div>

                  <div>
                    <label className={labelClass}>Modalidad</label>
                    <div className="flex gap-2">
                      {[
                        {
                          valor: "presencial",
                          label: "Presencial",
                          icon: (
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/>
                            </svg>
                          ),
                          active: "bg-emerald-500 text-white border-emerald-500",
                          inactive: "bg-white text-slate-600 border-slate-200 hover:border-emerald-300",
                        },
                        {
                          valor: "online",
                          label: "Online",
                          icon: (
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/>
                            </svg>
                          ),
                          active: "bg-blue-500 text-white border-blue-500",
                          inactive: "bg-white text-slate-600 border-slate-200 hover:border-blue-300",
                        },
                      ].map(({ valor, label, icon, active, inactive }) => (
                        <button
                          key={valor}
                          type="button"
                          onClick={() => onPopupFormChange("modalidad", valor)}
                          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-semibold transition-all duration-150 ${
                            (popupForm.modalidad ?? "presencial") === valor ? active : inactive
                          }`}
                        >
                          {icon}
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              ── Fin bloque comentado ── */}

              {/* Bloqueo rápido */}
              {mode === "create" && (
                <div className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 mb-2.5">
                    Bloqueo rápido (opcional)
                  </p>
                  <div>
                    <label className={labelClass}>Motivo del bloqueo</label>
                    <input
                      value={motivoBloqueo}
                      onChange={(e) => setMotivoBloqueo(e.target.value)}
                      className={inputClass} style={{ colorScheme: "light" }}
                      placeholder="Vacaciones, reunión, pausa..."
                    />
                  </div>
                </div>
              )}

              {/* Recordatorio (correo / WhatsApp) — solo tiene sentido si ya existe la reserva */}
              {mode === "edit" && (email || telefono) && (
                <RecordatorioPaciente
                  // key fuerza el remonte al cambiar de reserva.
                  key={selectionDraft?.id_reserva || rut || email || telefono}
                  email={email}
                  telefono={telefono}
                  nombreProfesional={selectionDraft?.profesional}
                  compact
                />
              )}

              {/* Cambio de estado en modo edición */}
              {mode === "edit" && (
                <div className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 mb-2.5">
                    Cambiar estado
                  </p>
                  <div className="grid grid-cols-1 gap-1.5">
                    {ACCIONES_ESTADO.map((accion) => (
                      <button
                        key={accion.valor}
                        type="button"
                        onClick={() => onCambiarEstado?.(accion.valor, { tipoDocumento })}
                        className="w-full rounded-xl px-4 py-2 text-[13px] font-semibold transition-all duration-150 hover:brightness-[0.98] active:scale-[0.99]"
                        style={getEstadoActionStyle(accion.valor)}
                      >
                        {accion.etiqueta}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer con acciones primarias */}
        <div className="flex flex-col gap-2 border-t border-slate-100 bg-slate-50/80 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] flex-shrink-0">
          {isViewMode ? (
            <button
              type="button"
              onClick={onClose}
              className="h-11 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100 active:scale-[0.99] transition-all"
            >
              Cerrar
            </button>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-11 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 hover:bg-slate-50 active:scale-[0.99] transition-all"
                >
                  Cancelar
                </button>
                {mode === "create" && (
                  <button
                    type="button"
                    data-tour="reserva-guardar"
                    disabled={requiereConfirmarRepeticion}
                    onClick={() => {
                      if (motivoBloqueo.trim()) {
                        onBloquear?.(motivoBloqueo);
                      } else {
                        // Envía todo el formulario al padre, que crea la reserva.
                        onConfirmar?.(datosFormulario);
                      }
                    }}
                    className="h-11 flex-1 rounded-xl bg-black px-4 text-sm font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
                    title={requiereConfirmarRepeticion ? "Revisa y confirma la lista de fechas adicionales antes de agendar" : undefined}
                  >
                    {motivoBloqueo.trim() ? "Bloquear horario" : "Agendar"}
                  </button>
                )}
                {mode === "edit" && (
                  <>
                    <button
                      type="button"
                      onClick={onEliminar}
                      className="h-11 rounded-xl border border-rose-200 bg-rose-50 px-4 text-sm font-semibold text-rose-700 hover:bg-rose-100 active:scale-[0.99] transition-all"
                    >
                      Eliminar
                    </button>
                    <button
                      type="button"
                      onClick={() => onActualizar?.(datosFormulario)}
                      className="h-11 flex-1 rounded-xl bg-black px-4 text-sm font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-[0.99]"
                    >
                      Actualizar
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          <p className="hidden sm:block text-center text-[10px] text-slate-400 mt-1">Atajo: <kbd className="rounded bg-slate-200 px-1 py-0.5 text-[10px] font-mono">Esc</kbd> para cerrar</p>
        </div>
      </aside>

      {/* Animación CSS inline */}
      <style>{`
        @keyframes slideInRight {
          from { transform: translateX(100%); opacity: 0.6; }
          to   { transform: translateX(0);    opacity: 1;   }
        }
      `}</style>
    </>,
    document.body
  );
}
