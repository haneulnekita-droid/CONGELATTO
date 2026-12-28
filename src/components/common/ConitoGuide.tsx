import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  IceCreamCone,
  Lightbulb,
  ListChecks,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import type { AppSection } from '../../types/index.ts';

import conitoMascotImg from '../../assets/images/conito_mascot_guide_1798388468307.jpg';

export const CONITO_MASCOT_URL = conitoMascotImg;

interface SectionGuide {
  title: string;
  intro: string;
  steps: string[];
  tips: string[];
  nextAction?: { label: string; section: AppSection };
}

const SECTION_GUIDES: Record<AppSection, SectionGuide> = {
  inicio: {
    title: '¡Bienvenido a tu turno!',
    intro: 'Soy Conito y te acompaño paso a paso para que todo salga fácil y rápido hoy.',
    steps: [
      'Marca tu entrada en Asistencia tomándote una foto.',
      'Abre la Caja con el sencillo inicial (ej. S/ 50.00).',
      'Usa Ventas para cobrar y Gastos e insumos si compras hielo, azúcar o conos.',
    ],
    tips: [
      'Si otra persona te releva, toca tu nombre arriba para cambiar en un segundo.',
      'Revisa los 4 números de arriba para saber al instante cuánto vendiste hoy.',
      '¿Primera vez? Primero carga el menú oficial para ver todos los productos.',
    ],
    nextAction: { label: 'Ir a vender', section: 'ventas' },
  },
  ventas: {
    title: 'Cómo registrar una venta',
    intro: 'Cobrar en efectivo o Yape toma solo unos segundos.',
    steps: [
      'Toca los productos que pide el cliente para sumarlos al carrito.',
      'En Efectivo elige "Monto exacto" si paga justo, o "Me da otro monto" para que te diga el vuelto.',
      'En Yape verifica que el monto y nombre coincidan y adjunta la captura.',
      'Toca "Confirmar venta" y entrega tu helado con una sonrisa.',
    ],
    tips: [
      'Si te dan un billete de S/ 20, S/ 50 o S/ 100, usa los botones rápidos para calcular el vuelto sin equivocarte.',
      'Antes de confirmar, revisa si el cliente pidió cono, vaso o tamaño grande.',
      'Ten siempre sencillo de S/ 1.00, S/ 2.00 y S/ 5.00 para dar vuelto rápido en hora punta.',
    ],
  },
  gastos: {
    title: 'Cómo anotar gastos o insumos',
    intro: 'Cualquier colaborador puede registrar compras del día para que la caja cuadre.',
    steps: [
      'Toca un acceso rápido (Hielo, Azúcar, Leche, Vasos/Conos) o escribe qué compraste.',
      'Ingresa el monto en soles (S/) y si pagaste en efectivo o Yape.',
      'Si compraste un insumo que controlas, marca "También sumar al stock de mi inventario".',
      'Si tienes boleta o recibo, tómale foto y toca "Guardar gasto".',
    ],
    tips: [
      'Anota el gasto ni bien regreses de comprar para que no se te olvide al cerrar caja.',
      'Si pagaste con dinero de la caja, el sistema lo descuenta solito de tu efectivo esperado.',
      'Una foto clara de la boleta ayuda a que todo esté transparente para el equipo.',
    ],
  },
  caja: {
    title: 'Cómo abrir y cerrar tu caja',
    intro: 'Así sabes exactamente cuánto dinero debe haber al final del día.',
    steps: [
      'Al empezar: ingresa cuánto sencillo inicial tienes y toca "Abrir caja del turno".',
      'Durante el turno: cada venta y gasto en efectivo se suma o resta automáticamente.',
      'Al terminar: cuenta tus billetes y monedas, escribe el monto real y revisa si hay diferencia.',
      'Si falta o sobra dinero, escribe el motivo y envía el cierre.',
    ],
    tips: [
      'El dinero de Yape se lleva aparte: no lo mezcles cuando cuentes el efectivo físico.',
      'Si el jefe retira dinero durante el día, regístralo como "Retiro" para que tu caja cuadre.',
      'Toma una foto del efectivo contado al cerrar como respaldo extra.',
    ],
  },
  asistencia: {
    title: 'Cómo marcar tu asistencia',
    intro: 'Registra tu llegada y salida con una selfie clara.',
    steps: [
      'Al llegar, toca "Registrar entrada" y tómate la foto.',
      'Si otra persona comparte este celular, cambia primero el nombre arriba.',
      'Al terminar tu turno, toca "Registrar salida" para calcular tus horas trabajadas.',
    ],
    tips: [
      'Párate frente a la luz para que tu foto de asistencia salga nítida.',
      'Marca tu entrada apenas llegues para aprovechar la tolerancia de tardanza.',
    ],
  },
  inventario: {
    title: 'Cómo revisar tu inventario',
    intro: 'Mantén los productos y materiales siempre listos para vender.',
    steps: [
      'Cambia entre Productos, Insumos, Recetas y Movimientos arriba.',
      'Fíjate en los colores: Verde = suficiente, Amarillo = por acabarse, Rojo = urgente.',
      'Usa el botón de flecha para anotar mermas, consumo o ajustes con su motivo.',
    ],
    tips: [
      'Cuando veas un helado, topping o producto de limpieza en amarillo o rojo, toca "Avisar" para notificar al BOSS.',
      'Las recetas descuentan automáticamente los insumos cada vez que vendes un producto.',
    ],
    nextAction: { label: 'Alertas de stock', section: 'alertas' },
  },
  ingresos: {
    title: 'Abastecimiento (solo BOSS)',
    intro: 'Registra aquí reposiciones por litro de helado, unidad de paletas o adoquines, toppings y productos de limpieza.',
    steps: [
      'Filtra rápido por categoría (Helado por litro, Paletas, Adoquines, Toppings o Limpieza).',
      'Escoge el artículo y escribe la cantidad exacta que llegó (el costo es opcional).',
      'Opcional: apunta proveedor, vencimiento o adjunta foto de la boleta.',
      'Al confirmar, el stock sube al instante y se marcan atendidas las alertas pendientes.',
    ],
    tips: [
      'Revisa siempre las fechas de vencimiento antes de guardar en la congeladora.',
      'Si aún no tienes detergente, Poet, limpiavidrios o toppings creados, cárgalos en 1 toque arriba.',
    ],
  },
  alertas: {
    title: 'Alertas de stock al instante',
    intro: 'Avisa al BOSS apenas notes que un helado, topping o producto de limpieza se está terminando.',
    steps: [
      'Si eres colaborador, elige el producto o insumo, marca si se termina o ya se agotó y toca "Enviar alerta".',
      'El BOSS la recibe en tiempo real para abastecerlo por litro, unidad o paquete.',
    ],
    tips: [
      'Avisar a tiempo evita decirle "no hay" al cliente en hora punta.',
    ],
  },
  limpieza: {
    title: 'Apartado de limpieza',
    intro: 'Aquí están separados todos los productos de limpieza (Detergente, Poet, limpiavidrios, lejía y más).',
    steps: [
      'Colaborador: revisa qué falta y toca "Avisar que se está terminando" para alertar al BOSS en un segundo.',
      'BOSS: carga la lista base, agrega nuevos artículos, descuenta uso o toca "Abastecer".',
    ],
    tips: [
      'Así el inventario de helados y toppings siempre queda limpio y fácil de revisar.',
    ],
    nextAction: { label: 'Alertas de stock', section: 'alertas' },
  },
  colaboradores: {
    title: 'Cómo organizar al equipo',
    intro: 'Administra los permisos de tus colaboradores desde un solo lugar.',
    steps: [
      'Activa o desactiva qué puede hacer cada persona (gastos, ingresos, ajustes, caja).',
      'Configura su horario de entrada y salida para el cálculo automático de tardanzas.',
    ],
    tips: [
      'Si alguien solo cubre un turno hoy, también puede usar el registro rápido por nombre.',
    ],
  },
  reportes: {
    title: 'Cómo descargar tus reportes',
    intro: 'Obtén resúmenes listos para imprimir, enviar o revisar en Excel.',
    steps: [
      'Elige las fechas que quieres consultar (hoy, semana o mes).',
      'Toca Excel o PDF para descargar el documento con el logo oficial de CONGELATTO.',
    ],
    tips: [
      'Guarda un PDF de cierre cada fin de semana para comparar tus mejores días.',
    ],
  },
  solicitudes: {
    title: 'Solicitudes de eliminación',
    intro: 'Si hubo un error al registrar una venta o gasto, aquí se solicita y el BOSS autoriza.',
    steps: [
      'Colaborador: elige la venta o gasto equivocado, escribe el motivo y envía al BOSS.',
      'BOSS: revisa la solicitud en vivo y toca "Aprobar y anular" o "Rechazar".',
    ],
    tips: [
      'Nada se borra sin permiso: el registro original siempre queda guardado en el historial.',
      'También puedes tocar el botón "Error" junto a cualquier venta o gasto reciente.',
    ],
  },
  historial: {
    title: 'Cómo revisar el historial',
    intro: 'Cada venta, gasto, ajuste y cambio de caja queda guardado aquí.',
    steps: [
      'Usa los filtros para encontrar rápido un movimiento por fecha, persona o tipo.',
      'Toca cualquier fila para ver el detalle completo.',
    ],
    tips: [
      'El historial sirve para resolver cualquier duda sobre vueltos, anulaciones o diferencias.',
    ],
  },
  configuracion: {
    title: 'Cómo configurar CONGELATTO',
    intro: 'Personaliza el nombre del negocio, número de Yape y horarios.',
    steps: [
      'Si aún no ves productos en Ventas, toca "Cargar catálogo oficial".',
      'Anota tu número de Yape para que salga como recordatorio al cobrar.',
      'Guarda tus cambios con el botón inferior.',
    ],
    tips: [
      'En celular puedes instalar CONGELATTO en tu pantalla de inicio para abrirlo como app.',
      'Conecta Google cuando quieras ver las ventas de todos los celulares en tiempo real.',
    ],
  },
};

export const ConitoAvatar: React.FC<{ sizeClass?: string; alt?: string; className?: string }> = ({
  sizeClass = 'w-12 h-12',
  alt = 'Conito, guía de CONGELATTO',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-[#FDEEF2] border border-[#F27D9E]/40 text-[#C8436B] flex items-center justify-center shrink-0 ${className}`}
        aria-label={alt}
      >
        <IceCreamCone className="w-6 h-6" />
      </div>
    );
  }
  return (
    <img
      src={CONITO_MASCOT_URL}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} rounded-full object-cover bg-[#FFF9F2] shrink-0 ${className}`}
    />
  );
};

export const ConitoHeroMascot: React.FC<{ sizeClass?: string; alt?: string }> = ({
  sizeClass = 'w-28 h-28 sm:w-32 sm:h-32',
  alt = 'Conito, tu mascota guía de CONGELATTO',
}) => {
  const [failed, setFailed] = useState(false);
  return (
    <div className={`${sizeClass} relative shrink-0 animate-conito-float select-none`}>
      <div className="w-full h-full rounded-[2rem] bg-white border-2 border-[#F27D9E]/45 shadow-md overflow-hidden p-1">
        {failed ? (
          <div className="w-full h-full rounded-[1.6rem] bg-[#FDEEF2] text-[#C8436B] flex items-center justify-center">
            <IceCreamCone className="w-12 h-12" />
          </div>
        ) : (
          <img
            src={CONITO_MASCOT_URL}
            alt={alt}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full rounded-[1.6rem] object-cover bg-[#FFF9F2]"
          />
        )}
      </div>
    </div>
  );
};

interface Props {
  activeSection: AppSection;
  hidden: boolean;
  onHide: () => void;
  onNavigate: (section: AppSection) => void;
  forceOpenSignal?: number;
}

export const ConitoGuide: React.FC<Props> = ({
  activeSection,
  hidden,
  onHide,
  onNavigate,
  forceOpenSignal = 0,
}) => {
  const { activeActorName, isBoss, isLocalMode } = useAuth();
  const { products, activeCashSession, todayAttendance, alerts } = useData();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'pasos' | 'consejos'>('pasos');
  const [tipIndex, setTipIndex] = useState(0);

  // Reset tip index when switching screens so content feels fresh
  useEffect(() => {
    setTipIndex(0);
  }, [activeSection]);

  // Open panel explicitly if requested from menu ("Ayuda de Conito")
  useEffect(() => {
    if (forceOpenSignal > 0) {
      setOpen(true);
    }
  }, [forceOpenSignal]);

  const guide = SECTION_GUIDES[activeSection];

  // Smart, contextual live reminder tailored to the collaborator's actual state
  const liveSuggestion = useMemo<{ text: string; actionLabel: string; section: AppSection } | null>(() => {
    if (products.length === 0 && activeSection !== 'configuracion') {
      return {
        text: 'Todavía no hay productos cargados. Carga el menú oficial para empezar a vender.',
        actionLabel: 'Ir al inicio',
        section: 'inicio',
      };
    }
    if (!todayAttendance && activeSection !== 'asistencia') {
      return {
        text: `${activeActorName}, aún no marcas tu entrada de hoy.`,
        actionLabel: 'Marcar entrada',
        section: 'asistencia',
      };
    }
    if (!activeCashSession && activeSection !== 'caja') {
      return {
        text: 'Recuerda abrir tu caja antes de empezar a cobrar.',
        actionLabel: 'Abrir caja',
        section: 'caja',
      };
    }
    if ((isBoss || isLocalMode) && alerts.length > 0 && activeSection !== 'alertas') {
      return {
        text: `Hay ${alerts.length} producto(s) o insumo(s) con stock bajo o por vencer.`,
        actionLabel: 'Ver alertas',
        section: 'alertas',
      };
    }
    return null;
  }, [products.length, todayAttendance, activeCashSession, alerts.length, activeSection, activeActorName, isBoss, isLocalMode]);

  if (hidden && !open) return null;

  const currentTip = guide.tips[tipIndex % guide.tips.length];

  const handleGo = (section: AppSection) => {
    onNavigate(section);
    setOpen(false);
  };

  return (
    <div className="fixed bottom-[72px] lg:bottom-5 right-3.5 lg:right-6 z-40 flex flex-col items-end gap-2.5 no-print pointer-events-none">
      {/* Guide Card Popover */}
      {open && (
        <section
          role="dialog"
          aria-label="Guía de Conito"
          className="pointer-events-auto w-[min(340px,calc(100vw-28px))] bg-white rounded-3xl border border-[#70452E]/15 shadow-xl overflow-hidden animate-conito-pop"
        >
          {/* Header */}
          <div className="px-4 py-3.5 bg-[#FFF5E9] border-b border-[#70452E]/10 flex items-center gap-3">
            <div className="rounded-full border-2 border-white shadow-xs overflow-hidden shrink-0">
              <ConitoAvatar sizeClass="w-12 h-12" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold text-[#C8436B]">Conito · Tu guía</div>
              <h3 className="text-sm font-extrabold text-[#3B261C] truncate">{guide.title}</h3>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Cerrar guía de Conito"
              className="min-w-[36px] min-h-[36px] rounded-xl text-[#70452E]/70 hover:bg-white hover:text-[#3B261C] flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3.5 max-h-[58vh] overflow-y-auto">
            <p className="text-xs text-[#70452E]/90 leading-relaxed">
              ¡Hola, <strong className="text-[#3B261C]">{activeActorName}</strong>! {guide.intro}
            </p>

            {/* Live contextual suggestion */}
            {liveSuggestion && (
              <div className="rounded-2xl bg-[#EAF7F5] border border-[#55B8AE]/30 p-3 flex items-center justify-between gap-2.5">
                <p className="text-[11px] font-semibold text-[#1F5650] leading-snug">
                  {liveSuggestion.text}
                </p>
                <button
                  type="button"
                  onClick={() => handleGo(liveSuggestion.section)}
                  className="shrink-0 min-h-[34px] px-3 rounded-xl bg-white border border-[#55B8AE]/40 text-[#1F5650] text-[11px] font-bold hover:bg-[#55B8AE] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  {liveSuggestion.actionLabel}
                </button>
              </div>
            )}

            {/* Segmented tabs: Steps vs Tips */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#FFF9F2] rounded-2xl border border-[#70452E]/10">
              <button
                type="button"
                onClick={() => setTab('pasos')}
                className={`min-h-[36px] px-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'pasos'
                    ? 'bg-white text-[#C8436B] shadow-xs'
                    : 'text-[#70452E]/75 hover:text-[#3B261C]'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                ¿Cómo lo hago?
              </button>
              <button
                type="button"
                onClick={() => setTab('consejos')}
                className={`min-h-[36px] px-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'consejos'
                    ? 'bg-white text-[#379187] shadow-xs'
                    : 'text-[#70452E]/75 hover:text-[#3B261C]'
                }`}
              >
                <Lightbulb className="w-3.5 h-3.5" />
                Consejos
              </button>
            </div>

            {tab === 'pasos' ? (
              <ol className="space-y-2">
                {guide.steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-xs text-[#3B261C] leading-snug">
                    <span className="w-5 h-5 rounded-full bg-[#FDEEF2] text-[#C8436B] font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      {i + 1}
                    </span>
                    <span className="pt-0.5">{step}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="space-y-2.5">
                <div className="rounded-2xl bg-[#FFF9F2] border border-[#70452E]/10 p-3.5 text-xs text-[#3B261C] leading-relaxed min-h-[68px] flex items-center">
                  {currentTip}
                </div>
                {guide.tips.length > 1 && (
                  <div className="flex items-center justify-between text-[11px] text-[#70452E]/70">
                    <span className="tabular-nums font-semibold">
                      Consejo {(tipIndex % guide.tips.length) + 1} de {guide.tips.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setTipIndex((i) => (i - 1 + guide.tips.length) % guide.tips.length)
                        }
                        aria-label="Consejo anterior"
                        className="min-w-[34px] min-h-[34px] rounded-xl border border-[#70452E]/15 hover:bg-[#FFF5E9] flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setTipIndex((i) => (i + 1) % guide.tips.length)}
                        className="min-h-[34px] px-3 rounded-xl border border-[#70452E]/15 hover:bg-[#FFF5E9] text-[#3B261C] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        Siguiente
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Quick action shortcuts */}
            <div className="pt-2 border-t border-[#70452E]/10 space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                {activeSection !== 'ventas' && (
                  <button
                    type="button"
                    onClick={() => handleGo('ventas')}
                    className="min-h-[36px] px-2.5 rounded-xl bg-[#FDEEF2] text-[#C8436B] text-[11px] font-bold hover:bg-[#F27D9E] hover:text-white transition-colors inline-flex items-center justify-between cursor-pointer"
                  >
                    <span>Vender</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
                {activeSection !== 'gastos' && (
                  <button
                    type="button"
                    onClick={() => handleGo('gastos')}
                    className="min-h-[36px] px-2.5 rounded-xl bg-[#FFF5E9] text-[#70452E] text-[11px] font-bold hover:bg-[#70452E] hover:text-white transition-colors inline-flex items-center justify-between cursor-pointer"
                  >
                    <span>Anotar gasto</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
                {activeSection !== 'caja' && (
                  <button
                    type="button"
                    onClick={() => handleGo('caja')}
                    className="min-h-[36px] px-2.5 rounded-xl bg-[#EAF7F5] text-[#1F5650] text-[11px] font-bold hover:bg-[#55B8AE] hover:text-white transition-colors inline-flex items-center justify-between cursor-pointer"
                  >
                    <span>Caja</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
                {activeSection !== 'asistencia' && (
                  <button
                    type="button"
                    onClick={() => handleGo('asistencia')}
                    className="min-h-[36px] px-2.5 rounded-xl bg-[#F5EFF7] text-[#5C3D67] text-[11px] font-bold hover:bg-[#A77AB4] hover:text-white transition-colors inline-flex items-center justify-between cursor-pointer"
                  >
                    <span>Asistencia</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onHide();
                }}
                className="w-full min-h-[32px] text-[11px] font-medium text-[#70452E]/65 hover:text-[#70452E] inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <EyeOff className="w-3 h-3" />
                Ocultar a Conito por ahora
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Floating Mascot Trigger */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={open ? 'Cerrar guía de Conito' : 'Abrir guía y consejos de Conito'}
        className="pointer-events-auto group flex items-center gap-2 rounded-full bg-white border-2 border-[#F27D9E]/60 shadow-lg hover:shadow-xl p-1 pr-3 lg:pr-3.5 transition-transform duration-200 hover:scale-[1.03] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F27D9E] cursor-pointer animate-conito-float"
      >
        <ConitoAvatar sizeClass="w-11 h-11 lg:w-12 lg:h-12" />
        <span className="hidden sm:inline text-xs font-extrabold text-[#3B261C] whitespace-nowrap">
          {open ? 'Cerrar' : 'Ayuda'}
        </span>
        <span className="sm:hidden text-[11px] font-extrabold text-[#3B261C] whitespace-nowrap">
          {open ? 'Cerrar' : 'Guía'}
        </span>
      </button>
    </div>
  );
};
