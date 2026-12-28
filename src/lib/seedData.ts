import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, logAudit, OperationType } from './firebase.ts';
import { getLimaNowParts } from './format.ts';
import type { ProductCategory, SupplyUnit } from '../types/index.ts';

interface SeedProduct {
  id: string;
  name: string;
  category: ProductCategory;
  presentation: string;
  price: number;
  internalCode: string;
  trackStock: boolean;
  stock: number;
  minStock: number;
  unit: string;
}

interface SeedSupply {
  id: string;
  name: string;
  category: string;
  stock: number;
  unit: SupplyUnit;
  minStock: number;
  purchaseCost: number;
  supplier: string;
}

export const INITIAL_PRODUCTS: SeedProduct[] = [
  { id: 'prod_paleta_1', name: 'Paleta de S/ 1.00', category: 'PALETAS', presentation: 'Individual', price: 1.0, internalCode: 'PAL-01', trackStock: true, stock: 40, minStock: 15, unit: 'unidades' },
  { id: 'prod_paleta_2', name: 'Paleta de S/ 2.00', category: 'PALETAS', presentation: 'Especial', price: 2.0, internalCode: 'PAL-02', trackStock: true, stock: 30, minStock: 15, unit: 'unidades' },
  { id: 'prod_cremolada_2', name: 'Cremolada de S/ 2.00', category: 'CREMOLADAS', presentation: 'Vaso chico', price: 2.0, internalCode: 'CRE-01', trackStock: true, stock: 25, minStock: 10, unit: 'vasos' },
  { id: 'prod_cremolada_3', name: 'Cremolada de S/ 3.00', category: 'CREMOLADAS', presentation: 'Vaso mediano', price: 3.0, internalCode: 'CRE-02', trackStock: true, stock: 25, minStock: 10, unit: 'vasos' },
  { id: 'prod_cremolada_5', name: 'Cremolada de S/ 5.00', category: 'CREMOLADAS', presentation: 'Vaso grande', price: 5.0, internalCode: 'CRE-03', trackStock: true, stock: 20, minStock: 10, unit: 'vasos' },
  { id: 'prod_adoquin_1', name: 'Adoquín de S/ 1.00', category: 'ADOQUINES', presentation: 'Clásico', price: 1.0, internalCode: 'ADO-01', trackStock: true, stock: 35, minStock: 12, unit: 'unidades' },
  { id: 'prod_adoquin_15', name: 'Adoquín de S/ 1.50', category: 'ADOQUINES', presentation: 'Mediano', price: 1.5, internalCode: 'ADO-02', trackStock: true, stock: 30, minStock: 12, unit: 'unidades' },
  { id: 'prod_adoquin_2', name: 'Adoquín de S/ 2.00', category: 'ADOQUINES', presentation: 'Grande', price: 2.0, internalCode: 'ADO-03', trackStock: true, stock: 25, minStock: 10, unit: 'unidades' },
  { id: 'prod_rapido_3', name: 'Helado rápido de S/ 3.00', category: 'HELADOS RÁPIDOS', presentation: 'Regular', price: 3.0, internalCode: 'HR-01', trackStock: false, stock: 0, minStock: 0, unit: 'porciones' },
  { id: 'prod_rapido_5', name: 'Helado rápido de S/ 5.00', category: 'HELADOS RÁPIDOS', presentation: 'Doble', price: 5.0, internalCode: 'HR-02', trackStock: false, stock: 0, minStock: 0, unit: 'porciones' },
  { id: 'prod_cono_2', name: 'Helado en cono o vaso de S/ 2.00', category: 'HELADOS EN CONO O VASO', presentation: '1 bola chica', price: 2.0, internalCode: 'CV-01', trackStock: false, stock: 0, minStock: 0, unit: 'porciones' },
  { id: 'prod_cono_3', name: 'Helado en cono o vaso de S/ 3.00', category: 'HELADOS EN CONO O VASO', presentation: '1 bola grande', price: 3.0, internalCode: 'CV-02', trackStock: false, stock: 0, minStock: 0, unit: 'porciones' },
  { id: 'prod_cono_45', name: 'Helado en cono o vaso de S/ 4.50', category: 'HELADOS EN CONO O VASO', presentation: '2 bolas', price: 4.5, internalCode: 'CV-03', trackStock: false, stock: 0, minStock: 0, unit: 'porciones' },
];

export const INITIAL_SUPPLIES: SeedSupply[] = [
  { id: 'sup_leche', name: 'Leche fresca', category: 'Lácteos', stock: 12, unit: 'litros', minStock: 5, purchaseCost: 5.5, supplier: 'Distribuidora local' },
  { id: 'sup_azucar', name: 'Azúcar blanca', category: 'Endulzantes', stock: 10, unit: 'kg', minStock: 3, purchaseCost: 4.2, supplier: 'Mercado central' },
  { id: 'sup_frutas', name: 'Pulpa de frutas surtida', category: 'Frutas', stock: 6, unit: 'kg', minStock: 2, purchaseCost: 14.0, supplier: 'Proveedor frutícola' },
  { id: 'sup_chocolate', name: 'Chocolate cobertura', category: 'Chocolates y Coberturas', stock: 3, unit: 'kg', minStock: 1, purchaseCost: 28.0, supplier: 'Repostería sur' },
  { id: 'sup_vasos', name: 'Vasos descartables', category: 'Envases y Descartables', stock: 120, unit: 'unidades', minStock: 30, purchaseCost: 0.12, supplier: 'Plásticos Lima' },
  { id: 'sup_conos', name: 'Conos crocantes', category: 'Envases y Descartables', stock: 100, unit: 'unidades', minStock: 30, purchaseCost: 0.2, supplier: 'Conos del Sur' },
  { id: 'sup_palitos', name: 'Palitos de paleta', category: 'Envases y Descartables', stock: 250, unit: 'unidades', minStock: 50, purchaseCost: 0.04, supplier: 'Envases Lima' },
  { id: 'sup_cucharitas', name: 'Cucharitas descartables', category: 'Envases y Descartables', stock: 180, unit: 'unidades', minStock: 40, purchaseCost: 0.05, supplier: 'Plásticos Lima' },
  { id: 'sup_helado_vainilla_lt', name: 'Helado por litro - Vainilla', category: 'Helados por litro', stock: 10, unit: 'litros', minStock: 3, purchaseCost: 18.0, supplier: 'Producción / Proveedor' },
  { id: 'sup_helado_fresa_lt', name: 'Helado por litro - Fresa', category: 'Helados por litro', stock: 10, unit: 'litros', minStock: 3, purchaseCost: 18.0, supplier: 'Producción / Proveedor' },
  { id: 'sup_helado_choco_lt', name: 'Helado por litro - Chocolate', category: 'Helados por litro', stock: 10, unit: 'litros', minStock: 3, purchaseCost: 19.0, supplier: 'Producción / Proveedor' },
  { id: 'sup_topping_chispas', name: 'Chispas de chocolate', category: 'Toppings', stock: 1000, unit: 'gramos', minStock: 250, purchaseCost: 0.03, supplier: 'Repostería sur' },
  { id: 'sup_topping_grageas', name: 'Grageas de colores', category: 'Toppings', stock: 1000, unit: 'gramos', minStock: 250, purchaseCost: 0.025, supplier: 'Repostería sur' },
  { id: 'sup_topping_fudge', name: 'Fudge / Salsa de chocolate', category: 'Toppings', stock: 2, unit: 'litros', minStock: 0.5, purchaseCost: 22.0, supplier: 'Repostería sur' },
  { id: 'sup_topping_oreo', name: 'Oreo triturado', category: 'Toppings', stock: 800, unit: 'gramos', minStock: 200, purchaseCost: 0.04, supplier: 'Distribuidora local' },
  { id: 'sup_limp_detergente', name: 'Detergente', category: 'Limpieza', stock: 2, unit: 'kg', minStock: 0.5, purchaseCost: 12.0, supplier: 'Mercado central' },
  { id: 'sup_limp_poet', name: 'Poet / Desinfectante aromático', category: 'Limpieza', stock: 2, unit: 'litros', minStock: 0.5, purchaseCost: 9.5, supplier: 'Mercado central' },
  { id: 'sup_limp_vidrios', name: 'Limpiavidrios', category: 'Limpieza', stock: 1, unit: 'litros', minStock: 0.3, purchaseCost: 8.5, supplier: 'Mercado central' },
  { id: 'sup_limp_lejia', name: 'Lejía', category: 'Limpieza', stock: 2, unit: 'litros', minStock: 0.5, purchaseCost: 5.0, supplier: 'Mercado central' },
  { id: 'sup_limp_lavavajillas', name: 'Lavavajillas líquido', category: 'Limpieza', stock: 1, unit: 'litros', minStock: 0.3, purchaseCost: 10.5, supplier: 'Mercado central' },
  { id: 'sup_limp_panos', name: 'Paños de limpieza', category: 'Limpieza', stock: 6, unit: 'unidades', minStock: 2, purchaseCost: 2.5, supplier: 'Mercado central' },
  { id: 'sup_limp_guantes', name: 'Guantes descartables', category: 'Limpieza', stock: 2, unit: 'paquetes', minStock: 1, purchaseCost: 15.0, supplier: 'Botica / Distribuidora' },
  { id: 'sup_limp_papel', name: 'Papel toalla', category: 'Limpieza', stock: 4, unit: 'paquetes', minStock: 1, purchaseCost: 7.0, supplier: 'Mercado central' },
];

export const PRESET_EXTRA_SUPPLIES: SeedSupply[] = INITIAL_SUPPLIES.filter((s) =>
  ['Helados por litro', 'Toppings', 'Limpieza'].includes(s.category),
);

/**
 * Explicit user-triggered initializer (only callable by BOSS).
 * Populates the official CONGELATTO product menu and base supplies once.
 */
export async function seedOfficialCatalog(userUid: string, userName: string, userEmail?: string): Promise<void> {
  const { dateKey } = getLimaNowParts();
  try {
    const batch = writeBatch(db);
    for (const p of INITIAL_PRODUCTS) {
      batch.set(
        doc(db, 'products', p.id),
        {
          name: p.name,
          category: p.category,
          presentation: p.presentation,
          price: p.price,
          internalCode: p.internalCode,
          trackStock: p.trackStock,
          stock: p.stock,
          minStock: p.minStock,
          unit: p.unit,
          entryDate: dateKey,
          active: true,
          createdByUid: userUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }

    for (const s of INITIAL_SUPPLIES) {
      batch.set(
        doc(db, 'supplies', s.id),
        {
          name: s.name,
          category: s.category,
          stock: s.stock,
          unit: s.unit,
          minStock: s.minStock,
          purchaseCost: s.purchaseCost,
          supplier: s.supplier,
          entryDate: dateKey,
          responsibleUid: userUid,
          responsibleName: userName,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }

    batch.set(
      doc(db, 'settings', 'shop_config'),
      {
        shopName: 'CONGELATTO',
        cashMode: 'individual',
        defaultShiftStart: '09:00',
        defaultShiftEnd: '21:00',
        lateGraceMinutes: 5,
        yapeNumber: '',
        address: '',
        phone: '',
        catalogSeeded: true,
        updatedAt: serverTimestamp(),
        updatedByUid: userUid,
      },
      { merge: true },
    );

    await batch.commit();

    await logAudit({
      operationType: 'inicializar_catalogo',
      module: 'configuracion',
      entityId: 'shop_config',
      summary: `Catálogo oficial CONGELATTO inicializado (${INITIAL_PRODUCTS.length} productos, ${INITIAL_SUPPLIES.length} insumos).`,
      userUid,
      userName,
      userEmail,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'products/supplies');
  }
}
