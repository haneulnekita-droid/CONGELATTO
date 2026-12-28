import React, { useMemo, useState } from 'react';
import { Camera, Download, FileSpreadsheet, FileText, Users } from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useAuth } from '../../context/AuthContext.tsx';
import { useData } from '../../context/DataContext.tsx';
import { formatLimaDisplayDate, formatMinutesToHours, formatSoles, getLimaNowParts } from '../../lib/format.ts';
import { OFFICIAL_LOGO_URL } from '../../types/index.ts';
import { EvidencePhotoButton } from '../common/EvidenceComponents.tsx';
import { useToast } from '../common/Toast.tsx';

type ReportTab =
  | 'resumen'
  | 'por_colaborador'
  | 'ventas'
  | 'gastos'
  | 'caja'
  | 'asistencia'
  | 'ingresos'
  | 'inventario'
  | 'evidencias';

interface PhotoEvidenceRow {
  id: string;
  dateKey: string;
  timeStr: string;
  module: string;
  code: string;
  collaboratorName: string;
  detail: string;
  amount?: number;
  url?: string;
  mediaId?: string;
  storageStatus: 'nube_link' | 'nube_media' | 'local';
}

interface CollabStat {
  name: string;
  salesCount: number;
  totalSales: number;
  cashSales: number;
  yapeSales: number;
  expensesCount: number;
  totalExpenses: number;
  entriesCount: number;
  cashCount: number;
  workedMinutes: number;
  photosCount: number;
}

function getPhotoStatus(url?: string, mediaId?: string): 'nube_link' | 'nube_media' | 'local' | null {
  if (url && (url.startsWith('https://') || url.startsWith('http://'))) return 'nube_link';
  if (mediaId && mediaId.length >= 4) return 'nube_media';
  if (url && url.startsWith('data:image/')) return 'local';
  return null;
}

function getPhotoLabel(url?: string, mediaId?: string): string {
  const st = getPhotoStatus(url, mediaId);
  if (st === 'nube_link') return 'Ver foto (nube)';
  if (st === 'nube_media') return 'En la nube (ver en app)';
  if (st === 'local') return 'Guardada en este celular';
  return 'Sin foto';
}

function attachHyperlinksToSheet(
  ws: XLSX.WorkSheet,
  rows: Record<string, unknown>[],
  urlColumnMap: Record<string, (rowIndex: number) => string | undefined>,
): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  for (const [colName, getUrl] of Object.entries(urlColumnMap)) {
    const colIdx = headers.indexOf(colName);
    if (colIdx === -1) continue;
    for (let r = 0; r < rows.length; r++) {
      const targetUrl = getUrl(r);
      if (!targetUrl || (!targetUrl.startsWith('https://') && !targetUrl.startsWith('http://'))) continue;
      const addr = XLSX.utils.encode_cell({ r: r + 1, c: colIdx });
      if (ws[addr]) {
        ws[addr].l = { Target: targetUrl, Tooltip: 'Abrir foto en la nube para verificar' };
      }
    }
  }
}

async function loadLogoDataUrl(): Promise<string | null> {
  try {
    const res = await fetch(OFFICIAL_LOGO_URL);
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

const TAB_LABELS: { key: ReportTab; label: string }[] = [
  { key: 'resumen', label: 'Resumen' },
  { key: 'por_colaborador', label: 'Por Colaborador' },
  { key: 'ventas', label: 'Ventas' },
  { key: 'gastos', label: 'Gastos' },
  { key: 'caja', label: 'Cuadre Caja' },
  { key: 'asistencia', label: 'Asistencia' },
  { key: 'ingresos', label: 'Ingresos' },
  { key: 'inventario', label: 'Inventario' },
  { key: 'evidencias', label: 'Fotos / Evidencias' },
];

export const ReportsView: React.FC = () => {
  const { isBoss, isLocalMode, activeActorName, activeActorDni } = useAuth();
  const { sales, expenses, products, supplies, stockEntries, movements, attendance, cashSessions, team } = useData();
  const { showToast } = useToast();

  const { dateKey: todayKey, monthKey } = getLimaNowParts();
  const [tab, setTab] = useState<ReportTab>('resumen');
  const [mode, setMode] = useState<'dia' | 'mes' | 'rango'>(isBoss ? 'mes' : 'dia');
  const [dayVal, setDayVal] = useState(todayKey);
  const [monthVal, setMonthVal] = useState(monthKey);
  const [fromDate, setFromDate] = useState(`${monthKey}-01`);
  const [toDate, setToDate] = useState(todayKey);
  const [collabFilter, setCollabFilter] = useState('');

  const matchDate = (dk: string) => {
    if (mode === 'dia') return dk === dayVal;
    if (mode === 'mes') return dk.startsWith(monthVal);
    return dk >= fromDate && dk <= toDate;
  };

  // Collect all unique worker names across Cloud team + daily name-only shift records
  const collaboratorOptions = useMemo(() => {
    const map = new Map<string, string>();
    const add = (name?: string) => {
      const clean = (name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    };
    team.forEach((m) => add(m.displayName));
    sales.forEach((s) => add(s.cashierName));
    expenses.forEach((e) => add(e.responsibleName));
    cashSessions.forEach((c) => add(c.collaboratorName));
    attendance.forEach((a) => add(a.userName));
    stockEntries.forEach((en) => add(en.receivedByName));
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'es'));
  }, [team, sales, expenses, cashSessions, attendance, stockEntries]);

  const matchCollab = (name?: string, uid?: string) => {
    if (!collabFilter) return true;
    const f = collabFilter.toLowerCase();
    return (name || '').trim().toLowerCase() === f || uid === collabFilter;
  };

  const filtered = useMemo(() => {
    const s = sales.filter((x) => matchDate(x.dateKey) && matchCollab(x.cashierName, x.cashierUid));
    const e = expenses.filter((x) => matchDate(x.dateKey) && matchCollab(x.responsibleName, x.responsibleUid));
    const a = attendance.filter((x) => matchDate(x.dateKey) && matchCollab(x.userName, x.userUid));
    const c = cashSessions.filter((x) => matchDate(x.dateKey) && matchCollab(x.collaboratorName, x.collaboratorUid));
    const en = stockEntries.filter((x) => matchDate(x.dateKey) && matchCollab(x.receivedByName, x.receivedByUid));
    const mov = movements.filter((x) => matchDate(x.dateKey) && matchCollab(x.userName, x.userUid));
    return { sales: s, expenses: e, attendance: a, cash: c, entries: en, movements: mov };
  }, [sales, expenses, attendance, cashSessions, stockEntries, movements, mode, dayVal, monthVal, fromDate, toDate, collabFilter]);

  const evidences = useMemo<PhotoEvidenceRow[]>(() => {
    const rows: PhotoEvidenceRow[] = [];
    for (const s of filtered.sales) {
      const st = getPhotoStatus(s.receiptUrl, s.receiptMediaId);
      if (!st) continue;
      rows.push({
        id: `ev_sale_${s.id}`,
        dateKey: s.dateKey,
        timeStr: s.timeStr,
        module: s.paymentMethod === 'yape' ? 'Venta Yape' : 'Venta',
        code: s.code,
        collaboratorName: s.cashierName,
        detail: s.items.map((i) => `${i.quantity}x ${i.name}`).join(', '),
        amount: s.total,
        url: s.receiptUrl,
        mediaId: s.receiptMediaId,
        storageStatus: st,
      });
    }
    for (const e of filtered.expenses) {
      const st = getPhotoStatus(e.receiptUrl, e.receiptMediaId);
      if (!st) continue;
      rows.push({
        id: `ev_exp_${e.id}`,
        dateKey: e.dateKey,
        timeStr: e.timeStr,
        module: e.isInventoryPurchase ? 'Boleta compra insumo' : 'Boleta gasto',
        code: e.code,
        collaboratorName: e.responsibleName,
        detail: e.concept,
        amount: e.amount,
        url: e.receiptUrl,
        mediaId: e.receiptMediaId,
        storageStatus: st,
      });
    }
    for (const c of filtered.cash) {
      const st = getPhotoStatus(c.closingPhotoUrl, c.closingMediaId);
      if (!st) continue;
      rows.push({
        id: `ev_cash_${c.id}`,
        dateKey: c.dateKey,
        timeStr: c.closedAtStr || c.openedAtStr,
        module: 'Cierre de caja',
        code: c.code,
        collaboratorName: c.collaboratorName,
        detail: `Contado: ${c.countedCash !== undefined ? formatSoles(c.countedCash) : '—'} (Esp: ${formatSoles(c.expectedCash)})`,
        amount: c.countedCash,
        url: c.closingPhotoUrl,
        mediaId: c.closingMediaId,
        storageStatus: st,
      });
    }
    for (const en of filtered.entries) {
      const st = getPhotoStatus(en.receiptUrl, en.receiptMediaId);
      if (!st) continue;
      rows.push({
        id: `ev_ing_${en.id}`,
        dateKey: en.dateKey,
        timeStr: en.timeStr,
        module: 'Ingreso stock',
        code: en.code,
        collaboratorName: en.receivedByName,
        detail: `${en.quantity} ${en.unit} ${en.targetName}`,
        amount: en.totalCost,
        url: en.receiptUrl,
        mediaId: en.receiptMediaId,
        storageStatus: st,
      });
    }
    for (const a of filtered.attendance) {
      const stIn = getPhotoStatus(a.checkInPhotoUrl, a.checkInMediaId);
      if (stIn) {
        rows.push({
          id: `ev_att_in_${a.id}`,
          dateKey: a.dateKey,
          timeStr: a.checkInTime || '',
          module: 'Asistencia entrada',
          code: a.dateKey,
          collaboratorName: a.userName,
          detail: a.isLate ? `Entrada con tardanza (${a.lateMinutes} min)` : 'Entrada puntual',
          url: a.checkInPhotoUrl,
          mediaId: a.checkInMediaId,
          storageStatus: stIn,
        });
      }
      const stOut = getPhotoStatus(a.checkOutPhotoUrl, a.checkOutMediaId);
      if (stOut) {
        rows.push({
          id: `ev_att_out_${a.id}`,
          dateKey: a.dateKey,
          timeStr: a.checkOutTime || '',
          module: 'Asistencia salida',
          code: a.dateKey,
          collaboratorName: a.userName,
          detail: `Horas trabajadas: ${formatMinutesToHours(a.workedMinutes)}`,
          url: a.checkOutPhotoUrl,
          mediaId: a.checkOutMediaId,
          storageStatus: stOut,
        });
      }
    }
    return rows.sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.timeStr.localeCompare(a.timeStr));
  }, [filtered]);

  const byCollaborator = useMemo<CollabStat[]>(() => {
    const map = new Map<string, CollabStat>();
    const ensure = (nameRaw?: string): CollabStat => {
      const clean = (nameRaw || 'Sin nombre').trim() || 'Sin nombre';
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          name: clean,
          salesCount: 0,
          totalSales: 0,
          cashSales: 0,
          yapeSales: 0,
          expensesCount: 0,
          totalExpenses: 0,
          entriesCount: 0,
          cashCount: 0,
          workedMinutes: 0,
          photosCount: 0,
        });
      }
      return map.get(key)!;
    };

    for (const s of filtered.sales) {
      if (s.status !== 'completada') continue;
      const st = ensure(s.cashierName);
      st.salesCount++;
      st.totalSales += s.total;
      if (s.paymentMethod === 'efectivo') st.cashSales += s.total;
      else st.yapeSales += s.total;
    }
    for (const e of filtered.expenses) {
      if (e.status !== 'activo') continue;
      const st = ensure(e.responsibleName);
      st.expensesCount++;
      st.totalExpenses += e.amount;
    }
    for (const en of filtered.entries) {
      ensure(en.receivedByName).entriesCount++;
    }
    for (const c of filtered.cash) {
      ensure(c.collaboratorName).cashCount++;
    }
    for (const a of filtered.attendance) {
      ensure(a.userName).workedMinutes += a.workedMinutes || 0;
    }
    for (const ev of evidences) {
      ensure(ev.collaboratorName).photosCount++;
    }

    return Array.from(map.values()).sort((a, b) => b.totalSales - a.totalSales || a.name.localeCompare(b.name, 'es'));
  }, [filtered, evidences]);

  const summary = useMemo(() => {
    const validSales = filtered.sales.filter((s) => s.status === 'completada');
    const totalSales = validSales.reduce((a, s) => a + s.total, 0);
    const cashSales = validSales.filter((s) => s.paymentMethod === 'efectivo').reduce((a, s) => a + s.total, 0);
    const yapeSales = validSales.filter((s) => s.paymentMethod === 'yape').reduce((a, s) => a + s.total, 0);
    const operatingExpenses = filtered.expenses
      .filter((e) => e.status === 'activo' && !e.isInventoryPurchase)
      .reduce((a, e) => a + e.amount, 0);
    const inventoryPurchases = filtered.expenses
      .filter((e) => e.status === 'activo' && e.isInventoryPurchase)
      .reduce((a, e) => a + e.amount, 0);
    const operatingResult = totalSales - operatingExpenses;
    const totalCashOut = filtered.expenses
      .filter((e) => e.status === 'activo' && e.paymentMethod === 'efectivo')
      .reduce((a, e) => a + e.amount, 0);
    const netCashFlow = cashSales - totalCashOut;
    return {
      totalSales,
      cashSales,
      yapeSales,
      operatingExpenses,
      inventoryPurchases,
      operatingResult,
      netCashFlow,
      salesCount: validSales.length,
    };
  }, [filtered]);

  if (!isBoss) {
    const daySales = sales.filter((s) => s.dateKey === dayVal);
    const validDaySales = daySales.filter((s) => s.status === 'completada');
    const dayExpenses = expenses.filter((e) => e.dateKey === dayVal);
    const validDayExpenses = dayExpenses.filter((e) => e.status === 'activo');
    const dayCash = cashSessions.filter((c) => c.dateKey === dayVal);
    const dayAtt = attendance.find((a) => a.dateKey === dayVal);

    const totalSales = validDaySales.reduce((acc, s) => acc + s.total, 0);
    const cashSales = validDaySales
      .filter((s) => s.paymentMethod === 'efectivo')
      .reduce((acc, s) => acc + s.total, 0);
    const yapeSales = validDaySales
      .filter((s) => s.paymentMethod === 'yape')
      .reduce((acc, s) => acc + s.total, 0);
    const totalExpenses = validDayExpenses.reduce((acc, e) => acc + e.amount, 0);
    const netCash =
      cashSales -
      validDayExpenses
        .filter((e) => e.paymentMethod === 'efectivo')
        .reduce((acc, e) => acc + e.amount, 0);

    const exportCollaboratorPdf = async () => {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const logo = await loadLogoDataUrl();
      if (logo) {
        pdf.addImage(logo, 'JPEG', 40, 28, 52, 52);
      }
      pdf.setFontSize(17);
      pdf.setTextColor('#70452E');
      pdf.text('CONGELATTO — Reporte del Día', 104, 48);
      pdf.setFontSize(10);
      pdf.setTextColor('#555555');
      pdf.text(
        `Fecha: ${formatLimaDisplayDate(dayVal)} · Colaborador: ${activeActorName}${activeActorDni ? ` (DNI ${activeActorDni})` : ''}`,
        104,
        66,
      );
      if (dayAtt) {
        pdf.text(
          `Asistencia: Entrada ${dayAtt.checkInTime || '—'} · Salida ${dayAtt.checkOutTime || 'Pendiente'} (${formatMinutesToHours(dayAtt.workedMinutes)})`,
          104,
          81,
        );
      }

      const lastY = () => (pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 180;

      autoTable(pdf, {
        startY: 102,
        head: [['Resumen de mi día', 'Importe']],
        body: [
          ['Cantidad de ventas completadas', String(validDaySales.length)],
          ['Ventas totales', formatSoles(totalSales)],
          ['Ventas en efectivo', formatSoles(cashSales)],
          ['Ventas por Yape', formatSoles(yapeSales)],
          ['Gastos e insumos registrados', formatSoles(totalExpenses)],
          ['Efectivo neto (ventas efec. − gastos efec.)', formatSoles(netCash)],
        ],
        headStyles: { fillColor: [242, 125, 158] },
      });

      if (daySales.length > 0) {
        autoTable(pdf, {
          startY: lastY() + 18,
          head: [['Hora', 'Código', 'Detalle', 'Pago', 'Estado', 'Total']],
          body: daySales.map((s) => [
            s.timeStr.slice(0, 5),
            s.code,
            s.items.map((i) => `${i.quantity}× ${i.name}`).join(', '),
            s.paymentMethod.toUpperCase(),
            s.status === 'anulada' ? 'Anulada' : 'OK',
            formatSoles(s.total),
          ]),
          headStyles: { fillColor: [85, 184, 174] },
          styles: { fontSize: 8.5 },
        });
      }

      if (dayExpenses.length > 0) {
        autoTable(pdf, {
          startY: lastY() + 18,
          head: [['Hora', 'Concepto', 'Categoría', 'Pago', 'Estado', 'Importe']],
          body: dayExpenses.map((e) => [
            e.timeStr.slice(0, 5),
            e.concept,
            e.category,
            e.paymentMethod.toUpperCase(),
            e.status === 'anulado' ? 'Anulado' : 'OK',
            formatSoles(e.amount),
          ]),
          headStyles: { fillColor: [167, 122, 180] },
          styles: { fontSize: 8.5 },
        });
      }

      if (dayCash.length > 0) {
        autoTable(pdf, {
          startY: lastY() + 18,
          head: [['Caja', 'Inicial', 'Esperado', 'Contado', 'Diferencia', 'Estado']],
          body: dayCash.map((c) => [
            c.code,
            formatSoles(c.openingAmount),
            formatSoles(c.expectedCash),
            c.countedCash !== undefined ? formatSoles(c.countedCash) : '—',
            c.difference !== undefined ? formatSoles(c.difference) : '—',
            c.status,
          ]),
          headStyles: { fillColor: [112, 69, 46] },
          styles: { fontSize: 8.5 },
        });
      }

      const safeName = activeActorName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 24) || 'turno';
      pdf.save(`CONGELATTO_Reporte_${dayVal}_${safeName}.pdf`);
      showToast('Reporte PDF del día descargado correctamente.', 'success');
    };

    return (
      <div className="space-y-5">
        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2">
            <div>
              <h2 className="text-lg font-extrabold text-[#3B261C]">Mi reporte del día</h2>
              <p className="text-xs text-[#70452E]/75">
                {activeActorName}
                {activeActorDni ? ` · DNI ${activeActorDni}` : ''} · Descarga tu resumen diario en PDF
              </p>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[#70452E]/70 mb-1">Fecha</label>
              <input
                type="date"
                value={dayVal}
                onChange={(e) => setDayVal(e.target.value)}
                className="min-h-[42px] px-3 rounded-xl border border-[#70452E]/20 text-sm bg-white"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => void exportCollaboratorPdf()}
            className="min-h-[48px] px-5 rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            Descargar reporte del día (PDF)
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-[#F27D9E]/30 p-4">
            <div className="text-xs text-[#70452E]/70">Mis ventas ({validDaySales.length})</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-[#C8436B] mt-1">
              {formatSoles(totalSales)}
            </div>
          </div>
          <div className="bg-[#EAF7F5] rounded-2xl border border-[#55B8AE]/30 p-4">
            <div className="text-xs text-[#235F59]">Efectivo</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-[#1F5650] mt-1">
              {formatSoles(cashSales)}
            </div>
          </div>
          <div className="bg-[#F5EFF7] rounded-2xl border border-[#A77AB4]/30 p-4">
            <div className="text-xs text-[#5C3D67]">Yape</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-[#5C3D67] mt-1">
              {formatSoles(yapeSales)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-[#70452E]/15 p-4">
            <div className="text-xs text-[#70452E]/70">Mis gastos ({validDayExpenses.length})</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-[#991B1B] mt-1">
              {formatSoles(totalExpenses)}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-3 overflow-x-auto">
          <h3 className="text-sm font-bold text-[#3B261C]">
            Ventas del {formatLimaDisplayDate(dayVal)} ({daySales.length})
          </h3>
          {daySales.length === 0 ? (
            <p className="text-xs text-[#70452E]/65 py-4 text-center">
              No hay ventas registradas en esta fecha.
            </p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#70452E]/10 text-left text-[#70452E]/70">
                  <th className="py-2 pr-3">Hora</th>
                  <th className="py-2 pr-3">Código</th>
                  <th className="py-2 pr-3">Detalle</th>
                  <th className="py-2 pr-3">Pago</th>
                  <th className="py-2 pr-3">Estado</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#70452E]/8">
                {daySales.map((s) => (
                  <tr key={s.id} className={s.status === 'anulada' ? 'opacity-55 line-through' : ''}>
                    <td className="py-2 pr-3 font-mono whitespace-nowrap">{s.timeStr.slice(0, 5)}</td>
                    <td className="py-2 pr-3 font-mono">{s.code}</td>
                    <td className="py-2 pr-3">{s.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}</td>
                    <td className="py-2 pr-3 uppercase font-semibold">{s.paymentMethod}</td>
                    <td className="py-2 pr-3">{s.status === 'anulada' ? 'Anulada' : 'OK'}</td>
                    <td className="py-2 text-right font-mono font-bold">{formatSoles(s.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-3 overflow-x-auto">
          <h3 className="text-sm font-bold text-[#3B261C]">
            Gastos del {formatLimaDisplayDate(dayVal)} ({dayExpenses.length})
          </h3>
          {dayExpenses.length === 0 ? (
            <p className="text-xs text-[#70452E]/65 py-4 text-center">
              No hay gastos registrados en esta fecha.
            </p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#70452E]/10 text-left text-[#70452E]/70">
                  <th className="py-2 pr-3">Hora</th>
                  <th className="py-2 pr-3">Concepto</th>
                  <th className="py-2 pr-3">Categoría</th>
                  <th className="py-2 pr-3">Pago</th>
                  <th className="py-2 text-right">Importe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#70452E]/8">
                {dayExpenses.map((e) => (
                  <tr key={e.id} className={e.status === 'anulado' ? 'opacity-55 line-through' : ''}>
                    <td className="py-2 pr-3 font-mono whitespace-nowrap">{e.timeStr.slice(0, 5)}</td>
                    <td className="py-2 pr-3 font-semibold">{e.concept}</td>
                    <td className="py-2 pr-3">{e.category}</td>
                    <td className="py-2 pr-3 uppercase font-semibold">{e.paymentMethod}</td>
                    <td className="py-2 text-right font-mono font-bold">{formatSoles(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {(dayCash.length > 0 || dayAtt) && (
          <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {dayAtt && (
              <div className="rounded-2xl bg-[#FFF9F2] p-4 space-y-1">
                <div className="font-bold text-[#3B261C]">Mi asistencia</div>
                <div>Entrada: <strong className="font-mono">{dayAtt.checkInTime || '—'}</strong></div>
                <div>Salida: <strong className="font-mono">{dayAtt.checkOutTime || 'Pendiente'}</strong></div>
                <div>Horas trabajadas: <strong className="font-mono">{formatMinutesToHours(dayAtt.workedMinutes)}</strong></div>
              </div>
            )}
            {dayCash.map((c) => (
              <div key={c.id} className="rounded-2xl bg-[#EAF7F5] p-4 space-y-1 text-[#1F5650]">
                <div className="font-bold">Caja {c.code}</div>
                <div>Inicial: <strong className="font-mono">{formatSoles(c.openingAmount)}</strong> · Esperado: <strong className="font-mono">{formatSoles(c.expectedCash)}</strong></div>
                <div>Contado: <strong className="font-mono">{c.countedCash !== undefined ? formatSoles(c.countedCash) : 'Sin cerrar'}</strong></div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  const buildSheets = () => {
    const ventasRows = filtered.sales.map((s) => ({
      Fecha: formatLimaDisplayDate(s.dateKey),
      Hora: s.timeStr,
      Codigo: s.code,
      Colaborador: s.cashierName,
      Productos: s.items.map((i) => `${i.quantity}x ${i.name}`).join('; '),
      Cantidad_Total: s.itemCount,
      Total_S: Number(s.total.toFixed(2)),
      Metodo_Pago: s.paymentMethod.toUpperCase(),
      Recibido_S: Number(s.cashReceived.toFixed(2)),
      Vuelto_S: Number(s.changeGiven.toFixed(2)),
      Foto_Evidencia: getPhotoLabel(s.receiptUrl, s.receiptMediaId),
      Estado: s.status,
    }));

    const gastosRows = filtered.expenses.map((e) => ({
      Fecha: formatLimaDisplayDate(e.dateKey),
      Hora: e.timeStr,
      Codigo: e.code,
      Responsable: e.responsibleName,
      Concepto: e.concept,
      Tipo: e.isInventoryPurchase ? 'Compra de inventario' : 'Gasto operativo',
      Categoria: e.category,
      Importe_S: Number(e.amount.toFixed(2)),
      Metodo_Pago: e.paymentMethod.toUpperCase(),
      Foto_Boleta: getPhotoLabel(e.receiptUrl, e.receiptMediaId),
      Estado: e.status,
    }));

    const cashRows = filtered.cash.map((c) => ({
      Fecha: formatLimaDisplayDate(c.dateKey),
      Codigo: c.code,
      Colaborador: c.collaboratorName,
      Abierta_Por: c.openedByName,
      Apertura: c.openedAtStr,
      Cierre: c.closedAtStr || '',
      Inicial_S: Number(c.openingAmount.toFixed(2)),
      Ventas_Efectivo_S: Number(c.cashSales.toFixed(2)),
      Ventas_Yape_S: Number(c.yapeSales.toFixed(2)),
      Gastos_Efectivo_S: Number(c.cashExpenses.toFixed(2)),
      Retiros_S: Number(c.withdrawals.toFixed(2)),
      Esperado_S: Number(c.expectedCash.toFixed(2)),
      Contado_S: c.countedCash !== undefined ? Number(c.countedCash.toFixed(2)) : '',
      Diferencia_S: c.difference !== undefined ? Number(c.difference.toFixed(2)) : '',
      Foto_Cierre: getPhotoLabel(c.closingPhotoUrl, c.closingMediaId),
      Estado: c.status,
    }));

    const attRows = filtered.attendance.map((a) => ({
      Fecha: formatLimaDisplayDate(a.dateKey),
      Colaborador: a.userName,
      Entrada: a.checkInTime || '',
      Foto_Entrada: getPhotoLabel(a.checkInPhotoUrl, a.checkInMediaId),
      Salida: a.checkOutTime || '',
      Foto_Salida: getPhotoLabel(a.checkOutPhotoUrl, a.checkOutMediaId),
      Horas_Trabajadas: formatMinutesToHours(a.workedMinutes),
      Tardanza_Min: a.lateMinutes,
      Estado: a.status,
    }));

    const ingresosRows = filtered.entries.map((en) => ({
      Fecha: formatLimaDisplayDate(en.dateKey),
      Hora: en.timeStr,
      Codigo: en.code,
      Recibido_Por: en.receivedByName,
      Tipo: en.targetType === 'product' ? 'Producto' : 'Insumo',
      Item: en.targetName,
      Cantidad: en.quantity,
      Unidad: en.unit,
      Costo_Unit_S: Number(en.unitCost.toFixed(2)),
      Total_S: Number(en.totalCost.toFixed(2)),
      Proveedor: en.supplier || '',
      Metodo_Pago: en.paymentMethod ? en.paymentMethod.toUpperCase() : '',
      Foto_Boleta: getPhotoLabel(en.receiptUrl, en.receiptMediaId),
    }));

    const collabRows = byCollaborator.map((c) => ({
      Colaborador: c.name,
      Nro_Ventas: c.salesCount,
      Total_Vendido_S: Number(c.totalSales.toFixed(2)),
      Ventas_Efectivo_S: Number(c.cashSales.toFixed(2)),
      Ventas_Yape_S: Number(c.yapeSales.toFixed(2)),
      Nro_Gastos: c.expensesCount,
      Total_Gastos_S: Number(c.totalExpenses.toFixed(2)),
      Ingresos_Stock: c.entriesCount,
      Cajas_Registradas: c.cashCount,
      Horas_Trabajadas: formatMinutesToHours(c.workedMinutes),
      Fotos_Adjuntas: c.photosCount,
    }));

    const evidenciasRows = evidences.map((ev) => ({
      Fecha: formatLimaDisplayDate(ev.dateKey),
      Hora: ev.timeStr,
      Modulo: ev.module,
      Codigo: ev.code,
      Colaborador: ev.collaboratorName,
      Detalle: ev.detail,
      Importe_S: ev.amount !== undefined ? Number(ev.amount.toFixed(2)) : '',
      Estado_Foto:
        ev.storageStatus === 'nube_link'
          ? 'En la nube (clic para abrir)'
          : ev.storageStatus === 'nube_media'
            ? 'En la nube (ver en la app)'
            : 'Solo en este celular (conectar Google para subir)',
      Enlace: ev.url && ev.url.startsWith('http') ? ev.url : '',
    }));

    const invRows = [
      ...products.map((p) => ({
        Tipo: 'Producto terminado',
        Nombre: p.name,
        Categoria: p.category,
        Stock_Actual: p.stock,
        Minimo: p.minStock,
        Unidad: p.unit,
        Precio_Venta_S: p.price,
        Estado: !p.trackStock ? 'Libre' : p.stock <= 0 ? 'ROJO - Agotado' : p.stock <= p.minStock ? 'ROJO - Bajo' : 'VERDE - OK',
      })),
      ...supplies.map((s) => ({
        Tipo: 'Insumo / Material',
        Nombre: s.name,
        Categoria: s.category,
        Stock_Actual: s.stock,
        Minimo: s.minStock,
        Unidad: s.unit,
        Precio_Venta_S: s.purchaseCost,
        Estado: s.stock <= 0 ? 'ROJO - Agotado' : s.stock <= s.minStock ? 'ROJO - Bajo' : 'VERDE - OK',
      })),
    ];

    const resumenRows = [
      { Concepto: 'Ventas totales (S/)', Importe_S: Number(summary.totalSales.toFixed(2)) },
      { Concepto: 'Efectivo recibido en ventas (S/)', Importe_S: Number(summary.cashSales.toFixed(2)) },
      { Concepto: 'Yape recibido en ventas (S/)', Importe_S: Number(summary.yapeSales.toFixed(2)) },
      { Concepto: 'Gastos operativos (sin inventario) (S/)', Importe_S: Number(summary.operatingExpenses.toFixed(2)) },
      { Concepto: 'Resultado operativo neto (S/)', Importe_S: Number(summary.operatingResult.toFixed(2)) },
      { Concepto: 'Compras de inventario (separado, no duplicado) (S/)', Importe_S: Number(summary.inventoryPurchases.toFixed(2)) },
      { Concepto: 'Flujo neto de efectivo (S/)', Importe_S: Number(summary.netCashFlow.toFixed(2)) },
      { Concepto: 'Total de fotos / evidencias registradas', Importe_S: evidences.length },
      { Concepto: 'Origen de los datos', Importe_S: isLocalMode ? 'Este dispositivo (Turno Rápido)' : 'Nube Firebase' },
    ];

    return { ventasRows, gastosRows, invRows, attRows, cashRows, resumenRows, collabRows, ingresosRows, evidenciasRows };
  };

  const exportExcel = (which: 'general' | ReportTab) => {
    const {
      ventasRows,
      gastosRows,
      invRows,
      attRows,
      cashRows,
      resumenRows,
      collabRows,
      ingresosRows,
      evidenciasRows,
    } = buildSheets();
    const wb = XLSX.utils.book_new();
    const add = (
      name: string,
      rows: Record<string, unknown>[],
      links?: Record<string, (r: number) => string | undefined>,
    ) => {
      const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Mensaje: 'Sin registros en este período' }]);
      if (links && rows.length > 0) attachHyperlinksToSheet(ws, rows, links);
      XLSX.utils.book_append_sheet(wb, ws, name);
    };

    const addVentas = () => add('Ventas', ventasRows, { Foto_Evidencia: (i) => filtered.sales[i]?.receiptUrl });
    const addGastos = () => add('Gastos_e_Insumos', gastosRows, { Foto_Boleta: (i) => filtered.expenses[i]?.receiptUrl });
    const addCaja = () => add('Cuadre_Caja', cashRows, { Foto_Cierre: (i) => filtered.cash[i]?.closingPhotoUrl });
    const addAtt = () =>
      add('Asistencia', attRows, {
        Foto_Entrada: (i) => filtered.attendance[i]?.checkInPhotoUrl,
        Foto_Salida: (i) => filtered.attendance[i]?.checkOutPhotoUrl,
      });
    const addIng = () => add('Ingresos_Stock', ingresosRows, { Foto_Boleta: (i) => filtered.entries[i]?.receiptUrl });
    const addEv = () =>
      add('Evidencias_Fotos', evidenciasRows, {
        Estado_Foto: (i) => evidences[i]?.url,
        Enlace: (i) => evidences[i]?.url,
      });

    if (which === 'general') {
      add('Resumen_Financiero', resumenRows);
      add('Por_Colaborador', collabRows);
      addVentas();
      addGastos();
      addCaja();
      addAtt();
      addIng();
      addEv();
    } else if (which === 'resumen') add('Resumen_Financiero', resumenRows);
    else if (which === 'por_colaborador') add('Por_Colaborador', collabRows);
    else if (which === 'ventas') addVentas();
    else if (which === 'gastos') addGastos();
    else if (which === 'caja') addCaja();
    else if (which === 'asistencia') addAtt();
    else if (which === 'ingresos') addIng();
    else if (which === 'inventario') add('Inventario', invRows);
    else if (which === 'evidencias') addEv();

    const periodTag = mode === 'dia' ? dayVal : mode === 'mes' ? monthVal : `${fromDate}_a_${toDate}`;
    XLSX.writeFile(wb, `CONGELATTO_${which}_${periodTag}.xlsx`);
    showToast(
      which === 'general'
        ? 'Excel completo (8 hojas con fotos y colaboradores) descargado.'
        : 'Hoja Excel descargada correctamente.',
    );
  };

  const exportPdf = async () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const logo = await loadLogoDataUrl();
    if (logo) {
      doc.addImage(logo, 'JPEG', 40, 28, 56, 56);
    }
    doc.setFontSize(18);
    doc.setTextColor('#70452E');
    doc.text('CONGELATTO — Reporte General', 110, 50);
    doc.setFontSize(10);
    doc.setTextColor('#555555');
    const periodLabel = mode === 'dia' ? formatLimaDisplayDate(dayVal) : mode === 'mes' ? monthVal : `${fromDate} al ${toDate}`;
    doc.text(
      `Período: ${periodLabel} · ${collabFilter ? `Colaborador: ${collabFilter}` : 'Todos'} · America/Lima`,
      110,
      68,
    );

    const lastY = () => (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 260;

    autoTable(doc, {
      startY: 100,
      head: [['Resumen Financiero', 'Valor']],
      body: [
        ['Ventas totales', formatSoles(summary.totalSales)],
        ['Ventas en efectivo', formatSoles(summary.cashSales)],
        ['Ventas por Yape', formatSoles(summary.yapeSales)],
        ['Gastos operativos (sin inventario)', formatSoles(summary.operatingExpenses)],
        ['Resultado operativo neto', formatSoles(summary.operatingResult)],
        ['Compras de inventario (no duplicado)', formatSoles(summary.inventoryPurchases)],
        ['Flujo neto de efectivo', formatSoles(summary.netCashFlow)],
        ['Fotos / evidencias adjuntas', String(evidences.length)],
      ],
      headStyles: { fillColor: [242, 125, 158] },
    });

    if (byCollaborator.length > 0) {
      autoTable(doc, {
        startY: lastY() + 18,
        head: [['Colaborador', 'Ventas', 'Total (S/)', 'Gastos (S/)', 'Horas', 'Fotos']],
        body: byCollaborator.map((c) => [
          c.name,
          String(c.salesCount),
          formatSoles(c.totalSales),
          formatSoles(c.totalExpenses),
          formatMinutesToHours(c.workedMinutes),
          String(c.photosCount),
        ]),
        headStyles: { fillColor: [112, 69, 46] },
      });
    }

    if (filtered.sales.length > 0) {
      autoTable(doc, {
        startY: lastY() + 18,
        head: [['Fecha', 'Código', 'Pago', 'Colaborador', 'Foto', 'Total']],
        body: filtered.sales.slice(0, 45).map((s) => [
          `${formatLimaDisplayDate(s.dateKey)} ${s.timeStr.slice(0, 5)}`,
          s.code,
          s.paymentMethod.toUpperCase(),
          s.cashierName,
          getPhotoStatus(s.receiptUrl, s.receiptMediaId) ? 'Sí' : '—',
          formatSoles(s.total),
        ]),
        headStyles: { fillColor: [85, 184, 174] },
      });
    }

    if (filtered.expenses.length > 0) {
      autoTable(doc, {
        startY: lastY() + 18,
        head: [['Fecha', 'Concepto', 'Responsable', 'Pago', 'Foto', 'Importe']],
        body: filtered.expenses.slice(0, 35).map((e) => [
          formatLimaDisplayDate(e.dateKey),
          e.concept,
          e.responsibleName,
          e.paymentMethod.toUpperCase(),
          getPhotoStatus(e.receiptUrl, e.receiptMediaId) ? 'Sí' : '—',
          formatSoles(e.amount),
        ]),
        headStyles: { fillColor: [167, 122, 180] },
      });
    }

    if (filtered.cash.length > 0) {
      autoTable(doc, {
        startY: lastY() + 18,
        head: [['Fecha', 'Colaborador', 'Esperado', 'Contado', 'Diferencia', 'Foto']],
        body: filtered.cash.slice(0, 25).map((c) => [
          formatLimaDisplayDate(c.dateKey),
          c.collaboratorName,
          formatSoles(c.expectedCash),
          c.countedCash !== undefined ? formatSoles(c.countedCash) : '—',
          c.difference !== undefined ? formatSoles(c.difference) : '—',
          getPhotoStatus(c.closingPhotoUrl, c.closingMediaId) ? 'Sí' : '—',
        ]),
        headStyles: { fillColor: [55, 145, 135] },
      });
    }

    doc.save(`CONGELATTO_Reporte_${todayKey}.pdf`);
    showToast('Reporte PDF descargado correctamente.');
  };

  return (
    <div className="space-y-5">
      {/* Filters & Exports */}
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-bold text-[#70452E]/70 mb-1">Período</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
                className="min-h-[42px] px-3 rounded-xl border border-[#70452E]/20 text-sm bg-white"
              >
                <option value="dia">Por día</option>
                <option value="mes">Por mes</option>
                <option value="rango">Rango de fechas</option>
              </select>
            </div>
            {mode === 'dia' && (
              <input
                type="date"
                value={dayVal}
                onChange={(e) => setDayVal(e.target.value)}
                className="min-h-[42px] px-3 rounded-xl border border-[#70452E]/20 text-sm"
              />
            )}
            {mode === 'mes' && (
              <input
                type="month"
                value={monthVal}
                onChange={(e) => setMonthVal(e.target.value)}
                className="min-h-[42px] px-3 rounded-xl border border-[#70452E]/20 text-sm"
              />
            )}
            {mode === 'rango' && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-[#70452E]/20 text-sm"
                />
                <span className="text-xs">a</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-[#70452E]/20 text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-[11px] font-bold text-[#70452E]/70 mb-1">Colaborador</label>
              <select
                value={collabFilter}
                onChange={(e) => setCollabFilter(e.target.value)}
                className="min-h-[42px] px-3 rounded-xl border border-[#70452E]/20 text-sm bg-white"
              >
                <option value="">Todos los colaboradores</option>
                {collaboratorOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => exportExcel('general')}
              className="min-h-[44px] px-4 rounded-2xl bg-[#55B8AE] hover:bg-[#379187] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel completo (8 hojas + fotos)
            </button>
            <button
              onClick={() => void exportPdf()}
              className="min-h-[44px] px-4 rounded-2xl bg-[#F27D9E] hover:bg-[#D95980] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              Descargar PDF
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-[#FFF5E9] rounded-2xl">
          {TAB_LABELS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 ${
                tab === key ? 'bg-white text-[#3B261C] shadow-xs' : 'text-[#70452E]/70 hover:text-[#3B261C]'
              }`}
            >
              {key === 'por_colaborador' && <Users className="w-3.5 h-3.5" />}
              {key === 'evidencias' && <Camera className="w-3.5 h-3.5" />}
              <span>{label}</span>
              {key === 'evidencias' && evidences.length > 0 && (
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-[#EAF7F5] text-[#1F5650]">
                  {evidences.length}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Report Content */}
      <div className="bg-white rounded-3xl border border-[#70452E]/10 p-5 space-y-4 overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-[#3B261C]">
            Reporte: {TAB_LABELS.find((t) => t.key === tab)?.label}
          </h3>
          <button
            onClick={() => exportExcel(tab)}
            className="min-h-[38px] px-3.5 rounded-xl border border-[#55B8AE]/45 text-xs font-bold text-[#235F59] inline-flex items-center gap-1.5 hover:bg-[#EAF7F5] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar esta hoja (.xlsx)
          </button>
        </div>

        {tab === 'resumen' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-[#FFF9F2] border border-[#70452E]/10">
              <div className="text-xs text-[#70452E]/70">Ventas totales ({summary.salesCount})</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">{formatSoles(summary.totalSales)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#EAF7F5] border border-[#55B8AE]/30">
              <div className="text-xs text-[#235F59]">Efectivo recibido</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1 text-[#1F5650]">{formatSoles(summary.cashSales)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#F5EFF7] border border-[#A77AB4]/30">
              <div className="text-xs text-[#5C3D67]">Yape recibido</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1 text-[#5C3D67]">{formatSoles(summary.yapeSales)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#FDEEF2] border border-[#F27D9E]/30">
              <div className="text-xs text-[#9D2E50]">Fotos / Evidencias</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1 text-[#C8436B]">{evidences.length}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/20">
              <div className="text-xs text-[#991B1B]">Gastos operativos (sin inventario)</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1 text-[#991B1B]">{formatSoles(summary.operatingExpenses)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-white border border-[#70452E]/20">
              <div className="text-xs text-[#70452E]">Resultado operativo</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1 text-[#3B261C]">{formatSoles(summary.operatingResult)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#FFF5E9] border border-[#70452E]/15">
              <div className="text-xs text-[#70452E]">Compras de inventario (separado)</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1 text-[#70452E]">{formatSoles(summary.inventoryPurchases)}</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#EAF7F5]/60 border border-[#55B8AE]/25">
              <div className="text-xs text-[#1F5650]">Colaboradores activos</div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1 text-[#1F5650]">{byCollaborator.length}</div>
            </div>
          </div>
        )}

        {tab === 'por_colaborador' && (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#70452E]/10 text-left text-[#70452E]/70">
                <th className="py-2 pr-3">Colaborador</th>
                <th className="py-2 pr-3 text-right">Ventas</th>
                <th className="py-2 pr-3 text-right">Total S/</th>
                <th className="py-2 pr-3 text-right">Efectivo</th>
                <th className="py-2 pr-3 text-right">Yape</th>
                <th className="py-2 pr-3 text-right">Gastos</th>
                <th className="py-2 pr-3 text-right">Cajas</th>
                <th className="py-2 pr-3 text-right">Ingresos</th>
                <th className="py-2 pr-3 text-right">Horas</th>
                <th className="py-2 text-right">Fotos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#70452E]/8">
              {byCollaborator.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-[#70452E]/55">
                    Sin actividad registrada en este período.
                  </td>
                </tr>
              ) : (
                byCollaborator.map((c) => (
                  <tr key={c.name}>
                    <td className="py-2.5 pr-3 font-bold text-[#3B261C]">{c.name}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{c.salesCount}</td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#C8436B]">{formatSoles(c.totalSales)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{formatSoles(c.cashSales)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{formatSoles(c.yapeSales)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-[#991B1B]">{formatSoles(c.totalExpenses)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{c.cashCount}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{c.entriesCount}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{formatMinutesToHours(c.workedMinutes)}</td>
                    <td className="py-2.5 text-right font-mono font-bold text-[#379187]">{c.photosCount}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'ventas' && (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#70452E]/10 text-left text-[#70452E]/70">
                <th className="py-2 pr-3">Fecha / Hora</th>
                <th className="py-2 pr-3">Código</th>
                <th className="py-2 pr-3">Colaborador</th>
                <th className="py-2 pr-3">Detalle</th>
                <th className="py-2 pr-3">Pago</th>
                <th className="py-2 pr-3">Foto</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#70452E]/8">
              {filtered.sales.map((s) => (
                <tr key={s.id}>
                  <td className="py-2 pr-3 font-mono whitespace-nowrap">{formatLimaDisplayDate(s.dateKey)} {s.timeStr.slice(0, 5)}</td>
                  <td className="py-2 pr-3 font-mono">{s.code}</td>
                  <td className="py-2 pr-3 font-semibold">{s.cashierName}</td>
                  <td className="py-2 pr-3">{s.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}</td>
                  <td className="py-2 pr-3 uppercase font-semibold">{s.paymentMethod}</td>
                  <td className="py-2 pr-3">
                    <EvidencePhotoButton url={s.receiptUrl} mediaId={s.receiptMediaId} label="Ver" thumb />
                  </td>
                  <td className="py-2 text-right font-mono font-bold">{formatSoles(s.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'gastos' && (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#70452E]/10 text-left text-[#70452E]/70">
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Responsable</th>
                <th className="py-2 pr-3">Concepto</th>
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3">Pago</th>
                <th className="py-2 pr-3">Boleta</th>
                <th className="py-2 text-right">Importe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#70452E]/8">
              {filtered.expenses.map((e) => (
                <tr key={e.id}>
                  <td className="py-2 pr-3 font-mono whitespace-nowrap">{formatLimaDisplayDate(e.dateKey)}</td>
                  <td className="py-2 pr-3 font-semibold">{e.responsibleName}</td>
                  <td className="py-2 pr-3 font-semibold">{e.concept}</td>
                  <td className="py-2 pr-3">{e.isInventoryPurchase ? 'Compra inv.' : 'Gasto op.'}</td>
                  <td className="py-2 pr-3 uppercase">{e.paymentMethod}</td>
                  <td className="py-2 pr-3">
                    <EvidencePhotoButton url={e.receiptUrl} mediaId={e.receiptMediaId} label="Ver" thumb />
                  </td>
                  <td className="py-2 text-right font-mono font-bold">{formatSoles(e.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'caja' && (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#70452E]/10 text-left text-[#70452E]/70">
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Colaborador</th>
                <th className="py-2 pr-3 text-right">Inicial</th>
                <th className="py-2 pr-3 text-right">Efec.</th>
                <th className="py-2 pr-3 text-right">Yape</th>
                <th className="py-2 pr-3 text-right">Esperado</th>
                <th className="py-2 pr-3 text-right">Contado</th>
                <th className="py-2 pr-3 text-right">Dif.</th>
                <th className="py-2">Foto cierre</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#70452E]/8">
              {filtered.cash.map((c) => (
                <tr key={c.id}>
                  <td className="py-2 pr-3 font-mono whitespace-nowrap">{formatLimaDisplayDate(c.dateKey)}</td>
                  <td className="py-2 pr-3 font-semibold">{c.collaboratorName}</td>
                  <td className="py-2 pr-3 text-right font-mono">{formatSoles(c.openingAmount)}</td>
                  <td className="py-2 pr-3 text-right font-mono">{formatSoles(c.cashSales)}</td>
                  <td className="py-2 pr-3 text-right font-mono">{formatSoles(c.yapeSales)}</td>
                  <td className="py-2 pr-3 text-right font-mono">{formatSoles(c.expectedCash)}</td>
                  <td className="py-2 pr-3 text-right font-mono">{c.countedCash !== undefined ? formatSoles(c.countedCash) : '—'}</td>
                  <td className="py-2 pr-3 text-right font-mono font-bold">{c.difference !== undefined ? formatSoles(c.difference) : '—'}</td>
                  <td className="py-2">
                    <EvidencePhotoButton url={c.closingPhotoUrl} mediaId={c.closingMediaId} label="Ver" thumb />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'asistencia' && (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#70452E]/10 text-left text-[#70452E]/70">
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Colaborador</th>
                <th className="py-2 pr-3">Entrada</th>
                <th className="py-2 pr-3">Foto entrada</th>
                <th className="py-2 pr-3">Salida</th>
                <th className="py-2 pr-3">Foto salida</th>
                <th className="py-2 pr-3">Horas</th>
                <th className="py-2">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#70452E]/8">
              {filtered.attendance.map((a) => (
                <tr key={a.id}>
                  <td className="py-2 pr-3 font-mono whitespace-nowrap">{formatLimaDisplayDate(a.dateKey)}</td>
                  <td className="py-2 pr-3 font-semibold">{a.userName}</td>
                  <td className="py-2 pr-3 font-mono">{a.checkInTime || '—'}</td>
                  <td className="py-2 pr-3">
                    <EvidencePhotoButton url={a.checkInPhotoUrl} mediaId={a.checkInMediaId} label="Ver" thumb />
                  </td>
                  <td className="py-2 pr-3 font-mono">{a.checkOutTime || '—'}</td>
                  <td className="py-2 pr-3">
                    <EvidencePhotoButton url={a.checkOutPhotoUrl} mediaId={a.checkOutMediaId} label="Ver" thumb />
                  </td>
                  <td className="py-2 pr-3 font-mono">{formatMinutesToHours(a.workedMinutes)}</td>
                  <td className="py-2">{a.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'ingresos' && (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#70452E]/10 text-left text-[#70452E]/70">
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Recibido por</th>
                <th className="py-2 pr-3">Ítem</th>
                <th className="py-2 pr-3 text-right">Cantidad</th>
                <th className="py-2 pr-3 text-right">Total</th>
                <th className="py-2">Boleta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#70452E]/8">
              {filtered.entries.map((en) => (
                <tr key={en.id}>
                  <td className="py-2 pr-3 font-mono whitespace-nowrap">{formatLimaDisplayDate(en.dateKey)}</td>
                  <td className="py-2 pr-3 font-semibold">{en.receivedByName}</td>
                  <td className="py-2 pr-3">{en.targetName}</td>
                  <td className="py-2 pr-3 text-right font-mono">{en.quantity} {en.unit}</td>
                  <td className="py-2 pr-3 text-right font-mono font-bold">{formatSoles(en.totalCost)}</td>
                  <td className="py-2">
                    <EvidencePhotoButton url={en.receiptUrl} mediaId={en.receiptMediaId} label="Ver" thumb />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'inventario' && (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#70452E]/10 text-left text-[#70452E]/70">
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3">Nombre</th>
                <th className="py-2 pr-3 text-right">Stock final</th>
                <th className="py-2 pr-3 text-right">Mínimo</th>
                <th className="py-2">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#70452E]/8">
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-3">Producto</td>
                  <td className="py-2 pr-3 font-semibold">{p.name}</td>
                  <td className="py-2 pr-3 text-right font-mono">{p.stock} {p.unit}</td>
                  <td className="py-2 pr-3 text-right font-mono">{p.minStock}</td>
                  <td className="py-2">{!p.trackStock ? 'Libre' : p.stock <= p.minStock ? 'ROJO' : 'VERDE'}</td>
                </tr>
              ))}
              {supplies.map((s) => (
                <tr key={s.id}>
                  <td className="py-2 pr-3">Insumo</td>
                  <td className="py-2 pr-3 font-semibold">{s.name}</td>
                  <td className="py-2 pr-3 text-right font-mono">{s.stock} {s.unit}</td>
                  <td className="py-2 pr-3 text-right font-mono">{s.minStock}</td>
                  <td className="py-2">{s.stock <= s.minStock ? 'ROJO' : 'VERDE'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'evidencias' && (
          <div className="space-y-3">
            {evidences.length === 0 ? (
              <div className="py-8 text-center text-sm text-[#70452E]/60">
                Aún no hay fotos adjuntas en este período.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {evidences.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-2xl border border-[#70452E]/12 bg-[#FFF9F2] p-3.5 flex items-center gap-3"
                  >
                    <EvidencePhotoButton url={ev.url} mediaId={ev.mediaId} label={ev.module} thumb />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-[#C8436B] truncate">{ev.module}</span>
                        <span className="text-[10px] font-mono text-[#70452E]/70 whitespace-nowrap">
                          {formatLimaDisplayDate(ev.dateKey)}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-[#3B261C] truncate">{ev.collaboratorName}</div>
                      <div className="text-[11px] text-[#70452E]/80 truncate">{ev.detail}</div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[10px]">
                        <span className={ev.storageStatus === 'local' ? 'text-[#B45309] font-semibold' : 'text-[#1F5650] font-semibold'}>
                          {ev.storageStatus === 'local' ? 'Solo en celular' : 'En la nube'}
                        </span>
                        {ev.amount !== undefined && (
                          <span className="font-mono font-bold text-[#3B261C]">{formatSoles(ev.amount)}</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
