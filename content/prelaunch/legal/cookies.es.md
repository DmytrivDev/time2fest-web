# Cookies

- **id:** `cookies` · **ruta:** `/cookies/`
- **pestaña:** Cookies · **sobre qué:** qué se almacena en su navegador
- **actualizado:** 26 de noviembre de 2026

**En resumen.** Las cookies y el almacenamiento local necesarios mantienen su sesión iniciada, reconocen su dispositivo y recuerdan sus ajustes, incluida su elección sobre cookies; están siempre activos. Hay dos categorías opcionales. «Analítica»: el servicio Plerdy nos muestra cómo usan los visitantes nuestras páginas (clics, desplazamiento, grabaciones de sesión) y Google Analytics nos ofrece estadísticas de visitas. «Publicidad»: Google Ads mide qué anuncios nuestros han traído visitantes y muestra nuestros anuncios a quienes ya han visitado el sitio. Ambas solo se activan si pulsa «Aceptar» en el aviso de cookies o las activa en «Configuración de cookies». El propio sitio no muestra anuncios de terceros. Cuando se abran las transmisiones en directo, se añadirá otro elemento opcional: el vídeo de Facebook, que se carga solo con su consentimiento. Con «Publicidad» activada, el Meta Pixel también mide nuestros anuncios en Facebook e Instagram.

## Qué se almacena {#today}

Estos elementos son necesarios para que el sitio funcione y están siempre activos:

| Nombre | Tipo | Para qué | Duración |
|---|---|---|---|
| __Secure-t2f.session_token | cookie | mantiene su sesión iniciada | 60 días, se renueva mientras usa el sitio |
| __Host-t2f_device | cookie | un identificador aleatorio del dispositivo: conserva sus datos de invitado, un Pase comprado en este dispositivo y las prohibiciones de dispositivo; se instala la primera vez que hace algo que debe guardarse, por ejemplo iniciar sesión o comprar el Pase | 400 días |
| cookie de inicio de sesión | cookie | se usa solo durante «Continuar con Google», para proteger contra solicitudes falsificadas | de corta duración |
| t2f_map_hint | cookie | recuerda que ya ha visto la pista del mapa | 1 año |
| t2f:lang | almacenamiento local | para que el sitio se abra en el idioma que eligió y no se lo vuelva a sugerir | hasta que borre los datos del sitio |
| claves t2f: | almacenamiento local y de sesión | sus ajustes, su elección sobre cookies, su calendario, notificaciones y datos similares del sitio; el almacenamiento de sesión se borra al cerrar la pestaña | hasta que borre los datos del sitio |

Estos elementos no se usan para rastreo ni publicidad. El almacenamiento local permanece en su dispositivo salvo que una función lo envíe a nuestro servidor, por ejemplo su calendario cuando ha iniciado sesión.

## El aviso de cookies y su elección {#banner}

En su primera visita, el aviso de cookies muestra lo que almacenamos y ofrece «Aceptar», «Solo las necesarias» y «Configurar». «Aceptar» activa las dos categorías opcionales: «Analítica» (Plerdy y Google Analytics) y «Publicidad» (Google Ads); «Solo las necesarias» y cerrar el aviso con la × mantienen ambas desactivadas. En «Configurar» puede activar o desactivar cada categoría por separado. La elección se guarda en su dispositivo (claves t2f:); puede abrir «Configuración de cookies» al final de cualquier página en cualquier momento y cambiarla. «Publicidad» también activa el Meta Pixel.

## Estadísticas sin cookies {#analytics}

Contamos las visitas con Cloudflare Web Analytics. No instala cookies y no almacena nada en su navegador. Consulte la [Política de privacidad](/privacy/) para más detalles.

## Opcional: analítica de Plerdy {#plerdy}

Plerdy (plerdy.com) es un servicio que muestra cómo se usan las páginas web: mapas de calor de clics y desplazamiento y grabaciones de sesión. Una grabación de sesión no es un vídeo ni capturas de pantalla, sino una reconstrucción de la página y de sus acciones en ella: clics, desplazamiento y paso de una página a otra. Plerdy también ve el tipo de dispositivo, el país y el sitio del que llegó. Los valores que escribe en los campos de formularios se enmascaran en su navegador antes de enviarse; los campos de contraseña, correo electrónico, teléfono, nombre y dirección se enmascaran siempre. Usamos estos datos solo para entender qué funciona bien en el sitio y qué no.

El código de Plerdy se carga solo cuando la categoría «Analítica» está activada: pulsó «Aceptar» en el aviso de cookies o la activó en «Configuración de cookies». Sin su consentimiento, Plerdy no se carga y no registra nada. Puede retirar su consentimiento en cualquier momento en el mismo lugar, «Configuración de cookies», al final de cualquier página; Plerdy deja de funcionar al recargar la página.

Si su navegador envía la señal Global Privacy Control o Do Not Track, Plerdy no recopila datos sobre usted aunque haya dado su consentimiento ([más información en el sitio de Plerdy](https://www.plerdy.com/do-not-track/)).

| Nombre | Tipo | Para qué | Duración |
|---|---|---|---|
| identificador de visitante y ajustes técnicos de Plerdy | almacenamiento local | un identificador seudónimo para reconocer visitas repetidas, además del origen del tráfico y los ajustes del código de Plerdy | hasta que borre los datos del sitio |

Quién es Plerdy, dónde se conservan los datos y durante cuánto tiempo: consulte la [Política de privacidad](/privacy/#share).

## Opcional: Google Analytics {#google-analytics}

Google Analytics nos ofrece estadísticas de visitas: páginas vistas, cómo llegaron las personas, tipo de dispositivo y ubicación aproximada (a nivel de país o ciudad). Usa identificadores seudónimos; Google Analytics 4 no almacena direcciones IP. Funciona mediante una etiqueta de Google (Google Tag Manager, contenedor GTM-W73XVK7C) que se carga en todas las páginas, pero se ejecuta en Google Consent Mode v2: por defecto todo almacenamiento está denegado, de modo que no se instalan cookies de Google y Google recibe solo señales sin cookies y no identificativas (por ejemplo, que se cargó una página), que puede usar para modelización agregada. Las cookies de Google Analytics solo se instalan cuando la categoría «Analítica» está activada. Puede retirar su consentimiento en cualquier momento en «Configuración de cookies», al final de cualquier página.

| Nombre | Tipo | Para qué | Duración |
|---|---|---|---|
| _ga | cookie | un identificador seudónimo para distinguir a los visitantes | hasta 2 años |
| _ga_ seguido de un ID | cookie | conserva el estado de su visita (sesión) | hasta 2 años |

## Opcional: publicidad (Google Ads) {#google-ads}

Con la categoría «Publicidad» activada, Google Ads mide qué anuncios nuestros han traído visitantes y acciones (por ejemplo, la compra del Pase) y nos permite mostrar nuestros anuncios en Google y YouTube a quienes ya han visitado el sitio (remarketing). Sin su consentimiento, la etiqueta de Google no instala cookies publicitarias, como se describe arriba sobre Consent Mode. El propio sitio sigue sin mostrar anuncios de terceros y no vendemos datos.

| Nombre | Tipo | Para qué | Duración |
|---|---|---|---|
| _gcl_au | cookie | vincula un clic en un anuncio con una acción en el sitio | 90 días |
| IDE y otras cookies publicitarias de Google (google.com, doubleclick.net) | cookie | medir anuncios y mostrar nuestros anuncios a quienes ya han visitado el sitio | hasta 13 meses |

Política propia de Google: [policies.google.com/privacy](https://policies.google.com/privacy); cómo usa Google los datos de sitios asociados: [policies.google.com/technologies/partner-sites](https://policies.google.com/technologies/partner-sites). Quién es el proveedor y adónde van los datos: consulte la [Política de privacidad](/privacy/#share).

## Opcional: publicidad (Meta Pixel) {#meta}

Cuando la categoría «Publicidad» está activada, el Meta Pixel de Meta Platforms Ireland Limited mide qué anuncios nuestros en Facebook e Instagram han traído visitantes y acciones: páginas vistas, la apertura de la página del Pase y el inicio de la compra del Pase. Meta también puede usarlo para mostrar nuestros anuncios a quienes ya han visitado el sitio. El Pixel se carga solo con su consentimiento y solo en time2fest.com; sin consentimiento no se carga ni instala cookies. Si su navegador envía la señal Global Privacy Control o Do Not Track, no lo cargamos aunque haya dado su consentimiento.

El pago se realiza en la página de Creem, así que el Pixel no ve la compra en sí. Si dio este consentimiento antes de iniciar la compra, después del pago nuestro servidor informa a Meta de la compra (Conversions API): la hora, el número de pedido, el precio y la moneda, la dirección de la página, el agente de usuario de su navegador, los identificadores _fbp y _fbc y su correo electrónico como hash SHA-256, nunca en texto claro. Sin consentimiento al iniciar la compra, no se informa a Meta de ella.

Puede retirar su consentimiento en cualquier momento en «Configuración de cookies», al final de cualquier página: la página se recarga, el Pixel se detiene y sus cookies _fbp y _fbc se borran.

| Nombre | Tipo | Para qué | Duración |
|---|---|---|---|
| _fbp | cookie | un identificador seudónimo del navegador para medir nuestros anuncios | 90 días |
| _fbc | cookie | qué clic en nuestro anuncio le trajo (a partir del parámetro fbclid del enlace) | 90 días |

Política propia de Meta: [facebook.com/privacy/policy](https://www.facebook.com/privacy/policy/). Quién es este proveedor y adónde van los datos: consulte la [Política de privacidad](/privacy/#share).

## Opcional: vídeo de Facebook {#optional}

Cuando se abran las transmisiones, el vídeo de Facebook se usará solo como fuente de respaldo cuando una celebración no esté disponible en YouTube. Se cargará solo si usted lo acepta en el aviso de cookies o en «Configuración de cookies», y puede retirar su consentimiento allí en cualquier momento. Sin su consentimiento, el reproductor de Facebook no se carga y Facebook no instala cookies a través de nuestro sitio.

El reproductor de YouTube usa el modo de privacidad mejorada (youtube-nocookie.com): YouTube no instala cookies hasta que usted reproduce un vídeo; a partir de entonces se aplica la política propia de YouTube. No instalamos cookies publicitarias sin su consentimiento; las únicas son las de la categoría opcional «Publicidad» descrita arriba.

## Cómo eliminar lo almacenado {#change}

Borre los datos del sitio time2fest.com en la configuración de su navegador. El sitio volverá entonces a preguntarle por las cookies y a sugerir un idioma según la configuración de su navegador; borrar los datos también cerrará su sesión en ese dispositivo.

Esta es una traducción; en caso de discrepancia, prevalece la versión en inglés.
