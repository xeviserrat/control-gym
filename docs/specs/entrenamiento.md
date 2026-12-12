# Mejoras de entrenamiento

Estas specs describen trabajo pendiente. El [documento de pendientes](../pendientes.md) recoge el orden y las dependencias.

## Récords personales

**Objetivo.** Mostrar una mejora concreta al terminar y permitir consultarla en la ficha del ejercicio.

- Comparar series de sesiones completadas del mismo usuario, ejercicio y número de repeticiones. Un récord es una carga estrictamente superior a todas las marcas anteriores para esas repeticiones.
- Mostrar en el resumen la mejor serie nueva por ejercicio y número de repeticiones. En la ficha, mostrar la mejor carga por número de repeticiones, agrupada en rangos para facilitar la lectura.
- Si todavía no hay una marca comparable, tratar la serie como referencia inicial. Para ejercicios sin carga registrada, dejar los récords de repeticiones para una ampliación posterior.

**Aceptación.** Si la marca era 67,5 kg × 8, una serie de 70 kg × 8 aparece como récord. Repetir 70 kg × 8 o hacer 70 kg × 7 no bate esa marca. Las sesiones canceladas quedan fuera y el resumen histórico compara contra sesiones anteriores a la sesión mostrada.

## Siguiente rutina

**Objetivo.** Proponer desde Inicio la siguiente rutina de una rotación configurable.

- Permitir ordenar rutinas propias en una rotación y activarla desde Inicio. Proponer la primera rutina antes de completar una sesión de la rotación.
- Avanzar a partir de la última sesión completada de una rutina incluida, volver al principio al acabar la lista y permitir elegir otra rutina manualmente.
- Si se elimina una rutina, omitirla en futuras sugerencias. Si queda vacía la rotación, mostrar el acceso habitual a Entrenar.

**Aceptación.** En una secuencia A → B → C, completar B propone C, completar C propone A y abandonar C mantiene la propuesta. Una sesión de otra rutina queda fuera del cálculo.

## Subida de peso concreta

**Objetivo.** Convertir el consejo de subir peso en un objetivo que se pueda cargar en el gimnasio.

- Permitir definir un incremento positivo por ejercicio en la rutina, expresado como incremento de la carga total registrada.
- Cuando la progresión existente aconseje subir y haya una carga de trabajo comparable, sumar el incremento y mostrar el peso sugerido antes de entrenar. Ofrecer una acción para aplicarlo al campo de peso, que sigue siendo editable.
- Conservar el consejo general cuando falte la configuración o la carga de referencia. Respetar el ajuste de progresión de cada ejercicio de la rutina.

**Aceptación.** Con una carga de trabajo de 60 kg, un incremento de 2,5 kg y un resultado de progresión que aconseja subir, aparece «Prueba 62,5 kg». La acción rellena el peso sin registrar la serie.

## Modo exprés

**Objetivo.** Adaptar una sesión al tiempo disponible sin tener que editar la rutina cada vez.

- Permitir marcar ejercicios como prioritarios en el editor. Antes de empezar, seleccionar un límite de tiempo y previsualizar el plan ajustado.
- Estimar la duración a partir de las series, un tiempo orientativo de ejecución por serie y los descansos. Conservar las series prioritarias, recortar primero las accesorias y mantener coordinadas las rondas de superseries. Si una superserie contiene un ejercicio prioritario, conservarla completa en la primera versión.
- Si las prioridades superan el límite, mostrar la estimación mínima y permitir volver o empezar con ese plan. Aplicar los cambios solo a la sesión. Si se recortan series previstas, evitar que completar el plan reducido active por sí solo una subida de peso.

**Aceptación.** Elegir 30 minutos muestra los recortes antes de iniciar. La sesión y el historial reflejan las series del plan confirmado y volver a iniciar la rutina en modo normal recupera su volumen habitual.

## Alternativas por material

**Objetivo.** Encontrar rápido un sustituto cuando un equipo está ocupado.

- Etiquetar ejercicios por material, incluidos los personalizados. En el selector de cambio de ejercicio, dejar que el usuario indique qué material tiene disponible.
- Priorizar sustitutos compatibles por material y grupo muscular. Entre opciones compatibles, dar preferencia al último sustituto elegido para ese ejercicio. Mantener accesible la búsqueda en la biblioteca completa.
- Usar el cambio de ejercicio de la sesión activa. Si ya hay series registradas para ese ejercicio, pedir confirmación antes de un cambio que las borre.

**Aceptación.** Si para un press el usuario indica que solo tiene mancuernas, aparecen primero alternativas compatibles para pecho. Una preferencia anterior por una máquina no desplaza las opciones disponibles y la rutina original conserva su ejercicio.

## Series al cambiar un ejercicio

- En «Cambiar ejercicio», permitir ajustar las series del ejercicio actual solo para esta sesión (1 a 20). Conservar los registros y rechazar un total inferior al número de la última serie registrada. Si la serie visible queda fuera del nuevo total, mostrar la última del mismo ejercicio.

- Después de seleccionar o crear un sustituto durante el entrenamiento, poder elegir entre 1 y 20 series. El valor inicial es el objetivo de la sesión para el ejercicio actual, limitado a ese intervalo.
- Al confirmar, aplicar el cambio solo a la sesión activa, actualizar el total de series y empezar por la primera del sustituto. Si el ejercicio anterior tiene series registradas, avisar antes de borrarlas.

**Aceptación.** En una sesión con un ejercicio de tres series, elegir un sustituto y confirmar cuatro series muestra «Serie 1 / 4» y aumenta el objetivo de la sesión en una serie. La próxima sesión vuelve a cargar la rutina original.

## Semana de descarga

**CG-10 · Implementada en rama.** Perfil guarda la preferencia en `user_metadata.deload` de Supabase Auth. Los campos son `enabled`, `interval` en semanas y `start` como fecha local del lunes (AAAA-MM-DD). Se proponen cuatro semanas al activar los avisos por primera vez. No requiere migración.

**Objetivo.** Avisar al usuario de cuándo toca reducir la carga de entrenamiento según la frecuencia que configure.

- En Perfil, permitir activar los avisos y elegir un intervalo en semanas enteras, con un mínimo de dos. Guardar la configuración por usuario. Los avisos están desactivados por defecto.
- En Perfil, permitir indicar y corregir la última semana de descarga, incluida la actual. Rechazar semanas futuras. Guardar como referencia el lunes de la semana elegida según la fecha local del usuario.
- Contar de lunes a domingo. La semana elegida es de descarga y la siguiente descarga empieza tantas semanas después como indique el intervalo. Repetir el ciclo desde esa referencia, aunque se cambie la frecuencia o se desactiven y reactiven los avisos.
- Mostrar en Inicio y Entrenar «La próxima semana toca descarga» durante la semana anterior y «Esta semana toca descarga» durante la semana de descarga. Ocultar el aviso el resto de semanas y cuando esté desactivado. El usuario decide cómo ajustar el entrenamiento.

**Aceptación.** Si el usuario activa los avisos el 18 de marzo de 2026, elige como última descarga la semana del miércoles 4 de marzo y configura cuatro semanas, la referencia es el lunes 2 de marzo. Del 23 al 29 de marzo aparece el aviso previo y del 30 de marzo al 5 de abril el de descarga. La siguiente descarga empieza el 27 de abril. Al desactivar los avisos, desaparecen.

## Entrenar sin cobertura

**Objetivo.** Empezar una rutina descargada, registrar series y cerrar la sesión sin conexión.

- Desde una sesión autenticada y con conexión, permitir descargar una rutina y los datos necesarios para ejecutarla. Mostrar qué rutinas están listas para usar sin conexión.
- Guardar localmente el plan de la sesión, las series y el estado del entrenamiento, de modo que sobrevivan al cierre y reapertura de la app. Mostrar qué sesiones están pendientes de sincronizar.
- Sincronizar al recuperar la conexión con identificadores estables para evitar duplicados ante reintentos. Mantener los datos locales hasta que el servidor confirme la recepción y asociarlos a la cuenta que los creó. Si hay otra sesión activa en el servidor, conservar ambas y mostrar el conflicto sin sobrescribir ninguna.
- La primera versión cubre rutinas descargadas, registro de series y finalización. Las sesiones sincronizadas pasan al historial y cuentan para récords y rotación según cuándo se entrenó.

**Aceptación.** En modo avión se puede empezar una rutina descargada, registrar series, cerrar y reabrir la app y terminar la sesión. Al volver la red, incluso si falla el primer intento, aparece una sola sesión con todas sus series. Otra cuenta del dispositivo no puede ver ni sincronizar los datos pendientes.

## Entrelazar durante la sesión

Desde «Cambiar ejercicio», elegir «Entrelazar» para alternar con otro ejercicio pendiente o uno nuevo de 1 a 20 series. Se mantienen los descansos y registros de ambos. Un ejercicio nuevo toma el rango de repeticiones y el descanso del actual. Se excluyen ejercicios omitidos, terminados o agrupados.

**Aceptación.** Tras A1, elegir B de tres series debe continuar con B1, A2, B2, A3, B3, A4 si A tenía cuatro series. Recargar conserva el orden. La próxima sesión usa la rutina original.

Cada pareja guarda el identificador de A y los números de serie ya registrados en cada WorkoutExercise. Esta instantánea permite reconstruir el orden aunque se hayan completado series sueltas.
