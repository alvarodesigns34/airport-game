# AIRSIDE ARCHITECT — Art Bible & Visual Specification

**Estándar objetivo:** Calidad visual AAA en tiempo real, fotorealismo aéreo legible desde vista cenital táctica hasta plano detalle de plataforma, sin jamás sacrificar la claridad de la simulación.

---

## 1. Filosofía Visual

El referente estético combina la fotografía aérea cinematográfica de aeropuertos reales (hora dorada, asfalto mojado bajo focos de plataforma LED de 5000K, vapor de condensación sobre alas) con la precisión técnica de la cartografía aeronáutica (Jeppesen / Eurocontrol).

- **Regla de Oro de Legibilidad:** El entorno natural y la arquitectura tienen una saturación controlada (20–45 %) para que los elementos activos —marcas horizontales amarillo tráfico (`#F2B705`), libreas de aeronaves, vehículos GSE de alta visibilidad, balizamiento aeronáutico y capas de datos— destaquen de forma instantánea.
- **Cero aspectos genéricos de IA:** Nada de degradados violeta/magenta, nada de tarjetas *glassmorphism* borrosas flotantes. La interfaz es instrumentación profesional mate de cabina y torre.

---

## 2. Paleta de Color del Mundo y Materiales PBR

### Superficies Airside (PBR Físicamente Basado)
| Material | Albedo Base | Roughness | Metalness | Detalles Clave |
| :--- | :---: | :---: | :---: | :--- |
| **Asfalto de Pista** | `#2B2E33` – `#363A40` | `0.78` (seco) / `0.06` (charcos) | `0.0` | Árido fino, juntas longitudinales, parches sellados con betún, manchas oscuras de goma de neumáticos en la zona de toma de contacto (TDZ). |
| **Hormigón de Plataforma** | `#8D8B84` – `#9E9B92` | `0.72` (seco) / `0.10` (mojado) | `0.0` | Losas de 6×6 m con juntas oscuras, ligera variación tonal por losa, manchas de aceite cerca de stands y drenajes metálicos. |
| **Marcas Horizontales** | Amarillo `#F0B418`, Blanco `#ECEEE9`, Rojo `#C9362B` | `0.55` | `0.0` | Desgaste sutil en zonas de rodadura; bordes nítidos con contraste negro en plataformas claras. |
| **Fuselajes Aeronaves** | Blanco satinado `#F1F3F6` + Libreas | `0.24` – `0.34` | `0.18` – `0.65` (motores/cromo) | Líneas de paneles sutiles, ventanillas oscuras con reflejo especular, cristal de cabina ahumado, desgaste leve en barriga. |
| **Cristal Terminal / Torre** | `#5D8299` (torre verdoso `#4D7C72`) | `0.08` | `0.10` | Perfilería de aluminio anodizado (`#464E58`, metalness `0.8`), interior visible en corte y calidez interior (`3200K`) de noche. |
| **Nieve Acumulada** | `#E8EFF7` | `0.62` (cristalizada) | `0.0` | Transición por altura y desgaste de rodadura; retirada dinámica con surcos visibles tras el paso de quitanieves. |

---

## 3. Iluminación y Gradación por Hora del Día y Clima

Todo el render utiliza **AgX Tone Mapping** con espacio de color lineal, **iluminación ambiental basada en cielo físico (PMREM/Hemisphere + Environment Map dinámico)**, **sombras en cascada / alta resolución sin parpadeo (texel snapping)**, **bloom físico selectivo** (solo luces de balizamiento, reflejos solares y focos de plataforma), **nubes volumétricas en capas** y **gradación atmosférica coherente**:

### Las 4 Escenas de Referencia (Cámaras de Verificación Obligatoria)
1. **Amanecer Despejado (`06:15`):**
   - Sol bajo (11° elevación), temperatura cálida `#FFAD66`, sombras largas y suaves que esculpen las terminales y colas de aviones.
   - Niebla de radiación ligera en el horizonte (`#E8C6A8`), balizamiento aún encendido en transición.
   - Contraste cálido-frío: cielo cenital azul acero `#3A6496`, horizonte melocotón `#F0A46C`.
2. **Mediodía (`13:00`):**
   - Sol alto (62° elevación), luz blanca neutra `#FFF8EE`, máxima legibilidad de marcas de pista, textura de caucho en touchdown, interiores de terminales y flujo de pasajeros.
   - Cielo azul profundo físico (`Rayleigh + Mie`) con cúmulos volumétricos proyectando variación sutil sobre el paisaje.
3. **Atardecer / Hora Dorada (`18:45`):**
   - Sol rasante (7° elevación), luz dorado-ámbar `#FF8A42`, reflejos especulares espectaculares en fuselajes metálicos, ventanas de torre y pasarelas.
   - Focos de plataforma LED comienzan a encenderse creando un diálogo cromático azul-ámbar.
4. **Noche con Lluvia (`22:30` + Precipitación 0.85):**
   - Cielo nocturno azul marino profundo `#070C16` con nubosidad baja que refleja el resplandor urbano/aeroportuario.
   - Superficies mojadas con roughness reducida y charcos reflectantes que duplican visualmente el **balizamiento aeronáutico**: ALS blanco secuencial, PAPI rojo/blanco, bordes de pista blancos/ámbar, eje verde de rodaje, luces azules de borde de taxiway, barras de parada rojas y focos cálidos/fríos de plataforma.
   - Partículas de lluvia diagonales iluminadas por conos de luz de los postes de plataforma y faros de aterrizaje de los aviones.

---

## 4. Paleta y Tipografía de la UI (Instrumentación Aeronáutica)

### Colores de Interfaz
- **Fondo Primario (Paneles):** `#11161D` (opacidad `0.94`, borde `1px solid #263140`)
- **Fondo Secundario (Tarjetas / Filas):** `#18202B`
- **Superficie Elevada / Hover:** `#202B3A`
- **Texto Primario:** `#EEF2F6`
- **Texto Secundario / Etiquetas:** `#8C9BB0`
- **Acento Operativo (Ámbar Cabina):** `#E5A235` — selecciones, modo torre, avisos de atención
- **Estado Autorizado / Positivo:** `#2EC486` — clearances, beneficio, operaciones nominales
- **Estado Alerta / Peligro:** `#E05252` — conflicto en pista, go-around, déficit, emergencia
- **Estado Datos / Radar:** `#38A6D6` — rutas de rodaje, información meteorológica, delegaciones IA

### Sistema Tipográfico
- **UI y Títulos:** `'Inter', 'Segoe UI', system-ui, sans-serif` — pesos `500`, `600`, `700`, `letter-spacing: 0.04em` en cabeceras en mayúsculas pequeñas.
- **Datos Numéricos, Horas Zulu, Altitudes, Callsigns y Dinero:** `'JetBrains Mono', 'Cascadia Mono', ui-monospace, monospace` con `font-variant-numeric: tabular-nums` para evitar saltos de ancho en tiempo real.

### Accesibilidad Cromática
Se incluyen 3 modos de daltonismo (Protanopia, Deuteranopia, Tritanopia) que sustituyen los pares rojo/verde por esquemas perceptualmente seguros (azul cobalto / naranja señal / cian) tanto en UI como en capas de datos 3D y luces de estado de interfaz.

---

## 5. Identidad Visual por Escenario

| Escenario | Terreno y Vegetación | Atmósfera Característica | Hitos Visuales |
| :--- | :--- | :--- | :--- |
| **Valcumbres** | Praderas alpinas, bosque de coníferas oscuras, crestas graníticas con nieve en cumbres | Aire cristalino, bruma azulada de valle | Picos montañosos rodeando el valle, manga de viento tensa |
| **Isla Brisa** | Roca caliza clara, vegetación mediterránea, agua turquesa-azul profunda con oleaje especular | Luz solar intensa, brisa cálida | Costa recortada, faro lejano, mar reflectante en 360° |
| **Solis Mesa** | Meseta rojiza-ocre, cañones estratificados, matorral árido | Calima dorada en horizonte, sombras duras | Mesas rocosas de arenisca, espejismo térmico en pista |
| **Fjordvik** | Costa rocosa gris-pizarra, abetos nevados, fiordo azul gélido | Sol bajo nórdico, copos de nieve y acumulación dinámica | Fiordo helado, estación de deshielo iluminada, quitanieves |
| **Puerto Metrópoli** | Tejido urbano costero denso, bahía portuaria, viaducto ferroviario | Bruma urbana sutil, gran horizonte iluminado de noche | Skyline de rascacielos al otro lado de la bahía, línea de metro elevada |

---

## 6. Objetivos Visuales de la Rúbrica (Mínimo 9/10 en Todo)

En cada ciclo de verificación sobre las 4 cámaras de referencia se evalúa del 1 al 10:
1. **Iluminación:** Contraste natural, atmósfera, sombras limpias sin artefactos, bloom equilibrado.
2. **Materiales:** Variación PBR real en asfalto, hormigón, fuselajes, charcos y nieve; cero superficies planas plásticas.
3. **Densidad de detalle:** Balizamiento completo, señalética vertical, marcas horizontales, vehículos GSE, interiores de terminal, paisaje circundante vivo.
4. **Animación:** Hélices/turbinas, trenes de aterrizaje, pasarelas articuladas, vehículos en ruta, pasajeros fluyendo, luces estroboscópicas y de aproximación secuenciales.
5. **Legibilidad de la UI:** Contraste impecable, jerarquía clara, cero solapamientos, capas de datos nítidas.
6. **Rendimiento medido:** Estabilidad a 60 FPS en preset Alto (con > 60 aviones y > 1.500 pasajeros en escenarios avanzados) y carga < 10 s.
