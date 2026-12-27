# Especificación de Seguridad — CONGELATTO (Firestore Rules)

## 1. Invariantes de Datos
1. **Identidad y RBAC**: Ningún usuario puede auto-asignarse el rol `boss` ni escribir en `/admins/{uid}` (excepto el correo propietario verificado `haneulnekita@gmail.com`). Los permisos granulares (`canRegisterExpenses`, `canRegisterEntries`, `canAdjustInventory`, `canOpenCloseCash`) solo pueden ser modificados por un BOSS.
2. **Aislamiento de PII**: `/users/{uid}` solo puede ser leído por el propio usuario o por un BOSS. Las listas de usuarios están restringidas exclusivamente al BOSS.
3. **Integridad de Ventas**: Toda venta (`sales`) pertenece al `cashierUid == request.auth.uid`, es inmutable para colaboradores y nunca puede eliminarse. Las ventas con `paymentMethod == 'yape'` exigen `receiptUrl` o `receiptMediaId` no vacío.
4. **Control de Stock**: Solo el BOSS puede crear, editar precios, activar/desactivar o eliminar productos e insumos. Los colaboradores autorizados únicamente pueden ajustar `stock` y `updatedAt` al registrar ventas o ingresos.
5. **Cierres de Caja Bloqueados**: Una vez que una caja pasa de `abierta` a `pendiente` (o estado de revisión), el colaborador no puede editarla; solo el BOSS puede aprobarla, observarla o agregar ajustes documentados.
6. **Inmutabilidad del Historial**: `stock_entries`, `inventory_movements`, `audit_logs`, `media` no permiten modificación ni borrado. `sales`, `expenses`, `cash_sessions` y `attendance` prohíben borrado.
7. **Consultas Seguras (`list`)**: Toda regla `allow list` evalúa `resource.data` o `isBoss()` para impedir enumeración no autorizada.
8. **Sellos de Tiempo del Servidor**: `createdAt` y `updatedAt` se validan contra `request.time`.

## 2. "Dirty Dozen" — 12 Payloads Maliciosos que Deben Ser Rechazados (`PERMISSION_DENIED`)
1. **Auto-escalamiento a BOSS**: Colaborador intenta `create` en `/users/{uid}` con `role: "boss"`.
2. **Email Spoofing**: Usuario con `email: "haneulnekita@gmail.com"` pero `email_verified: false` intenta leer `/audit_logs`.
3. **Shadow Update / Ghost Field**: Usuario agrega `isSuperAdmin: true` al actualizar `/products/{id}`.
4. **ID Poisoning**: Intento de crear documento con ID de 200 caracteres o caracteres inválidos (`../admin`).
5. **Venta Yape sin comprobante**: `create` en `/sales/{id}` con `paymentMethod: "yape"`, `receiptUrl: ""`, `receiptMediaId: ""`.
6. **Suplantación de cajero**: Colaborador crea venta con `cashierUid: "otro_usuario_uid"`.
7. **Eliminación de venta histórica**: Colaborador o BOSS intenta `delete` en `/sales/{id}`.
8. **Modificación de precio por colaborador**: Colaborador intenta `update` en `/products/{id}` modificando `price`.
9. **Modificación de caja cerrada**: Colaborador intenta alterar `countedCash` en `/cash_sessions/{id}` con `status: "pendiente"`.
10. **Timestamp falsificado**: `create` en `/sales/{id}` enviando un `createdAt` del pasado en lugar de `serverTimestamp()`.
11. **Value Poisoning en lista**: `create` en `/sales/{id}` enviando `items` con más de 40 elementos o string de 1 MB.
12. **Lectura PII cruzada**: Colaborador A intenta `get` en `/users/{colaboradorB_uid}` o `list` en `/users`.
