export type UserRole = 'boss' | 'collaborator';

export type ProductCategory =
  | 'PALETAS'
  | 'CREMOLADAS'
  | 'ADOQUINES'
  | 'HELADOS RÁPIDOS'
  | 'HELADOS EN CONO O VASO'
  | 'OTROS PRODUCTOS';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'PALETAS',
  'CREMOLADAS',
  'ADOQUINES',
  'HELADOS RÁPIDOS',
  'HELADOS EN CONO O VASO',
  'OTROS PRODUCTOS',
];

export type SupplyUnit =
  | 'kg'
  | 'gramos'
  | 'litros'
  | 'mililitros'
  | 'paquetes'
  | 'unidades';

export const SUPPLY_UNITS: SupplyUnit[] = [
  'kg',
  'gramos',
  'litros',
  'mililitros',
  'paquetes',
  'unidades',
];

export type ExpenseCategory =
  | 'Compra de insumos'
  | 'Materiales'
  | 'Transporte'
  | 'Limpieza'
  | 'Mantenimiento'
  | 'Servicios'
  | 'Otros gastos';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Compra de insumos',
  'Materiales',
  'Transporte',
  'Limpieza',
  'Mantenimiento',
  'Servicios',
  'Otros gastos',
];

export const SUPPLY_CATEGORIES = [
  'Helados por litro',
  'Toppings',
  'Lácteos',
  'Endulzantes',
  'Frutas',
  'Chocolates y Coberturas',
  'Esencias y Sabores',
  'Envases y Descartables',
  'Limpieza',
  'Otros',
];

export type PaymentMethod = 'efectivo' | 'yape';
export type MovementType =
  | 'entrada'
  | 'salida'
  | 'venta'
  | 'consumo'
  | 'ajuste'
  | 'vencido'
  | 'baja'
  | 'devolucion';

export type CashStatus =
  | 'abierta'
  | 'pendiente'
  | 'aprobado'
  | 'observado'
  | 'requiere_aclaracion';

export type AttendanceStatus =
  | 'pendiente_salida'
  | 'asistio'
  | 'inasistencia'
  | 'falta_registro';

export type AppSection =
  | 'inicio'
  | 'ventas'
  | 'inventario'
  | 'limpieza'
  | 'ingresos'
  | 'alertas'
  | 'gastos'
  | 'caja'
  | 'asistencia'
  | 'colaboradores'
  | 'reportes'
  | 'solicitudes'
  | 'historial'
  | 'configuracion';

export interface DailyWorker {
  id: string;
  name: string;
  dni?: string;
  color: string;
  flavorName: string;
  dateKey: string;
  lastUsedAt: string;
}

export interface WorkerSession {
  id: string;
  uid: string;
  displayName: string;
  dni: string;
  color: string;
  flavorName: string;
  active: boolean;
  dateKey: string;
  createdAt?: unknown;
  lastSeenAt?: unknown;
}

export type BossInviteStatus = 'pendiente' | 'activado';

export interface BossInvite {
  id: string;
  email: string;
  displayName: string;
  dni?: string;
  workerUid?: string;
  status: BossInviteStatus;
  grantedByUid: string;
  grantedByName: string;
  activatedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DeletionTargetCollection = 'sales' | 'expenses';
export type DeletionRequestStatus = 'pendiente' | 'aprobada' | 'rechazada';

export interface DeletionRequest {
  id: string;
  code: string;
  targetCollection: DeletionTargetCollection;
  targetId: string;
  targetCode: string;
  targetSummary: string;
  targetAmount: number;
  targetPaymentMethod?: PaymentMethod;
  reason: string;
  requestedByUid: string;
  requestedByName: string;
  requestedByDni?: string;
  status: DeletionRequestStatus;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewNote?: string;
  reviewedAtStr?: string;
  dateKey: string;
  timeStr: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const WORKER_COLORS: { hex: string; flavorName: string }[] = [
  { hex: '#F27D9E', flavorName: 'Fresa' },
  { hex: '#55B8AE', flavorName: 'Menta' },
  { hex: '#A77AB4', flavorName: 'Arándano' },
  { hex: '#70452E', flavorName: 'Chocolate' },
  { hex: '#E09F3E', flavorName: 'Lúcuma' },
  { hex: '#4F86C6', flavorName: 'Chicle' },
];

export const OFFICIAL_LOGO_URL = '/assets/aistudio/IMG-20260526-WA0028_2__34efc0d5.jpg';
export const BOOTSTRAP_BOSS_EMAIL = 'haneulnekita@gmail.com';

export interface UserProfile {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  canRegisterExpenses: boolean;
  canRegisterEntries: boolean;
  canAdjustInventory: boolean;
  canViewOwnSalesOnly: boolean;
  canOpenCloseCash: boolean;
  shiftStart?: string;
  shiftEnd?: string;
  phone?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShopSettings {
  shopName: string;
  cashMode: 'individual' | 'shared';
  defaultShiftStart: string;
  defaultShiftEnd: string;
  lateGraceMinutes: number;
  yapeNumber?: string;
  address?: string;
  phone?: string;
  catalogSeeded?: boolean;
  updatedAt?: unknown;
  updatedByUid: string;
}

export interface Product {
  id: string;
  name: string;
  category: ProductCategory;
  presentation?: string;
  price: number;
  internalCode?: string;
  imageUrl?: string;
  imageMediaId?: string;
  trackStock: boolean;
  stock: number;
  minStock: number;
  unit: string;
  entryDate?: string;
  expiryDate?: string;
  active: boolean;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Supply {
  id: string;
  name: string;
  category: string;
  stock: number;
  unit: SupplyUnit;
  minStock: number;
  purchaseCost: number;
  supplier?: string;
  entryDate?: string;
  expiryDate?: string;
  responsibleUid: string;
  responsibleName: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RecipeIngredient {
  supplyId: string;
  supplyName: string;
  quantity: number;
  unit: SupplyUnit;
}

export interface Recipe {
  id: string;
  productId: string;
  productName: string;
  ingredients: RecipeIngredient[];
  active: boolean;
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface SaleItem {
  productId: string;
  name: string;
  category: ProductCategory;
  unitPrice: number;
  quantity: number;
  subtotal: number;
  trackStock: boolean;
}

export interface Sale {
  id: string;
  code: string;
  dateKey: string;
  timeStr: string;
  items: SaleItem[];
  itemCount: number;
  total: number;
  paymentMethod: PaymentMethod;
  cashReceived: number;
  changeGiven: number;
  receiptUrl?: string;
  receiptMediaId?: string;
  cashierUid: string;
  cashierName: string;
  cashSessionId?: string;
  status: 'completada' | 'anulada';
  voidReason?: string;
  voidedByUid?: string;
  voidedByName?: string;
  voidedAt?: string;
  createdAt?: unknown;
}

export interface StockEntry {
  id: string;
  code: string;
  targetType: 'product' | 'supply';
  targetId: string;
  targetName: string;
  quantity: number;
  unit: string;
  unitCost: number;
  totalCost: number;
  supplier?: string;
  purchaseDate?: string;
  expiryDate?: string;
  paymentMethod?: PaymentMethod;
  receiptUrl?: string;
  receiptMediaId?: string;
  receivedByUid: string;
  receivedByName: string;
  notes?: string;
  linkedExpenseId?: string;
  dateKey: string;
  timeStr: string;
  createdAt?: unknown;
}

export interface InventoryMovement {
  id: string;
  code: string;
  targetType: 'product' | 'supply';
  targetId: string;
  targetName: string;
  movementType: MovementType;
  previousStock: number;
  qtyIn: number;
  qtyOut: number;
  resultingStock: number;
  unit: string;
  reason: string;
  dateKey: string;
  timeStr: string;
  userUid: string;
  userName: string;
  refId?: string;
  createdAt?: unknown;
}

export interface Expense {
  id: string;
  code: string;
  concept: string;
  category: ExpenseCategory;
  description?: string;
  quantity?: number;
  amount: number;
  dateKey: string;
  timeStr: string;
  paymentMethod: PaymentMethod;
  isInventoryPurchase: boolean;
  linkedEntryId?: string;
  cashSessionId?: string;
  receiptUrl?: string;
  receiptMediaId?: string;
  responsibleUid: string;
  responsibleName: string;
  notes?: string;
  status: 'activo' | 'anulado';
  voidReason?: string;
  voidedByUid?: string;
  voidedByName?: string;
  voidedAt?: string;
  createdAt?: unknown;
}

export interface CashAdjustment {
  amount: number;
  type: 'ingreso' | 'egreso' | 'correccion';
  reason: string;
  byUid: string;
  byName: string;
  atStr: string;
}

export interface CashSession {
  id: string;
  code: string;
  mode: 'individual' | 'shared';
  dateKey: string;
  collaboratorUid: string;
  collaboratorName: string;
  openedByUid: string;
  openedByName: string;
  openedAtStr: string;
  closedAtStr?: string;
  openingAmount: number;
  cashSales: number;
  yapeSales: number;
  salesCount: number;
  cashExpenses: number;
  yapeExpenses: number;
  withdrawals: number;
  cashHandovers: number;
  expectedCash: number;
  countedCash?: number;
  difference?: number;
  differenceExplanation?: string;
  closingPhotoUrl?: string;
  closingMediaId?: string;
  status: CashStatus;
  reviewNote?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAtStr?: string;
  adjustments?: CashAdjustment[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  dateKey: string;
  userUid: string;
  userName: string;
  checkInTime?: string;
  checkInIso?: string;
  checkInPhotoUrl?: string;
  checkInMediaId?: string;
  checkOutTime?: string;
  checkOutIso?: string;
  checkOutPhotoUrl?: string;
  checkOutMediaId?: string;
  workedMinutes?: number;
  status: AttendanceStatus;
  isLate: boolean;
  lateMinutes: number;
  correctionNote?: string;
  correctedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  code: string;
  operationType: string;
  module: string;
  entityId: string;
  summary: string;
  reason?: string;
  userUid: string;
  userName: string;
  userEmail?: string;
  dateKey: string;
  timeStr: string;
  createdAt?: unknown;
}

export interface AlertItem {
  id: string;
  targetType: 'product' | 'supply';
  targetId: string;
  name: string;
  category: string;
  currentStock: number;
  minStock: number;
  unit: string;
  severity: 'rojo' | 'amarillo';
  kind: 'agotado' | 'bajo' | 'proximo_minimo' | 'por_vencer' | 'vencido';
  detail: string;
  expiryDate?: string;
}

export type StockAlertTargetType = 'product' | 'supply' | 'otro';
export type StockAlertUrgency = 'bajo' | 'agotado';
export type StockAlertStatus = 'pendiente' | 'atendida';

export interface StockAlert {
  id: string;
  code: string;
  targetType: StockAlertTargetType;
  targetId?: string;
  targetName: string;
  category?: string;
  urgency: StockAlertUrgency;
  currentStock?: number;
  unit?: string;
  note?: string;
  status: StockAlertStatus;
  reportedByUid: string;
  reportedByName: string;
  reportedByDni?: string;
  resolvedByUid?: string;
  resolvedByName?: string;
  resolvedAtStr?: string;
  dateKey: string;
  timeStr: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PendingOfflineAction {
  id: string;
  type: 'sale' | 'expense';
  payload: Record<string, unknown>;
  createdAt: string;
  summary: string;
}
