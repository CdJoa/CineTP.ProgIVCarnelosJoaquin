# CineTP · Sistema de Gestión y Venta de Cine Online

Aplicación web integral para la venta de entradas cinematográficas, selección interactiva de butacas en tiempo real, compra de productos de confitería (Candy Bar), canje de cupones de descuento, emisión de tickets con código QR y panel administrativo de control de cartelera, salas y auditoría.

- **Sitio publicado en producción:** [https://cinetp-ab899.web.app](https://cinetp-ab899.web.app)
- **Framework:** Angular 22 (Standalone Components & Signals)
- **Backend as a Service:** Supabase (PostgreSQL, Auth, Storage, RPC & Realtime WebSockets)
- **Hosting:** Firebase Hosting (Google Cloud Platform)

---

## Capturas de Pantalla en Localhost (`http://localhost:4200`)

### 1. Cartelera Principal y Catálogo (`/home`)
Filtros dinámicos por género y formato (2D/3D), buscador por título en tiempo real y sección destacada del Top 3 de películas más vendidas.
![Cartelera y Catálogo](docs/screenshots/01-cartelera-home.png)

---

### 2. Mapa Interactivo de Sala y Selección de Butacas (`/sala`)
Matriz de 19 filas (A a T, sin K) distribuida en 3 bloques (4-20-4), con la fila J para personas con discapacidad (2-10-2) y las filas R, S y T VIP. Sincronización en vivo con WebSockets mediante Supabase Realtime para evitar doble compra de asientos.
![Mapa de Sala](docs/screenshots/05-mapa-sala.png)

---

### 3. Confitería y Cupones de Descuento (`/candy`)
Selección de combos, pochoclos, bebidas y golosinas con cálculo automático de totales, puntos acumulables y aplicación de cupones promocionales (20% primera compra, +50 años, etc.).
![Selección de Candy Bar](docs/screenshots/04-seleccion-candy.png)

---

### 4. Módulo de Autenticación y Control de Acceso (`/login` y `/registro`)
Formularios reactivos con validaciones estrictas desacopladas, control de coincidencia de contraseñas y validación de fecha de nacimiento.
![Iniciar Sesión](docs/screenshots/02-login.png)
![Registro de Usuario](docs/screenshots/03-registro.png)

---

### 5. Perfil del Cliente (`/perfil`)
Puntos acumulados, crédito a favor por cancelaciones, historial de películas vistas con calificaciones, tickets con QR, propuesta activa, lista de espera y datos de la cuenta.
![Perfil del Cliente](docs/screenshots/06-perfil-cliente.png)

---

### 6. Propuestas de Películas (`/propuestas`)
Los clientes sugieren películas que no están en cartelera (una propuesta activa a la vez), que luego el administrador acepta o rechaza.
![Proponer Película](docs/screenshots/07-propuestas.png)

---

### 7. Validación de Entradas para Empleados (`/empleado/validar`)
Escaneo del QR del ticket con la cámara web o ingreso manual del código `CINE-XXXXXX`. Al validarla, la compra pasa a estado *usada*.
![Validar Entradas](docs/screenshots/08-validar-entrada.png)

---

### 8. Panel de Administración (`/admin`)
Cada sección del panel puede habilitarse por separado mediante roles personalizados.

<table>
  <tr>
    <td width="50%">
      <b>Películas</b> · Alta y edición de la cartelera con póster, duración, géneros y clasificación por edad.<br><br>
      <img src="docs/screenshots/09-admin-peliculas.png" alt="Administrar Películas">
    </td>
    <td width="50%">
      <b>Funciones</b> · Programación manual o automática, suspensión con acreditación al cliente y butacas demo.<br><br>
      <img src="docs/screenshots/10-admin-funciones.png" alt="Administrar Funciones">
    </td>
  </tr>
  <tr>
    <td>
      <b>Salas y tarifas</b> · Multiplicadores de precio por tipo de butaca (Normal, VIP, Discapacitados).<br><br>
      <img src="docs/screenshots/11-admin-salas.png" alt="Administrar Salas">
    </td>
    <td>
      <b>Candy Bar</b> · Productos por categoría con precio, puntos otorgados y unidades vendidas.<br><br>
      <img src="docs/screenshots/12-admin-candy.png" alt="Administrar Candy Bar">
    </td>
  </tr>
  <tr>
    <td>
      <b>Cupones</b> · Descuentos por primera compra, por edad (+50 años) y promociones generales.<br><br>
      <img src="docs/screenshots/13-admin-cupones.png" alt="Administrar Cupones">
    </td>
    <td>
      <b>Roles y permisos</b> · Creación de roles con acceso limitado a secciones y asignación a usuarios.<br><br>
      <img src="docs/screenshots/14-admin-roles.png" alt="Roles y Permisos">
    </td>
  </tr>
  <tr>
    <td>
      <b>Auditoría</b> · Registro de compras, cancelaciones, validaciones de QR y cambios administrativos.<br><br>
      <img src="docs/screenshots/15-admin-auditoria.png" alt="Auditoría del Sistema">
    </td>
    <td>
      <b>Facturación</b> · Métricas de recaudación, filtros por período y exportación a PDF y Excel.<br><br>
      <img src="docs/screenshots/16-admin-facturacion.png" alt="Reporte de Facturación">
    </td>
  </tr>
  <tr>
    <td colspan="2">
      <b>Gráficos de Ventas</b> · Películas más vistas y productos más vendidos por semana, mes o todo el historial.<br><br>
      <img src="docs/screenshots/17-admin-graficos.png" alt="Gráficos de Ventas" width="60%">
    </td>
  </tr>
</table>

---

## Tecnologías Utilizadas

| Capa / Área | Tecnología | Propósito en el Sistema |
| :--- | :--- | :--- |
| **Frontend Framework** | **Angular 22** (`@angular/core`) | SPA con componentes Standalone (sin `NgModule`), control flow nativo (`@if`, `@for`), SSR/CSR. |
| **Gestión de Estado** | **Angular Signals** | Reactividad síncrona de grano fino mediante `signal()`, `computed()` y `effect()`. |
| **Lenguaje Base** | **TypeScript 6** | Tipado estricto en modelos de dominio, DTOs y validadores reactivos. |
| **Backend & Base de Datos** | **Supabase (PostgreSQL)** | Base relacional con claves foráneas, índices y funciones almacenadas PL/pgSQL. |
| **Seguridad de Datos** | **Row Level Security (RLS)** | Políticas de seguridad granulares por fila en PostgreSQL evaluando tokens JWT con `auth.uid()`. |
| **Autenticación** | **Supabase Auth (GoTrue)** | Gestión de usuarios, sesiones persistentes con tokens JWT y control de roles (`cliente`, `empleado`, `admin`). |
| **Tiempo Real** | **Supabase Realtime (WebSockets)** | Replicación instantánea de eventos `INSERT`/`UPDATE` sobre `asientos_funcion` sin requerir polling HTTP. |
| **Almacenamiento Multimedia** | **Supabase Storage** | Bucket `imagenes` para pósters de películas y fotos de artículos de confitería. |
| **Lector y Generador QR** | **`qrcode`** / **`jsqr`** | Generación de imágenes QR interactivas en tickets y decodificación por cámara web para personal del cine. |
| **Testing** | **Vitest** + **jsdom** | Suite de pruebas unitarias moderna y de rápida ejecución. |
| **Hosting & CI/CD** | **Firebase Hosting** | Despliegue estático de alto rendimiento con CDN global de Google Cloud. |

---

## Correr Localmente

### Configuración de Supabase para cancelación de funciones

Antes de usar la cancelación administrativa, ejecuta el script `supabase/cancelacion-funciones.sql` completo en el SQL Editor del proyecto Supabase. Crea las RPC transaccionales, la tabla/políticas de notificaciones y el campo de crédito usado en compras. La acreditación, cancelación de tickets, liberación de butacas y notificación se confirman juntas o se revierten juntas.

Para usar las herramientas **Butacas demo** en Administración de Funciones, ejecuta también `supabase/asientos-demo.sql` completo en el SQL Editor. Simular una sala llena ocupa butacas solo en el mapa: no genera compras, tickets ni ingresos; la liberación afecta exclusivamente las butacas demo.

Para habilitar la **lista de espera**, ejecuta `supabase/lista-espera.sql` después de `supabase/cancelacion-funciones.sql`. El script crea una tabla independiente `lista_espera_funciones` con `funcion_id`, `pelicula_id` y `usuario_id`, las RPC de inscripción/oferta y el procesamiento automático de ofertas vencidas. La sección **Lista de espera** del perfil muestra posición u oferta activa. Las notificaciones se entregan por el sistema in-app/Realtime existente; las notificaciones push del navegador cuando la app está cerrada requieren configurar VAPID y un servicio de envío.

Para validar el **QR en la sala y en el Candy Bar por separado**, ejecuta `supabase/qr-entrada-candy.sql`. Agrega a `compras` las columnas `entrada_usada_en` y `candy_entregado_en`: el mismo QR se consume una vez en la puerta de la sala y una vez en el candy, en cualquier orden.

Para el **convertidor de puntos a crédito**, ejecuta `supabase/convertidor-puntos.sql`. Crea `configuracion_puntos` (tasa y mínimo, editables por el admin en **Panel Admin → Programa de Puntos**, por defecto 10 puntos = $1), el historial `canjes_puntos` y la RPC atómica `convertir_puntos_a_credito`, que descuenta los puntos, suma el crédito y registra el canje en una sola transacción. El cliente convierte desde **Perfil → Mis Puntos**.

Para habilitar **roles administrativos personalizados**, ejecuta `supabase/roles-administrativos.sql`. Luego, un administrador abre **Panel Admin → Roles y permisos**, crea roles seleccionando secciones y los asigna a usuarios. La autorización se valida tanto en la navegación como en cada ruta; la cuenta con rol base `admin` conserva acceso total.

Para la **preventa por película**, ejecuta `supabase/preventa.sql`. Agrega a `peliculas` las columnas `preventa_activa` y `preventa_porcentaje` (-50 a +50 sobre el precio normal). El admin la configura en **Panel Admin → Películas**: tilda la preventa y elige el ajuste con la barra. La preventa va desde la **apertura de la venta (7 días antes del estreno)** hasta el día anterior a la **fecha de estreno**, que es el día en que empiezan las funciones y vuelve el precio normal; antes de la apertura la película figura en **Próximamente**. Ni la carga manual ni la programación automática permiten crear funciones antes del estreno. El checkbox **✨ Próximamente** (columna `proximamente`, también en `supabase/preventa.sql`) anuncia una película sin funciones: aparece solo en Próximamente con el botón de alerta; cuando el admin le crea la primera función pasa sola a preventa, su estreno pasa a ser el día de esa función y la preventa abre 7 días antes (con el % configurado, o al precio normal si no se tildó la preventa). Además, cada **función** se vende recién desde 7 días antes de su fecha: en la cartelera las funciones más lejanas muestran "🗓️ Venta desde el dd/mm" y el panel avisa que la venta abre 1 semana antes de cada función. El estado se calcula según la fecha cada vez que se consulta, así que la preventa empieza y termina sola sin necesidad de ningún proceso programado.

Para las **alertas de Próximamente**, ejecuta `supabase/alertas-estreno.sql` (después de `supabase/cancelacion-funciones.sql`, que crea `notificaciones`). Crea la tabla `alertas_estreno` y la RPC `procesar_alertas_estreno()`. El cliente toca **🔕 Avisame cuando abra la venta** en una película de Próximamente; cuando abre la venta recibe un aviso en **Avisos** con un botón para ir a comprar. La app procesa las alertas pendientes cada vez que un cliente inicia sesión; para que salgan aunque nadie entre, el script trae comentada la programación diaria con `pg_cron`.

### Pasos de instalación y puesta en marcha

1. **Ingresar a la carpeta del proyecto:**
   ```bash
   cd cineTP
   ```

2. **Instalar dependencias:**
   ```bash
   npm install
   ```

3. **Iniciar el servidor local:**
   ```bash
   ng serve
   ```
   *(También puedes usar `npm start`)*

4. **Acceder a la aplicación:**
   Abrir en el navegador web:
   ```text
   http://localhost:4200
   ```

---

### Cuentas de Prueba Preconfiguradas

Para probar los distintos roles del sistema en el entorno local o en producción:

| Rol | Correo Electrónico | Contraseña | Acceso / Funcionalidad |
| :--- | :--- | :--- | :--- |
| **Administrador** | `admin@cine.tp` | `admin123` | Control total del panel `/admin` (Películas, Funciones, Salas, Candy, Cupones, Empleados, Auditoría). |
| **Empleado** | `empleado1@cine.tp` | `empleado123` | Acceso a `/empleado/validar` con escáner QR mediante cámara web o código manual. |
| **Cliente** | `testjoaquin@cinetp.com` | `test123` | Flujo de compra completo, canje de cupones, acumulación de puntos y gestión de `/perfil`. |

---

## Cómo Actualizar el Deploy en Firebase Hosting

El proyecto se encuentra conectado a Firebase Hosting bajo el proyecto `cinetp-ab899`.

### 1. Requisitos iniciales (una sola vez por máquina)
Instalar Firebase CLI de forma global si aún no está instalado:
```bash
npm install -g firebase-tools
```

Iniciar sesión con tu cuenta de Google/Firebase:
```bash
firebase login
```

Verificar que el proyecto esté seleccionado (ejecutar desde la raíz del proyecto):
```bash
firebase projects:list
firebase use cinetp-ab899
```

---

### 2. Despliegue automatizado en producción

El script `deploy` de `package.json` compila la aplicación con optimizaciones de producción y publica los archivos en Firebase Hosting automáticamente:

```bash
npm run deploy
```

#### ¿Qué hace este comando internamente?
1. Ejecuta `ng build --configuration production`, empaquetando y minificando el código en `dist/cineTP/browser`.
2. Ejecuta el hook `postbuild` que copia `index.csr.html` a `index.html` para compatibilidad de SPA.
3. Ejecuta `firebase deploy --only hosting`, subiendo la carpeta de distribución a la infraestructura de Firebase.

---

### 3. Alternativa: compilar y desplegar manualmente por separado

Si deseas compilar primero para verificar que no haya errores de compilación antes de desplegar:

```bash
# Paso A: Compilar el bundle de producción
npm run build -- --configuration production

# Paso B: Desplegar solo los archivos estáticos generados
firebase deploy --only hosting
```

Al finalizar el despliegue, la consola mostrará la URL pública lista para usar:
```text
✔  Deploy complete!
Hosting URL: https://cinetp-ab899.web.app
```

---

## Estructura del Código Fuente

```text
cineTP/
├── docs/
│   └── screenshots/              # Capturas de pantalla de la aplicación
├── src/
│   ├── app/
│   │   ├── componentes/          # Vistas públicas, de cliente, empleado y panel admin
│   │   │   ├── admin/            # CRUDs administrativos (Películas, Funciones, Salas, etc.)
│   │   │   ├── candy/            # Tarjeta de producto y carrito de compras
│   │   │   ├── empleado/         # Validador QR con cámara web
│   │   │   ├── home/             # Landing page y Cartelera
│   │   │   ├── login/            # Formulario de inicio de sesión
│   │   │   ├── pago/             # Confirmación, generación QR y ticket
│   │   │   ├── pelicula/         # Tarjetas de films y cartelera
│   │   │   ├── perfil/           # Historial de entradas, puntos y cancelación
│   │   │   ├── registro/         # Formulario de registro de clientes
│   │   │   └── sala/             # Mapa interactivo de butacas
│   │   ├── directivas/           # Directivas de atributo (HoverZoom) y estructurales (Admin, Empleado)
│   │   ├── guards/               # authGuard y roleGuard funcionales
│   │   ├── models/               # Interfaces TypeScript (usuario, película, función, etc.)
│   │   ├── servicios/            # Servicios singleton comunicados con Supabase
│   │   └── validators/           # Validadores reactivos desacoplados
│   ├── environments/             # Configuración de URLs y claves públicas de Supabase
│   └── index.html                # Plantilla HTML raíz
├── angular.json                  # Configuración de Angular CLI y build
├── firebase.json                 # Configuración de hosting de Firebase
└── package.json                  # Dependencias y scripts del proyecto
```
