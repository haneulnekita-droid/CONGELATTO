import React, { useState } from 'react';
import { Check, UserPlus, X } from 'lucide-react';
import { cleanDniInput, useAuth } from '../../context/AuthContext.tsx';
import { WORKER_COLORS } from '../../types/index.ts';
import { getLimaNowParts, formatLimaDisplayDate } from '../../lib/format.ts';

interface Props {
  open: boolean;
  onClose: () => void;
  onSwitched?: (name: string) => void;
}

export const WorkerSwitcherModal: React.FC<Props> = ({ open, onClose, onSwitched }) => {
  const { activeActorName, recentWorkers, setDailyWorkerByName } = useAuth();
  const [nameInput, setNameInput] = useState('');
  const [dniInput, setDniInput] = useState('');
  const [selectedColor, setSelectedColor] = useState(WORKER_COLORS[0]);
  const [error, setError] = useState('');

  if (!open) return null;

  const today = formatLimaDisplayDate(getLimaNowParts().dateKey);

  const handleSelectExisting = (name: string, color: string, flavorName: string, dni?: string) => {
    setDailyWorkerByName(name, color, flavorName, dni);
    onSwitched?.(name);
    onClose();
  };

  const handleAddNew = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameInput.trim();
    const cleanDni = cleanDniInput(dniInput);
    if (clean.length < 2) {
      setError('Escribe al menos 2 letras para tu nombre.');
      return;
    }
    if (cleanDni.length > 0 && cleanDni.length !== 8) {
      setError('Si escribes tu DNI, debe tener 8 dígitos numéricos.');
      return;
    }
    setDailyWorkerByName(clean, selectedColor.hex, selectedColor.flavorName, cleanDni || undefined);
    setNameInput('');
    setDniInput('');
    setError('');
    onSwitched?.(clean);
    onClose();
  };

  const previewInitial = (nameInput.trim()[0] || '?').toUpperCase();

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-3xl border border-[#70452E]/10 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-[#FFF5E9] border-b border-[#70452E]/10 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-[#3B261C]">¿Quién atiende hoy?</h2>
            <p className="text-xs text-[#70452E]/75">
              Cambia de persona en 1 toque · {today}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[#70452E] hover:bg-white/80 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {recentWorkers.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-xs font-bold text-[#70452E]/75">
                Toca tu nombre para continuar
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {recentWorkers.map((w) => {
                  const isCurrent = w.name.toLowerCase() === activeActorName.toLowerCase();
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => handleSelectExisting(w.name, w.color, w.flavorName, w.dni)}
                      className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                        isCurrent
                          ? 'bg-[#FDEEF2] border-[#F27D9E] ring-2 ring-[#F27D9E]/20'
                          : 'bg-[#FFF9F2] border-[#70452E]/15 hover:border-[#55B8AE]'
                      }`}
                    >
                      <span
                        className="w-10 h-10 rounded-full text-white font-extrabold text-base flex items-center justify-center shrink-0"
                        style={{ backgroundColor: w.color }}
                      >
                        {(w.name[0] || '?').toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-[#3B261C] truncate">{w.name}</div>
                        <div className="text-[11px] text-[#70452E]/65 flex items-center gap-1">
                          {isCurrent ? (
                            <>
                              <Check className="w-3 h-3 text-[#D95980]" />
                              <span>Activo</span>
                            </>
                          ) : w.dni ? (
                            <span className="font-mono">DNI {w.dni}</span>
                          ) : (
                            <span>Sabor {w.flavorName}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={handleAddNew} className="space-y-3.5 pt-2 border-t border-[#70452E]/10">
            <div className="text-xs font-bold text-[#70452E]/75">
              O escribe un nombre nuevo para hoy
            </div>

            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-full text-white font-extrabold text-xl flex items-center justify-center shrink-0 transition-colors"
                style={{ backgroundColor: selectedColor.hex }}
              >
                {previewInitial}
              </div>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => {
                  setNameInput(e.target.value);
                  setError('');
                }}
                placeholder="Ej. Valeria, Carlos, Ana..."
                maxLength={40}
                className="flex-1 min-h-[48px] px-4 rounded-2xl border border-[#70452E]/20 bg-[#FFF9F2] text-sm font-semibold text-[#3B261C] focus:outline-none focus:ring-2 focus:ring-[#F27D9E]/40 focus:border-[#F27D9E]"
              />
            </div>

            <input
              type="text"
              inputMode="numeric"
              value={dniInput}
              onChange={(e) => {
                setDniInput(cleanDniInput(e.target.value));
                setError('');
              }}
              placeholder="DNI de 8 dígitos (recomendado)"
              maxLength={8}
              className="w-full min-h-[44px] px-4 rounded-2xl border border-[#70452E]/20 bg-[#FFF9F2] text-sm font-mono font-semibold text-[#3B261C] focus:outline-none focus:ring-2 focus:ring-[#55B8AE]/40 focus:border-[#55B8AE]"
            />

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[#70452E]/70">
                Elige tu color de sabor: <strong>{selectedColor.flavorName}</strong>
              </div>
              <div className="flex flex-wrap gap-2">
                {WORKER_COLORS.map((c) => {
                  const active = selectedColor.hex === c.hex;
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setSelectedColor(c)}
                      title={c.flavorName}
                      className={`min-h-[38px] px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                        active
                          ? 'border-[#3B261C] bg-[#FFF5E9] scale-[1.03]'
                          : 'border-[#70452E]/15 bg-white hover:bg-[#FFF9F2]'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full shrink-0"
                        style={{ backgroundColor: c.hex }}
                      />
                      <span>{c.flavorName}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <p className="text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] rounded-xl p-2.5">
                {error}
              </p>
            )}

            <button
              type="submit"
              className="w-full min-h-[48px] rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Empezar turno con este nombre
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
