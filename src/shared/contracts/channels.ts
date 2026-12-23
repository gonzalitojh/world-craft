/**
 * Allowlist de canales IPC.
 *
 * Esta lista es la única fuente de verdad: el preload solo expone funciones
 * nominativas que hablan por estos canales, el proceso principal solo registra
 * handlers para ellos y los tests comprueban que las dos listas coinciden.
 *
 * Es un módulo puro: no importa Electron, Node ni Zod, porque el renderer
 * también lo compila para tipar `window.worldCraft` (ADR 0004).
 */

/** Canales IPC disponibles, con nombre estable en inglés. */
export const IPC_CHANNELS = {
  shellOpenExternal: 'shell:openExternal',
  updatesGetState: 'updates:getState',
  updatesCheck: 'updates:check',
  updatesCancel: 'updates:cancel',
  updatesDownload: 'updates:download',
  updatesInstall: 'updates:install',
  preferencesGet: 'preferences:get',
  preferencesUpdate: 'preferences:update',
  preferencesReset: 'preferences:reset',
  worldsList: 'worlds:list',
  worldsGet: 'worlds:get',
  worldsCreate: 'worlds:create',
  worldsUpdate: 'worlds:update',
  worldsDuplicate: 'worlds:duplicate',
  worldsSetArchived: 'worlds:setArchived',
  worldsSetCover: 'worlds:setCover',
  worldsRemove: 'worlds:remove',
  worldsListActivity: 'worlds:listActivity',
  entityTypesList: 'entityTypes:list',
  entityTypesCreate: 'entityTypes:create',
  entityTypesUpdate: 'entityTypes:update',
  entityTypesDuplicate: 'entityTypes:duplicate',
  entityTypesRemove: 'entityTypes:remove',
  entitiesList: 'entities:list',
  entitiesGet: 'entities:get',
  entitiesCreate: 'entities:create',
  entitiesUpdate: 'entities:update',
  entitiesDuplicate: 'entities:duplicate',
  entitiesSetFavorite: 'entities:setFavorite',
  entitiesRemove: 'entities:remove',
  tagsList: 'tags:list',
  tagsCreate: 'tags:create',
  relationTypesList: 'relationTypes:list',
  relationTypesCreate: 'relationTypes:create',
  relationTypesUpdate: 'relationTypes:update',
  relationTypesRemove: 'relationTypes:remove',
  relationsList: 'relations:list',
  relationsCreate: 'relations:create',
  relationsUpdate: 'relations:update',
  relationsRemove: 'relations:remove',
  searchQuery: 'search:query',
  searchSuggestions: 'search:suggestions',
  searchRebuild: 'search:rebuild',
  trashList: 'trash:list',
  trashRestore: 'trash:restore',
  trashPurge: 'trash:purge',
  trashEmpty: 'trash:empty',
  versionsList: 'versions:list',
  versionsCreate: 'versions:create',
  versionsRestore: 'versions:restore',
  assetsList: 'assets:list',
  assetsImport: 'assets:import',
  transferExportWorld: 'transfer:exportWorld',
  transferImportWorld: 'transfer:importWorld',
  transferCancel: 'transfer:cancel',
  dataGetSummary: 'data:getSummary',
  dataGetUsage: 'data:getUsage',
  dataOpenFolder: 'data:openFolder',
  dataExportAll: 'data:exportAll',
  dataDeleteAll: 'data:deleteAll',
  dataPlanOrphans: 'data:planOrphans',
  dataPurgeOrphans: 'data:purgeOrphans',
  mapsList: 'maps:list',
  mapsGet: 'maps:get',
  mapsCreate: 'maps:create',
  mapsUpdate: 'maps:update',
  mapsDuplicate: 'maps:duplicate',
  mapsConvert: 'maps:convert',
  mapsSave: 'maps:save',
  mapsSetThumbnail: 'maps:setThumbnail',
  mapsRemove: 'maps:remove',
  mapsExport: 'maps:export',
  mapsImportGeoJson: 'maps:importGeoJson',
  mapsImportBackground: 'maps:importBackground',
  mapsReadBackground: 'maps:readBackground',
  mapAssetsList: 'mapAssets:list',
  mapAssetsImport: 'mapAssets:import',
  mapAssetsUpdate: 'mapAssets:update',
  mapAssetsRemove: 'mapAssets:remove',
  writingBooksList: 'writingBooks:list',
  writingBooksCreate: 'writingBooks:create',
  writingBooksRename: 'writingBooks:rename',
  writingBooksReorder: 'writingBooks:reorder',
  writingBooksRemove: 'writingBooks:remove',
  writingChaptersList: 'writingChapters:list',
  writingChaptersGet: 'writingChapters:get',
  writingChaptersCreate: 'writingChapters:create',
  writingChaptersRename: 'writingChapters:rename',
  writingChaptersReorder: 'writingChapters:reorder',
  writingChaptersRemove: 'writingChapters:remove',
  writingChaptersSave: 'writingChapters:save',
  writingChaptersSetStatus: 'writingChapters:setStatus',
  writingChaptersSetSeparators: 'writingChapters:setSeparators',
  writingChaptersSetNote: 'writingChapters:setNote',
  writingVersionsList: 'writingVersions:list',
  writingVersionsCreate: 'writingVersions:create',
  writingVersionsRestore: 'writingVersions:restore',
  writingIdeasList: 'writingIdeas:list',
  writingIdeasCreate: 'writingIdeas:create',
  writingIdeasUpdate: 'writingIdeas:update',
  writingIdeasSetStatus: 'writingIdeas:setStatus',
  writingIdeasRemove: 'writingIdeas:remove',
  writingMarginNotesList: 'writingMarginNotes:list',
  writingMarginNotesCreate: 'writingMarginNotes:create',
  writingMarginNotesUpdate: 'writingMarginNotes:update',
  writingMarginNotesRemove: 'writingMarginNotes:remove',
  writingLexiconList: 'writingLexicon:list',
  writingLexiconCreate: 'writingLexicon:create',
  writingLexiconUpdate: 'writingLexicon:update',
  writingLexiconRemove: 'writingLexicon:remove',
  writingExport: 'writing:export',
} as const;

/** Unión de todos los canales admitidos. */
export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

/** Los canales admitidos como array, para registrar y comparar. */
export const IPC_CHANNEL_LIST: readonly IpcChannel[] = Object.freeze(
  Object.values(IPC_CHANNELS),
);

const IPC_CHANNEL_SET: ReadonlySet<string> = new Set(IPC_CHANNEL_LIST);

/** Indica si un valor es un canal de la allowlist. */
export function isIpcChannel(value: unknown): value is IpcChannel {
  return typeof value === 'string' && IPC_CHANNEL_SET.has(value);
}
