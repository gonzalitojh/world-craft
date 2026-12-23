/**
 * Mensajes visibles del renderer.
 *
 * Todo el texto de interfaz pasa por aquí para que esté centralizado, tipado y
 * preparado para añadir más idiomas sin tocar los componentes (ADR 0009). Este
 * archivo es la fuente del tipo `MessageCatalog`; el traductor, el proveedor y
 * los formatos con `Intl` viven en `index.ts`, `translator.ts` y
 * `src/renderer/i18n/`. Los mensajes con parámetros son funciones puras.
 *
 * Convención de ejemplo: los textos de la página de muestras describen un
 * mundo ficticio plausible («Las Mareas Grises»), nunca datos reales.
 */
import type { DataErrorCode } from '../../shared/contracts/data';

export const es = {
  app: {
    title: 'World Craft',
  },
  shell: {
    skipToContent: 'Saltar al contenido principal',
    brandName: 'World Craft',
    railLabel: 'Barra lateral de la aplicación',
    navigationLabel: 'Navegación principal',
    views: {
      search: 'Búsqueda',
      worlds: 'Mundos',
      world: 'Mundo',
      entities: 'Fichas',
      entity: 'Ficha',
      maps: 'Mapas',
      map: 'Mapa',
      graph: 'Grafo',
      writing: 'Escritura',
      'writing-chapter': 'Capítulo',
      trash: 'Papelera',
      settings: 'Ajustes',
      samples: 'Muestras',
    },
    worldNav: {
      label: 'Secciones del mundo',
      summary: 'Resumen',
      entities: 'Fichas',
      maps: 'Mapas',
      writing: 'Escritura',
      graph: 'Grafo',
      planned: 'Previsto',
    },
    collapse: 'Plegar menú lateral',
    expand: 'Expandir menú lateral',
    searchTrigger: 'Buscar',
    searchShortcut: 'Ctrl+K',
    viewMenuLabel: 'Más acciones de la vista',
    quickCreate: 'Crear una ficha',
    tabs: {
      label: 'Documentos abiertos',
      close: (title: string): string => `Cerrar la pestaña «${title}»`,
      menuLabel: 'Acciones de la pestaña',
      closeAll: 'Cerrar todas',
      closeOthers: 'Cerrar las demás',
      closeBlocked: 'No se cerraron las pestañas: hay cambios pendientes.',
      back: 'Atrás',
    },
    theme: {
      currentLight: 'Claro',
      currentDark: 'Oscuro',
      switchLabel: (current: string): string =>
        `Cambiar el tema de la interfaz. Tema actual: ${current}`,
    },
  },
  worlds: {
    status: {
      active: 'Activo',
      archived: 'Archivado',
    },
    actions: {
      create: 'Crear mundo',
    },
    languages: {
      es: 'Español',
      en: 'Inglés',
      it: 'Italiano',
    },
    dashboard: {
      retry: 'Volver a intentar',
    },
    list: {
      emptyTitle: 'Todavía no hay ningún mundo',
      emptyDescription:
        'Crea el primer mundo para empezar a reunir fichas, mapas y manuscritos en un mismo lugar.',
      loading: 'Cargando la lista de mundos…',
      errorTitle: 'No se pudo cargar la lista de mundos',
      errorDescription:
        'La aplicación no pudo leer la lista. Vuelve a intentarlo; tus datos siguen guardados.',
      retry: 'Volver a intentar',
    },
    card: {
      open: 'Abrir',
      openNamed: (name: string): string => `Abrir el mundo «${name}»`,
      edit: 'Editar',
      duplicate: 'Duplicar',
      archive: 'Archivar',
      restore: 'Restaurar',
      delete: 'Eliminar',
      actionsNamed: (name: string): string => `Más acciones de «${name}»`,
      relativeUpdated: (relative: string): string => `Actualizado ${relative}`,
      noSummary: 'Sin resumen todavía.',
    },
    detail: {
      back: 'Volver a Mundos',
      loading: 'Cargando el mundo…',
      errorTitle: 'No se pudo cargar el mundo',
      errorDescription:
        'Puede que el mundo se haya movido a la papelera o que la lectura haya fallado. Vuelve a Mundos e inténtalo de nuevo.',
      errorBack: 'Volver a Mundos',
      noSummary: 'Sin resumen todavía.',
      noDescription:
        'Este mundo todavía no tiene descripción. Puedes añadirla desde el menú ⋯ de la barra superior, con Editar.',
      descriptionWordsLabel: 'Recuento de la descripción:',
      descriptionMeta: (count: string): string => `${count} palabras`,
      descriptionMetaOne: (count: string): string => `${count} palabra`,
      descriptionLinkMissing:
        'La ficha enlazada ya no está disponible en este mundo.',
      summaryTitle: 'Resumen',
      metadataTitle: 'Datos del mundo',
      meta: {
        slug: 'Identificador',
        language: 'Idioma del contenido',
        created: 'Creado',
        updated: 'Actualizado',
      },
      progressTitle: 'Preparación del mundo',
      progressLead:
        'Completa estos campos para reconocer el mundo en la lista.',
      progressValue: (done: number, total: number): string =>
        `${done} de ${total} campos completados`,
      progressPercent: (percent: string): string =>
        `Preparación de la ficha: ${percent}`,
      progressDone: 'Completado',
      progressPending: 'Pendiente',
      fields: {
        name: 'Nombre',
        summary: 'Resumen',
        description: 'Descripción',
        genres: 'Géneros',
        language: 'Idioma',
      },
      activityTitle: 'Actividad de este mundo',
      activityLead:
        'Solo se muestran las acciones de este mundo. El contenido de otros mundos no aparece aquí.',
      activityEmpty: 'Todavía no hay actividad en este mundo.',
      activityError: 'No se pudo cargar la actividad de este mundo.',
    },
    form: {
      createTitle: 'Crear un mundo',
      editTitle: (name: string): string => `Editar «${name}»`,
      nameLabel: 'Nombre del mundo',
      namePlaceholder: 'Por ejemplo, Las Mareas Grises',
      nameRequired: 'Escribe un nombre para el mundo.',
      slugLabel: 'Identificador',
      slugHint:
        'Se usa en rutas y exportaciones. En un mundo nuevo, si lo dejas vacío se genera a partir del nombre. En uno existente se conserva salvo que escribas otro.',
      slugInvalid:
        'Usa solo minúsculas, números y guiones simples; por ejemplo, mareas-grises.',
      summaryLabel: 'Resumen',
      summaryHint:
        'Una o dos frases para reconocer el mundo en la lista. Máximo 280 caracteres.',
      descriptionLabel: 'Descripción',
      descriptionHint:
        'Formato básico y enlaces internos. Escribe @ o [[ para mencionar una ficha; Enter inserta y Escape cierra el selector. Los enlaces se abren desde la página del mundo.',
      descriptionHintCreate:
        'Formato básico. Podrás mencionar fichas cuando el mundo esté creado.',
      descriptionCount: (count: string, max: string): string =>
        `${count} / ${max} caracteres`,
      descriptionCountOver: (count: string, max: string): string =>
        `${count} / ${max} caracteres · máximo superado`,
      descriptionTooLong: (max: string): string =>
        `La descripción supera el máximo de ${max} caracteres. Acórtala para guardar el mundo.`,
      descriptionLinkInvalid:
        'La descripción enlaza a una ficha que ya no está disponible en este mundo. Quita ese enlace desde Formato y vuelve a intentarlo.',
      mentionsLoading: 'Cargando las fichas del mundo…',
      mentionsError:
        'No se pudieron cargar las fichas del mundo. Puedes seguir escribiendo, pero no insertar enlaces.',
      mentionsRetry: 'Reintentar',
      saving: 'Guardando el mundo…',
      genresLabel: 'Géneros',
      genresHint:
        'Separa los géneros con comas. Máximo 8, de 40 caracteres cada uno.',
      genresInvalid:
        'Usa como máximo 8 géneros de 40 caracteres cada uno, separados por comas.',
      languageLabel: 'Idioma del mundo',
      submitCreate: 'Crear mundo',
      submitEdit: 'Guardar cambios',
      cancel: 'Cancelar',
      formError:
        'No se pudo guardar el mundo. Tus cambios siguen en pantalla; vuelve a intentarlo.',
    },
    cover: {
      label: 'Portada',
      hint: 'Se muestra en la lista de mundos y en la cabecera del mundo.',
      empty: 'Sin portada todavía.',
      createHint: 'Guarda el mundo para poder elegir una portada.',
      choose: 'Elegir portada',
      change: 'Cambiar portada',
      remove: 'Quitar portada',
      selected: 'Portada elegida. El cambio se aplicará al guardar.',
      cleared: 'Portada quitada. El cambio se aplicará al guardar.',
      updated: 'Portada del mundo actualizada.',
      removedNotice: 'Se ha quitado la portada del mundo.',
      updateError: 'No se pudo cambiar la portada. Se mantiene la anterior.',
      removeError: 'No se pudo quitar la portada. Se mantiene la actual.',
    },
    duplicate: {
      title: 'Duplicar mundo',
      body: (name: string): string =>
        `Se creará un mundo nuevo a partir de «${name}». La portada no se copia.`,
      linksNote:
        'Los enlaces internos de la descripción se conservarán como texto, porque las fichas no se copian.',
      nameLabel: 'Nombre del mundo nuevo',
      defaultName: (name: string): string => `${name} — copia`,
      submit: 'Duplicar',
      cancel: 'Cancelar',
    },
    confirm: {
      archiveTitle: (name: string): string => `Archivar «${name}»`,
      archiveBody:
        'El mundo se ocultará de la lista de activos, pero no se borrará nada. Podrás restaurarlo cuando quieras.',
      archiveSubmit: 'Archivar',
      restoreTitle: (name: string): string => `Restaurar «${name}»`,
      restoreBody:
        'El mundo volverá a la lista de mundos activos y seguirá con todo su contenido.',
      restoreSubmit: 'Restaurar',
      deleteTitle: (name: string): string => `Eliminar «${name}»`,
      deleteBody:
        'El mundo se moverá a la papelera y dejará de aparecer en Mundos. Podrás recuperarlo desde la Papelera.',
      deleteSubmit: 'Mover a la papelera',
      cancel: 'Cancelar',
    },
    notices: {
      created: (name: string): string => `Se ha creado el mundo «${name}».`,
      updated: (name: string): string =>
        `Se han guardado los cambios de «${name}».`,
      duplicated: (name: string): string => `Se ha creado el mundo «${name}».`,
      archived: (name: string): string => `Se ha archivado «${name}».`,
      restored: (name: string): string => `Se ha restaurado «${name}».`,
      deleted: (name: string): string =>
        `«${name}» se ha movido a la papelera.`,
      failed:
        'No se pudo completar la acción. Tus datos siguen guardados; vuelve a intentarlo.',
      notFound:
        'El mundo ya no existe o se ha movido a la papelera. Actualiza la lista.',
      invalid: 'Revisa los datos del formulario e inténtalo de nuevo.',
    },
    activity: {
      loading: 'Cargando la actividad…',
      retry: 'Volver a intentar',
      actions: {
        created: 'Mundo creado',
        updated: 'Mundo actualizado',
        archived: 'Mundo archivado',
        restored: 'Mundo restaurado',
        duplicated: 'Mundo duplicado',
        deleted: 'Mundo movido a la papelera',
        imported: 'Mundo importado',
      },
    },
  },
  transfer: {
    titles: {
      exporting: 'Exportando mundo',
      importing: 'Importando mundo',
      exported: 'Mundo exportado',
      imported: 'Mundo importado',
      exportFailed: 'No se pudo exportar el mundo',
      importFailed: 'No se pudo importar el mundo',
    },
    status: {
      running: 'En curso',
      cancelling: 'Cancelando',
      success: 'Completado',
      successWithWarnings: 'Completado con avisos',
      error: 'No completado',
    },
    actions: {
      export: 'Exportar mundo…',
      import: 'Importar mundo…',
      cancel: 'Cancelar',
      cancelling: 'Cancelando…',
      retry: 'Volver a intentar',
      openWorld: 'Abrir mundo',
    },
    phases: {
      preparing: 'Preparando el mundo…',
      reading: 'Leyendo el archivo…',
      validating: 'Comprobando el contenido…',
      extracting: 'Extrayendo el contenido…',
      importing: 'Importando el contenido…',
      packaging: 'Empaquetando el mundo…',
      finalizing: 'Comprobando el archivo…',
      saving: 'Guardando el resultado…',
    },
    phaseDetails: {
      preparing: 'Se reúne y comprueba el contenido que se va a transferir.',
      reading: 'Se abre el archivo y se lee su índice.',
      validating: 'Se comprueba que el archivo es un mundo válido y completo.',
      extracting: 'Se extraen y comprueban las imágenes del archivo.',
      importing: 'Se prepara el contenido para guardarlo en la biblioteca.',
      packaging:
        'Se escriben el índice, el contenido y las imágenes en el archivo.',
      finalizing: 'Se verifica que el archivo se ha escrito correctamente.',
      saving: 'Se guarda el resultado. Esta parte ya no se puede cancelar.',
    },
    progress: {
      exportLabel: 'Progreso de la exportación',
      importLabel: 'Progreso de la importación',
      files: { one: 'archivo', other: 'archivos' },
      filesCount: (completed: string, total: string, unit: string): string =>
        `${completed} de ${total} ${unit}`,
      filesOpen: (completed: string, unit: string): string =>
        `${completed} ${unit}`,
      step: (completed: string, total: string): string =>
        `Paso ${completed} de ${total}`,
      stepOpen: (completed: string): string => `Paso ${completed}`,
      cancelling: {
        export: 'Cancelando la exportación…',
        import: 'Cancelando la importación…',
      },
      cancellingDetail:
        'Se está deteniendo la operación. Esto puede tardar unos segundos.',
      cancelHintExport:
        'Puedes cancelar la exportación. El archivo de destino no se modificará.',
      cancelHintImport:
        'Puedes cancelar la importación. No se añadirá ningún mundo.',
      lockedHint: 'La operación está terminando y ya no se puede cancelar.',
      cancelFailed: 'No se pudo cancelar. Puedes intentarlo de nuevo.',
      exportNote:
        'Solo se exporta el contenido vivo del mundo. La papelera no se incluye.',
      importNote:
        'La importación siempre crea un mundo nuevo y no modifica los mundos existentes.',
    },
    summary: {
      exported: (name: string): string =>
        `«${name}» se ha exportado correctamente.`,
      exportedWithWarnings: (name: string): string =>
        `«${name}» se ha exportado, con algunos avisos.`,
      imported: (name: string): string =>
        `«${name}» ya está disponible en tu biblioteca como un mundo nuevo.`,
      importedWithWarnings: (name: string): string =>
        `«${name}» se ha importado como un mundo nuevo, con algunos avisos.`,
      fileLabel: 'Archivo',
      sizeLabel: 'Tamaño',
      slugLabel: 'Identificador',
      countsExport: 'Contenido incluido',
      countsImport: 'Contenido importado',
      counts: {
        entities: 'Fichas',
        entityTypes: 'Tipos de ficha',
        relations: 'Relaciones',
        relationTypes: 'Tipos de relación',
        tags: 'Etiquetas',
        versions: 'Versiones',
        assets: 'Imágenes',
      },
      slugAdjusted: (slug: string): string =>
        `Ya existía un mundo con ese identificador. El nuevo se ha guardado como «${slug}».`,
      warningsTitle: 'Avisos',
      warnings: {
        'broken-entity-link': {
          one: 'Se ha quitado {count} enlace que apuntaba a una ficha que ya no existe.',
          other:
            'Se han quitado {count} enlaces que apuntaban a fichas que ya no existen.',
        },
        'broken-reference-attribute': {
          one: 'Se ha quitado {count} referencia a una ficha que ya no existe.',
          other:
            'Se han quitado {count} referencias a fichas que ya no existen.',
        },
        'broken-gallery-asset': {
          one: 'Se ha quitado {count} imagen de la galería porque no estaba en el archivo.',
          other:
            'Se han quitado {count} imágenes de la galería porque no estaban en el archivo.',
        },
        'missing-entity-image': {
          one: 'Una ficha se ha quedado sin imagen porque no estaba en el archivo.',
          other:
            '{count} fichas se han quedado sin imagen porque no estaban en el archivo.',
        },
        'missing-world-cover': {
          one: 'No se ha podido incluir la portada del mundo porque faltaba en el archivo.',
          other:
            'No se han podido incluir {count} portadas de mundo porque faltaban en el archivo.',
        },
        'missing-map-thumbnail': {
          one: 'Un mapa se ha quedado sin miniatura porque no estaba en el archivo.',
          other:
            '{count} mapas se han quedado sin miniatura porque no estaban en el archivo.',
        },
        'missing-entity-type': {
          one: 'Se ha descartado {count} ficha porque su tipo no estaba en el archivo.',
          other:
            'Se han descartado {count} fichas porque su tipo no estaba en el archivo.',
        },
        'missing-relation-type': {
          one: 'Se ha descartado {count} relación porque su tipo no estaba en el archivo.',
          other:
            'Se han descartado {count} relaciones porque su tipo no estaba en el archivo.',
        },
        'missing-tag': {
          one: 'Se ha quitado {count} etiqueta que no estaba en el archivo.',
          other:
            'Se han quitado {count} etiquetas que no estaban en el archivo.',
        },
        'broken-relation-endpoint': {
          one: 'Se ha quitado {count} relación porque una de sus fichas ya no existe.',
          other:
            'Se han quitado {count} relaciones porque una de sus fichas ya no existía.',
        },
        'duplicate-relation': {
          one: 'Se ha quitado {count} relación duplicada.',
          other: 'Se han quitado {count} relaciones duplicadas.',
        },
        'unknown-version-origin': {
          one: 'Se ha normalizado el origen de {count} versión de ficha porque no se pudo identificar.',
          other:
            'Se ha normalizado el origen de {count} versiones de ficha porque no se pudo identificar.',
        },
        'invalid-attribute': {
          one: 'Se ha quitado {count} valor de un campo porque no era válido.',
          other:
            'Se han quitado {count} valores de campos porque no eran válidos.',
        },
        'invalid-version': {
          one: 'Se ha quitado {count} versión de ficha porque no era válida.',
          other:
            'Se han quitado {count} versiones de ficha porque no eran válidas.',
        },
      },
    },
    errors: {
      codes: {
        TRANSFER_INPUT_INVALID:
          'No se pudo iniciar la operación porque faltaban datos necesarios. Vuelve a intentarlo.',
        TRANSFER_SOURCE_NOT_FOUND:
          'El mundo o el archivo de origen ya no existe. Puede que se haya movido o eliminado.',
        TRANSFER_SOURCE_UNREADABLE:
          'No se pudo leer el mundo o el archivo. Comprueba que sigue disponible y vuelve a intentarlo.',
        TRANSFER_FORMAT_UNSUPPORTED:
          'El archivo no es compatible con esta versión de World Craft. Si se creó con una versión más reciente, actualiza la aplicación.',
        TRANSFER_MANIFEST_INVALID:
          'El archivo no tiene la estructura de un mundo de World Craft o está dañado.',
        TRANSFER_WORLD_INVALID:
          'El contenido del mundo no es válido o está incompleto.',
        TRANSFER_LIMIT_EXCEEDED:
          'El mundo o el archivo supera los límites de tamaño o de contenido.',
        TRANSFER_ENTRY_REJECTED:
          'El archivo contiene una parte que no está permitida y se ha rechazado.',
        TRANSFER_CHECKSUM_MISMATCH:
          'El archivo está dañado o se modificó después de crearse.',
        TRANSFER_ASSET_INVALID:
          'Una de las imágenes no es válida o está dañada.',
        TRANSFER_DESTINATION_UNAVAILABLE:
          'No se pudo preparar el destino de la operación. Comprueba que hay espacio y permisos, y vuelve a intentarlo.',
        TRANSFER_NO_SPACE:
          'No hay espacio suficiente en el equipo para completar la operación.',
        TRANSFER_CANCELLED: 'La operación se canceló.',
        TRANSFER_BUSY:
          'Ya hay otra exportación o importación en curso. Espera a que termine.',
        TRANSFER_SAVE_FAILED:
          'No se pudo guardar el resultado de la operación. Comprueba el espacio y los permisos, y vuelve a intentarlo.',
        TRANSFER_UNAVAILABLE:
          'Esta función no está disponible en este momento. Cierra la aplicación y vuelve a abrirla.',
        TRANSFER_INTERNAL:
          'La operación no se pudo completar. Vuelve a intentarlo.',
        TRANSPORT:
          'No se pudo comunicar con la aplicación. Vuelve a intentarlo.',
        UNKNOWN: 'No se pudo completar la operación. Vuelve a intentarlo.',
      },
      reassuranceExport: 'No se ha guardado una exportación incompleta.',
      reassuranceImport:
        'No se ha añadido un mundo incompleto ni se han modificado los existentes.',
    },
    toasts: {
      exportCancelled: (worldName: string): string =>
        `Se canceló la exportación de «${worldName}». El archivo de destino no se ha modificado.`,
      importCancelled:
        'Se canceló la importación. No se ha añadido ningún mundo.',
    },
  },
  maps: {
    relativeUpdated: (relative: string): string => `Actualizado ${relative}`,
    list: {
      title: 'Mapas',
      lead: 'Los mapas reúnen las regiones, los caminos y los lugares de este mundo. Ábrelos para consultarlos y editarlos.',
      backToWorld: 'Volver al mundo',
      create: 'Crear mapa',
      count: { one: '{count} mapa', other: '{count} mapas' },
      countAtLeast: (count: string): string => `${count} o más mapas`,
      trashNote:
        'Los mapas que borres se guardan en la Papelera y puedes recuperarlos desde allí.',
      loading: 'Cargando los mapas…',
      emptyTitle: 'Todavía no hay mapas',
      emptyDescription:
        'Crea un mapa para reunir las regiones, los caminos y los lugares de este mundo y dibujarlos en su editor.',
      errorTitle: 'No se pudieron cargar los mapas',
      errorDescription:
        'La aplicación no pudo leer los mapas de este mundo. Vuelve a intentarlo; tus datos siguen guardados en este equipo.',
      retry: 'Volver a intentar',
      loadMore: 'Cargar más mapas',
      loadMoreError: 'No se pudieron cargar más mapas. Vuelve a intentarlo.',
      loadedMore: {
        one: 'Se ha añadido {count} mapa.',
        other: 'Se han añadido {count} mapas.',
      },
    },
    card: {
      open: 'Abrir',
      openNamed: (name: string): string => `Abrir «${name}»`,
      actionsNamed: (name: string): string => `Acciones de «${name}»`,
      edit: 'Editar datos',
      duplicate: 'Duplicar',
      convert: 'Convertir a mapa ilustrado',
      delete: 'Eliminar',
      noDescription: 'Sin descripción.',
      layers: { one: '{count} capa', other: '{count} capas' },
      layersNone: 'Sin capas',
      features: { one: '{count} elemento', other: '{count} elementos' },
      featuresNone: 'Sin elementos',
    },
    form: {
      createTitle: 'Crear mapa',
      editTitle: 'Editar datos del mapa',
      lead: 'Se creará un mapa raster. Ponle un nombre para reconocerlo en la lista; podrás cambiar estos datos cuando quieras.',
      nameLabel: 'Nombre',
      namePlaceholder: 'Por ejemplo, «Costa norte»',
      nameRequired: 'Escribe un nombre para el mapa.',
      nameTooLong: (max: string): string =>
        `El nombre no puede superar los ${max} caracteres.`,
      nameTaken: 'Ya hay un mapa con ese nombre en este mundo.',
      descriptionLabel: 'Descripción',
      descriptionPlaceholder: 'Para qué sirve este mapa, qué región cubre…',
      descriptionHint: 'Opcional. Hasta 1.000 caracteres.',
      descriptionTooLong: (max: string): string =>
        `La descripción no puede superar los ${max} caracteres.`,
      counter: (count: string, max: string): string =>
        `${count} / ${max} caracteres`,
      createSubmit: 'Crear mapa',
      editSubmit: 'Guardar cambios',
      cancel: 'Cancelar',
      createPending: 'Creando el mapa…',
      editPending: 'Guardando los cambios…',
      createError: 'No se pudo crear el mapa. Inténtalo de nuevo.',
      editError: 'No se pudieron guardar los cambios. Inténtalo de nuevo.',
      created: (name: string): string => `Se ha creado «${name}».`,
      updated: (name: string): string =>
        `Se han guardado los cambios de «${name}».`,
      typeRaster: 'Raster',
      canvasLabel: 'Tamaño del lienzo',
      canvasHint:
        'Elige un tamaño habitual o define el ancho y el alto en píxeles.',
      canvasCustom: 'Personalizado',
      canvasPresetLabel: (width: string, height: string): string =>
        `${width} × ${height} px`,
      widthLabel: 'Ancho',
      heightLabel: 'Alto',
      canvasDimensionHint: (min: string, max: string): string =>
        `Entre ${min} y ${max} px, con números enteros.`,
      canvasDimensionInvalid: (min: string, max: string): string =>
        `Escribe un número entero entre ${min} y ${max}.`,
      baseLegend: 'Base inicial',
      baseHint:
        'Decide el punto de partida del lienzo; podrás dibujar encima de cualquiera de las dos.',
      baseLand: 'Todo tierra',
      baseLandDescription: 'El lienzo empieza cubierto de tierra firme.',
      baseSea: 'Todo mar',
      baseSeaDescription:
        'El lienzo empieza cubierto de agua; dibuja las islas encima.',
    },
    raster: {
      titleFallback: 'Mapa raster',
      loading: 'Preparando el lienzo…',
      canvasLabel: (name: string): string => `Lienzo del mapa «${name}»`,
      canvasSummary: (size: string): string => `Lienzo de ${size} píxeles.`,
      status: {
        zoom: (percent: string): string => `Zoom ${percent} %`,
        size: (width: string, height: string): string =>
          `${width} × ${height} px`,
        gridOn: 'Rejilla activada',
        gridOff: 'Rejilla desactivada',
        saveLabel: 'Estado',
        measure: {
          distance: (value: string): string => `Distancia: ${value}`,
          area: (area: string, perimeter: string): string =>
            `Área: ${area} · perímetro ${perimeter}`,
        },
      },
      toolbar: {
        viewGroup: 'Vista del lienzo',
        documentGroup: 'Documento del mapa',
        zoomIn: 'Acercar',
        zoomOut: 'Alejar',
        fit: 'Encuadrar el lienzo',
        actualSize: 'Tamaño real (100 %)',
        actualSizeShort: '100 %',
        grid: 'Rejilla de referencia',
        fullscreen: 'Pantalla completa',
        exitFullscreen: 'Salir de pantalla completa',
        save: 'Guardar ahora',
        measure: 'Medir',
        stampGroup: 'Herramientas de sello',
        forest: 'Bosque',
        mountain: 'Montaña',
        erase: 'Borrar trazos',
        eraseGroup: 'Herramienta de borrado',
        navigate: 'Navegar',
        withShortcut: (label: string, keys: string): string =>
          `${label} · ${keys}`,
      },
      layers: {
        title: 'Capas',
        orderNote: 'Arriba se pinta encima. Alt+↑/↓ mueve con foco.',
        panelLabel: 'Capas del lienzo',
        summary: (visible: string, total: string): string =>
          `${visible} de ${total} capas visibles`,
        names: {
          terrain: 'Terreno',
          water: 'Agua',
          relief: 'Relieve',
          vegetation: 'Vegetación',
          routes: 'Caminos',
          annotations: 'Anotaciones',
        },
        showNamed: (name: string): string => `Mostrar la capa «${name}»`,
        hideNamed: (name: string): string => `Ocultar la capa «${name}»`,
        selectNamed: (name: string): string => `Seleccionar la capa «${name}»`,
        lockNamed: (name: string): string => `Bloquear la capa «${name}»`,
        unlockNamed: (name: string): string => `Desbloquear la capa «${name}»`,
        moveUpNamed: (name: string): string =>
          `Subir la capa «${name}» hacia el frente`,
        moveDownNamed: (name: string): string =>
          `Bajar la capa «${name}» hacia el fondo`,
        hidden: 'Oculta',
        locked: 'Bloqueada',
        active: 'Activa',
        notEditable: 'No disponible para dibujar',
        opacityShort: 'Opacidad',
        opacityLabel: (name: string): string => `Opacidad de «${name}»`,
        opacityValue: (percent: string): string => `${percent} %`,
        announcedShown: (name: string): string => `Capa «${name}» visible.`,
        announcedHidden: (name: string): string => `Capa «${name}» oculta.`,
        announcedLocked: (name: string): string => `Capa «${name}» bloqueada.`,
        announcedUnlocked: (name: string): string =>
          `Capa «${name}» desbloqueada.`,
        announcedMoved: (name: string, position: string): string =>
          `Capa «${name}» movida a la posición ${position}.`,
        announcedOpacity: (name: string, percent: string): string =>
          `Opacidad de «${name}»: ${percent} %.`,
      },
      scale: {
        title: 'Escala del lienzo',
        label: 'Metros por píxel',
        unit: 'm/px',
        hint: 'Metros por píxel. Se guarda al confirmar.',
        apply: 'Aplicar',
        cancel: 'Cancelar',
        invalid:
          'Escribe un número mayor que cero con hasta seis decimales, por ejemplo 2.',
        committed: (value: string): string =>
          `Escala del lienzo: ${value} metros por píxel.`,
        summary: (size: string): string => `Mapa: ${size}`,
        sizeValue: (width: string, height: string): string =>
          `${width} × ${height}`,
      },
      save: {
        announceSaving: 'Guardando el mapa.',
        announcedSaved: 'Cambios guardados.',
        announcedError: 'No se pudo guardar el mapa.',
        conflictBlocked:
          'Hay un conflicto sin resolver. Recarga el mapa o guarda una copia antes de volver a guardar.',
        reloaded: 'Se ha recargado la versión guardada del mapa.',
        discarded: 'Se han descartado los cambios sin guardar de esta ventana.',
      },
      measure: {
        activatedDistance: 'Medir activado: distancia.',
        activatedArea: 'Medir activado: área.',
        deactivated: 'Medir desactivado.',
        modeAnnouncedDistance: 'Modo distancia.',
        modeAnnouncedArea: 'Modo área.',
        distanceNeedsTwo: 'Una distancia necesita al menos dos puntos.',
        areaNeedsThree: 'Un área necesita al menos tres puntos.',
        distanceFinished: (value: string): string =>
          `Distancia terminada: ${value}.`,
        areaFinished: (area: string, perimeter: string): string =>
          `Área terminada: ${area}; perímetro ${perimeter}.`,
        finishedLabel: 'Medida terminada',
        clearAction: 'Borrar medida',
        cleared: 'Medida borrada.',
        cursorHintDistance:
          'Alt+flechas: mover la mira · Intro: añadir punto · Mayús+Intro: terminar · Esc: cancelar. En una fila con foco, Alt+↑/↓ reordena la capa. La medida no se guarda.',
        cursorHintArea:
          'Tres puntos como mínimo. Alt+flechas: mover la mira · Intro: añadir punto · Mayús+Intro: terminar · Esc: cancelar. La medida no se guarda.',
      },
      area: {
        title: 'Brocha de área',
        group: 'Brocha de área',
        toggle: 'Área',
        modeGroup: 'Modo de la brocha de área',
        paint: 'Pintar',
        erase: 'Borrar',
        stampLabel: 'Sello',
        radiusLabel: 'Radio',
        densityLabel: 'Densidad',
        minScaleLabel: 'Escala mínima',
        maxScaleLabel: 'Escala máxima',
        separationLabel: 'Separación mínima',
        seedLabel: 'Semilla',
        regenerateSeed: 'Regenerar semilla',
        radiusValue: (value: string): string => `${value} px`,
        densityValue: (value: string): string => `${value} sellos por 1000 px²`,
        scaleValue: (value: string): string => `${value}×`,
        separationValue: (value: string): string => `${value} px`,
        seedValue: (value: string): string => value,
        layerUnavailable: (layer: string): string =>
          `La capa «${layer}» está oculta o bloqueada: la brocha de área no puede dibujar.`,
        eraseHint:
          'Arrastra para borrar lo intersectado de la capa activa; todo el gesto se deshace en un paso.',
        announcedActivated: 'Brocha de área activada.',
        announcedDeactivated: 'Brocha de área desactivada.',
        announcedMode: (mode: string): string => `Modo de brocha: ${mode}.`,
        announcedSeed: (seed: string): string => `Semilla ${seed}.`,
      },
      earthSea: {
        group: 'Herramienta Tierra/Mar',
        toggle: 'Tierra/Mar',
        modeGroup: 'Submodo de Tierra/Mar',
        land: 'Tierra',
        sea: 'Mar',
        smooth: 'Suavizar',
        smoothHint:
          'Suavizar usa un pincel suave de baja opacidad y radio mayor sobre la capa activa.',
        layerUnavailable: (layer: string): string =>
          `La capa «${layer}» está oculta, bloqueada o no admite la máscara: Tierra/Mar no puede dibujar.`,
        announcedActivated: 'Herramienta Tierra/Mar activada.',
        announcedDeactivated: 'Herramienta Tierra/Mar desactivada.',
        announcedLand: 'Submodo Tierra: se pinta en la capa de terreno.',
        announcedSea: 'Submodo Mar: se pinta en la capa de agua.',
        announcedSmooth: 'Submodo Suavizar: pincel suave sobre la capa activa.',
      },
      empty: {
        badge: 'Lienzo vacío',
        description:
          'Este mapa todavía no tiene contenido. Puedes mover y ampliar el lienzo, ajustar capas y escala, o medir distancias y áreas.',
      },
      help: 'Rueda: acercar y alejar · Espacio + arrastrar o botón central: mover · 0: encuadrar · 1: 100 % · Ctrl+S: guardar · M: medir · Alt+flechas: mover la mira · Alt+↑/↓: ordenar la capa con foco · F11: pantalla completa',
      announce: {
        gridOn: 'Rejilla de referencia activada.',
        gridOff: 'Rejilla de referencia desactivada.',
        fit: 'Lienzo encuadrado.',
        actualSize: 'Vista al 100 %.',
      },
      unsupported: {
        title: 'Este equipo no puede abrir el lienzo raster',
        description:
          'El editor raster necesita WebGL 2 y no está disponible en esta sesión. El mapa y sus datos están guardados.',
        recheck: 'Volver a comprobar',
      },
      lost: {
        title: 'Se ha interrumpido el lienzo raster',
        description:
          'La tarjeta gráfica ha perdido el contexto del lienzo. El mapa y sus datos están guardados; puedes volver a comprobarlo.',
      },
      assets: {
        title: 'Biblioteca de assets',
        panelLabel: 'Biblioteca de assets del mapa',
        collapse: 'Plegar la biblioteca',
        expand: 'Desplegar la biblioteca',
        toolGroup: 'Asset activo',
        filterGroup: 'Filtrar por categoría',
        filters: {
          all: 'Todas',
        },
        categories: {
          stamp: 'Sello',
          texture: 'Textura',
          symbol: 'Símbolo',
        },
        count: (visible: string, total: string): string =>
          `${visible} de ${total} assets`,
        listLabel: 'Assets del mundo',
        loading: 'Cargando la biblioteca…',
        unavailable:
          'La biblioteca de assets no está disponible en esta ventana.',
        loadError: 'No se pudieron cargar los assets de este mundo.',
        retry: 'Volver a intentar',
        empty:
          'Este mundo todavía no tiene assets. Importa una imagen para empezar.',
        emptyFiltered: 'No hay assets en esta categoría.',
        import: 'Importar…',
        importHint: 'Elige una categoría concreta para importar.',
        importing: 'Importando…',
        importError: 'No se pudo importar el asset. Inténtalo de nuevo.',
        updateError: 'No se pudieron guardar los cambios del asset.',
        deleteError: 'No se pudo eliminar el asset. Inténtalo de nuevo.',
        fallback: 'Sin miniatura',
        selectNamed: (name: string): string => `Seleccionar el asset «${name}»`,
        deselectNamed: (name: string): string =>
          `Quitar la selección de «${name}»`,
        deleteNamed: (name: string): string => `Eliminar el asset «${name}»`,
        editorTitle: 'Detalles del asset',
        nameLabel: 'Nombre',
        nameRequired: 'Escribe un nombre para el asset.',
        categoryLabel: 'Categoría',
        pivotLabel: 'Punto de anclaje',
        pivotXLabel: 'Anclaje horizontal',
        pivotYLabel: 'Anclaje vertical',
        pivotValue: (percent: string): string => `${percent} %`,
        pivotHint:
          'El anclaje decide qué punto de la imagen queda sobre el mapa. Se guarda al soltar el control.',
        deleteTitle: (name: string): string => `Eliminar «${name}»`,
        deleteBody:
          'El asset se eliminará de forma permanente de este mundo; no se podrá recuperar.',
        deleteSubmit: 'Eliminar asset',
        deleteCancel: 'Cancelar',
        deleting: 'Eliminando el asset…',
        announcedImported: (name: string): string =>
          `Asset «${name}» importado.`,
        announcedUpdated: (name: string): string =>
          `Asset «${name}» actualizado.`,
        announcedDeleted: (name: string): string =>
          `Asset «${name}» eliminado.`,
        announcedActive: (name: string): string => `Asset activo: «${name}».`,
        announcedCleared: 'Asset activo quitado.',
        clearNamed: (name: string): string =>
          `Quitar el asset activo «${name}»`,
        activeChip: (name: string, category: string): string =>
          `${name} · ${category}`,
      },
    },
    duplicate: {
      title: (name: string): string => `Duplicar «${name}»`,
      body: 'Se copiarán el nombre, la descripción, las capas y los elementos del mapa. La copia será independiente: los cambios en uno no afectarán al otro.',
      nameLabel: 'Nombre del nuevo mapa',
      defaultName: (name: string): string => `Copia de ${name}`,
      submit: 'Duplicar mapa',
      cancel: 'Cancelar',
      pending: 'Duplicando el mapa…',
      error: 'No se pudo duplicar el mapa. Inténtalo de nuevo.',
      duplicated: (name: string): string => `Se ha creado «${name}».`,
    },
    convert: {
      title: (name: string): string => `Convertir «${name}» en mapa ilustrado`,
      body: 'Se creará un mapa ilustrado nuevo (documento v4) con una copia del contenido de este mapa. El mapa original (v3) quedará intacto y seguirá disponible.',
      nameLabel: 'Nombre del nuevo mapa',
      defaultName: (name: string): string => `Copia ilustrada de ${name}`,
      submit: 'Convertir mapa',
      cancel: 'Cancelar',
      pending: 'Convirtiendo el mapa…',
      error: 'No se pudo convertir el mapa. Inténtalo de nuevo.',
      converted: (name: string): string => `Se ha creado «${name}».`,
      alreadyConverted: (name: string): string =>
        `«${name}» ya es un mapa ilustrado; no hace falta convertirlo.`,
    },
    delete: {
      title: (name: string): string => `Eliminar «${name}»`,
      body: 'El mapa se moverá a la Papelera con sus capas y elementos. Podrás recuperarlo desde allí; nada se borra de forma definitiva hasta que vacíes la papelera.',
      submit: 'Mover a la papelera',
      cancel: 'Cancelar',
      pending: 'Moviendo el mapa a la papelera…',
      error: 'No se pudo mover el mapa a la papelera. Inténtalo de nuevo.',
      deleted: (name: string): string =>
        `Se ha movido «${name}» a la papelera.`,
    },
    viewer: {
      /* Solo la captura de miniatura sigue viva: la usa el menú del editor. */
      thumbnail: {
        menuLabel: 'Acciones del mapa',
        action: 'Guardar miniatura con este encuadre',
        pending: 'Guardando la miniatura…',
        success: 'Miniatura actualizada.',
        error: 'No se pudo guardar la miniatura. El mapa no ha cambiado.',
      },
    },
    editor: {
      back: 'Volver a los mapas',
      loading: 'Preparando el editor…',
      fallbackTitle: 'Mapa',
      canvasLabel: (name: string): string => `Editor del mapa «${name}»`,
      help: 'Flechas: mover la selección o el mapa. M: medir. A: ajustar. Esc cancela. El dibujo de líneas y polígonos se hace con el ratón. Funciona sin conexión.',
      shortcuts: {
        open: 'Atajos',
        title: 'Atajos del editor',
        close: 'Cerrar',
        keys: {
          tools: 'V · P · L · G · R · C',
          measure: 'M',
          mode: '← · →',
          snap: 'A',
          features: '[ · ]',
          nudge: 'Flechas · Shift+flechas',
          addPoint: 'Intro',
          undo: 'Ctrl+Z',
          redo: 'Ctrl+Mayús+Z · Ctrl+Y',
          save: 'Ctrl+S',
          delete: 'Supr',
          cancel: 'Esc',
          finish: 'Intro',
          pan: 'Flechas · Espacio + arrastrar',
          zoom: '+ · -',
          fit: '0',
          fullscreen: 'F11',
          reorder: 'Alt+↑ · Alt+↓',
        },
        rows: {
          tools: 'Seleccionar, punto, línea, polígono, rectángulo y círculo',
          measure: 'Medir distancias y áreas',
          mode: 'Cambiar entre distancia y área',
          snap: 'Activar o desactivar el ajuste',
          features: 'Elemento anterior y siguiente de la capa activa',
          nudge: 'Mover la selección 1 px (10 con Shift)',
          addPoint: 'Añadir un punto en el centro (herramienta Punto)',
          undo: 'Deshacer',
          redo: 'Rehacer',
          save: 'Guardar ahora',
          delete: 'Borrar el elemento seleccionado',
          cancel: 'Cancelar el dibujo o deseleccionar',
          finish: 'Terminar el dibujo (Intro)',
          pan: 'Mover el mapa',
          zoom: 'Acercar y alejar',
          fit: 'Encuadrar el mapa',
          fullscreen: 'Pantalla completa del editor (Esc para salir)',
          reorder: 'Subir o bajar la capa con foco',
        },
        pointerLimit: 'El dibujo de líneas y polígonos se hace con el ratón.',
      },
      toolbar: {
        drawGroup: 'Herramientas de dibujo',
        historyGroup: 'Historial',
        documentGroup: 'Archivo del mapa',
        viewGroup: 'Vista del mapa',
        cartographyGroup: 'Cartografía',
        panelsGroup: 'Paneles del editor',
        select: 'Seleccionar',
        point: 'Punto',
        line: 'Línea',
        polygon: 'Polígono',
        rectangle: 'Rectángulo',
        circle: 'Círculo',
        measure: 'Medir',
        cartographyMenu: 'Cartografía',
        undo: 'Deshacer',
        redo: 'Rehacer',
        save: 'Guardar ahora',
        export: 'Exportar…',
        import: 'Importar GeoJSON en la capa activa…',
        zoomIn: 'Acercar',
        zoomOut: 'Alejar',
        fit: 'Encuadrar el mapa',
        fullscreen: 'Pantalla completa',
        exitFullscreen: 'Salir de pantalla completa',
        panels: 'Paneles',
        withShortcut: (label: string, keys: string): string =>
          `${label} · ${keys}`,
      },
      fullscreen: {
        activating: 'Activando pantalla completa…',
        entered: 'Pantalla completa activada. Pulsa Esc para salir.',
        exited: 'Pantalla completa desactivada.',
        windowFallback:
          'Modo ventana completa activado; pulsa Esc o F11 para salir.',
      },
      toolState: {
        current: (tool: string): string => `Herramienta: ${tool}`,
        drafting: (tool: string, vertices: string): string =>
          `Borrador · ${tool} · ${vertices}`,
        vertices: { one: '{count} vértice', other: '{count} vértices' },
        selected: {
          one: '{count} elemento seleccionado',
          other: '{count} elementos seleccionados',
        },
        cancelDraftHint: 'Esc cancela el borrador.',
      },
      layers: {
        panelLabel: 'Capas y propiedades',
        title: 'Capas',
        summary: (visible: string, total: string): string =>
          `${visible} de ${total} capas visibles`,
        // Tres líneas a 240 px (M3 de QA): contenido esencial completo, sin
        // truncar ni recurrir a puntos suspensivos.
        orderNote:
          'Arriba se pinta encima. Ocultas: no se dibujan ni seleccionan. Bloqueadas: se ven, no se editan.',
        new: 'Nueva capa',
        emptyTitle: 'Este mapa no tiene capas',
        emptyDescription: 'Crea una capa para empezar a dibujar.',
        limit: (max: string): string =>
          `Este mapa ya tiene el máximo de ${max} capas.`,
        items: { one: '{count} elemento', other: '{count} elementos' },
        active: 'Activa',
        hidden: 'Oculta',
        locked: 'Bloqueada',
        kind: {
          region: 'Regiones',
          path: 'Caminos',
          point: 'Lugares',
        },
        showNamed: (name: string): string => `Mostrar la capa «${name}»`,
        hideNamed: (name: string): string => `Ocultar la capa «${name}»`,
        selectNamed: (name: string): string => `Capa «${name}»`,
        activateNamed: (name: string): string =>
          `Hacer activa la capa «${name}»`,
        lockNamed: (name: string): string => `Bloquear la capa «${name}»`,
        unlockNamed: (name: string): string => `Desbloquear la capa «${name}»`,
        actionsNamed: (name: string): string => `Acciones de la capa «${name}»`,
        rename: 'Renombrar capa',
        moveUp: 'Subir',
        moveDown: 'Bajar',
        remove: 'Eliminar capa',
        create: {
          title: 'Crear capa',
          lead: 'Las capas agrupan elementos del mismo tipo. El tipo no se puede cambiar después.',
          nameLabel: 'Nombre de la capa',
          namePlaceholder: 'Por ejemplo, «Costa norte»',
          nameRequired: 'Escribe un nombre para la capa.',
          nameTooLong: (max: string): string =>
            `El nombre no puede superar los ${max} caracteres.`,
          kindLegend: 'Tipo de capa',
          kindHint:
            'El tipo determina las herramientas y los elementos que admite la capa.',
          kind: {
            region: 'Regiones (polígonos, rectángulos y círculos)',
            path: 'Caminos (líneas)',
            point: 'Lugares (puntos)',
          },
          submit: 'Crear capa',
          cancel: 'Cancelar',
          pending: 'Creando la capa…',
          error: 'No se pudo crear la capa. Inténtalo de nuevo.',
          created: (name: string): string => `Se ha creado la capa «${name}».`,
        },
        renameDialog: {
          title: (name: string): string => `Renombrar «${name}»`,
          nameLabel: 'Nombre de la capa',
          hint: 'Hasta 120 caracteres.',
          nameRequired: 'Escribe un nombre para la capa.',
          nameTooLong: (max: string): string =>
            `El nombre no puede superar los ${max} caracteres.`,
          submit: 'Guardar nombre',
          cancel: 'Cancelar',
          pending: 'Guardando el nombre…',
          error: 'No se pudo cambiar el nombre. Inténtalo de nuevo.',
          done: 'Nombre de la capa actualizado.',
        },
        deleteDialog: {
          title: (name: string): string => `Eliminar «${name}»`,
          body: (count: string): string =>
            `Se eliminará la capa junto con ${count}. Puedes deshacerlo con Ctrl+Z mientras esta ventana siga abierta.`,
          submit: 'Eliminar capa',
          cancel: 'Cancelar',
          pending: 'Eliminando la capa…',
          error: 'No se pudo eliminar la capa. Inténtalo de nuevo.',
          done: (name: string): string => `Se ha eliminado la capa «${name}».`,
        },
        activeHiddenNotice: (name: string): string =>
          `La capa activa «${name}» está oculta. Hazla visible para dibujar o seleccionar sus elementos.`,
        activeLockedNotice: (name: string): string =>
          `La capa activa «${name}» está bloqueada. Desbloquéala para dibujar o editar elementos.`,
        activeHiddenNoticeShort: (name: string): string =>
          `La capa activa «${name}» está oculta. Hazla visible para dibujar.`,
        activeLockedNoticeShort: (name: string): string =>
          `La capa activa «${name}» está bloqueada. Desbloquéala para editar.`,
        showActive: 'Mostrar capa',
        unlockActive: 'Desbloquear capa',
        noActiveLayer: 'Elige una capa para dibujar.',
        announcedHidden: (name: string): string => `Capa «${name}» oculta.`,
        announcedShown: (name: string): string => `Capa «${name}» visible.`,
        announcedLocked: (name: string): string => `Capa «${name}» bloqueada.`,
        announcedUnlocked: (name: string): string =>
          `Capa «${name}» desbloqueada.`,
        announcedMoved: (name: string, position: string): string =>
          `Capa «${name}» movida a la posición ${position}.`,
        announcedCreated: (name: string): string => `Capa «${name}» creada.`,
        announcedDeleted: (name: string): string => `Capa «${name}» eliminada.`,
        renamed: 'Capa renombrada.',
      },
      properties: {
        title: 'Propiedades',
        activeLayer: (name: string, kind: string, count: string): string =>
          `Capa activa: «${name}» · ${kind} · ${count}`,
        kind: {
          region: 'regiones',
          path: 'caminos',
          point: 'lugares',
        },
        items: { one: '{count} elemento', other: '{count} elementos' },
        emptyTitle: 'Ningún elemento seleccionado',
        emptyDescription:
          'Con la herramienta Seleccionar (V), haz clic en un elemento del mapa para ver sus datos.',
        selected: 'Elemento seleccionado',
        multiSummary: {
          one: '{count} elemento seleccionado',
          other: '{count} elementos seleccionados',
        },
        principalLine: (name: string): string => `Elemento principal: ${name}`,
        typeLabel: 'Tipo',
        type: {
          point: 'Punto',
          line: 'Línea',
          polygon: 'Polígono',
        },
        layerLabel: 'Capa',
        verticesLabel: 'Vértices',
        coordinatesLabel: 'Coordenadas',
        longitude: 'Longitud',
        latitude: 'Latitud',
        coordinatesHint: 'Longitud y latitud, en grados decimales.',
        duplicate: 'Duplicar',
        duplicateMany: {
          one: 'Duplicar {count} elemento',
          other: 'Duplicar {count} elementos',
        },
        remove: 'Borrar elemento',
        removeMany: {
          one: 'Borrar {count} elemento',
          other: 'Borrar {count} elementos',
        },
        deselect: 'Deseleccionar',
        deselectAll: 'Deseleccionar todo',
        readOnlyNotice:
          'La capa de este elemento está bloqueada. Puedes consultar sus datos, pero no editarlo.',
        holesNotice:
          'Este polígono tiene agujeros y se conserva como solo lectura.',
        unlockLayer: 'Desbloquear la capa',
        announcedSelected: (
          type: string,
          layer: string,
          vertices: string,
        ): string =>
          `Elemento seleccionado: ${type} en «${layer}». ${vertices}.`,
        announcedDeselected: 'Ningún elemento seleccionado.',
        announcedDuplicated: 'Elemento duplicado. Arrástralo para separarlo.',
        announcedRemoved: 'Elemento borrado.',
        announcedLockedAction: (name: string): string =>
          `La capa «${name}» está bloqueada.`,
      },
      label: {
        title: 'Etiqueta',
        principalTitle: 'Etiqueta del elemento principal',
        hasLabel: 'Con etiqueta',
        textLabel: 'Texto de la etiqueta',
        textHint:
          'Hasta 200 caracteres. Se muestra en una sola línea; si es muy larga, puede recortarse en el encuadre.',
        textRequired: 'Escribe un texto para la etiqueta.',
        previewLabel: 'Vista previa',
        sizeLabel: 'Tamaño',
        sizeValue: (px: string): string => `${px} px`,
        sizeHint: 'Píxeles de pantalla: no cambia al acercar.',
        colorLabel: 'Color',
        colorAuto: 'Automático (tinta)',
        colorRoles: {
          ink: 'Tinta',
          moss: 'Musgo',
          ochre: 'Ocre',
          prussian: 'Pizarra',
          danger: 'Peligro',
        },
        colorHint: 'Todos los colores cumplen contraste AA sobre el halo.',
        haloLabel: 'Halo reforzado',
        haloHint:
          'Un halo fino mantiene la legibilidad; el reforzado separa mejor la etiqueta del fondo.',
        remove: 'Quitar etiqueta',
        limit: (max: string): string =>
          `Este mapa ya tiene el máximo de ${max} etiquetas.`,
        hiddenNotice: 'Las etiquetas están ocultas en el lienzo.',
        show: 'Mostrar etiquetas',
        announcedAdded: 'Etiqueta añadida.',
        announcedRemoved: 'Etiqueta quitada.',
      },
      features: {
        title: 'Elementos de la capa',
        listLabel: (layer: string): string => `Elementos de «${layer}»`,
        items: { one: '{count} elemento', other: '{count} elementos' },
        showing: (from: string, to: string, total: string): string =>
          `Mostrando ${from}–${to} de ${total}`,
        none: 'Sin elementos',
        empty: 'Esta capa no tiene elementos.',
        emptyHint: 'Dibuja el primero con una herramienta de dibujo.',
        hidden: (layer: string): string =>
          `La capa activa «${layer}» está oculta. Hazla visible para seleccionar sus elementos.`,
        showLayer: 'Mostrar capa',
        hint: 'Flechas para recorrer. Intro o Espacio para seleccionar.',
        item: (type: string, index: string): string => `${type} ${index}`,
        itemWithLabel: (type: string, index: string, label: string): string =>
          `${type} ${index} · «${label}»`,
        itemAccessible: (type: string, index: string): string =>
          `${type} ${index}`,
        itemAccessibleNoLabel: (type: string, index: string): string =>
          `${type} ${index}, sin etiqueta`,
        itemAccessibleWithLabel: (
          type: string,
          index: string,
          label: string,
        ): string => `${type} ${index}, «${label}», con etiqueta`,
        withLabel: 'con etiqueta',
        readOnlyItem: 'Solo lectura',
        principal: 'Elemento principal',
        multi: (count: string): string => `${count} seleccionados`,
        multiHint: 'Los vértices solo se editan con un elemento seleccionado.',
        selectHint: 'Intro o Espacio para seleccionar.',
        selectionReset: (name: string): string =>
          `Selección reiniciada: capa «${name}».`,
      },
      coordinates: {
        title: 'Coordenadas',
        longitude: 'Longitud',
        latitude: 'Latitud',
        hint: 'Grados decimales. Intro o salir del campo para aplicar; Esc descarta.',
        invalidLongitude: 'Escribe una longitud entre -180 y 180.',
        invalidLatitude: 'Escribe una latitud entre -90 y 90.',
        invalidNumber: 'Usa un número con decimales.',
        readOnly: 'La capa de este elemento está bloqueada.',
        nonPoint:
          'Las coordenadas de líneas y polígonos se editan arrastrando sus vértices en el mapa.',
        moved: (count: string): string => `Movido: ${count}.`,
        movedPoint: (longitude: string, latitude: string): string =>
          `Punto movido a ${longitude}, ${latitude}.`,
      },
      cartography: {
        menuLabel: 'Cartografía',
        labels: 'Mostrar etiquetas',
        labelsEmpty: 'Este mapa no tiene etiquetas.',
        scale: 'Escala gráfica',
        legend: 'Leyenda',
        snap: 'Ajuste',
        background: 'Fondo del mapa…',
        announcedLabelsOn: 'Etiquetas visibles.',
        announcedLabelsOff: 'Etiquetas ocultas.',
        announcedScaleOn: 'Escala visible.',
        announcedScaleOff: 'Escala oculta.',
        announcedLegendOn: 'Leyenda visible.',
        announcedLegendOff: 'Leyenda oculta.',
        announcedSnapOn: 'Ajuste activado.',
        announcedSnapOff: 'Ajuste desactivado.',
      },
      measure: {
        tool: 'Medir',
        modeGroup: 'Modo de medida',
        announcedOnDistance: 'Medir activado: distancia.',
        announcedOff: 'Medir desactivado.',
        modeAnnouncedDistance: 'Modo distancia.',
        modeAnnouncedArea: 'Modo área.',
        modeAreaNeedsThree: 'Modo área. Un área necesita al menos tres puntos.',
        cursorHintDistance:
          'Haz clic para medir una distancia. Intro termina; Esc cancela. La medida no se guarda ni se exporta.',
        cursorHintArea:
          'Haz clic para dibujar el área. Tres puntos como mínimo; Intro termina, Esc cancela. La medida no se guarda ni se exporta.',
        distance: 'Distancia',
        area: 'Área',
        readout: (kind: string, value: string): string => `${kind}: ${value}`,
        points: { one: '{count} punto', other: '{count} puntos' },
        emptyHint: 'Haz clic para empezar.',
        distanceNeedsTwo: 'Una distancia necesita al menos dos puntos.',
        perimeter: 'Perímetro',
        finishedDistance: (value: string): string =>
          `Distancia terminada: ${value}.`,
        finishedAreaWithPerimeter: (area: string, perimeter: string): string =>
          `Área terminada: ${area}; perímetro ${perimeter}.`,
        cleared: 'Medida borrada.',
        areaNeedsThree: 'Un área necesita al menos tres puntos.',
        unit: {
          m: 'm',
          km: 'km',
          m2: 'm²',
          ha: 'ha',
          km2: 'km²',
        },
      },
      scale: {
        label: 'Escala gráfica',
        ariaLabel: (value: string): string => `Escala gráfica: ${value}`,
      },
      legend: {
        title: 'Leyenda',
        row: (layer: string, role: string, count: string): string =>
          `${layer} · ${role} · ${count}`,
        more: {
          one: 'y {count} capa más',
          other: 'y {count} capas más',
        },
        empty: 'No hay capas visibles con elementos.',
      },
      background: {
        title: 'Fondo del mapa',
        lead: 'Coloca una imagen de este equipo sobre el mapa. Se guarda en el mundo y viaja con él; no se descargan teselas ni se usa Internet.',
        emptyTitle: 'Sin fondo',
        emptyDescription:
          'Elige una imagen y ajusta sus límites para colocarla sobre el mapa.',
        choose: 'Elegir imagen…',
        replace: 'Reemplazar imagen…',
        formatsHint: 'Formatos admitidos: PNG, JPEG y WebP.',
        previewAlt: 'Vista previa del fondo actual',
        opacityLabel: 'Opacidad',
        opacityValue: (percent: string): string => `${percent} %`,
        opacityHint: 'Al 0 % el fondo se oculta sin quitarlo.',
        boundsLegend: 'Límites del fondo',
        boundsHint:
          'La imagen se estira entre estas coordenadas. Puedes usar la vista que tenías al abrir esta ventana.',
        bounds: {
          west: 'Oeste',
          south: 'Sur',
          east: 'Este',
          north: 'Norte',
        },
        useView: 'Usar la vista actual',
        remove: 'Quitar fondo',
        replaceNotice:
          'Al reemplazar la imagen, la anterior dejará de usarse en este mapa.',
        removeDialog: {
          title: 'Quitar el fondo',
          body: 'El mapa se mostrará sin fondo. Esta acción no se puede deshacer con Ctrl+Z.',
          confirm: 'Quitar fondo',
          cancel: 'Cancelar',
        },
        missingTitle: 'El fondo de este mapa ya no está disponible.',
        missingShort: 'El fondo de este mapa no está disponible.',
        missingDescription:
          'El mapa se muestra sin fondo y el resto de capas sigue disponible.',
        chooseOther: 'Elegir otra imagen…',
        removeReference: 'Quitar referencia',
        review: 'Revisar el fondo',
        renderError:
          'No se pudo mostrar el fondo en esta ventana. El mapa sigue disponible.',
        saveError:
          'No se pudo guardar el fondo. Revisa el guardado del mapa y vuelve a intentarlo.',
        retry: 'Volver a intentarlo',
        errorImport:
          'No se pudo abrir la imagen. Elige otra o inténtalo de nuevo.',
        tooLarge:
          'La imagen es demasiado grande para el mapa. Reduce su tamaño e inténtalo de nuevo.',
        invalidBounds:
          'Revisa los límites: el oeste debe quedar a la izquierda del este y el sur por debajo del norte.',
        saved: 'Fondo del mapa actualizado.',
        removed: 'Fondo del mapa quitado.',
        loading: 'Cargando el fondo…',
      },
      style: {
        title: 'Estilo de la capa',
        fillLabel: 'Relleno',
        strokeLabel: 'Borde',
        widthLabel: 'Grosor',
        opacityLabel: 'Opacidad',
        auto: 'Automático',
        inherited: 'Heredado del tipo.',
        roles: {
          moss: 'Musgo',
          ochre: 'Ocre',
          prussian: 'Pizarra',
          danger: 'Peligro',
        },
        pathFillHint: 'Los caminos no tienen relleno.',
        opacityHint:
          'Entre el 10 % y el 100 %. Para ocultar la capa, usa el ojo.',
        widthValue: (px: string): string => `${px} px`,
        opacityValue: (percent: string): string => `${percent} %`,
        reset: 'Restablecer el estilo',
        resetAnnounced: 'Estilo de la capa restablecido.',
        commitHint: 'Los cambios se guardan al soltar el control.',
      },
      save: {
        groupLabel: 'Guardado',
        idle: 'Sin cambios',
        dirty: 'Cambios sin guardar',
        saving: 'Guardando…',
        saved: 'Guardado',
        savedRelative: (relative: string): string => `Guardado ${relative}`,
        error: 'No se pudo guardar',
        errorDetail: 'Tus cambios siguen en esta ventana.',
        retry: 'Reintentar',
        retrying: (attempt: string, total: string): string =>
          `Nuevo intento de guardado, ${attempt} de ${total}.`,
        conflict: 'Conflicto sin resolver',
        resolveConflict: 'Resolver conflicto',
        announceSaving: 'Guardando el mapa.',
        announceSaved: 'Cambios guardados.',
        announceError:
          'No se pudo guardar el mapa. Tus cambios siguen en esta ventana.',
        announceDraftSaveBlocked:
          'Hay un dibujo sin confirmar. Termínalo o cancélalo para guardarlo.',
      },
      conflict: {
        title: 'El mapa cambió en otra ventana',
        description:
          'Otra ventana guardó una versión más reciente de este mapa. No se ha sobrescrito nada: elige cómo continuar.',
        reload: 'Recargar el mapa',
        saveCopy: 'Guardar como copia',
        keepEditing: 'Seguir editando',
        reloaded: 'Se ha recargado la versión guardada del mapa.',
        discarded: 'Se han descartado los cambios sin guardar de esta ventana.',
        reloadDialog: {
          title: 'Recargar el mapa',
          body: 'Se descartarán los cambios sin guardar de esta ventana y se cargará la versión más reciente guardada.',
          discard: 'Descartar y recargar',
          stay: 'Seguir editando',
          pending: 'Recargando el mapa…',
          error: 'No se pudo recargar el mapa. Inténtalo de nuevo.',
        },
        copyDialog: {
          title: 'Guardar como copia',
          lead: 'Se creará un mapa nuevo con el contenido de esta ventana. El mapa original conservará la versión más reciente.',
          nameLabel: 'Nombre de la copia',
          defaultName: (name: string): string => `${name} (copia local)`,
          submit: 'Guardar copia',
          cancel: 'Cancelar',
          pending: 'Guardando la copia…',
          error: 'No se pudo guardar la copia. Inténtalo de nuevo.',
          done: (name: string): string => `Se ha guardado «${name}».`,
        },
      },
      exit: {
        title: 'Cambios sin guardar',
        body: 'Este mapa tiene cambios que aún no se han guardado. Si sales ahora, se perderán.',
        conflictBody:
          'Este mapa tiene un conflicto sin resolver. Si sales ahora, se perderán los cambios de esta ventana.',
        errorBody:
          'El último guardado falló. Si sales ahora, se perderán los cambios de esta ventana.',
        discardConfirm:
          'Se perderán los cambios de esta ventana. Esta acción no se puede deshacer desde aquí.',
        saveAndExit: 'Guardar y salir',
        discard: 'Descartar cambios y salir',
        stay: 'Seguir editando',
        pending: 'Guardando y saliendo…',
      },
      canvas: {
        loading: 'Preparando el editor…',
        emptyTitle: 'Este mapa todavía no tiene elementos',
        emptyDescription:
          'Elige una herramienta de dibujo y haz clic en el mapa para añadir el primero.',
        startDrawing: 'Empezar a dibujar',
        noLayersTitle: 'Este mapa no tiene capas',
        noLayersDescription: 'Crea una capa para empezar a dibujar.',
        createLayer: 'Crear capa',
        hiddenTitle: 'Todas las capas están ocultas',
        hiddenDescription: 'Activa alguna capa para ver y editar el mapa.',
        showAll: 'Mostrar todas las capas',
        drawingHint: (vertices: string): string =>
          `Haz clic para añadir vértices. Doble clic o Intro para terminar; Esc para cancelar. ${vertices}.`,
        errorTitle: 'No se pudo iniciar el editor',
        errorDescription:
          'El motor del mapa no se pudo iniciar en esta ventana. El mapa y sus datos están guardados.',
        loadErrorTitle: 'No se pudo cargar el editor',
        loadErrorDescription:
          'La aplicación no pudo leer este mapa. Vuelve a intentarlo; los datos siguen guardados en este equipo.',
        notFoundTitle: 'Este mapa ya no existe',
        notFoundDescription:
          'Puede que se haya eliminado o que su mundo ya no esté disponible. Vuelve a la lista de mapas.',
        invalidTitle: 'El mapa no se puede abrir',
        invalidDescription:
          'El documento guardado no tiene un formato válido o se guardó con una versión más reciente de la aplicación. No se ha modificado nada; actualiza World Craft o vuelve a la lista de mapas.',
        webglTitle: 'Este equipo no puede iniciar el editor',
        webglDescription:
          'El editor necesita WebGL 2 y no está disponible en esta sesión. El mapa y sus datos están guardados.',
        engineTitle: 'No se pudo iniciar el editor',
        engineDescription:
          'El motor del mapa se detuvo en esta ventana. El mapa y sus datos están guardados.',
        chunkTitle: 'No se pudo cargar el editor',
        chunkDescription:
          'El código del editor no se pudo cargar del paquete local. Reintenta o vuelve a la lista de mapas.',
        chunkRetry: 'Reintentar',
        retry: 'Volver a intentar',
        recheck: 'Volver a comprobar',
        backToMaps: 'Volver a los mapas',
      },
      export: {
        title: 'Exportar el mapa',
        lead: 'Se exportan las capas visibles. Elige el encuadre y qué incluir.',
        formatLegend: 'Formato',
        formats: {
          geojson: {
            label: 'GeoJSON',
            description:
              'Datos vectoriales para otras herramientas. Incluye capas visibles, geometrías y propiedades; no guarda colores, etiquetas, escala ni leyenda.',
          },
          svg: {
            label: 'SVG',
            description:
              'Dibujo vectorial con las capas visibles y, si lo eliges, etiquetas, escala y leyenda.',
          },
          png: {
            label: 'PNG',
            description:
              'Imagen de al menos 1.920 px de ancho con las capas visibles y, si lo eliges, etiquetas, escala y leyenda.',
          },
        },
        extentLegend: 'Extensión',
        extent: {
          current: {
            label: 'Encuadre actual',
            description: 'Lo que se ve en el lienzo.',
          },
          full: {
            label: 'Extensión completa',
            description:
              'Todo el contenido de las capas visibles, con un pequeño margen.',
          },
        },
        contentLegend: 'Contenido',
        includeLabels: 'Incluir etiquetas',
        includeLabelsHint: 'Se incluyen aunque estén ocultas en el lienzo.',
        noLabels: 'Este mapa no tiene etiquetas.',
        geojsonNoOptions: 'GeoJSON no incluye etiquetas, escala ni leyenda.',
        geojsonNoExtent: 'GeoJSON no usa el encuadre.',
        includeScale: 'Incluir escala gráfica',
        includeLegend: 'Incluir leyenda',
        overlaysOnlyRaster:
          'La escala y la leyenda solo se incluyen en SVG y PNG.',
        backgroundNote:
          'El fondo se incluye si está visible; en SVG se omite si es demasiado grande.',
        backgroundMissing:
          'El fondo no está disponible o está oculto: se exportará sin fondo.',
        largeBackgroundWarning:
          'El fondo es grande: si no cabe en el SVG, se omitirá y el resto se exportará igual.',
        hiddenNote:
          'Las capas ocultas no se exportan. Si no hay capas visibles, la exportación no está disponible.',
        nameLabel: 'Nombre del archivo',
        nameHint: 'La extensión se añade automáticamente.',
        nameRequired: 'Escribe un nombre para el archivo.',
        nameTooLong: (max: string): string =>
          `El nombre no puede superar los ${max} caracteres.`,
        submit: 'Exportar',
        cancel: 'Cancelar',
        pending: 'Exportando…',
        success: (fileName: string): string =>
          `Mapa exportado como «${fileName}».`,
        successWithBackgroundOmitted: (fileName: string): string =>
          `Mapa exportado como «${fileName}». El fondo no cabía y se ha omitido.`,
        successWithExtentCapped: (fileName: string): string =>
          `Mapa exportado como «${fileName}». La extensión era muy grande y se ha reducido al límite del archivo.`,
        error: 'No se pudo exportar el mapa. Inténtalo de nuevo.',
        tooLarge: 'El archivo es demasiado grande para el formato elegido.',
        writeError:
          'No se pudo escribir el archivo. Revisa el espacio libre del disco.',
      },
      import: {
        title: 'Importar GeoJSON',
        lead: 'Los elementos del archivo se añadirán a la capa que elijas como un único paso que puedes deshacer.',
        directNote:
          'Importar GeoJSON añade los elementos a la capa activa, sin vista previa.',
        noLayers:
          'No hay capas disponibles. Crea una capa o desbloquea una para importar.',
        items: { one: '{count} elemento', other: '{count} elementos' },
        flattenedItems: {
          one: '{count} geometría múltiple',
          other: '{count} geometrías múltiples',
        },
        success: (count: string, layer: string): string =>
          `Se han importado ${count} en la capa «${layer}».`,
        flattened: (count: string): string =>
          `Se han aplanado ${count} en elementos individuales.`,
        errors: {
          invalidJson:
            'El archivo no es un GeoJSON válido. Comprueba que sea un archivo .geojson.',
          tooLarge:
            'El archivo supera los 5 MiB. Reduce su tamaño e inténtalo de nuevo.',
          tooManyFeatures:
            'El archivo supera los 2.000 elementos. Divídelo en varios archivos.',
          multiGeometry:
            'El archivo contiene geometrías múltiples. Esta versión las aplana en elementos individuales al importar.',
          geometryCollection:
            'El archivo contiene una colección de geometrías. Sepáralas en elementos individuales.',
          holes:
            'El archivo contiene polígonos con agujeros. Esta versión no los admite.',
          unsupportedGeometry: 'Solo se admiten puntos, líneas y polígonos.',
          empty: 'El archivo no contiene elementos que se puedan importar.',
          mixed:
            'El archivo mezcla puntos, líneas y polígonos. Impórtalo por tipos en capas distintas.',
          incompatibleLayer:
            'El archivo no encaja con el tipo de la capa elegida.',
          documentLimitFeatures:
            'La importación superaría el límite de 2.000 elementos del mapa. No se ha importado nada.',
          documentLimitSize:
            'La importación superaría el límite de 8 MiB del mapa. No se ha importado nada.',
          layerUnavailable:
            'La capa de destino ya no está disponible. Elige otra.',
          unknown: 'No se pudo importar el archivo. Inténtalo de nuevo.',
        },
      },
      errors: {
        layer: 'No se pudo completar la operación en la capa.',
        feature: 'No se pudo completar la operación en el elemento.',
        saveCopy: 'No se pudo guardar la copia. Inténtalo de nuevo.',
      },
      announcedToolForced: (name: string, kind: string): string =>
        `Seleccionar activa: «${name}» es una capa de ${kind}.`,
      announcedDraftCancelled: 'Dibujo cancelado.',
      announcedDraftCommitted: 'Dibujo terminado.',
      announcedDraftInvalid:
        'No se pudo guardar el dibujo: la forma no es válida.',
      announcedUndo: 'Cambio deshecho.',
      announcedRedo: 'Cambio rehecho.',
      announcedFit: 'Vista encuadrada.',
      announcedMultiSelected: (count: string): string =>
        `${count} seleccionados.`,
      announcedMultiDuplicated: (count: string): string =>
        `${count} duplicados.`,
      announcedMultiRemoved: (count: string): string => `${count} borrados.`,
    },
    safeMode: {
      title: 'Los mapas no están disponibles en modo seguro',
      description:
        'La aplicación ha arrancado en modo seguro para proteger tus datos. Reinicia la aplicación o restaura una copia desde el aviso de inicio.',
    },
  },
  trash: {
    lead: 'Aquí aparecen los mundos, las fichas, los mapas y los tipos personalizados que has borrado. Puedes restaurarlos a su mundo y tipo originales o eliminarlos definitivamente con una copia de seguridad previa.',
    loading: 'Cargando la papelera…',
    errorTitle: 'No se pudo cargar la papelera',
    errorDescription:
      'La aplicación no pudo leer los elementos borrados. Vuelve a intentarlo; tus datos siguen guardados en este equipo.',
    retry: 'Volver a intentar',
    emptyAction: 'Vaciar la papelera',
    loadMore: 'Cargar más',
    loadedMore: {
      one: 'Se ha añadido {count} elemento.',
      other: 'Se han añadido {count} elementos.',
    },
    groups: {
      worlds: {
        title: 'Mundos',
        empty: 'No hay mundos en la papelera.',
        loadError: 'No se pudieron cargar los mundos de la papelera.',
      },
      entities: {
        title: 'Fichas',
        empty: 'No hay fichas en la papelera.',
        loadError: 'No se pudieron cargar las fichas de la papelera.',
      },
      maps: {
        title: 'Mapas',
        empty: 'No hay mapas en la papelera.',
        loadError: 'No se pudieron cargar los mapas de la papelera.',
      },
      entityTypes: {
        title: 'Tipos personalizados',
        empty: 'No hay tipos personalizados en la papelera.',
        loadError:
          'No se pudieron cargar los tipos personalizados de la papelera.',
      },
    },
    empty: {
      title: 'La papelera está vacía',
      description:
        'Los mundos, las fichas, los mapas y los tipos personalizados que borres aparecerán aquí para poder recuperarlos.',
    },
    row: {
      restore: 'Restaurar',
      restoreNamed: (name: string): string => `Restaurar «${name}»`,
      purge: 'Eliminar definitivamente',
      purgeNamed: (name: string): string =>
        `Eliminar definitivamente «${name}»`,
      entityOrigin: (world: string, type: string): string =>
        `${world} · ${type}`,
      mapOrigin: (world: string): string => `Mundo: ${world}`,
      typeOrigin: (world: string): string => `Mundo: ${world}`,
      deletedAt: (date: string): string => `Eliminado el ${date}`,
      worldInTrash: 'Mundo en la papelera',
      worldInTrashNotice: (world: string): string =>
        `Restaura primero el mundo «${world}» para poder recuperar este elemento.`,
      restored: (name: string): string => `Se ha restaurado «${name}».`,
      restoreTypeUnavailable:
        'No se puede restaurar la ficha porque su tipo ya no está disponible. Restaura primero el tipo personalizado o cambia la ficha de tipo.',
      nameTaken:
        'Ya hay un mapa con ese nombre en este mundo. Cambia el nombre del mapa actual o elimina uno de los dos antes de restaurar.',
      purged: (name: string): string =>
        `Se ha eliminado definitivamente «${name}».`,
      listUpdated: 'La lista se ha actualizado.',
      restoreError: 'No se pudo restaurar el elemento. Inténtalo de nuevo.',
      purgeError: 'No se pudo eliminar el elemento. Inténtalo de nuevo.',
    },
    purgeDialog: {
      title: (name: string): string => `Eliminar «${name}» definitivamente`,
      bodyWorld:
        'Se eliminará este mundo y todo su contenido: fichas, tipos, etiquetas, relaciones e historial.',
      bodyEntity:
        'Se eliminará esta ficha junto con sus relaciones e historial de versiones.',
      bodyMap:
        'Se eliminará este mapa, sus capas y sus elementos, y su miniatura.',
      bodyEntityType:
        'Se eliminará este tipo personalizado si ya no tiene fichas asociadas.',
      copyNote:
        'Antes de borrar, World Craft creará una copia de seguridad recuperable de la base de datos. Si la copia falla, no se borrará nada.',
      assetsNote: 'Las imágenes y los archivos del equipo no se borran.',
      irreversible: 'Esta acción no se puede deshacer desde la papelera.',
      pending: 'Creando la copia de seguridad y eliminando…',
      cancel: 'Cancelar',
      submit: 'Eliminar definitivamente',
      backupFailed:
        'No se ha borrado nada porque no se pudo crear la copia de seguridad. Revisa el espacio libre del disco e inténtalo de nuevo.',
      typeInUse:
        'Todavía quedan fichas asociadas a este tipo. Elimina o cambia esas fichas antes de purgarlo.',
      assetsInUse:
        'No se ha eliminado nada: una de las imágenes de este mundo se usa en otro mundo como portada o como imagen de una ficha. Cambia esa imagen en el mundo que la usa y vuelve a intentarlo.',
      missing:
        'El elemento ya no está en la papelera. La lista se actualizará.',
      error: 'No se pudo eliminar el elemento. La lista se actualizará.',
    },
    emptyDialog: {
      title: 'Vaciar la papelera',
      lead: 'Se eliminará definitivamente todo el contenido de la papelera.',
      checkbox:
        'Entiendo que se eliminará definitivamente todo el contenido de la papelera',
      copyNote:
        'Antes de borrar, World Craft creará una copia de seguridad recuperable de la base de datos. Si la copia falla, no se borrará nada.',
      assetsNote: 'Las imágenes y los archivos del equipo no se borran.',
      irreversible: 'Esta acción no se puede deshacer desde la papelera.',
      cancel: 'Cancelar',
      submit: 'Vaciar la papelera',
      pending: 'Creando la copia de seguridad y vaciando…',
      backupFailed:
        'No se ha borrado nada porque no se pudo crear la copia de seguridad. Revisa el espacio libre del disco e inténtalo de nuevo.',
      alreadyEmpty: 'La papelera ya estaba vacía.',
      nonePurged:
        'No se ha eliminado nada porque todo lo que quedaba sigue en uso.',
      summaryTitle: 'Papelera vaciada',
      summaryLead:
        'Se ha eliminado definitivamente el contenido de la papelera.',
      summaryLeadPartial: 'Se ha eliminado parte del contenido de la papelera.',
      worlds: { one: '{count} mundo', other: '{count} mundos' },
      entities: { one: '{count} ficha', other: '{count} fichas' },
      maps: { one: '{count} mapa', other: '{count} mapas' },
      entityTypes: { one: '{count} tipo', other: '{count} tipos' },
      skipped: {
        one: 'Se conservó {count} elemento que todavía está en uso.',
        other: 'Se conservaron {count} elementos que todavía están en uso.',
      },
      skippedHint:
        'Los tipos personalizados con fichas y los mundos con imágenes usadas en otros mundos no se pueden eliminar todavía.',
      close: 'Cerrar',
      error: 'No se pudo vaciar la papelera. La lista se actualizará.',
    },
  },
  entities: {
    status: {
      active: 'Activa',
      draft: 'Borrador',
      archived: 'Archivada',
    },
    statusFilter: {
      all: 'Todos los estados',
      active: 'Activas',
      draft: 'Borradores',
      archived: 'Archivadas',
    },
    list: {
      title: 'Fichas del mundo',
      searchLabel: 'Buscar fichas',
      searchPlaceholder: 'Nombre, alias o contenido',
      filtersLabel: 'Filtros de fichas',
      typeLabel: 'Tipo',
      typeAll: 'Todos los tipos',
      tagLabel: 'Etiqueta',
      tagAll: 'Todas las etiquetas',
      favoriteLabel: 'Solo favoritas',
      statusLabel: 'Estado',
      count: (count: number): string =>
        count === 1 ? '1 ficha' : `${count} fichas`,
      countAtLeast: (count: number): string => `${count} o más fichas`,
      emptyTitle: 'Todavía no hay fichas',
      emptyDescription:
        'Crea la primera ficha para empezar a reunir personajes, lugares y todo lo que necesitas recordar.',
      emptyFilterTitle: 'Ninguna ficha coincide con el filtro',
      emptyFilterDescription:
        'Prueba con otro texto o quita algún filtro para ver más fichas.',
      clearFilters: 'Quitar filtros',
      loading: 'Cargando las fichas…',
      errorTitle: 'No se pudieron cargar las fichas',
      errorDescription:
        'La aplicación no pudo leer las fichas de este mundo. Vuelve a intentarlo; tus datos siguen guardados.',
      retry: 'Volver a intentar',
      create: 'Nueva ficha',
      manageTypes: 'Gestionar tipos',
      menuLabel: 'Acciones de las fichas',
      noTypes: 'Este mundo no tiene tipos disponibles.',
      typesError: 'No se pudieron cargar los tipos del mundo.',
      worldMissing: 'Abre un mundo para ver sus fichas.',
      backToWorld: 'Volver al mundo',
    },
    card: {
      open: 'Abrir ficha',
      openNamed: (name: string): string => `Abrir la ficha ${name}`,
      favorite: 'Marcar como favorita',
      unfavorite: 'Quitar de favoritas',
      favoriteNamed: (name: string): string => `Marcar ${name} como favorita`,
      unfavoriteNamed: (name: string): string => `Quitar ${name} de favoritas`,
      noSummary: 'Sin resumen todavía.',
      updated: (date: string): string => `Actualizada el ${date}`,
      gallery: (count: number): string =>
        count === 1 ? '1 imagen' : `${count} imágenes`,
      edit: 'Editar',
    },
    create: {
      title: 'Nueva ficha',
      lead: 'Elige el tipo, ponle un nombre y añade el resto cuando quieras. Se guarda en este mundo.',
      typeLabel: 'Tipo de ficha',
      nameLabel: 'Nombre',
      namePlaceholder: 'Nombre de la ficha',
      summaryLabel: 'Resumen',
      summaryPlaceholder: 'Una línea para recordar de qué trata',
      submit: 'Crear ficha',
      cancel: 'Cancelar',
      created: (name: string): string => `Ficha ${name} creada.`,
    },
    quick: {
      button: 'Nueva ficha',
      title: 'Creación rápida de ficha',
      lead: 'Elige un mundo, un tipo y un nombre. Podrás completar la ficha justo después.',
      worldLabel: 'Mundo',
      worldPlaceholder: 'Elige un mundo',
      typesLoading: 'Cargando los tipos del mundo…',
      submit: 'Crear y abrir',
      cancel: 'Cancelar',
      error: 'No se pudo crear la ficha. Revisa el mundo, el tipo y el nombre.',
    },
    detail: {
      back: 'Volver a las fichas',
      loading: 'Cargando la ficha…',
      errorTitle: 'No se pudo abrir la ficha',
      errorDescription:
        'La ficha no existe o ya no está disponible. Vuelve a la lista; tus datos siguen guardados.',
      retry: 'Volver a intentar',
      edit: 'Editar',
      done: 'Listo',
      untitled: 'Ficha sin nombre',
      favoriteLabel: 'Favorita',
      saveFailedShort: 'No se pudo guardar',
      nameLabel: 'Nombre',
      aliasesLabel: 'Alias',
      aliasesHint: 'Separa los alias con comas.',
      aliasLine: (list: string): string => `Alias: ${list}.`,
      summaryLabel: 'Resumen',
      summaryPlaceholder: 'Una o dos frases para recordar de qué trata.',
      descriptionLabel: 'Descripción',
      descriptionHint:
        'Formato básico y enlaces internos. Escribe @ o [[ para mencionar una ficha; Enter inserta y Escape cierra el selector. Ctrl+clic abre un enlace.',
      descriptionEmpty: 'Todavía no hay descripción.',
      addDescription: 'Añadir descripción',
      editDescription: 'Editar descripción',
      customSectionAdd: 'Añadir sección',
      customSectionDefaultTitle: 'Nueva sección',
      customSectionUntitled: 'Sección sin título',
      customSectionTitleLabel: 'Título de la sección',
      customSectionTitleRequired: 'La sección necesita un título.',
      customSectionTitleTooLong: (max: number): string =>
        `El título no puede superar los ${max} caracteres.`,
      customSectionEmpty: 'Todavía no hay contenido.',
      customSectionEdit: 'Editar sección',
      customSectionDelete: 'Eliminar sección',
      customSectionDeleteTitle: (title: string): string =>
        `¿Eliminar la sección «${title}»?`,
      customSectionDeleteBody:
        'La sección se quitará de la ficha al guardar. Esta acción no se puede deshacer.',
      customSectionDeleteSubmit: 'Eliminar sección',
      customFieldsTitle: 'Campos de esta ficha',
      customFieldAdd: 'Añadir campo',
      customFieldLabelLabel: 'Etiqueta',
      customFieldValueLabel: 'Valor',
      customFieldRemove: 'Quitar',
      customFieldRemoveNamed: (label: string): string =>
        `Quitar el campo ${label}`,
      customFieldUntitled: 'sin etiqueta',
      customFieldLabelRequired: 'La etiqueta del campo es obligatoria.',
      customFieldLabelTooLong: (max: number): string =>
        `La etiqueta no puede superar los ${max} caracteres.`,
      customFieldValueTooLong: (max: number): string =>
        `El valor no puede superar los ${max} caracteres.`,
      editFields: 'Editar campos',
      descriptionMeta: (count: number): string =>
        count === 1 ? '1 palabra' : `${count} palabras`,
      fieldsMeta: (count: number): string =>
        count === 1 ? '1 campo' : `${count} campos`,
      relationsMeta: (count: number): string =>
        count === 1 ? '1 relación' : `${count} relaciones`,
      resourcesMeta: (count: number): string =>
        count === 1 ? '1 imagen' : `${count} imágenes`,
      attributesTitle: 'Campos del tipo',
      attributesEmpty: 'Este tipo no tiene campos adicionales.',
      referenceMissing: 'La ficha enlazada ya no está disponible.',
      statusLabel: 'Estado',
      propertiesTitle: 'Propiedades',
      propertiesShow: 'Mostrar propiedades',
      propertiesHide: 'Ocultar propiedades',
      propertiesResize: 'Ajustar el ancho del panel de propiedades',
      propertiesWidth: (pixels: string): string => `${pixels} píxeles`,
      coverTitle: 'Portada',
      coverEmpty: 'Sin portada todavía.',
      coverBadge: 'Portada',
      chooseCover: 'Elegir portada',
      changeCover: 'Cambiar portada',
      coverHintEmpty: 'Añade imágenes en Recursos y elige una como portada.',
      goToResources: 'Ir a Recursos',
      close: 'Cerrar',
      tagsTitle: 'Etiquetas',
      tagsAssignedLabel: 'Etiquetas de la ficha',
      tagsLimit: (max: number): string =>
        `Has alcanzado el máximo de ${max} etiquetas por ficha.`,
      tagAddLabel: 'Añadir etiqueta',
      tagAddPlaceholder: 'Elige una etiqueta',
      noAvailableTags: 'No quedan etiquetas por asignar.',
      tagsNone: 'Todavía no hay etiquetas en este mundo. Crea la primera.',
      removeTagNamed: (name: string): string =>
        `Quitar la etiqueta ${name} de la ficha`,
      newTag: 'Nueva etiqueta',
      resourcesTitle: 'Recursos',
      galleryEmpty: 'Añade imágenes para ilustrar la ficha.',
      addImages: 'Añadir imágenes',
      importing: 'Importando imágenes…',
      removeFromGallery: 'Quitar',
      removeImageNamed: (alt: string): string =>
        `Quitar ${alt || 'la imagen'} de la galería`,
      removeCoverNamed: (alt: string): string =>
        `Quitar ${alt || 'la imagen'} de la galería y de la portada`,
      removeTitle: (name: string): string => `Quitar «${name}»`,
      removeBody: 'La imagen dejará de aparecer en la galería de la ficha.',
      removeCoverWarning:
        'Es la portada actual: también se quitará de la portada.',
      removeSubmit: 'Quitar imagen',
      removeCancel: 'Cancelar',
      imageOption: (index: number): string => `Imagen ${index}`,
      menuLabel: 'Acciones de la ficha',
      generateImagePrompt: 'Generar prompt de dibujo',
      duplicate: 'Duplicar',
      imagePromptTitle: 'Prompt de dibujo',
      imagePromptLabel: 'Prompt de dibujo',
      imagePromptCopy: 'Copiar',
      imagePromptCopied: 'Prompt copiado al portapapeles.',
      imagePromptCopyError:
        'No se pudo copiar automáticamente. El texto está seleccionado: cópialo manualmente con Ctrl+C.',
      delete: 'Mover a la papelera',
      deleteTitle: (name: string): string => `¿Mover «${name}» a la papelera?`,
      deleteBody:
        'La ficha dejará de aparecer en la lista y se moverá a la papelera. Podrás recuperarla desde la Papelera.',
      deleteSubmit: 'Mover a la papelera',
      deleted: (name: string): string => `Ficha ${name} movida a la papelera.`,
      save: 'Guardar ahora',
      saving: 'Guardando…',
      saved: 'Guardado',
      unsaved: 'Cambios sin guardar',
      saveError: 'No se pudo guardar. Tus cambios siguen en pantalla.',
      notFound: 'La ficha ya no existe.',
      invalid: 'Revisa los campos marcados antes de guardar.',
      imageError: 'No se pudieron importar las imágenes.',
    },
    history: {
      title: 'Historial',
      count: {
        one: '{count} versión',
        other: '{count} versiones',
      },
      save: 'Guardar versión',
      loading: 'Cargando el historial…',
      loadError: 'No se pudo cargar el historial de la descripción.',
      retry: 'Volver a intentar',
      empty: 'Todavía no hay versiones guardadas.',
      emptyDescription: 'Escribe una descripción para poder guardar versiones.',
      manualLimit:
        'Has alcanzado el límite de 50 versiones manuales. Conserva este historial antes de guardar otra.',
      origins: {
        auto: 'Automática',
        manual: 'Manual',
        restore: 'Antes de restaurar',
      },
      previewEmpty: 'Descripción vacía.',
      restore: 'Restaurar',
      restoreNamed: (label: string | null, date: string): string =>
        label === null
          ? `Restaurar la versión del ${date}`
          : `Restaurar la versión «${label}» del ${date}`,
      retention:
        'Las versiones automáticas se conservan 90 días y hasta 20 por ficha. Las manuales y las de «Antes de restaurar» no caducan; puedes guardar hasta 50 manuales.',
      saveDialog: {
        title: 'Guardar versión',
        lead: 'Ponle un nombre a este punto del historial para reconocerlo después.',
        label: 'Etiqueta de la versión',
        hint: 'Entre 1 y 120 caracteres.',
        required: 'Escribe una etiqueta para la versión.',
        submit: 'Guardar versión',
        cancel: 'Cancelar',
        error: 'No se pudo guardar la versión. Inténtalo de nuevo.',
        limit:
          'Has alcanzado el límite de 50 versiones manuales. No se ha guardado ninguna versión nueva.',
        success: 'Versión guardada.',
      },
      restoreDialog: {
        title: (date: string): string => `Restaurar la versión del ${date}`,
        lead: 'La descripción actual se guardará como una versión «Antes de restaurar», de modo que la restauración no destruya nada.',
        previewLabel: 'Vista previa de la versión',
        submit: 'Restaurar versión',
        cancel: 'Cancelar',
        success: 'Se ha restaurado la versión de la descripción.',
        unchanged: 'La descripción ya coincide con esta versión.',
        missing:
          'La versión o la ficha ya no están disponibles. Se actualizará el historial.',
        error: 'No se pudo restaurar la versión. Inténtalo de nuevo.',
      },
    },
    attributes: {
      required: 'Obligatorio',
      emptyOption: 'Sin valor',
      textMax: (max: number): string => `Máximo ${max} caracteres.`,
      referenceEmpty: 'Sin ficha',
      referenceNone: 'No hay fichas de ese tipo.',
      errors: {
        required: 'Este campo es obligatorio.',
        'unknown-field': 'Este campo no pertenece al tipo.',
        'invalid-text': 'Escribe un texto válido.',
        'text-too-long': 'El texto es demasiado largo.',
        'invalid-number': 'Escribe un número válido.',
        'number-too-small': 'El número es demasiado pequeño.',
        'number-too-large': 'El número es demasiado grande.',
        'invalid-date': 'Escribe una fecha válida.',
        'invalid-option': 'Elige una opción válida.',
        'invalid-reference': 'Elige una ficha válida.',
      },
    },
    editor: {
      label: 'Editor de descripción',
      bold: 'Negrita',
      boldShort: 'B',
      italic: 'Cursiva',
      italicShort: 'I',
      underline: 'Subrayado',
      underlineShort: 'U',
      headingShort: (level: number): string => `H${level}`,
      heading1: 'Título 1',
      heading2: 'Título 2',
      heading3: 'Título 3',
      bulletList: 'Lista con viñetas',
      orderedList: 'Lista numerada',
      quote: 'Cita',
      strike: 'Tachado',
      alignGroup: 'Alineación',
      alignLeft: 'Alinear a la izquierda',
      alignCenter: 'Centrar',
      alignRight: 'Alinear a la derecha',
      alignJustify: 'Justificar',
      guillemets: 'Comillas angulares',
      sceneSeparator: 'Separador de escena',
      format: 'Formato',
      formatMenu: 'Formato del texto',
      styleMenu: 'Estilo del texto',
      moreOptions: 'Más opciones de formato',
      clearFormat: 'Quitar formato',
      paragraph: 'Párrafo',
      mention: 'Mención',
      mentionListLabel: 'Fichas para mencionar',
      mentionEmpty: 'No hay fichas que coincidan.',
      mentionNoEntities: 'Todavía no hay fichas que mencionar en este mundo.',
      mentionResults: (count: number): string =>
        count === 1 ? '1 ficha' : `${count} fichas`,
      mentionResultsLimited: (shown: number, total: number): string =>
        `${shown} de ${total} fichas`,
      mentionHint: 'Escribe @ o [[ en el texto y elige una ficha.',
      link: 'Enlace a una ficha',
      linkOpen: 'Abrir enlace',
      linkRemove: 'Quitar enlace',
      linkTitle: 'Enlazar a una ficha',
      linkLead: 'Elige una ficha de este mundo para enlazarla desde el texto.',
      linkSearch: 'Buscar ficha',
      linkEmpty: 'No hay fichas que coincidan.',
      linkSubmit: 'Insertar enlace',
      linkCancel: 'Cancelar',
      placeholder: 'Escribe la descripción de la ficha…',
      linkNotAllowed:
        'Solo se permiten enlaces internos a fichas de este mundo.',
    },
    tags: {
      title: 'Nueva etiqueta',
      lead: 'Las etiquetas agrupan fichas de este mundo y se pueden filtrar desde la lista.',
      nameLabel: 'Nombre',
      namePlaceholder: 'Nombre de la etiqueta',
      colorLabel: 'Color',
      submit: 'Crear etiqueta',
      cancel: 'Cancelar',
      created: (name: string): string => `Etiqueta ${name} creada.`,
      error: 'No se pudo crear la etiqueta.',
      colors: {
        moss: 'Bosque',
        ochre: 'Arena',
        danger: 'Terracota',
        prussian: 'Pizarra',
      },
    },
    types: {
      title: 'Tipos de ficha',
      lead: 'Los tipos del sistema son iguales en todos los mundos y no se editan. Duplica uno para ajustar sus campos en este mundo.',
      systemBadge: 'Del sistema',
      customBadge: 'Personalizado',
      fieldCount: (count: number): string =>
        count === 1 ? '1 campo' : `${count} campos`,
      create: 'Crear tipo',
      duplicate: 'Duplicar',
      duplicateNamed: (name: string): string => `Duplicar el tipo ${name}`,
      edit: 'Editar',
      editNamed: (name: string): string => `Editar el tipo ${name}`,
      remove: 'Borrar',
      removeNamed: (name: string): string => `Borrar el tipo ${name}`,
      removeTitle: (name: string): string => `¿Borrar el tipo «${name}»?`,
      removeBody:
        'El tipo dejará de estar disponible para crear fichas nuevas. Las fichas existentes conservan su contenido.',
      removeSubmit: 'Borrar tipo',
      removeBlocked:
        'No se puede borrar un tipo que todavía tiene fichas. Cambia esas fichas de tipo o bórralas primero.',
      nameLabel: 'Nombre',
      keyLabel: 'Clave',
      keyHint: 'Minúsculas, números y guiones. No cambia al editar.',
      iconLabel: 'Icono',
      colorLabel: 'Color',
      fieldsTitle: 'Campos',
      fieldsEmpty: 'Este tipo no tiene campos personalizados.',
      fieldsLockedHint:
        'Si el tipo ya tiene fichas, no puedes quitar campos ni cambiar su tipo; sí puedes ajustar etiquetas, opciones y añadir campos.',
      addField: 'Añadir campo',
      removeField: 'Quitar campo',
      removeFieldNamed: (label: string): string => `Quitar campo ${label}`,
      fieldLabel: 'Etiqueta',
      fieldKey: 'Clave',
      fieldSection: 'Sección',
      fieldSectionHint:
        'Opcional. Vacío: grupo general. Escribe una nueva o elige una ya usada.',
      fieldSectionTooLong: (max: string): string =>
        `La sección no puede superar los ${max} caracteres.`,
      fieldType: 'Tipo de campo',
      fieldRequired: 'Obligatorio',
      fieldOptions: 'Opciones',
      fieldOptionsHint: 'Una por línea, con el formato «valor: Etiqueta».',
      fieldMin: 'Mínimo',
      fieldMax: 'Máximo',
      fieldTarget: 'Tipo de destino',
      fieldTargetAny: 'Cualquier tipo',
      fieldTypeNames: {
        text: 'Texto',
        number: 'Número',
        date: 'Fecha',
        select: 'Selección',
        reference: 'Referencia a ficha',
      },
      save: 'Guardar tipo',
      createSubmit: 'Crear tipo',
      cancel: 'Cancelar',
      created: (name: string): string => `Tipo ${name} creado.`,
      updated: (name: string): string => `Tipo ${name} actualizado.`,
      removed: (name: string): string => `Tipo ${name} borrado.`,
      duplicateTitle: (name: string): string => `Duplicar «${name}»`,
      duplicateLead:
        'Se creará una copia editable en este mundo con la misma plantilla de campos.',
      duplicateNameLabel: 'Nombre del nuevo tipo',
      duplicateSubmit: 'Duplicar tipo',
      error: 'Revisa los datos del tipo e inténtalo de nuevo.',
      loading: 'Cargando los tipos…',
      errorLoad: 'No se pudieron cargar los tipos.',
      close: 'Cerrar',
      noIcon: 'Icono',
      icons: {
        'book-open': 'Libro abierto',
        'building-2': 'Edificio',
        'calendar-days': 'Calendario',
        church: 'Templo',
        compass: 'Brújula',
        cpu: 'Circuito',
        crown: 'Corona',
        dna: 'ADN',
        flag: 'Bandera',
        gem: 'Gema',
        languages: 'Idiomas',
        leaf: 'Hoja',
        lightbulb: 'Bombilla',
        'map-pin': 'Marcador de mapa',
        package: 'Paquete',
        palette: 'Paleta',
        'paw-print': 'Huella',
        scroll: 'Pergamino',
        shield: 'Escudo',
        skull: 'Calavera',
        sparkles: 'Destellos',
        star: 'Estrella',
        sun: 'Sol',
        swords: 'Espadas',
        tent: 'Tienda',
        'user-round': 'Persona',
        users: 'Grupo',
        waves: 'Olas',
        wind: 'Viento',
        zap: 'Rayo',
      },
    },
    notices: {
      created: (name: string): string => `Ficha ${name} creada.`,
      updated: 'Ficha guardada.',
      favorite: (name: string): string => `${name} está en favoritas.`,
      unfavorite: (name: string): string => `${name} ya no está en favoritas.`,
      removed: (name: string): string => `Ficha ${name} movida a la papelera.`,
      duplicated: (name: string): string => `Ficha ${name} duplicada.`,
      failed: 'No se pudo completar la acción. Tus datos siguen guardados.',
      invalid: 'Revisa los datos e inténtalo de nuevo.',
      notFound: 'La ficha ya no existe o se ha movido a la papelera.',
    },
    relations: {
      title: 'Relaciones',
      lead: 'Cada relación se agrupa por dirección y tipo. La etiqueta del grupo se lee desde esta ficha; la recíproca, desde la otra.',
      outgoingTitle: 'Desde esta ficha',
      incomingTitle: 'Backlinks',
      outgoingLead: 'Relaciones que salen de esta ficha hacia otras.',
      incomingLead:
        'Fichas que apuntan a esta. La etiqueta del grupo es la inversa de la relación.',
      directionOutgoing: 'Saliente',
      directionIncoming: 'Backlink',
      groupCount: (count: number): string =>
        count === 1 ? '1 relación' : `${count} relaciones`,
      groupInverse: (label: string): string => `Inversa: ${label}`,
      groupForward: (label: string): string => `Directa: ${label}`,
      groupType: (typeName: string): string => `Tipo: ${typeName}`,
      openEntityNamed: (name: string): string => `Abrir la ficha ${name}`,
      menuLabel: (label: string, name: string): string =>
        `Acciones de la relación «${label}» con ${name}`,
      editMenuItem: 'Editar relación',
      removeMenuItem: 'Eliminar relación',
      emptyTitle: 'Todavía no hay relaciones',
      emptyDescription:
        'Una relación une esta ficha con otra del mundo y se lee en las dos. Empieza con «Añadir relación», en la cabecera de esta sección.',
      outgoingEmpty: 'Esta ficha todavía no apunta a ninguna otra.',
      incomingEmpty: 'Ninguna ficha apunta todavía a esta.',
      add: 'Añadir relación',
      manageTypes: 'Tipos de relación',
      removeTitle: (label: string, name: string): string =>
        `¿Eliminar la relación «${label}» con ${name}?`,
      removeBody:
        'La relación desaparecerá de las dos fichas. Las fichas y sus datos no se borran.',
      removeSubmit: 'Eliminar relación',
      strength: (value: number): string => `Fuerza ${value} de 5`,
      notesLabel: 'Notas',
      typeLabel: 'Tipo de relación',
      typeHint: (forward: string, inverse: string): string =>
        `Directa: ${forward} · Inversa: ${inverse}`,
      targetLabel: 'Ficha de destino',
      targetPlaceholder: 'Elige una ficha',
      searchLabel: 'Buscar ficha de destino',
      searchPlaceholder: 'Nombre o alias',
      noCandidates: 'No hay otras fichas en este mundo.',
      noMatches: 'No hay fichas que coincidan con la búsqueda.',
      labelLabel: 'Etiqueta directa',
      labelHint: 'Opcional. Si la dejas vacía se usa el nombre del tipo.',
      inverseLabelLabel: 'Etiqueta inversa',
      inverseLabelHint: 'Opcional. Es la que se verá en la ficha de destino.',
      strengthLabel: 'Fuerza',
      strengthOptions: {
        '1': '1 · Apenas relevante',
        '2': '2 · Menor',
        '3': '3 · Importante',
        '4': '4 · Muy importante',
        '5': '5 · Esencial',
      },
      createTitle: 'Añadir relación',
      createLead:
        'Elige el tipo y la ficha de destino. Podrás ajustar la etiqueta y la fuerza.',
      editTitle: 'Editar relación',
      editLead:
        'Cambia el tipo, las etiquetas, las notas o la fuerza. El origen y el destino no cambian.',
      submitCreate: 'Crear relación',
      submitEdit: 'Guardar relación',
      cancel: 'Cancelar',
      created: (label: string, name: string): string =>
        `Relación creada: ${label} ${name}.`,
      updated: 'Relación guardada.',
      removed: 'Relación eliminada.',
      error: 'Revisa los datos de la relación e inténtalo de nuevo.',
      deleteError: 'No se pudo eliminar la relación. Inténtalo de nuevo.',
      loading: 'Cargando las relaciones…',
      loadError: 'No se pudieron cargar las relaciones.',
      loadErrorHint:
        'El resto de la ficha sigue disponible. Vuelve a intentarlo.',
      retry: 'Volver a intentar',
      relationWith: (name: string): string => `Relación con ${name}`,
      types: {
        title: 'Tipos de relación',
        lead: 'Los tipos del sistema son iguales en todos los mundos y no se editan. Crea tipos propios para las relaciones que necesite tu historia.',
        systemBadge: 'Del sistema',
        customBadge: 'Personalizado',
        readOnly: 'Solo lectura',
        create: 'Crear tipo',
        edit: 'Editar',
        editNamed: (name: string): string =>
          `Editar el tipo de relación ${name}`,
        remove: 'Borrar',
        removeNamed: (name: string): string =>
          `Borrar el tipo de relación ${name}`,
        removeTitle: (name: string): string =>
          `¿Borrar el tipo de relación «${name}»?`,
        removeBody:
          'El tipo dejará de estar disponible para crear relaciones nuevas. Las relaciones existentes no se tocan.',
        removeSubmit: 'Borrar tipo',
        removeBlocked:
          'No se puede borrar un tipo que todavía tiene relaciones. Elimina antes esas relaciones.',
        nameLabel: 'Etiqueta directa',
        inverseNameLabel: 'Etiqueta inversa',
        keyLabel: 'Clave',
        keyHint: 'Minúsculas, números y guiones. No cambia al editar.',
        colorLabel: 'Color',
        createTitle: 'Crear tipo de relación',
        editTitle: (name: string): string =>
          `Editar el tipo de relación «${name}»`,
        createLead:
          'Define cómo se lee la relación desde el origen y desde el destino.',
        editLead: 'Ajusta las dos etiquetas y el color del tipo.',
        save: 'Guardar tipo',
        createSubmit: 'Crear tipo',
        cancel: 'Cancelar',
        created: (name: string): string => `Tipo de relación ${name} creado.`,
        updated: (name: string): string =>
          `Tipo de relación ${name} actualizado.`,
        removed: (name: string): string => `Tipo de relación ${name} borrado.`,
        error: 'Revisa los datos del tipo e inténtalo de nuevo.',
        loading: 'Cargando los tipos de relación…',
        errorLoad: 'No se pudieron cargar los tipos de relación.',
        close: 'Cerrar',
        colors: {
          moss: 'Bosque',
          ochre: 'Arena',
          danger: 'Terracota',
          prussian: 'Pizarra',
        },
      },
    },
  },
  graph: {
    title: 'Grafo',
    lead: 'Explora cómo se conectan las fichas de este mundo.',
    loading: 'Cargando el grafo…',
    errorTitle: 'No se pudo cargar el grafo',
    errorDescription: 'No se pudieron leer las fichas y relaciones del mundo.',
    retry: 'Volver a intentar',
    emptyEntitiesTitle: 'Todavía no hay fichas',
    emptyEntitiesDescription:
      'Crea fichas en el mundo para verlas como nodos del grafo.',
    emptyRelationsTitle: 'Todavía no hay relaciones',
    emptyRelationsDescription:
      'Relaciona dos fichas para que aparezca la primera arista.',
    count: (nodes: number, edges: number): string =>
      `${nodes === 1 ? '1 nodo' : `${nodes} nodos`} · ${edges === 1 ? '1 arista' : `${edges} aristas`}`,
    canvasLabel: 'Lienzo del grafo',
    canvasActions: 'Acciones del lienzo',
    edgesLabel: 'Conexiones del grafo',
    modeGroup: 'Presentación del grafo',
    modeSimple: 'Vista simple',
    modeFull: 'Vista completa',
    fullscreen: {
      enter: 'Pantalla completa',
      exit: 'Salir de pantalla completa',
      activating: 'Activando pantalla completa…',
      entered: 'Pantalla completa activada. Pulsa Esc para salir.',
      exited: 'Pantalla completa desactivada.',
      windowFallback:
        'La pantalla completa real no está disponible en este entorno.',
    },
    controlsGroup: 'Filtros, búsqueda y posiciones del grafo',
    entityTypeFilter: 'Tipo de ficha',
    relationTypeFilter: 'Tipo de relación',
    allTypes: 'Todos los tipos',
    noneTypes: 'Ninguno',
    hideIsolated: 'Ocultar fichas sin relaciones',
    searchLabel: 'Buscar ficha',
    searchPlaceholder: 'Nombre o alias',
    searchMatches: 'Coincidencias',
    searchMatchCount: (count: number): string =>
      count === 1 ? '1 coincidencia' : `${count} coincidencias`,
    searchNoMatches: 'Ninguna ficha coincide con la búsqueda.',
    resetPinned: 'Restablecer posiciones',
    nodeConnections: (name: string, connections: string): string =>
      connections.length === 0
        ? `${name} no tiene conexiones.`
        : `Conexiones de ${name}: ${connections}.`,
    canvasHint:
      'Arrastra para moverte, rueda para acercar; arrastra un nodo para fijarlo y pulsa Supr para soltarlo. Flechas, +, -, 0 y 1 con el teclado.',
    zoomIn: 'Acercar',
    zoomOut: 'Alejar',
    center: 'Centrar',
    fit: 'Encuadrar',
    actualSize: 'Ver al 100 %',
    zoomLevel: (percent: number): string => `Zoom ${percent} %`,
    nodePinned: (name: string): string =>
      `Posición de ${name} fijada en el lienzo.`,
    nodeUnpinned: (name: string): string =>
      `Posición de ${name} liberada; vuelve a la disposición automática.`,
    inspectorOpen: 'Abrir ficha',
    inspectorClose: (name: string): string => `Cerrar el panel de ${name}`,
    inspectorFavorite: 'Favorita',
    inspectorNotFavorite: 'No favorita',
  },
  writing: {
    title: 'Escritura',
    lead: 'Redacta el manuscrito del mundo por capítulos.',
    subviews: {
      manuscript: 'Libro / Manuscrito',
      ideas: 'Ideas',
    },
    loading: 'Cargando el manuscrito…',
    errorTitle: 'No se pudo cargar el manuscrito',
    errorDescription: 'No se pudieron leer los capítulos de este mundo.',
    retry: 'Volver a intentar',
    noWorldTitle: 'Ningún mundo abierto',
    noWorldDescription: 'Abre un mundo para empezar a escribir.',
    emptyTitle: 'El manuscrito está vacío',
    emptyDescription: (worldName: string): string =>
      `Todavía no hay capítulos en «${worldName}».`,
    chapters: {
      panelTitle: 'Capítulos',
      panelDescription:
        'Organiza el manuscrito: crea, renombra, reordena o elimina capítulos.',
      listLabel: 'Capítulos del manuscrito',
      empty: 'Todavía no hay capítulos. Crea el primero para empezar.',
      create: 'Crear capítulo',
      collapse: 'Plegar capítulos',
      expand: 'Desplegar capítulos',
      renameNamed: (title: string): string => `Renombrar «${title}»`,
      moveUpNamed: (title: string): string => `Subir «${title}»`,
      moveDownNamed: (title: string): string => `Bajar «${title}»`,
      removeNamed: (title: string): string => `Eliminar «${title}»`,
      wordCount: {
        one: '{count} palabra',
        other: '{count} palabras',
      },
      position: (index: string): string => `Posición ${index}`,
      renameTitle: 'Renombrar capítulo',
      renameLabel: 'Título del capítulo',
      renameHint: (max: string): string =>
        `Escribe entre 1 y ${max} caracteres.`,
      renameRequired: 'Escribe un título para el capítulo.',
      renameTooLong: (max: string): string =>
        `El título no puede superar los ${max} caracteres.`,
      renameSubmit: 'Guardar',
      removeTitle: 'Eliminar capítulo',
      removeDescription: (title: string): string =>
        `Se eliminará el capítulo «${title}» y todo su historial de versiones. Esta acción no se puede deshacer.`,
      removeSubmit: 'Eliminar',
      cancel: 'Cancelar',
      operationError:
        'No se pudo completar la operación con los capítulos. Vuelve a intentarlo.',
      created: (title: string): string => `Capítulo «${title}» creado.`,
      renamed: (title: string): string => `Capítulo renombrado a «${title}».`,
      moved: (title: string): string => `Capítulo «${title}» reordenado.`,
      removed: (title: string): string => `Capítulo «${title}» eliminado.`,
      backToBook: 'Volver al libro',
    },
    bookView: {
      noDescription: 'Este libro todavía no tiene descripción.',
    },
    export: {
      action: 'Exportar',
      dialogTitle: 'Exportar libro',
      formatLegend: 'Formato',
      formats: {
        markdown: 'Markdown',
        text: 'Texto plano',
        docx: 'Word (.docx)',
        epub: 'EPUB (.epub)',
        pdf: 'PDF (.pdf)',
      },
      pdfPaperSize: 'Tamaño de papel',
      pdfPaperSizes: {
        a4: 'A4',
        a5: 'A5',
        letter: 'Carta',
      },
      pdfMarginsLegend: 'Márgenes (mm)',
      pdfMargins: {
        topMm: 'Superior',
        rightMm: 'Derecho',
        bottomMm: 'Inferior',
        leftMm: 'Izquierdo',
      },
      pdfMarginHint: (min: string, max: string): string =>
        `Entre ${min} y ${max} milímetros por lado.`,
      pdfMarginInvalid: (min: string, max: string): string =>
        `Escribe un margen entre ${min} y ${max} milímetros.`,
      nameLabel: 'Nombre del archivo',
      nameHint: (max: string): string =>
        `Sin extensión: se añade según el formato. Hasta ${max} caracteres.`,
      nameRequired: 'Escribe un nombre para el archivo.',
      nameTooLong: (max: string): string =>
        `El nombre no puede superar los ${max} caracteres.`,
      nameInvalid:
        'El nombre no puede contener «/», «\\» ni caracteres de control.',
      omitEmptyLabel: 'Omitir capítulos vacíos',
      omitEmptyHint: 'Deja fuera los capítulos sin resumen ni contenido.',
      submit: 'Exportar',
      cancel: 'Cancelar',
      pending: 'Preparando el manuscrito…',
      error: 'No se pudo exportar el manuscrito. Vuelve a intentarlo.',
      emptyError: 'El manuscrito no tiene contenido que exportar.',
      tooLargeError:
        'El manuscrito supera el tamaño máximo permitido para exportar.',
      defaultName: 'manuscrito',
    },
    books: {
      panelTitle: 'Libros',
      panelDescription:
        'Elige el libro del manuscrito o crea uno nuevo para separar tramas.',
      listLabel: 'Libros del mundo',
      empty: 'Todavía no hay libros. Crea el primero para empezar.',
      create: 'Crear libro',
      renameNamed: (title: string): string => `Renombrar «${title}»`,
      chapterCount: {
        one: '{count} capítulo',
        other: '{count} capítulos',
      },
      wordCount: {
        one: '{count} palabra',
        other: '{count} palabras',
      },
      renameTitle: 'Renombrar libro',
      renameLabel: 'Título del libro',
      renameHint: (max: string): string =>
        `Escribe entre 1 y ${max} caracteres.`,
      renameRequired: 'Escribe un título para el libro.',
      renameTooLong: (max: string): string =>
        `El título no puede superar los ${max} caracteres.`,
      renameSubmit: 'Guardar',
      cancel: 'Cancelar',
      operationError:
        'No se pudo completar la operación con los libros. Vuelve a intentarlo.',
      loadErrorDescription: 'No se pudieron leer los libros de este mundo.',
      created: (title: string): string => `Libro «${title}» creado.`,
      renamed: (title: string): string => `Libro renombrado a «${title}».`,
    },
    editor: {
      labelNamed: (title: string): string => `Texto del capítulo «${title}»`,
      actionsLabel: 'Acciones rápidas de escritura',
      dialogue: 'Diálogo',
      dialogueHint:
        'Inserta una raya en el cursor y entrecomilla la selección con comillas angulares si no lo está.',
      quote: 'Cita',
      quoteHint:
        'Aplica o quita la cita sobre la selección o el párrafo actual.',
      spellCheck: 'Corrector ortográfico',
      mentions: {
        total: { one: '{count} mención', other: '{count} menciones' },
        unique: { one: '{count} ficha', other: '{count} fichas' },
        invalid: { one: '{count} enlace roto', other: '{count} enlaces rotos' },
      },
      loading: 'Cargando el capítulo…',
      errorTitle: 'No se pudo cargar el capítulo',
      errorDescription:
        'El contenido del capítulo no está disponible. Vuelve a intentarlo.',
      mentionsLoading: 'Cargando las menciones del mundo…',
      mentionsError: 'No se pudieron cargar las menciones del mundo.',
      mentionsRetry: 'Reintentar',
    },
    reading: {
      groupLabel: 'Opciones de lectura',
      distractionFree: 'Sin distracciones',
      distractionFreeHint:
        'Oculta la cabecera y los adornos. Pulsa Escape para salir.',
      paperSize: 'Tamaño de papel',
      paperSizes: {
        a4: 'A4',
        a5: 'A5',
        letter: 'Carta',
      },
      pages: 'Páginas',
      pagesHint:
        'Dibuja las guías de corte sobre la hoja; el texto no se parte.',
      indent: 'Sangría',
      lineHeight: 'Interlineado',
      measure: 'Ancho de lectura',
      measureValue: (value: string): string => `${value} caracteres por línea`,
      measureUnit: (value: string): string => `${value} ch`,
    },
    appearance: {
      pillLabel: 'Estado y ajustes del capítulo',
      settings: 'Apariencia y configuración',
      panelLabel: 'Apariencia y configuración del capítulo',
      textScale: 'Escala de texto',
      textScaleValue: (value: string): string => `${value} %`,
    },
    autosave: {
      groupLabel: 'Estado del guardado del capítulo',
      idle: 'Sin cambios',
      dirty: 'Cambios sin guardar',
      saving: 'Guardando…',
      saved: 'Guardado',
      savedAt: (time: string, words: string): string =>
        `Guardado a las ${time} · ${words}`,
      words: {
        one: '{count} palabra',
        other: '{count} palabras',
      },
      error: 'No se pudo guardar el capítulo. El texto sigue en el editor.',
      retry: 'Reintentar',
    },
    goal: {
      groupLabel: 'Objetivo diario de escritura',
      label: 'Objetivo',
      placeholder: 'Palabras',
      apply: 'Fijar',
      clear: 'Quitar',
      progressLabel: 'Progreso del objetivo diario',
      progressValue: (current: string, goal: string, percent: number): string =>
        `${current} de ${goal} (${percent} %)`,
    },
    chapterMeta: {
      groupLabel: 'Estado y separadores del capítulo',
      statusLabel: 'Estado del capítulo',
      statuses: {
        draft: 'Borrador',
        'in-review': 'En revisión',
        done: 'Terminado',
      },
      statusError:
        'No se pudo cambiar el estado del capítulo. Vuelve a intentarlo.',
      separatorsLabel: 'Separadores de escena',
      separatorsEmpty: 'Todavía no hay separadores.',
      separatorPosition: (position: string): string => `Bloque ${position}`,
      addSeparator: 'Añadir separador',
      removeSeparator: 'Quitar',
      removeSeparatorNamed: (position: string): string =>
        `Quitar el separador del bloque ${position}`,
      separatorsError:
        'No se pudieron guardar los separadores del capítulo. Vuelve a intentarlo.',
    },
    support: {
      collapse: 'Plegar apoyo',
      expand: 'Desplegar apoyo',
      lexicon: 'Léxico',
    },
    marginNotes: {
      title: 'Nota del capítulo',
      label: 'Nota del capítulo',
      placeholder: 'Una duda, un detalle a revisar, un giro pendiente…',
      saving: 'Guardando la nota…',
      saved: 'Nota guardada.',
      error: 'No se pudo guardar la nota. El texto sigue en el campo.',
      retry: 'Volver a intentar',
    },
    lexicon: {
      title: 'Léxico del mundo',
      listLabel: 'Términos del léxico del mundo',
      groupLabel: (category: string): string => `${category}: términos`,
      collapse: 'Plegar léxico',
      expand: 'Desplegar léxico',
      count: {
        one: '{count} término',
        other: '{count} términos',
      },
      loading: 'Cargando el léxico del mundo…',
      loadError: 'No se pudo cargar el léxico del mundo.',
      retry: 'Volver a intentar',
      emptyTitle: 'Sin términos en el léxico',
      emptyDescription:
        'Añade nombres propios, lugares y términos del mundo para que el corrector los respete.',
      categories: {
        'proper-noun': 'Nombre propio',
        place: 'Lugar',
        term: 'Término',
        other: 'Otro',
      },
      compose: {
        label: 'Nuevo término',
        categoryLabel: 'Categoría del nuevo término',
        hint: (max: string): string =>
          `Hasta ${max} caracteres. Enter añade el término.`,
        submit: 'Añadir término',
        required: 'Escribe un término.',
        tooLong: (max: string): string =>
          `El término no puede superar los ${max} caracteres.`,
        duplicate: 'Ese término ya está en el léxico.',
        limit: 'Has alcanzado el límite de términos del léxico.',
        error: 'No se pudo añadir el término. El texto sigue en el campo.',
      },
      edit: {
        action: 'Editar',
        label: 'Término',
        categoryLabel: 'Categoría del término',
        save: 'Guardar',
        cancel: 'Cancelar',
        required: 'Escribe un término.',
        tooLong: (max: string): string =>
          `El término no puede superar los ${max} caracteres.`,
        duplicate: 'Ya hay otro término igual en el léxico.',
        error: 'No se pudo guardar el término. El texto sigue en el campo.',
      },
      editNamed: (term: string): string => `Editar el término «${term}»`,
      remove: {
        action: 'Eliminar',
        named: (term: string): string => `Eliminar el término «${term}»`,
        title: 'Eliminar término',
        description: (term: string): string =>
          `Se eliminará «${term}» del léxico y el corrector dejará de reconocerlo. Esta acción no se puede deshacer.`,
        submit: 'Eliminar',
        cancel: 'Cancelar',
        error: 'No se pudo eliminar el término. Vuelve a intentarlo.',
      },
      missing: 'El término ya no existe. Actualiza la lista.',
    },
    history: {
      title: 'Historial',
      listLabel: 'Versiones del capítulo',
      count: {
        one: '{count} versión',
        other: '{count} versiones',
      },
      save: 'Guardar versión',
      unsavedError:
        'No se pudo guardar el capítulo pendiente. Resuelve el error del autoguardado antes de usar el historial.',
      loading: 'Cargando el historial del capítulo…',
      loadError: 'No se pudo cargar el historial del capítulo.',
      retry: 'Volver a intentar',
      empty: 'Todavía no hay versiones guardadas.',
      emptyDescription:
        'Las versiones automáticas se crean al escribir; guarda una manual para marcar un hito.',
      retention:
        'Las versiones automáticas se conservan 90 días y hasta 20 por capítulo. Las manuales y las de «Antes de restaurar» no caducan; puedes guardar hasta 50 manuales.',
      origins: {
        auto: 'Automática',
        manual: 'Manual',
        restore: 'Antes de restaurar',
      },
      previewEmpty: 'Capítulo vacío.',
      restore: 'Restaurar',
      restoreNamed: (label: string | null, date: string): string =>
        label === null
          ? `Restaurar la versión del ${date}`
          : `Restaurar la versión «${label}» del ${date}`,
      saveDialog: {
        title: 'Guardar versión',
        lead: 'Ponle un nombre a este punto del historial para reconocerlo después.',
        label: 'Etiqueta de la versión',
        hint: (max: string): string => `Escribe entre 1 y ${max} caracteres.`,
        required: 'Escribe una etiqueta para la versión.',
        tooLong: (max: string): string =>
          `La etiqueta no puede superar los ${max} caracteres.`,
        submit: 'Guardar versión',
        cancel: 'Cancelar',
        error: 'No se pudo guardar la versión. Inténtalo de nuevo.',
        limit:
          'Has alcanzado el límite de 50 versiones manuales. No se ha guardado ninguna versión nueva.',
        missing:
          'El capítulo ya no existe. Cierra el diálogo y vuelve a abrir el manuscrito.',
        success: 'Versión del capítulo guardada.',
      },
      restoreDialog: {
        title: (date: string): string => `Restaurar la versión del ${date}`,
        lead: 'El estado actual del capítulo se guardará como una versión «Antes de restaurar», de modo que la restauración no destruya nada.',
        previewLabel: 'Vista previa de la versión',
        submit: 'Restaurar versión',
        cancel: 'Cancelar',
        success: 'Se ha restaurado la versión del capítulo.',
        unchanged: 'El capítulo ya coincide con esta versión.',
        missing:
          'La versión o el capítulo ya no están disponibles. Cierra el diálogo y reinténtalo.',
        error: 'No se pudo restaurar la versión. Inténtalo de nuevo.',
      },
    },
    ideas: {
      title: 'Lluvia de ideas',
      description:
        'Anota ideas sueltas del mundo: escenas, nombres, giros. Archívalas cuando las uses.',
      listLabel: 'Ideas del mundo',
      count: {
        one: '{count} idea',
        other: '{count} ideas',
      },
      loading: 'Cargando las ideas…',
      loadError: 'No se pudieron cargar las ideas.',
      retry: 'Volver a intentar',
      emptyTitle: 'Todavía no hay ideas',
      emptyDescription:
        'Anota la primera para retomarla cuando vuelvas al manuscrito.',
      compose: {
        label: 'Nueva idea',
        placeholder: 'Una escena, un nombre, un giro…',
        hint: (max: string): string =>
          `Hasta ${max} caracteres. Enter añade; Mayús + Enter crea una línea nueva.`,
        submit: 'Añadir',
        required: 'Escribe una idea antes de añadirla.',
        tooLong: (max: string): string =>
          `La idea no puede superar los ${max} caracteres.`,
        error: 'No se pudo añadir la idea. El texto sigue en el campo.',
        done: 'Idea añadida.',
      },
      status: {
        open: 'Abierta',
        resolved: 'Resuelta',
        archived: 'Archivada',
      },
      actionArchive: 'Archivar',
      actionRestore: 'Restaurar',
      actionEdit: 'Editar',
      actionRemove: 'Eliminar',
      archiveNamed: (excerpt: string): string =>
        `Archivar la idea «${excerpt}»`,
      restoreNamed: (excerpt: string): string =>
        `Restaurar la idea «${excerpt}»`,
      editNamed: (excerpt: string): string => `Editar la idea «${excerpt}»`,
      removeNamed: (excerpt: string): string => `Eliminar la idea «${excerpt}»`,
      archiveError: 'No se pudo archivar la idea. Vuelve a intentarlo.',
      archiveDone: 'Idea archivada.',
      restoreError: 'No se pudo restaurar la idea. Vuelve a intentarlo.',
      restoreDone: 'Idea restaurada.',
      missing: 'La idea ya no existe. Actualiza la lista.',
      edit: {
        label: 'Texto de la idea',
        save: 'Guardar',
        cancel: 'Cancelar',
        required: 'Escribe el texto de la idea.',
        tooLong: (max: string): string =>
          `La idea no puede superar los ${max} caracteres.`,
        error: 'No se pudo guardar la idea. El texto sigue en el campo.',
        done: 'Idea actualizada.',
      },
      remove: {
        title: 'Eliminar idea',
        description: (excerpt: string): string =>
          `Se eliminará la idea «${excerpt}». Esta acción no se puede deshacer.`,
        submit: 'Eliminar',
        cancel: 'Cancelar',
        error: 'No se pudo eliminar la idea. Vuelve a intentarlo.',
        done: 'Idea eliminada.',
      },
    },
  },
  samples: {
    lead: 'Banco interno del sistema de diseño v2. Reúne la paleta y los roles semánticos, la tipografía, las primitivas con sus estados y contenido largo, para comprobar en Claro y Oscuro que nada se sale de su contenedor ni pierde contraste.',
    palette: {
      title: 'Paleta y roles',
      lead: 'Cada muestra pinta un rol semántico real. Las superficies cambian con el tema y el texto principal conserva el contraste AA en ambos.',
      surfacesTitle: 'Superficies',
      surfaces: {
        bg: 'Fondo de ventana',
        surface: 'Paneles y tarjetas',
        raised: 'Diálogos y menús',
        sunken: 'Zonas hundidas',
      },
      accentsTitle: 'Acento, foco y selección',
      accents: {
        accent: 'Acento y acción primaria',
        accentSurface: 'Superficie de acento',
        focus: 'Anillo de foco',
        selection: 'Selección de texto',
      },
      statesTitle: 'Estados',
      states: {
        success: 'Éxito',
        warning: 'Aviso',
        danger: 'Peligro',
      },
      contrastNote:
        'El texto principal supera 13:1 sobre las superficies y el secundario 4,5:1 en los dos temas.',
    },
    typography: {
      title: 'Tipografía y lectura',
      lead: 'Source Serif 4 viaja con la aplicación en dos cortes locales. La interfaz y los datos usan pilas del sistema y nunca descargan fuentes.',
      uiTitle: 'Interfaz y datos',
      uiBody:
        'La navegación, los formularios y los metadatos usan la pila del sistema a 14 px con interlineado 1,5.',
      contentTitle: 'Lectura larga (400)',
      contentBody:
        'La expedición salió del puerto de Punta Sal con tres goletas y una tripulación de cuarenta y dos personas. Durante once semanas recorrió las islas del norte, levantó actas de cada desembarco y dibujó a mano las líneas de bajamar que el atlas oficial daba por definitivas. El cuaderno recoge los nombres que los clanes usan para cada bajío y las tarifas que cobran por guiar barcos.',
      contentStrongTitle: 'Título de contenido (600)',
      contentStrong:
        'Crónica de la expedición al archipiélago de las Mareas Grises',
      monoTitle: 'Datos y código',
      monoValue: 'mareas-grises/costa-norte/capa-de-rutas-1926.geojson',
      charsTitle: 'Caracteres del español',
      chars: 'ÁÉÍÓÚÜÑáéíóúüñ¿¡«»—… €',
      displayTitle: 'Título de pantalla (32 px)',
      displayText: 'Las Mareas Grises',
    },
    iconButtons: {
      title: 'Botones de icono',
      lead: 'El nombre accesible es obligatorio y el tooltip aparece con el foco y con el ratón. El icono nunca es el único indicador: siempre hay una etiqueta accesible.',
      edit: 'Editar ficha',
      editTooltip: 'Abre la ficha de Aldo Varela en modo edición.',
      delete: 'Mover a la papelera',
      favorite: 'Fijar en el mundo',
      favoriteOn: 'Fijada en el mundo',
      more: 'Más acciones',
      loading: 'Guardando la ficha',
    },
    menu: {
      sectionTitle: 'Menú de acciones',
      lead: 'Las acciones secundarias viven en un menú «⋯». Se abre con clic, Enter o Espacio, se recorre con flechas e Inicio/Fin, y se cierra con Escape devolviendo el foco al disparador.',
      trigger: 'Acciones de la ficha',
      edit: 'Editar ficha',
      duplicate: 'Duplicar ficha',
      archive: 'Archivar ficha',
      delete: 'Mover a la papelera',
      disabled: 'Exportar ficha (próximamente)',
      edgeLabel: 'Acciones de la ficha en el borde derecho',
      longLabel: 'Menú con muchas acciones',
      longAction: (index: number): string => `Acción ${index}`,
      editNotice:
        'Se ha abierto la ficha de ejemplo en modo edición. Demostración sin cambios reales.',
      duplicateNotice:
        'Se ha duplicado la ficha de ejemplo. Demostración sin cambios reales.',
      archiveNotice:
        'Se ha archivado la ficha de ejemplo. Demostración sin cambios reales.',
      deleteNotice:
        'La ficha de ejemplo se ha movido a la papelera. Demostración sin cambios reales.',
    },
    buttons: {
      title: 'Botones',
      lead: 'Variantes, tamaños y estados. Un botón cargando se anuncia con aria-busy, queda deshabilitado y muestra un indicador sin texto.',
      primary: 'Crear mundo',
      secondary: 'Exportar mundo',
      ghost: 'Cancelar',
      danger: 'Vaciar papelera',
      small: 'Acción breve',
      loading: 'Guardando',
      disabled: 'No disponible',
    },
    fields: {
      title: 'Campos y controles',
      lead: 'La etiqueta siempre está visible y la ayuda o el error se asocian con aria-describedby. Los controles usan borde fuerte y foco de 2+2 px.',
      normalLabel: 'Nombre del mundo',
      normalValue: 'Las Mareas Grises',
      hintLabel: 'Género y tono',
      hint: 'Una frase breve que ayuda a recordar de qué trata el mundo.',
      errorLabel: 'Año de la crónica',
      errorValue: 'mil ochocientos',
      error: 'Escribe un año de cuatro cifras, por ejemplo 1926.',
      disabledLabel: 'Identificador interno',
      disabledValue: 'mundo-0001',
      readonlyLabel: 'Ruta de la copia',
      readonlyValue: 'copias/2026-11-18/mareas-grises.json',
      requiredLabel: 'Autor de la crónica',
      requiredPlaceholder: 'Nombre y apellidos',
      areaLabel: 'Descripción de la escena',
      areaValue:
        'La marea baja dejó al descubierto las losas del muelle viejo. Aldo anotó la hora y el nivel del agua antes de que el viento borrara las marcas.',
      selectLabel: 'Estado de la ficha',
      selectActive: 'Activa',
      selectDraft: 'Borrador',
      selectArchived: 'Archivada',
      checkboxLabel: 'Mostrar la ficha en el mapa',
      checkboxHint:
        'La marca del mapa usa el color del tipo, nunca solo el color.',
      checkboxErrorLabel: 'Aceptar los pactos de sal',
      checkboxError: 'Debes aceptar los pactos antes de publicar la ficha.',
      radioLegend: 'Tono de la crónica',
      radioOne: 'Épico',
      radioTwo: 'Íntimo',
      radioThree: 'Documental',
      radioHint:
        'El tono ajusta el ejemplo de escritura, no los datos de la ficha.',
      radioError: 'Elige un tono para la crónica.',
    },
    badges: {
      title: 'Insignias',
      lead: 'El tono nunca es el único indicador: cada insignia lleva siempre su texto.',
      neutral: 'Borrador',
      accent: 'En revisión',
      success: 'Publicado',
      warning: 'Faltan datos',
      danger: 'Con error',
    },
    card: {
      sectionTitle: 'Tarjeta',
      title: 'Ficha de ejemplo: Aldo Varela',
      body: 'Cartógrafo del archipiélago, especializado en costas de marea y rutas de balleneros. Mantiene un cuaderno de bitácora con los pactos de sal firmados por los clanes del norte.',
      badge: 'Personaje',
      plainTitle: 'Ficha sin tono: Mira Solís',
      plainBody:
        'Cartógrafa rival, especializada en costas occidentales y disputas de límites. La tarjeta sin tono se separa por superficie y espacio, sin borde ni sombra.',
      menuLabel: 'Acciones de la tarjeta',
      editNotice:
        'Se ha abierto la tarjeta de ejemplo en modo edición. Demostración sin cambios reales.',
      duplicateNotice:
        'Se ha duplicado la tarjeta de ejemplo. Demostración sin cambios reales.',
      deleteNotice:
        'La tarjeta de ejemplo se ha movido a la papelera. Demostración sin cambios reales.',
    },
    tabs: {
      sectionTitle: 'Pestañas',
      label: 'Secciones de la ficha de ejemplo',
      summary: {
        label: 'Resumen',
        body: 'Aldo Varela nació en el faro de Punta Sal y aprendió a leer las mareas antes que las letras. Su mapa del archipiélago sigue incompleto porque la costa cambia con cada invierno.',
      },
      relations: {
        label: 'Relaciones',
        body: 'Trabaja para la cofradía de balleneros del norte y mantiene una disputa antigua con la cartógrafa Mira Solís por los límites de la costa occidental.',
      },
      notes: {
        label: 'Notas',
        body: 'Pendiente: decidir si el cuaderno de bitácora es una ficha propia o una sección de esta ficha.',
      },
    },
    dialog: {
      sectionTitle: 'Diálogo',
      open: 'Abrir diálogo de ejemplo',
      title: 'Mover la ficha Aldo Varela a la papelera',
      body: 'La ficha se moverá a la papelera y podrás recuperarla desde allí. Las relaciones con otras fichas se conservarán.',
      iconLabel: 'Copiar el identificador de la ficha',
      iconTooltip:
        'Copia el identificador interno completo de la ficha para pegarlo en otro lugar.',
      menuLabel: 'Acciones dentro del diálogo',
      cancel: 'Cancelar',
      confirm: 'Mover a la papelera',
      confirmed:
        'La ficha de ejemplo se ha movido a la papelera. Es una demostración: no se ha borrado nada real.',
    },
    tooltip: {
      sectionTitle: 'Ayuda emergente',
      label: 'Abre el panel de capas del mapa. Atajo: Ctrl+L.',
      trigger: 'Capas',
    },
    toasts: {
      title: 'Avisos',
      lead: 'Sin temporizadores: cada aviso se cierra a mano y se anuncia en una región aria-live.',
      infoButton: 'Mostrar aviso informativo',
      successButton: 'Mostrar aviso de éxito',
      errorButton: 'Mostrar aviso de error',
      info: 'El mapa se ha guardado con los cambios de la última capa.',
      success: 'Copia de seguridad creada en la carpeta del mundo.',
      error:
        'No se pudo exportar el mundo. Revisa el espacio libre del disco y vuelve a intentarlo.',
    },
    empty: {
      sectionTitle: 'Estado vacío',
      title: 'Aquí aparecerán los mundos de muestra',
      description:
        'Esta página aún no tiene datos reales. Cuando exista el primer mundo, se verá como una tarjeta con su portada, su descripción y las secciones disponibles.',
      action: 'Mostrar un aviso de ejemplo',
      actionMessage:
        'Los mundos de muestra llegarán con el primer mundo creado. Esto es solo una demostración del estado vacío.',
    },
    panel: {
      title: 'Panel',
      lead: 'Sección con encabezado real, acciones y pie opcional. Sin borde ni sombra: la jerarquía la dan la superficie y el espacio.',
      panelTitle: 'Propiedades de la ficha',
      panelDescription:
        'Datos que acompañan al documento y se editan en contexto.',
      panelMenuLabel: 'Acciones del panel',
      panelBody:
        'Tipo: Personaje. Estado: Activa. Etiquetas: costa, balleneros, pactos de sal.',
      panelFooter: 'Los cambios del panel se guardan con la ficha.',
      save: 'Guardar cambios',
      editNotice:
        'El panel de ejemplo ha abierto la edición de la ficha. Demostración sin cambios reales.',
      deleteNotice:
        'La ficha del panel de ejemplo se ha movido a la papelera. Demostración sin cambios reales.',
      more: 'Más acciones del panel',
    },
    skeleton: {
      title: 'Carga',
      lead: 'El esqueleto es decorativo y se oculta a los lectores de pantalla. El contenedor anuncia que está ocupado y el resultado llega por la región aria-live del contexto.',
      loading: 'Cargando las fichas del mundo…',
      cardTitle: 'Fichas recientes',
    },
    typeMarks: {
      title: 'Marcas de tipo de entidad',
      lead: 'Los tokens persistidos conservan su nombre. La interfaz los resuelve como marca gráfica sobre una superficie tintada y el texto siempre usa el color principal.',
      moss: 'Bosque',
      ochre: 'Arena',
      danger: 'Terracota',
      prussian: 'Pizarra',
      note: 'Marca y etiqueta con el color persistido; el texto del tipo se lee en el color principal.',
    },
    longContent: {
      title: 'Contenido largo',
      lead: 'Título, párrafo, nombre sin espacios y ruta: nada debe desbordar ni crear desplazamiento horizontal de página.',
      heading:
        'Crónica de la expedición al archipiélago de las Mareas Grises: los pactos de sal, las rutas de los balleneros y el mapa inconcluso del cartógrafo Aldo Varela',
      paragraph:
        'La expedición salió del puerto de Punta Sal con tres goletas y una tripulación de cuarenta y dos personas. Durante once semanas recorrió las islas del norte, levantó actas de cada desembarco y dibujó a mano las líneas de bajamar que el atlas oficial daba por definitivas. El cuaderno recoge los nombres que los clanes usan para cada bajío, las tarifas que cobran por guiar barcos y las historias que cuentan sobre las luces que aparecen en el horizonte cuando la marea cambia de golpe.',
      name: 'AldoVarelaDeLaTorreYDelAmoDelArchipielagoDeLasMareasGrisesYNieblasDelSurOccidentalYDelNorteProfundoYDeLasRutasBallenerasDelSigloDiecinueveYDeLosPactosDeSalFirmadosPorLosClanesDelArchipielagoYDeLaCostaOccidentalYDeSusBajiosYCorrientes',
      path: 'C:\\datos\\mundos\\mareas-grises\\mapas\\costa-norte-del-archipielago\\capa-de-rutas-balleneras-1926.geojson',
    },
  },
  search: {
    title: 'Búsqueda global',
    lead: 'Encuentra mundos, fichas, mapas y relaciones por su título, su contenido, sus alias o sus notas. Todo se consulta en este equipo, sin conexión.',
    inputLabel: 'Buscar en tu biblioteca',
    inputPlaceholder: 'Nombre, alias, texto o nota…',
    filtersLabel: 'Filtros de búsqueda',
    worldLabel: 'Mundo',
    worldAll: 'Todos los mundos',
    kindLabel: 'Tipo de contenido',
    kindAll: 'Todo el contenido',
    kinds: {
      world: 'Mundos',
      entity: 'Fichas',
      relation: 'Relaciones',
      map: 'Mapas',
    },
    entityTypeLabel: 'Tipo de ficha',
    entityTypeAll: 'Todos los tipos de ficha',
    entityTypeHint: 'Elige un mundo para filtrar por tipo de ficha.',
    tagLabel: 'Etiqueta',
    tagAll: 'Todas las etiquetas',
    tagHint: 'Elige un mundo para filtrar por etiqueta.',
    statusLabel: 'Estado',
    statusAll: 'Todos los estados',
    statuses: {
      active: 'Activos',
      draft: 'Borradores',
      archived: 'Archivados',
    },
    statusValue: {
      active: 'Activo',
      draft: 'Borrador',
      archived: 'Archivado',
    },
    clearFilters: 'Quitar filtros',
    resultsLabel: 'Resultados de búsqueda',
    count: (count: number): string =>
      count === 1 ? '1 resultado' : `${count} resultados`,
    showing: (shown: number, total: number): string =>
      `Mostrando ${shown} de ${total}.`,
    took: (milliseconds: number): string =>
      `Tiempo de búsqueda: ${milliseconds} ms.`,
    fuzzy: (terms: string): string =>
      `No había una coincidencia exacta; se muestran resultados parecidos a ${terms}.`,
    loading: 'Buscando en tu biblioteca…',
    errorTitle: 'No se pudo completar la búsqueda',
    errorDescription:
      'La aplicación no pudo consultar el índice. Vuelve a intentarlo; tus datos siguen guardados en este equipo.',
    retry: 'Volver a intentar',
    emptyTitle: 'Ningún resultado coincide',
    emptyDescription:
      'Prueba con otra palabra, revisa la ortografía o quita algún filtro para ampliar la búsqueda.',
    recentTitle: 'Recientes',
    favoritesTitle: 'Favoritos',
    suggestionsLead:
      'Lo último que has tocado y las fichas que has marcado como favoritas.',
    suggestionsLoading: 'Cargando recientes y favoritos…',
    suggestionsError:
      'No se pudieron cargar las sugerencias. Puedes buscar igualmente.',
    suggestionsEmpty: 'Todavía no hay contenido para sugerir.',
    noSnippet: 'Sin texto adicional.',
    openPrefix: 'Abrir',
    kindBadge: (kind: string): string => `Tipo: ${kind}`,
    favoriteBadge: 'Favorita',
    updated: (date: string): string => `Actualizado el ${date}`,
    listLabel: 'Resultados de la búsqueda global',
    rebuilt: (documents: number): string =>
      documents === 1
        ? 'Índice reconstruido: 1 documento.'
        : `Índice reconstruido: ${documents} documentos.`,
    rebuildError:
      'No se pudo reconstruir el índice de búsqueda. Vuelve a intentarlo; tus datos siguen guardados.',
  },
  palette: {
    title: 'Paleta de comandos',
    inputLabel: 'Buscar o ejecutar un comando',
    placeholder: 'Escribe para buscar o ejecutar…',
    listLabel: 'Comandos y resultados',
    hints: '↑↓ para moverte · Enter para abrir · Esc para cerrar',
    commands: {
      worlds: 'Ir a Mundos',
      settings: 'Abrir Ajustes',
      search: 'Abrir la página de búsqueda',
      createWorld: 'Crear un mundo',
      createEntity: 'Crear una ficha',
      toggleTheme: 'Cambiar entre tema claro y oscuro',
      rebuild: 'Reconstruir el índice de búsqueda',
    },
    searchFor: (query: string): string =>
      `Ver todos los resultados para «${query}»`,
    loading: 'Buscando…',
    error: 'No se pudieron cargar los resultados. Vuelve a intentarlo.',
    noResults: 'Ningún comando ni resultado coincide.',
    commandBadge: 'Comando',
  },
  components: {
    form: {
      requiredMark: '*',
      requiredField: 'Este campo es obligatorio.',
    },
    dialog: {
      close: 'Cerrar',
    },
    assetPicker: {
      title: 'Elegir portada',
      lead: 'Elige una imagen de este mundo como portada.',
      loading: 'Cargando las imágenes del mundo…',
      loadError: 'No se pudieron cargar las imágenes del mundo.',
      retry: 'Volver a intentar',
      empty: 'Este mundo todavía no tiene imágenes.',
      addImage: 'Añadir imagen',
      importing: 'Importando imágenes…',
      importError: 'No se pudieron importar las imágenes.',
      option: (index: number): string => `Usar la imagen ${index} como portada`,
      selected: 'Portada',
      clear: 'Quitar portada',
      close: 'Cerrar',
      saving: 'Guardando la portada…',
    },
    toast: {
      regionLabel: 'Avisos de la aplicación',
      dismiss: 'Cerrar aviso',
      dismissTone: (tone: string): string =>
        `Cerrar aviso de ${tone.toLocaleLowerCase('es')}`,
      tones: {
        info: 'Información',
        success: 'Éxito',
        error: 'Error',
      },
    },
  },
  settings: {
    lead: 'Ajusta cómo se ve World Craft y consulta el estado de la aplicación. Los cambios de apariencia se aplican al instante y se guardan en este equipo.',
    appearance: {
      title: 'Apariencia',
      lead: 'Elige el tema, la densidad de la interfaz y el tamaño del texto. Los controles se adaptan sin recargar la aplicación.',
      theme: {
        legend: 'Tema',
        light: 'Claro',
        dark: 'Oscuro',
      },
      density: {
        legend: 'Densidad',
        comfortable: 'Cómoda',
        compact: 'Compacta',
      },
      fontScale: {
        legend: 'Tamaño del texto',
        small: 'Pequeño',
        normal: 'Normal',
        large: 'Grande',
      },
      reset: 'Restablecer apariencia',
      resetHint:
        'Vuelve a Claro, densidad Cómoda y texto Normal. No cambia tus datos.',
      resetDone:
        'Apariencia restablecida: tema Claro, densidad Cómoda y texto Normal.',
    },
    language: {
      title: 'Idioma',
      label: 'Idioma de la interfaz',
      current: 'Español',
      note: 'World Craft está en español. La aplicación está preparada para añadir más idiomas en el futuro, pero todavía no hay otros disponibles.',
    },
    shortcuts: {
      title: 'Atajos de consulta',
      meta: 'Ctrl+K',
      caption: 'Atajos de teclado disponibles',
      columns: {
        action: 'Acción',
        shortcut: 'Atajo',
      },
      rows: {
        palette: 'Abrir la paleta de comandos',
        close: 'Cerrar un diálogo o menú',
      },
      paletteKeys: 'Ctrl+K',
      closeKeys: 'Esc',
      editorNote:
        'En el editor, escribe @ para mencionar una ficha. Los atajos son solo de consulta y no se pueden reasignar.',
    },
    updates: {
      title: 'Actualizaciones',
      installed: 'Versión instalada',
      lastChecked: 'Última comprobación',
      never: 'Todavía no se ha comprobado.',
      open: 'Abrir actualizaciones',
      privacy:
        'La comprobación consulta GitHub Releases solo cuando tú la pides y nunca envía el contenido de tus mundos ni datos personales.',
    },
    data: {
      title: 'Datos y copias',
      lead: 'Abre las carpetas de la aplicación, exporta todos los datos, revisa el uso de disco y gestiona las imágenes huérfanas.',
      loading: 'Cargando los datos de la aplicación…',
      retry: 'Volver a intentar',
      unavailable:
        'Los datos no están disponibles en modo seguro. Reinicia la aplicación o restaura una copia desde el aviso de inicio.',
      busy: 'Ya hay una operación de datos en curso.',
      summary: {
        title: 'Resumen',
        caption: 'Resumen de los datos de la aplicación',
        worldsActive: 'Mundos activos',
        worldsArchived: 'Mundos archivados',
        worldsTrash: 'Mundos en la papelera',
        entities: 'Fichas',
        assets: 'Imágenes',
        backups: 'Copias',
      },
      folders: {
        title: 'Carpetas',
        lead: 'Abre las carpetas de la aplicación para revisar sus archivos. Solo se muestran nombres y rutas relativas dentro de la carpeta de datos; nunca la ruta completa del equipo.',
        caption: 'Carpetas de datos',
        columns: {
          folder: 'Carpeta',
          contents: 'Contenido',
          action: 'Acción',
        },
        data: {
          label: 'Datos',
          contents: 'Base de datos, preferencias y archivos internos.',
        },
        assets: {
          label: 'Imágenes',
          contents: 'Imágenes y miniaturas de las fichas.',
        },
        backups: {
          label: 'Copias',
          contents: 'Copias automáticas y previas a operaciones.',
        },
        logs: {
          label: 'Registros',
          contents: 'Registros técnicos de la aplicación.',
        },
        open: {
          data: 'Abrir datos',
          assets: 'Abrir imágenes',
          backups: 'Abrir copias',
          logs: 'Abrir registros',
          imports: 'Abrir importaciones',
          exports: 'Abrir exportaciones',
        },
        opening: 'Abriendo…',
        tempTitle: 'Temporales',
        imports: {
          label: 'Importaciones',
          contents: 'Trabajo temporal de importación.',
        },
        exports: {
          label: 'Exportaciones',
          contents: 'Trabajo temporal de exportación.',
        },
      },
      usage: {
        title: 'Uso de disco',
        caption: 'Uso de disco por categoría',
        columns: {
          category: 'Categoría',
          size: 'Tamaño',
        },
        categories: {
          database: 'Base de datos',
          assets: 'Imágenes',
          backups: 'Copias',
          logs: 'Registros',
          temporary: 'Temporales',
          total: 'Total',
        },
        partialBadge: 'Parcial',
        partialNote:
          'La medición es parcial: no se pudo medir alguna categoría o se alcanzó el límite. El resto de cifras está disponible.',
        recalc: 'Volver a calcular',
        loading: 'Midiendo el uso de disco…',
      },
      export: {
        title: 'Exportar todos los datos',
        lead: 'Crea una biblioteca abierta con todo el contenido de World Craft.',
        includes:
          'Incluye un paquete por cada mundo vivo, activo o archivado, con fichas, tipos, etiquetas, relaciones, versiones e imágenes.',
        database:
          'Incluye settings.json con la apariencia y una copia completa y verificada de la base SQLite en database/. Esa copia sí contiene la papelera, la actividad y las preferencias, incluidos el último mundo o ficha y los datos de vista.',
        packages:
          'Los paquetes de mundo excluyen la papelera, la actividad y las preferencias.',
        excludes: 'No incluye copias automáticas ni imágenes huérfanas.',
        import: 'La importación se hace mundo a mundo con «Importar mundo».',
        empty:
          'No hay mundos que exportar; la biblioteca incluirá la base y las preferencias.',
        action: 'Exportar todos los datos',
        running: 'Creando la biblioteca…',
        resultTitle: 'Biblioteca creada',
        resultFile: 'Archivo',
        resultSize: 'Tamaño',
        resultWorlds: 'Mundos',
        worldsCount: {
          one: '{count} mundo',
          other: '{count} mundos',
        },
        errorTitle: 'No se pudo exportar la biblioteca.',
      },
      orphans: {
        title: 'Imágenes huérfanas',
        lead: 'Solo se eliminan las imágenes que ninguna ficha usa y los archivos temporales de assets.',
        safety:
          'Antes de borrar se guarda una copia verificable. Las imágenes que usa alguna ficha no se tocan.',
        quarantineNotice: {
          one: 'Al actualizar World Craft se retiró {count} vínculo a una imagen porque el mundo al que pertenecía ya no existía. El archivo no se borró al actualizar: si todavía está en el equipo, aparece en el análisis de imágenes huérfanas y solo se elimina si lo confirmas con una copia de seguridad previa.',
          other:
            'Al actualizar World Craft se retiraron {count} vínculos a imágenes porque el mundo al que pertenecían ya no existía. Los archivos no se borraron al actualizar: si todavía están en el equipo, aparecen en el análisis de imágenes huérfanas y solo se eliminan si lo confirmas con una copia de seguridad previa.',
        },
        analyze: 'Analizar',
        analyzing: 'Analizando imágenes huérfanas…',
        purge: 'Purgar…',
        purging: 'Eliminando imágenes huérfanas…',
        empty: 'No hay imágenes huérfanas.',
        caption: 'Resumen de imágenes huérfanas',
        rows: {
          purgeable: 'Archivos a purgar',
          unreferenced: 'Imágenes sin referencia',
          thumbnails: 'Miniaturas huérfanas',
          temporary: 'Temporales',
          missing: 'Archivos ausentes',
          suspicious: 'Enlaces no seguidos',
          unexpected: 'Entradas no reconocidas',
        },
        recoverable: 'Espacio recuperable',
        fileCount: {
          one: '{count} imagen',
          other: '{count} imágenes',
        },
        resultTitle: 'Purga completada',
        result: '{files} ({size})',
        dialogTitle: 'Purgar imágenes huérfanas',
        summary: 'Se eliminarán {files} que ninguna ficha usa ({size}).',
        notReferenced: 'Las imágenes que usa alguna ficha no se tocan.',
        confirmLabel: 'Confirmo que quiero eliminar estas imágenes',
        cancel: 'Cancelar',
        confirm: 'Purgar imágenes',
        errorCopy:
          'No se ha borrado nada porque no se pudo crear la copia de seguridad. Revisa el espacio libre e inténtalo de nuevo.',
      },
      danger: {
        title: 'Zona de peligro',
        lead: 'Elimina todo el contenido de World Craft de este equipo. La instalación y la copia previa al borrado se conservan.',
        action: 'Eliminar todos los datos',
        dialogTitle: 'Eliminar todos los datos',
        dialogLead:
          'Se eliminará todo el contenido de World Craft en este equipo y la aplicación se reiniciará.',
        deleteTitle: 'Se eliminará',
        deleteItems: [
          'Mundos, fichas, tipos, etiquetas, relaciones, versiones y actividad.',
          'Imágenes, temporales, registros y copias de seguridad.',
          'Las preferencias de la interfaz.',
        ],
        keepTitle: 'Se conservará',
        keepItems: [
          'La copia previa al borrado en backups/pre-delete.',
          'La instalación de la aplicación.',
          'El identificador de actualizaciones (.updaterId).',
        ],
        keepBackupsLabel: 'Conservar también las copias de seguridad',
        keepBackupsHint:
          'Desmarcada, también se borran las copias automáticas. La copia previa al borrado se conserva siempre.',
        phraseLabel: 'Escribe ELIMINAR TODO para confirmar',
        phraseError: 'La frase no coincide. Escribe exactamente ELIMINAR TODO.',
        phraseValue: 'ELIMINAR TODO',
        cancel: 'Cancelar',
        confirm: 'Eliminar todos los datos',
        deleting: 'Creando la copia de seguridad y eliminando los datos…',
        error:
          'No se ha borrado nada. No se pudo crear la copia previa; revisa el espacio libre e inténtalo de nuevo.',
        doneTitle: 'Datos eliminados',
        doneBody:
          'Se han eliminado los datos y se ha conservado la copia previa. La aplicación se reiniciará.',
        partialTitle: 'Datos eliminados parcialmente',
        partialBody:
          'Se ha conservado la copia previa, pero algunos elementos no se pudieron borrar. Revisa las categorías restantes.',
        partialRestartBody:
          'Se ha conservado la copia previa y la aplicación se reiniciará. Algunos elementos secundarios no se pudieron borrar.',
        remainingLabel: 'Categorías restantes',
        categories: {
          temporaries: 'Temporales',
          database: 'Base de datos',
          assets: 'Imágenes',
          logs: 'Registros',
          backups: 'Copias',
        },
      },
      errors: {
        codes: {
          DATA_UNAVAILABLE:
            'Los datos no están disponibles en modo seguro. Reinicia la aplicación o restaura una copia desde el aviso de inicio.',
          DATA_BUSY: 'Ya hay una operación de datos en curso.',
          DATA_FOLDER_INVALID: 'La carpeta solicitada no es válida.',
          DATA_FOLDER_OPEN_FAILED: 'No se pudo abrir la carpeta solicitada.',
          DATA_COUNTS_FAILED:
            'No se pudieron leer los datos de la aplicación. Tus datos siguen guardados en este equipo.',
          DATA_ORPHAN_CONFIRMATION_REQUIRED:
            'La purga de imágenes huérfanas exige una confirmación explícita.',
          DATA_ORPHAN_PLAN_FAILED:
            'No se pudieron revisar las imágenes huérfanas.',
          DATA_ORPHAN_PURGE_FAILED:
            'No se pudieron eliminar las imágenes huérfanas.',
          DATA_LIBRARY_INPUT_INVALID:
            'Los datos de la exportación no son válidos.',
          DATA_LIBRARY_ENTRY_INVALID:
            'La biblioteca contiene una entrada no permitida.',
          DATA_LIBRARY_MANIFEST_INVALID:
            'El manifiesto de la biblioteca no es válido.',
          DATA_LIBRARY_SETTINGS_INVALID:
            'Los ajustes incluidos en la biblioteca no son válidos.',
          DATA_LIBRARY_WORLD_FAILED: 'No se pudo exportar uno de los mundos.',
          DATA_LIBRARY_DATABASE_FAILED:
            'No se pudo crear o verificar la copia de la base de datos.',
          DATA_LIBRARY_VERIFY_FAILED:
            'La biblioteca no pasó la verificación posterior.',
          DATA_LIBRARY_CREATE_FAILED:
            'No se pudo escribir el archivo de la biblioteca.',
          DATA_LIBRARY_NO_SPACE:
            'No hay espacio suficiente para exportar la biblioteca.',
          DATA_LIBRARY_DESTINATION_UNAVAILABLE:
            'El destino de la biblioteca no está disponible.',
          DATA_DELETE_CONFIRMATION_REQUIRED:
            'El borrado total exige una confirmación explícita.',
          DATA_DELETE_ROOT_INVALID:
            'Una carpeta de datos no es válida y no se puede borrar con seguridad.',
          DATA_DELETE_COPY_FAILED:
            'No se pudo crear o verificar la copia previa al borrado.',
          DATA_DELETE_FAILED: 'No se pudieron eliminar todos los datos.',
          TRANSPORT:
            'No se pudo comunicar con el proceso principal. Vuelve a intentarlo.',
          UNKNOWN: 'La operación de datos falló por un error desconocido.',
        } satisfies Record<DataErrorCode | 'TRANSPORT' | 'UNKNOWN', string>,
      },
    },
    resetPreferences: {
      title: 'Restablecer preferencias',
      lead: 'El tema, el rail, el panel de propiedades, las secciones plegables y el último mundo o ficha recordados vuelven a sus valores iniciales.',
      action: 'Restablecer preferencias',
      dialogTitle: 'Restablecer preferencias',
      dialogBody:
        'Vuelve a los valores iniciales el tema, la barra lateral, el panel de propiedades, las secciones plegables y el último mundo o ficha recordados. No borra mundos, fichas, imágenes, relaciones, copias ni registros.',
      cancel: 'Cancelar',
      confirm: 'Restablecer preferencias',
    },
  },
  updates: {
    open: 'Actualizaciones',
    openWithUpdate: (version: string): string =>
      `Actualizaciones. Hay una versión nueva disponible: ${version}.`,
    title: 'Actualizaciones de World Craft',
    installedVersionLabel: 'Versión instalada',
    lastCheckedLabel: 'Última comprobación',
    lastChecked: (formatted: string): string =>
      `Última comprobación: ${formatted}.`,
    neverChecked: 'Todavía no se ha comprobado ninguna actualización.',
    privacy:
      'La comprobación consulta GitHub Releases y no envía el contenido de tus mundos, tus fichas ni datos personales.',
    progressLabel: (percent: string): string =>
      `Descarga de la actualización: ${percent}.`,
    percentValue: (percent: string): string => percent,
    statuses: {
      unavailable: (reason: string): string =>
        `Actualizaciones desactivadas. ${reason}`,
      idle: 'Listo para buscar actualizaciones.',
      checking: 'Buscando una versión nueva…',
      upToDate: (version: string): string =>
        `Ya tienes la última versión (${version}).`,
      available: (version: string): string =>
        `Hay una versión nueva disponible: ${version}.`,
      downloading: (percent: string): string =>
        `Descargando la actualización: ${percent}.`,
      downloaded: (version: string): string =>
        `La versión ${version} está descargada y lista para instalarse.`,
      installing: 'Instalando la actualización. La aplicación se reiniciará.',
      error: (message: string): string => message,
    },
    reasons: {
      notPackaged:
        'Las actualizaciones solo están disponibles en la versión instalada.',
      safeMode:
        'La aplicación ha arrancado en modo seguro y las actualizaciones están desactivadas.',
      notConfigured:
        'La configuración de actualizaciones no está disponible en esta instalación.',
      moduleMissing: 'El componente de actualizaciones no se ha podido cargar.',
    },
    errors: {
      checkFailed:
        'No se pudo comprobar si hay actualizaciones. Revisa la conexión e inténtalo de nuevo.',
      downloadFailed:
        'No se pudo descargar la actualización. Revisa el espacio libre y la conexión.',
      installFailed:
        'No se pudo iniciar la instalación. Cierra la aplicación y vuelve a intentarlo.',
      invalidState: 'La acción no está disponible en este momento.',
      transport:
        'No se pudo comunicar con el proceso principal. Vuelve a intentarlo.',
    },
    actions: {
      check: 'Buscar actualizaciones',
      retry: 'Volver a intentar',
      cancel: 'Cancelar',
      download: 'Descargar actualización',
      install: 'Reiniciar e instalar',
    },
  },
} as const;
