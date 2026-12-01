# AIRSIDE ARCHITECT — Game Design Document (GDD)

**Versión:** 1.0  
**Género:** Airport Management Tycoon & Air Traffic Control Simulation (PC)  
**Título Original:** **AIRSIDE ARCHITECT** *(verificado sin colisión con videojuegos comerciales conocidos)*  
**Idiomas:** Español (ES) e Inglés (EN) completos.

---

## 1. Visión y Pilares de Diseño

**AIRSIDE ARCHITECT** es un simulador de gestión aeroportuaria y control de tráfico aéreo de nueva generación donde el jugador transforma un aeródromo regional de pista corta en un megahub intercontinental.

### Los Cuatro Pilares No Negociables
1. **La escala cambia el juego.** En la Fase 1 el jugador opera manualmente cada autorización de aterrizaje, ruta de rodaje y puerta de embarque desde la torre y la rampa. Conforme crece el aeropuerto, contrata controladores ATC, jefes de rampa y directores de operaciones gestionados por IA, pasando de la ejecución táctica directa a la arquitectura de políticas, franjas horarias (slots), contratos y estrategia competitiva.
2. **Cada decisión tiene un coste.** No existe una solución óptima única. Cada especialización abre bonificaciones sistémicas profundas pero impone restricciones reales que bloquean otras estrategias.
3. **El mundo reacciona.** Ningún evento es ruido aleatorio: la meteorología, las emergencias, las huelgas, los picos de demanda y las acciones del aeropuerto rival tienen causas legibles y consecuencias encadenadas.
4. **El aeropuerto se lee de un vistazo.** El realismo visual nunca sacrifica la claridad operativa. Cinco capas de datos superpuestas sobre el mundo 3D permiten diagnosticar cualquier cuello de botella en segundos.

---

## 2. Progresión por Fases (5 Fases con Mecánicas Nuevas)

Cada fase introduce sistemas jugables radicalmente nuevos, no meros incrementos numéricos:

| Fase | Nombre | Flota Desbloqueada | Mecánicas Nuevas Introducidas |
| :--- | :--- | :--- | :--- |
| **1** | **Aeródromo** | Avioneta (`VA-40`), Turbohélice (`N-72`) | Pista corta (900 m), control manual completo de Torre (aterrizaje, rodaje, despegue, go-around) y Rampa (asignación de stand, combustible, equipaje), terminal mínima, tutorial integrado jugando. |
| **2** | **Regional** | Reactor Regional (`C-190`), Jet Privado (`V-650`) | Primera aerolínea low-cost (`Vela`), arcos de control de seguridad, cintas de recogida de equipajes, sistema ILS CAT I/II y operaciones nocturnas con balizamiento completo (ALS, PAPI, luces de pista y rodaje). |
| **3** | **Nacional** | Narrowbody (`A-225`) | Pasarelas de embarque animadas (*jetways*), múltiples terminales conectadas, contratación de controladores ATC y jefes de rampa IA con niveles de habilidad y fatiga, sindicatos y negociación salarial, curvas de ruido y quejas vecinales con multas. |
| **4** | **Internacional** | Widebody (`A-780`), Carguero (`K-74F`) | Controles de aduanas e inmigración, zonas comerciales *Duty Free*, terminal de carga dedicada con plataformas de carga pesada, pistas reforzadas (PCN alto) y balizamiento ILS CAT III para niebla densa. |
| **5** | **Hub Intercontinental** | Dos Pisos (`S-880`) | Pasajeros en conexión con tiempos mínimos de enlace (MCT) y pérdida de conexiones, alianzas de aerolíneas, segunda pista paralela independiente, conexión de tren/metro de alta capacidad y megaterminal con salas VIP. |

---

## 3. Especializaciones (Mutuamente en Tensión)

A partir de la Fase 3 el jugador puede declarar hasta **2 especializaciones activas** (con incompatibilidades directas):

1. **Hub de Conexiones:** +35 % demanda de pasajeros en tránsito, +25 % ingresos por alianzas, exige tiempos mínimos de conexión estrictos y penaliza gravemente los retrasos en cascada. *En tensión con Base Low-Cost.*
2. **Megahub de Carga:** +60 % contratos de carga nocturna, acceso prioritario a flotas `K-74F`, penaliza la satisfacción turística (-15 %) y genera mayor huella de ruido nocturno. *En tensión con Aeropuerto Premium y Aeropuerto Verde.*
3. **Base Low-Cost:** -25 % costes operativos de terminal y rampa, +45 % frecuencia de vuelos narrowbody, obliga a tasas de aterrizaje bajas y turnarounds ultrarrápidos (< 30 min); reduce el gasto comercial por pasajero (-30 %). *En tensión con Aeropuerto Premium y Hub de Conexiones.*
4. **Aeropuerto Premium:** +50 % ingresos comerciales/Duty Free/VIP y jets privados (`Aureum Executive`), +25 % tasas por pasajero, exige mantenimiento impecable (> 85 %), pasarelas en todas las puertas y colas < 5 min. *En tensión con Base Low-Cost y Megahub de Carga.*
5. **Aeropuerto Verde:** Combustible SAF, paneles solares que reducen factura eléctrica (-40 %), vehículos GSE eléctricos y bonificaciones regulatorias (+20 % subsidio verde y atracción de `Veridian Airways`), pero +30 % coste de inversión en infraestructura y prohibición de operaciones sin reducción de ruido. *En tensión con Megahub de Carga.*

---

## 4. Control Directo y Delegación a IA

### Modo Torre (ATC)
- Seleccionar cualquier aeronave en aproximación, en espera, rodando o en punto de espera.
- Asignar pista activa (con soporte para inversión de cabecera según el viento).
- Trazar o modificar la ruta de rodaje sobre el grafo (resaltado visual en el mundo 3D).
- Autorizar **Aterrizaje**, **Alinear y Mantener**, **Despegue**, **Patrón de Espera**, **Go-Around (Motor y al Aire)** o **Mantener Corto** para resolver conflictos.

### Modo Rampa (Apron & Turnaround)
- Asignar o reasignar puertas y stands remotos según categoría de envergadura (A–F).
- Coordinar las fases del *turnaround*: desembarque, repostaje (cisterna/hidrante), catering, limpieza, equipaje, deshielo (en frío/nieve), embarque y *push-back* con tractor.
- Priorizar vuelos críticos (conexiones en riesgo o vuelos con penalización inminente).

### Delegación Inteligente
- Contratación de **Controladores de Torre**, **Controladores de Rodaje** y **Jefes de Rampa** con 3 niveles (*Junior*, *Senior*, *Maestro*).
- Calidad real de la IA: un Junior procesa menos movimientos/hora, deja mayores separaciones y comete pequeños retrasos bajo lluvia; un Maestro optimiza secuencias de despegue/aterrizaje y turnarounds paralelos.
- El jugador puede tomar el control manual de cualquier aeronave en cualquier instante aunque la IA esté activa.

---

## 5. Economía, Aerolíneas y Aeropuerto Rival

### Ingresos
- **Aeronáuticos:** Tasas de aterrizaje (por MTOW), tasas por pasajero embarcado/en tránsito, venta de slots punta y estacionamiento prolongado en plataforma.
- **No Aeronáuticos:** Tiendas y restauración, Duty Free (Fase 4+), aparcamientos, alquiler de coches, soportes publicitarios y hotel del aeropuerto.

### Costes y Finanzas
- Personal (sueldos, horas extra, acuerdos sindicales), mantenimiento de pavimentos/sistemas, energía eléctrica (mitigable con solar), combustible/deshielo.
- **Préstamos bancarios** (corto y largo plazo con intereses dinámicos) y **Bonos municipales de infraestructura** con requisitos de calificación crediticia.

### Aerolíneas Ficticias (8 Operadores con Personalidad Propia)
| Código | Aerolínea | Perfil | Flota Principal | Exigencias Clave |
| :--- | :--- | :--- | :--- | :--- |
| `SLR` | **Solara Regional** | Regional cercana | `VA-40`, `N-72` | Tasas moderadas, trato flexible |
| `BRX` | **Boreal Express** | Puntualidad técnica | `N-72`, `C-190` | ILS activo, retraso medio < 8 min |
| `VLC` | **Vela Low-Cost** | Ultra Low-Cost | `A-225` | Tasas mínimas, turnaround < 28 min |
| `MRD` | **Meridiana Air** | Bandera nacional | `A-225`, `A-780` | Pasarelas, satisfacción > 75 % |
| `PCG` | **Pacifico Global** | Alianza intercontinental | `A-780`, `S-880` | Aduanas, pistas > 3.000 m, conexiones |
| `KGV` | **KargoVant Logistics** | Carga pesada | `K-74F`, `N-72` | Terminal de carga, operación nocturna |
| `AEX` | **Aureum Executive** | Aviación privada VIP | `V-650` | Prioridad en torre, cero demoras |
| `VRD` | **Veridian Airways** | Sostenible / Eco | `C-190`, `A-225`, `A-780` | Combustible SAF, GSE eléctrico, bajo ruido |

Las aerolíneas negocian contratos (vuelos/día, tasas, penalizaciones por retraso), evalúan el desempeño semanal y pueden emitir ultimátums o migrar hacia el **Aeropuerto Rival IA** (*Aeropuerto Regional/Internacional del Condado* — **AeroPortia Rival**), que expande sus propias pistas, ajusta tasas agresivamente y puja por los mismos contratos.

---

## 6. Eventos Sistémicos

1. **Meteorología física simulada:** Frentes de lluvia (charcos, mayor distancia de frenado), niebla densa (exige ILS CAT III o desvía tráfico), tormentas eléctricas (suspensión temporal de rampa por rayos), nevadas con acumulación real que reduce la fricción hasta que pasan las quitanieves y obliga a deshielo antes de despegar, y giros de viento que exigen invertir la dirección activa de la pista.
2. **Emergencias en vuelo:** Desvío médico urgente (prioridad absoluta en pista y ambulancia/bomberos), impacto con aves (*bird strike* con retorno inmediato), fallo de motor (requiere pista larga y despliegue de bomberos ARFF en cabecera).
3. **Eventos socioeconómicos y técnicos:** Huelgas sindicales (si la moral salarial cae), inspecciones sorpresa del regulador (multas o bonificaciones de seguridad), grandes eventos regionales (picos de +80 % de demanda), crisis del precio del combustible, quiebra de una aerolínea, apagón eléctrico (requiere generadores de respaldo), avería de cintas de equipaje y estacionalidad anual.

---

## 7. Escenarios, Campaña y Sandbox

1. **Valcumbres (`LEVC` — Valle de Montaña):** Viento cruzado racheado, terreno estrecho entre picos nevados y aproximación de precisión.
2. **Isla Brisa (`LEIB` — Isla Turística):** Suelo costero muy limitado rodeado de mar y estacionalidad turística extrema (verano saturado / invierno austero).
3. **Solis Mesa (`LESM` — Desierto de Altura):** Calor extremo (> 44 °C) que aumenta la altitud de densidad y exige pistas significativamente más largas para despegues pesados.
4. **Fjordvik (`ENFV` — Ciudad Nórdica):** Nevadas recurrentes, acumulación de nieve en pistas y plataforma, gestión crítica de quitanieves y deshielo.
5. **Puerto Metrópoli (`LEPM` — Megaciudad Costera):** Suelo costosísimo, toque de queda y multas severas por ruido nocturno sobre barrios costeros, demanda masiva y corredor ferroviario.

- **Modo Campaña:** Encadena los 5 escenarios con objetivos progresivos de excelencia operativa, financiera y estratégica.
- **Modo Sandbox:** Cualquier mapa, capital inicial configurable, opción de desbloquear todas las fases desde el inicio y control total de clima/eventos.

---

## 8. Flota de Aeronaves (Propiedad Intelectual 100 % Original)

| Familia | Modelo | Fabricante | Envergadura | Longitud | Pista Mín. | Pasajeros / Carga |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| Avioneta | `VA-40 Alondra` | Valen Aero | 11,0 m | 8,3 m | 600 m | 4 pax |
| Turbohélice | `N-72 Borealis` | Nordvik | 27,0 m | 27,2 m | 1.150 m | 72 pax |
| Jet Privado | `V-650 Sovereign` | Vespera | 20,2 m | 20,8 m | 1.350 m | 14 pax |
| Reactor Regional | `C-190 Ventus` | Caelum Aerospace | 28,7 m | 36,2 m | 1.600 m | 98 pax |
| Narrowbody | `A-225 Meridian` | Aurelia Aviation | 35,8 m | 37,6 m | 1.950 m | 186 pax |
| Widebody | `A-780 Stratos` | Aurelia Aviation | 60,1 m | 63,0 m | 2.650 m | 310 pax |
| Carguero | `K-74F Atlas` | Kestrel Heavy | 64,4 m | 70,6 m | 2.850 m | 110 t carga |
| Dos Pisos | `S-880 Colossus` | Sovereign Aero | 79,8 m | 72,7 m | 3.100 m | 540 pax |
