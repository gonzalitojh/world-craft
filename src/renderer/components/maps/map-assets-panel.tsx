/**
 * Biblioteca de assets del editor raster (#465).
 *
 * Panel flotante y plegable sobre el lienzo: lista los assets del mundo,
 * filtra por categoría, importa desde el diálogo nativo del proceso principal
 * y edita nombre, categoría y punto de anclaje del asset seleccionado. No
 * modifica el documento del mapa: solo publica la selección al padre con
 * `onSelectAsset`, que decide qué herramienta la usa.
 *
 * Las miniaturas se sirven con `wc-asset://` a partir de su ID. Si no hay
 * miniatura o la imagen falla, se pinta un marcador SVG estable y el ID fallido
 * se recuerda para no reintentar en bucle. Los estados y contadores siempre
 * llevan texto o atributos ARIA: nunca dependen solo del color.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';

import {
  MAP_ASSET_CATEGORIES,
  MAP_ASSET_NAME_MAX_LENGTH,
  MAP_ASSET_PIVOT_MAX,
  MAP_ASSET_PIVOT_MIN,
  isMapAssetCategory,
  type MapAssetCategory,
  type MapAssetPivot,
  type MapAssetSummary,
} from '../../../shared/contracts/map-assets';
import { useI18n } from '../../i18n/provider';
import { assetUrl } from '../../lib/asset-url';
import { Button } from '../button';
import { Dialog } from '../dialog';
import { IconButton } from '../icon-button';
import { SelectField } from '../select-field';
import { TextField } from '../text-field';

export interface MapAssetsPanelProps {
  readonly worldId: string;
  readonly selectedAssetId: string | null;
  readonly onSelectAsset: (asset: MapAssetSummary | null) => void;
  /**
   * Cierra el cajón que contiene el panel. Cuando se pasa, el cuerpo queda
   * siempre desplegado y el botón de la cabecera cierra el cajón completo en
   * lugar de plegar solo la lista.
   */
  readonly onClose?: () => void;
}

/** Filtro activo: una categoría concreta o todas. */
type AssetFilter = 'all' | MapAssetCategory;

/** Estado de carga de la lista de assets. */
type AssetsState = 'loading' | 'ready' | 'error' | 'unavailable';

/** Última respuesta válida del catálogo, atada al mundo y a la revisión. */
interface AssetsSnapshot {
  readonly worldId: string;
  readonly revision: number;
  readonly state: 'ready' | 'error';
  readonly assets: readonly MapAssetSummary[];
}

/** Campos editables que se envían al servicio de assets. */
interface AssetUpdatePatch {
  readonly name?: string;
  readonly category?: MapAssetCategory;
  readonly pivot?: MapAssetPivot;
}

/** Porcentaje entero para posiciones CSS y textos de valor. */
function pivotPercent(value: number): number {
  return Math.round(value * 100);
}

function ChevronIcon({ open }: { readonly open: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      <path d={open ? 'm5 12.5 5-5 5 5' : 'm5 7.5 5 5 5-5'} />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      focusable="false"
    >
      <path d="M5 5l10 10M15 5 5 15" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      <path d="M4 5.5h12M8 5.5V4h4v1.5M5.5 5.5l.8 11h7.4l.8-11" />
      <path d="M8.5 8.5v5M11.5 8.5v5" />
    </svg>
  );
}

/**
 * Marcador estable cuando no hay miniatura o la imagen falló.
 *
 * Nunca se reintenta: sustituye a la imagen, no se superpone a ella.
 */
function AssetFallback() {
  return (
    <svg
      className="wc-raster-editor__asset-fallback"
      data-asset-fallback="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2.8" y="3.6" width="14.4" height="12.8" rx="1.4" />
      <circle cx="7.4" cy="8" r="1.4" />
      <path d="m3.6 14.4 3.8-3.8 2.6 2.6 2.8-3 3.6 4.2" />
    </svg>
  );
}

/**
 * Marcador del punto de anclaje sobre una vista previa.
 *
 * Se posiciona con `left`/`top` en porcentaje y el propio CSS lo centra con
 * `transform`, de modo que el mismo estilo sirve en el panel y en el chip de
 * la barra de herramientas.
 */
function PivotMarker({ pivot }: { readonly pivot: MapAssetPivot }) {
  return (
    <span
      className="wc-raster-editor__asset-pivot-marker"
      data-pivot-marker="true"
      aria-hidden="true"
      style={{
        left: `${pivotPercent(pivot.x)}%`,
        top: `${pivotPercent(pivot.y)}%`,
      }}
    />
  );
}

export function MapAssetsPanel({
  worldId,
  selectedAssetId,
  onSelectAsset,
  onClose,
}: MapAssetsPanelProps) {
  const { messages, formats } = useI18n();
  const copy = messages.maps.raster.assets;
  const bodyId = useId();
  const importHintId = useId();
  const embedded = onClose !== undefined;
  const [open, setOpen] = useState(true);
  // Embebido en un cajón, el panel no se pliega por dentro: el botón de la
  // cabecera cierra el cajón entero y su desmontaje libera el espacio.
  const bodyOpen = embedded || open;
  const [revision, setRevision] = useState(0);
  const [assetsSnapshot, setAssetsSnapshot] = useState<AssetsSnapshot | null>(
    null,
  );
  const [filter, setFilter] = useState<AssetFilter>('all');
  const [importing, setImporting] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [failedThumbs, setFailedThumbs] = useState<ReadonlySet<string>>(
    new Set<string>(),
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<MapAssetSummary | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [nameDraft, setNameDraft] = useState<{
    readonly source: string;
    readonly text: string;
  } | null>(null);
  const [nameErrorSource, setNameErrorSource] = useState<string | null>(null);
  const [pivotDraft, setPivotDraft] = useState<{
    readonly source: string;
    readonly x: number;
    readonly y: number;
  } | null>(null);
  const selectedIdRef = useRef<string | null>(selectedAssetId);
  const pivotCommitRef = useRef<string | null>(null);

  // El ref espeja la selección vigente para que una respuesta tardía no vuelva
  // a seleccionar un asset que el usuario ya cambió.
  useEffect(() => {
    selectedIdRef.current = selectedAssetId;
  }, [selectedAssetId]);

  const announce = useCallback((message: string): void => {
    // Dos mensajes iguales seguidos seguirían siendo válidos; se limpia antes
    // para que la región viva vuelva a leer el cambio.
    setAnnouncement('');
    window.requestAnimationFrame(() => {
      setAnnouncement(message);
    });
  }, []);

  // La lista se recarga al montar, al cambiar de mundo y tras importar o
  // reintentar (revision). Un cierre del efecto marca la respuesta como
  // obsoleta y descarta su resultado. El estado se deriva de la última
  // instantánea: nunca se escribe de forma síncrona dentro del efecto.
  useEffect(() => {
    const api = window.worldCraft?.mapAssets;

    if (api === undefined) {
      return;
    }

    let cancelled = false;

    void api
      .list(worldId)
      .then((result) => {
        if (cancelled) {
          return;
        }

        setAssetsSnapshot({
          worldId,
          revision,
          state: result.ok ? 'ready' : 'error',
          assets: result.ok ? result.data : [],
        });
      })
      .catch(() => {
        if (!cancelled) {
          setAssetsSnapshot({ worldId, revision, state: 'error', assets: [] });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [worldId, revision]);

  // Mientras se recarga se mantiene la lista anterior del mismo mundo; el
  // estado vuelve a «cargando» solo hasta que llega la respuesta nueva.
  const currentSnapshot =
    assetsSnapshot !== null && assetsSnapshot.worldId === worldId
      ? assetsSnapshot
      : null;
  const assets = currentSnapshot?.assets ?? [];
  const state: AssetsState =
    window.worldCraft?.mapAssets === undefined
      ? 'unavailable'
      : currentSnapshot === null
        ? 'loading'
        : currentSnapshot.revision === revision
          ? currentSnapshot.state
          : 'loading';
  const selected = assets.find((asset) => asset.id === selectedAssetId) ?? null;
  const filtered =
    filter === 'all'
      ? assets
      : assets.filter((asset) => asset.category === filter);
  const editorBusy = selected !== null && pendingId === selected.id;

  const markThumbFailed = useCallback((assetId: string): void => {
    setFailedThumbs((current) => {
      if (current.has(assetId)) {
        return current;
      }

      const next = new Set(current);

      next.add(assetId);

      return next;
    });
  }, []);

  /** Aplica un cambio local a la lista de la instantánea vigente. */
  const updateSnapshotAssets = useCallback(
    (
      update: (
        assets: readonly MapAssetSummary[],
      ) => readonly MapAssetSummary[],
    ): void => {
      setAssetsSnapshot((current) =>
        current === null || current.worldId !== worldId
          ? current
          : { ...current, assets: update(current.assets) },
      );
    },
    [worldId],
  );

  const renderThumb = (
    asset: MapAssetSummary,
    className: string,
    objectPosition?: string,
  ) => {
    const thumbnailId = asset.thumbnailAssetId;
    const showImage = thumbnailId !== null && !failedThumbs.has(thumbnailId);

    if (!showImage || thumbnailId === null) {
      return <AssetFallback />;
    }

    return (
      <img
        className={className}
        src={assetUrl(thumbnailId, 'thumb')}
        alt=""
        loading="lazy"
        decoding="async"
        style={objectPosition === undefined ? undefined : { objectPosition }}
        onError={() => {
          markThumbFailed(thumbnailId);
        }}
      />
    );
  };

  const handleImport = (): void => {
    const api = window.worldCraft?.mapAssets;

    if (api === undefined || filter === 'all' || importing) {
      return;
    }

    setImporting(true);
    setActionError(null);
    void api
      .import({ worldId, category: filter })
      .then((result) => {
        setImporting(false);

        if (!result.ok) {
          setActionError(copy.importError);

          return;
        }

        if (result.data.status === 'cancelled') {
          return;
        }

        const asset = result.data.asset;

        onSelectAsset(asset);
        // La miniatura nueva se ve al instante; el relistado confirma el
        // resto del catálogo (una importación múltiple crea varios).
        updateSnapshotAssets((current) => [
          asset,
          ...current.filter((entry) => entry.id !== asset.id),
        ]);
        announce(copy.announcedImported(asset.name));
        setRevision((current) => current + 1);
      })
      .catch(() => {
        setImporting(false);
        setActionError(copy.importError);
      });
  };

  const runUpdate = (asset: MapAssetSummary, patch: AssetUpdatePatch): void => {
    const api = window.worldCraft?.mapAssets;

    if (api === undefined) {
      return;
    }

    setPendingId(asset.id);
    setActionError(null);
    void api
      .update({ worldId, id: asset.id, ...patch })
      .then((result) => {
        setPendingId(null);

        if (!result.ok) {
          // Un fallo no debe bloquear un reintento del mismo anclaje.
          pivotCommitRef.current = null;
          setActionError(copy.updateError);

          return;
        }

        if (result.data.status === 'not-found') {
          updateSnapshotAssets((current) =>
            current.filter((entry) => entry.id !== asset.id),
          );

          if (selectedIdRef.current === asset.id) {
            onSelectAsset(null);
          }

          return;
        }

        const updated = result.data.asset;

        updateSnapshotAssets((current) =>
          current.map((entry) => (entry.id === updated.id ? updated : entry)),
        );

        if (selectedIdRef.current === updated.id) {
          onSelectAsset(updated);
        }

        announce(copy.announcedUpdated(updated.name));
      })
      .catch(() => {
        pivotCommitRef.current = null;
        setPendingId(null);
        setActionError(copy.updateError);
      });
  };

  const confirmDelete = (): void => {
    const api = window.worldCraft?.mapAssets;
    const target = deleteTarget;

    if (api === undefined || target === null || deleting) {
      return;
    }

    setDeleting(true);
    setDeleteError(null);
    void api
      .delete({ worldId, id: target.id })
      .then((result) => {
        setDeleting(false);

        if (!result.ok) {
          setDeleteError(copy.deleteError);

          return;
        }

        updateSnapshotAssets((current) =>
          current.filter((entry) => entry.id !== target.id),
        );
        setDeleteTarget(null);

        if (selectedIdRef.current === target.id) {
          onSelectAsset(null);
        }

        announce(copy.announcedDeleted(target.name));
      })
      .catch(() => {
        setDeleting(false);
        setDeleteError(copy.deleteError);
      });
  };

  // Borradores del editor: solo aplican al asset que los originó. Si la
  // selección o la lista cambian, se vuelve al valor persistido.
  const nameText =
    selected !== null && nameDraft !== null && nameDraft.source === selected.id
      ? nameDraft.text
      : (selected?.name ?? '');
  const nameError =
    selected !== null && nameErrorSource === selected.id
      ? copy.nameRequired
      : undefined;
  const pivot: MapAssetPivot =
    selected !== null &&
    pivotDraft !== null &&
    pivotDraft.source === selected.id
      ? { x: pivotDraft.x, y: pivotDraft.y }
      : (selected?.pivot ?? { x: 0.5, y: 0.5 });

  const commitName = (): void => {
    if (
      selected === null ||
      nameDraft === null ||
      nameDraft.source !== selected.id
    ) {
      return;
    }

    const trimmed = nameDraft.text.trim();

    if (trimmed.length === 0) {
      setNameErrorSource(selected.id);

      return;
    }

    setNameErrorSource(null);
    setNameDraft(null);

    if (trimmed !== selected.name) {
      runUpdate(selected, { name: trimmed });
    }
  };

  const updatePivotDraft = (axis: 'x' | 'y', value: number): void => {
    if (selected === null) {
      return;
    }

    setPivotDraft({
      source: selected.id,
      x: axis === 'x' ? value : pivot.x,
      y: axis === 'y' ? value : pivot.y,
    });
  };

  const commitPivot = (): void => {
    if (
      selected === null ||
      pivotDraft === null ||
      pivotDraft.source !== selected.id
    ) {
      return;
    }

    const { x, y } = pivotDraft;

    if (x === selected.pivot.x && y === selected.pivot.y) {
      setPivotDraft(null);

      return;
    }

    // `pointerup` y `blur` llegan seguidos por el mismo gesto: la firma evita
    // enviar dos veces el mismo anclaje mientras la respuesta está en vuelo.
    const signature = `${selected.id}:${x}:${y}`;

    if (pivotCommitRef.current === signature) {
      return;
    }

    pivotCommitRef.current = signature;
    runUpdate(selected, { pivot: { x, y } });
  };

  const filterOptions: readonly {
    readonly value: AssetFilter;
    readonly label: string;
    readonly count: number;
  }[] = [
    { value: 'all', label: copy.filters.all, count: assets.length },
    ...MAP_ASSET_CATEGORIES.map((category) => ({
      value: category,
      label: copy.categories[category],
      count: assets.filter((asset) => asset.category === category).length,
    })),
  ];

  return (
    <aside
      className="wc-raster-editor__assets"
      aria-label={copy.panelLabel}
      data-assets-panel="true"
      data-assets-open={bodyOpen ? 'true' : 'false'}
      data-assets-embedded={embedded ? 'true' : undefined}
      data-assets-state={state}
    >
      <div className="wc-raster-editor__assets-heading">
        {embedded ? (
          <h4 className="wc-raster-editor__assets-title">{copy.title}</h4>
        ) : (
          <h3 className="wc-raster-editor__assets-title">{copy.title}</h3>
        )}
        <p className="wc-raster-editor__assets-count">
          {copy.count(
            formats.formatNumber(filtered.length),
            formats.formatNumber(assets.length),
          )}
        </p>
        <IconButton
          size="sm"
          label={bodyOpen ? copy.collapse : copy.expand}
          tooltip={bodyOpen ? copy.collapse : copy.expand}
          icon={embedded ? <CloseIcon /> : <ChevronIcon open={open} />}
          aria-expanded={bodyOpen}
          aria-controls={bodyId}
          data-assets-action={embedded ? 'close' : 'toggle'}
          onClick={() => {
            if (onClose !== undefined) {
              onClose();
              return;
            }

            setOpen((current) => !current);
          }}
        />
      </div>

      {bodyOpen ? (
        <div className="wc-raster-editor__assets-body" id={bodyId}>
          <div
            className="wc-raster-editor__asset-filters"
            role="group"
            aria-label={copy.filterGroup}
          >
            {filterOptions.map((option) => (
              <Button
                key={option.value}
                variant={filter === option.value ? 'secondary' : 'ghost'}
                size="sm"
                className="wc-raster-editor__asset-filter"
                aria-pressed={filter === option.value}
                aria-label={`${option.label} (${formats.formatNumber(option.count)})`}
                data-asset-filter={option.value}
                onClick={() => {
                  setFilter(option.value);
                }}
              >
                {option.label}
                <span
                  className="wc-raster-editor__asset-filter-count"
                  aria-hidden="true"
                >
                  {formats.formatNumber(option.count)}
                </span>
              </Button>
            ))}
          </div>

          <div className="wc-raster-editor__assets-actions">
            <Button
              variant="secondary"
              size="sm"
              loading={importing}
              disabled={filter === 'all' || state === 'unavailable'}
              aria-describedby={filter === 'all' ? importHintId : undefined}
              data-asset-action="import"
              onClick={handleImport}
            >
              {importing ? copy.importing : copy.import}
            </Button>
            {filter === 'all' ? (
              <p className="wc-raster-editor__assets-hint" id={importHintId}>
                {copy.importHint}
              </p>
            ) : null}
          </div>

          {actionError === null ? null : (
            <p className="wc-raster-editor__assets-error" role="alert">
              {actionError}
            </p>
          )}

          {state === 'unavailable' ? (
            <p className="wc-raster-editor__assets-hint">{copy.unavailable}</p>
          ) : state === 'loading' && assets.length === 0 ? (
            <p className="wc-raster-editor__assets-hint">{copy.loading}</p>
          ) : state === 'error' ? (
            <div className="wc-raster-editor__assets-error-block">
              <p className="wc-raster-editor__assets-error" role="alert">
                {copy.loadError}
              </p>
              <Button
                variant="ghost"
                size="sm"
                data-asset-action="retry"
                onClick={() => {
                  setRevision((current) => current + 1);
                }}
              >
                {copy.retry}
              </Button>
            </div>
          ) : assets.length === 0 ? (
            <p className="wc-raster-editor__assets-hint">{copy.empty}</p>
          ) : filtered.length === 0 ? (
            <p className="wc-raster-editor__assets-hint">
              {copy.emptyFiltered}
            </p>
          ) : (
            <ul
              className="wc-raster-editor__asset-list"
              aria-label={copy.listLabel}
            >
              {filtered.map((asset) => {
                const isSelected = asset.id === selectedAssetId;

                return (
                  <li
                    key={asset.id}
                    className="wc-raster-editor__asset"
                    data-asset-id={asset.id}
                    data-category={asset.category}
                    data-selected={isSelected ? 'true' : 'false'}
                  >
                    <button
                      type="button"
                      className="wc-raster-editor__asset-select"
                      aria-pressed={isSelected}
                      aria-label={
                        isSelected
                          ? copy.deselectNamed(asset.name)
                          : copy.selectNamed(asset.name)
                      }
                      onClick={() => {
                        onSelectAsset(isSelected ? null : asset);
                      }}
                    >
                      <span className="wc-raster-editor__asset-thumb">
                        {renderThumb(
                          asset,
                          'wc-raster-editor__asset-thumb-image',
                        )}
                      </span>
                      <span className="wc-raster-editor__asset-info">
                        <span className="wc-raster-editor__asset-name">
                          {asset.name}
                        </span>
                        <span className="wc-raster-editor__asset-category">
                          {copy.categories[asset.category]}
                        </span>
                      </span>
                    </button>
                    <IconButton
                      size="sm"
                      label={copy.deleteNamed(asset.name)}
                      tooltip={copy.deleteNamed(asset.name)}
                      icon={<TrashIcon />}
                      disabled={pendingId !== null || deleting}
                      data-asset-action="delete"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(asset);
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          )}

          {selected === null ? null : (
            <div
              className="wc-raster-editor__asset-editor"
              aria-busy={editorBusy ? true : undefined}
              data-asset-editor={selected.id}
            >
              <h4 className="wc-raster-editor__asset-editor-title">
                {copy.editorTitle}
              </h4>

              <div className="wc-raster-editor__asset-preview">
                {renderThumb(
                  selected,
                  'wc-raster-editor__asset-preview-image',
                  `${pivotPercent(pivot.x)}% ${pivotPercent(pivot.y)}%`,
                )}
                <PivotMarker pivot={pivot} />
                {selected.thumbnailAssetId === null ||
                failedThumbs.has(selected.thumbnailAssetId) ? (
                  <span className="wc-visually-hidden">{copy.fallback}</span>
                ) : null}
              </div>

              <TextField
                label={copy.nameLabel}
                value={nameText}
                maxLength={MAP_ASSET_NAME_MAX_LENGTH}
                error={nameError}
                disabled={editorBusy}
                onChange={(event) => {
                  setNameDraft({
                    source: selected.id,
                    text: event.target.value,
                  });

                  if (event.target.value.trim().length > 0) {
                    setNameErrorSource(null);
                  }
                }}
                onBlur={commitName}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commitName();
                  }
                }}
              />

              <SelectField
                label={copy.categoryLabel}
                value={selected.category}
                options={MAP_ASSET_CATEGORIES.map((category) => ({
                  value: category,
                  label: copy.categories[category],
                }))}
                disabled={editorBusy}
                onChange={(event) => {
                  const value = event.target.value;

                  if (isMapAssetCategory(value)) {
                    runUpdate(selected, { category: value });
                  }
                }}
              />

              <fieldset className="wc-raster-editor__asset-pivot">
                <legend className="wc-raster-editor__asset-pivot-title">
                  {copy.pivotLabel}
                </legend>
                <label className="wc-raster-editor__asset-pivot-row">
                  <span>{copy.pivotXLabel}</span>
                  <input
                    type="range"
                    min={MAP_ASSET_PIVOT_MIN}
                    max={MAP_ASSET_PIVOT_MAX}
                    step={0.01}
                    value={pivot.x}
                    aria-label={copy.pivotXLabel}
                    aria-valuetext={copy.pivotValue(
                      formats.formatNumber(pivotPercent(pivot.x)),
                    )}
                    data-asset-pivot="x"
                    disabled={editorBusy}
                    onChange={(event) => {
                      updatePivotDraft('x', Number(event.target.value));
                    }}
                    onPointerUp={commitPivot}
                    onBlur={commitPivot}
                  />
                  <span
                    className="wc-raster-editor__asset-pivot-value"
                    aria-hidden="true"
                  >
                    {copy.pivotValue(
                      formats.formatNumber(pivotPercent(pivot.x)),
                    )}
                  </span>
                </label>
                <label className="wc-raster-editor__asset-pivot-row">
                  <span>{copy.pivotYLabel}</span>
                  <input
                    type="range"
                    min={MAP_ASSET_PIVOT_MIN}
                    max={MAP_ASSET_PIVOT_MAX}
                    step={0.01}
                    value={pivot.y}
                    aria-label={copy.pivotYLabel}
                    aria-valuetext={copy.pivotValue(
                      formats.formatNumber(pivotPercent(pivot.y)),
                    )}
                    data-asset-pivot="y"
                    disabled={editorBusy}
                    onChange={(event) => {
                      updatePivotDraft('y', Number(event.target.value));
                    }}
                    onPointerUp={commitPivot}
                    onBlur={commitPivot}
                  />
                  <span
                    className="wc-raster-editor__asset-pivot-value"
                    aria-hidden="true"
                  >
                    {copy.pivotValue(
                      formats.formatNumber(pivotPercent(pivot.y)),
                    )}
                  </span>
                </label>
                <p className="wc-raster-editor__assets-hint">
                  {copy.pivotHint}
                </p>
              </fieldset>
            </div>
          )}

          <p
            className="wc-visually-hidden"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {announcement}
          </p>
        </div>
      ) : null}

      {deleteTarget === null ? null : (
        <Dialog
          open
          onClose={() => {
            if (!deleting) {
              setDeleteTarget(null);
              setDeleteError(null);
            }
          }}
          title={copy.deleteTitle(deleteTarget.name)}
          dismissible={!deleting}
          busy={deleting}
          actions={
            <>
              <Button
                variant="ghost"
                disabled={deleting}
                data-autofocus="true"
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError(null);
                }}
              >
                {copy.deleteCancel}
              </Button>
              <Button
                variant="danger"
                loading={deleting}
                onClick={confirmDelete}
              >
                {deleting ? copy.deleting : copy.deleteSubmit}
              </Button>
            </>
          }
        >
          <p>{copy.deleteBody}</p>
          {deleteError === null ? null : (
            <p className="wc-raster-editor__assets-error" role="alert">
              {deleteError}
            </p>
          )}
        </Dialog>
      )}
    </aside>
  );
}
