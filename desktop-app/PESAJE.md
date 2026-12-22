# Estación de pesaje de fábrica · piloto Windows 64 bits

La Kretz imprime la etiqueta como hasta ahora. La estación lee por puerto serie, espera un peso estable y registra automáticamente una lata por ciclo (el plato debe quedar vacío al inicio y entre latas). Comprobá que la pantalla indique que se guardó antes de retirar la lata. El PLU debe corresponder al ID de sabor de la app. Contrastá las primeras etiquetas físicas con los códigos generados por el programa.

El historial y la cola se guardan en el perfil de Windows, en la carpeta `pesajes` dentro de los datos de la app. No borres esa carpeta si hay latas pendientes. Desde «Abrir gestión web / iniciar sesión», ingresá con el usuario de fábrica. La aplicación reintenta sincronizar en segundo plano con el despliegue **de prueba** `sd-glb-rho.vercel.app`; no envía datos a la app original. El administrador debe aplicar la migración `202612220001_factory_offline_weighing.sql` únicamente en la base de prueba vinculada a ese despliegue y desplegar la ruta nueva antes de probar la sincronización. Una respuesta con error deja el pesaje en la PC.

## Compilar en Windows

Desde esta carpeta, con Node.js 24:
1. `npm ci`.
2. `npm test`.
3. `npm run build`. El instalador queda en `dist/`.

## Piloto

Cerrá el programa anterior antes de abrir esta estación (solo uno puede usar el puerto de la balanza). Con internet desconectado, pesá dos latas iguales, retirando cada una entre pesajes. Verificá que haya dos registros y que ambos sigan al reiniciar. Reconectá, iniciá sesión en Gestión web y comprobá que el inventario las reciba una sola vez. Antes de usar en producción, validá también un corte durante la sincronización y los casos de tarado, recaptura o reimpresión.
