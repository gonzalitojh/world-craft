/**
 * Mapa completo de handlers IPC.
 *
 * El objeto está tipado como `IpcHandlers`, así que añadir un canal a
 * `IPC_CHANNELS` sin atenderlo aquí rompe el typecheck.
 */
import { IPC_CHANNELS } from '../../../shared/contracts/channels';
import type { AssetsService } from '../../assets/service';
import type { DataService } from '../../data/service';
import { createUnavailableDataService } from '../../data/unavailable';
import type { EntitiesService } from '../../entities/service';
import type { EntityTypesService } from '../../entity-types/service';
import type { MapAssetsService } from '../../map-assets/service';
import { createUnavailableMapAssetsService } from '../../map-assets/service';
import type { MapsService } from '../../maps/service';
import { createUnavailableMapsService } from '../../maps/service';
import type { MapBackgroundService } from '../../maps/background';
import type { MapExportService } from '../../maps/export';
import type { MapImportService } from '../../maps/import-geojson';
import type { PreferencesService } from '../../preferences/service';
import type { RelationsService } from '../../relations/service';
import type { SearchService } from '../../search/service';
import type { TransferCoordinator } from '../../transfer/coordinator';
import type { TrashService } from '../../trash/service';
import type { UpdatesService } from '../../updates/service';
import type { VersionsService } from '../../versions/service';
import type { WorldsService } from '../../worlds/service';
import type { WritingExportService } from '../../writing/export';
import type { WorldLexicon } from '../../writing/lexicon';
import {
  createUnavailableWritingService,
  type WritingService,
} from '../../writing/service';
import type { IpcHandlers } from '../registry';
import { createAssetIpcHandlers } from './assets';
import { createDataIpcHandlers } from './data';
import { createEntityIpcHandlers } from './entities';
import { createEntityTypeIpcHandlers } from './entity-types';
import { createMapAssetsIpcHandlers } from './map-assets';
import { createMapsIpcHandlers } from './maps';
import { createPreferencesIpcHandlers } from './preferences';
import { createRelationIpcHandlers } from './relations';
import { createSearchIpcHandlers } from './search';
import { createShellOpenExternalHandler } from './shell';
import { createTransferIpcHandlers } from './transfer';
import { createTrashIpcHandlers } from './trash';
import { createUpdateIpcHandlers } from './updates';
import { createVersionsIpcHandlers } from './versions';
import { createWorldIpcHandlers } from './worlds';
import { createWritingIpcHandlers } from './writing';

/** Dependencias externas que los handlers necesitan del proceso principal. */
export interface IpcDependencies {
  readonly openExternal: (url: string) => Promise<void>;
  readonly updates: UpdatesService;
  readonly preferences: PreferencesService;
  readonly worlds: WorldsService;
  readonly entityTypes: EntityTypesService;
  readonly entities: EntitiesService;
  readonly relations: RelationsService;
  /** Si falta, se usa el servicio inerte de modo seguro. */
  readonly maps?: MapsService;
  /** Exportación local con diálogo nativo; si falta, canal inerte. */
  readonly mapExport?: MapExportService;
  /** Importación GeoJSON con diálogo nativo; si falta, canal inerte. */
  readonly mapImport?: MapImportService;
  /** Fondo raster con diálogo nativo; si falta, canal inerte. */
  readonly mapBackground?: MapBackgroundService;
  /** Catálogo de assets de mapas; si falta, servicio inerte. */
  readonly mapAssets?: MapAssetsService;
  /** Selector nativo de PNG/SVG de mapas; si falta, el import se cancela. */
  readonly pickMapAssets?: () => Promise<readonly string[]>;
  readonly search: SearchService;
  readonly assets: AssetsService;
  readonly trash: TrashService;
  readonly versions: VersionsService;
  readonly transfer: TransferCoordinator;
  /** Si faltan, se usan los servicios inertes de modo seguro. */
  readonly writing?: WritingService;
  /** Léxico del mundo aplicado al corrector; si falta, no se sincroniza. */
  readonly writingLexicon?: WorldLexicon;
  /** Exportación del manuscrito con diálogo nativo; si falta, canal inerte. */
  readonly writingExport?: WritingExportService;
  readonly data?: DataService;
  readonly pickImages: () => Promise<readonly string[]>;
}

/** Construye el mapa de handlers con las dependencias del proceso principal. */
export function createIpcHandlers(dependencies: IpcDependencies): IpcHandlers {
  return {
    [IPC_CHANNELS.shellOpenExternal]:
      createShellOpenExternalHandler(dependencies),
    ...createUpdateIpcHandlers(dependencies.updates),
    ...createPreferencesIpcHandlers(dependencies.preferences),
    ...createWorldIpcHandlers(dependencies.worlds),
    ...createEntityTypeIpcHandlers(dependencies.entityTypes),
    ...createEntityIpcHandlers(dependencies.entities),
    ...createRelationIpcHandlers(dependencies.relations),
    ...createMapsIpcHandlers(
      dependencies.maps ?? createUnavailableMapsService(),
      {
        ...(dependencies.mapExport === undefined
          ? {}
          : { exportService: dependencies.mapExport }),
        ...(dependencies.mapImport === undefined
          ? {}
          : { importService: dependencies.mapImport }),
        ...(dependencies.mapBackground === undefined
          ? {}
          : { backgroundService: dependencies.mapBackground }),
      },
    ),
    ...createMapAssetsIpcHandlers({
      service: dependencies.mapAssets ?? createUnavailableMapAssetsService(),
      pickFiles: dependencies.pickMapAssets ?? (async () => []),
    }),
    ...createSearchIpcHandlers(dependencies.search),
    ...createTrashIpcHandlers(dependencies.trash),
    ...createVersionsIpcHandlers(dependencies.versions),
    ...createWritingIpcHandlers(
      dependencies.writing ?? createUnavailableWritingService(),
      dependencies.writingLexicon,
      dependencies.writingExport === undefined
        ? {}
        : { exportService: dependencies.writingExport },
    ),
    ...createAssetIpcHandlers({
      service: dependencies.assets,
      pickImages: dependencies.pickImages,
    }),
    ...createTransferIpcHandlers(dependencies.transfer),
    ...createDataIpcHandlers(
      dependencies.data ?? createUnavailableDataService(),
    ),
  };
}
