import React, { useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { formatLimaDisplayDate } from '../../lib/format.ts';

export const AuditHistoryView: React.FC = () => {
  const { isBoss } = useAuth();
  const { auditLogs } = useData();
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (moduleFilter && l.module !== moduleFilter) return false;
      if (!q) return true;
      return (
        l.code.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.userName.toLowerCase().includes(q) ||
        l.operationType.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, search, moduleFilter]);

  if (!isBoss) {
    return (
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-10 text-center text-sm text-[#70452E]">
        Acceso exclusivo para el administrador BOSS.
      </div>
    );
  }

  const modules = Array.from(new Set(auditLogs.map((l) => l.module))).sort();

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <History className="w-5 h-5 text-[#70452E]" />
          <h2 className="text-base font-bold text-[#3B261C]">Historial inmutable y auditoría ({filtered.length})</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#70452E]/50" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar operación o usuario..."
              className="min-h-[40px] pl-9 pr-3 rounded-xl border border-[#70452E]/20 text-xs"
            />
          </div>
          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="min-h-[40px] px-3 rounded-xl border border-[#70452E]/20 text-xs bg-white"
          >
            <option value="">Todos los módulos</option>
            {modules.map((m) => (
              <option key={m} value={m} className="capitalize">{m}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-4 sm:p-5 overflow-x-auto">
        {filtered.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#70452E]/65">Sin registros de auditoría.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#70452E]/10 text-left text-xs text-[#70452E]/70">
                <th className="py-2.5 pr-3">Fecha / Hora</th>
                <th className="py-2.5 pr-3">Código</th>
                <th className="py-2.5 pr-3">Módulo / Tipo</th>
                <th className="py-2.5 pr-3">Detalle</th>
                <th className="py-2.5">Responsable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#70452E]/8">
              {filtered.map((l) => (
                <tr key={l.id} className="hover:bg-[#FFF9F2]">
                  <td className="py-2.5 pr-3 font-mono text-xs whitespace-nowrap text-[#70452E]/80">
                    {formatLimaDisplayDate(l.dateKey)} · {l.timeStr}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs font-semibold whitespace-nowrap">{l.code}</td>
                  <td className="py-2.5 pr-3 text-xs capitalize whitespace-nowrap">
                    <span className="font-bold text-[#3B261C]">{l.module}</span> · {l.operationType.replaceAll('_', ' ')}
                  </td>
                  <td className="py-2.5 pr-3 text-xs text-[#3B261C] max-w-md">
                    <div>{l.summary}</div>
                    {l.reason && <div className="text-[#70452E]/70 italic mt-0.5">Motivo: {l.reason}</div>}
                  </td>
                  <td className="py-2.5 text-xs text-[#70452E] whitespace-nowrap">{l.userName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
