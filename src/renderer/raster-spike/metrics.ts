/**
 * Proyección del informe del benchmark a las filas del panel de métricas.
 *
 * Es una función pura: no formatea cifras ni decide textos (eso lo hace la
 * página con `messages` y `Intl`). Devuelve valores y el estado real de las
 * comprobaciones para que la UI nunca invente «Cumple» sin una medida.
 */
import type {
  BenchmarkCheck,
  BenchmarkMetricId,
  BenchmarkReport,
  BenchmarkSummary,
} from './benchmark';
import type { RasterEngineKind } from './contracts';

/** Estado visible de una fila de métricas. */
export type RasterMetricStatus = 'pass' | 'fail' | 'pending' | 'reference';

/** Identificador estable de fila. */
export type RasterMetricRowId =
  | 'reference'
  | 'load'
  | 'preview'
  | 'commit'
  | 'pan'
  | 'longTasks'
  | 'memory'
  | 'json'
  | 'undo'
  | 'png'
  | 'svg';

/** Fila del panel con sus valores numéricos. */
export interface RasterMetricRow {
  readonly id: RasterMetricRowId;
  readonly status: RasterMetricStatus;
  readonly values: readonly (number | null)[];
}

/** Orden canónico de las filas. */
export const RASTER_METRIC_ROW_ORDER: readonly RasterMetricRowId[] = [
  'reference',
  'load',
  'preview',
  'commit',
  'pan',
  'longTasks',
  'memory',
  'json',
  'undo',
  'png',
  'svg',
];

function findCheck(
  report: BenchmarkReport,
  id: BenchmarkMetricId,
  strategy: string | null = null,
): BenchmarkCheck | null {
  return (
    report.checks.find(
      (check) =>
        check.id === id && check.decisive && check.strategy === strategy,
    ) ?? null
  );
}

function combineStatus(
  checks: readonly (BenchmarkCheck | null)[],
  fallback: RasterMetricStatus = 'pending',
): RasterMetricStatus {
  const present = checks.filter(
    (check): check is BenchmarkCheck => check !== null,
  );
  const applicable = present.filter(
    (check) => check.status !== 'not-applicable',
  );

  if (applicable.length === 0) {
    return present.length === 0 ? fallback : 'reference';
  }

  if (applicable.some((check) => check.status === 'fail')) {
    return 'fail';
  }

  if (applicable.some((check) => check.status === 'missing')) {
    return 'pending';
  }

  if (applicable.some((check) => check.status === 'pass')) {
    return 'pass';
  }

  return 'pending';
}

function value(summary: BenchmarkSummary | null | undefined): number | null {
  return summary === null || summary === undefined ? null : summary.median;
}

function bestUndo(report: BenchmarkReport): number | null {
  const values = Object.values(report.aggregates.undo)
    .map((summary) => summary?.p95)
    .filter((entry): entry is number => typeof entry === 'number');

  return values.length === 0 ? null : Math.min(...values);
}

/** Filas del panel cuyo estado es `fail`. */
export function failedMetricRows(
  rows: readonly RasterMetricRow[],
): readonly RasterMetricRowId[] {
  return rows.filter((row) => row.status === 'fail').map((row) => row.id);
}

const LATENCY_ROW_IDS: ReadonlySet<RasterMetricRowId> = new Set([
  'preview',
  'commit',
  'pan',
  'longTasks',
]);

/** Indica si la fila mide latencia de frame o de tarea. */
export function isLatencyRow(id: RasterMetricRowId): boolean {
  return LATENCY_ROW_IDS.has(id);
}

/**
 * Modelo corto de un renderer ANGLE.
 *
 * El string completo de ANGLE ocupa media tabla y solo interesa en el JSON. De
 * `Qualcomm(R) Adreno(TM) X2-45 GPU (...)` se extrae `Adreno X2-45`; si no se
 * reconoce el modelo se devuelve `null` y la referencia omite el detalle.
 */
export function shortRenderer(
  renderer: string | null | undefined,
): string | null {
  if (typeof renderer !== 'string' || renderer.trim() === '') {
    return null;
  }

  const match =
    /Adreno(?:\(TM\))?\s+([A-Za-z0-9][A-Za-z0-9 .-]*?)(?:\s+GPU|\s*\(|,|\)|$)/i.exec(
      renderer,
    );
  const model = match?.[1]?.trim();

  return model === undefined || model.length === 0 ? null : `Adreno ${model}`;
}

/** Etiqueta corta de la fila de referencia, sin el renderer completo. */
export function referenceLabel(
  engine: RasterEngineKind,
  engineLabel: string,
  renderer: string | null | undefined,
  resolution: string,
): string {
  if (engine === 'canvas2d') {
    return `${engineLabel} · ${resolution}`;
  }

  const model = shortRenderer(renderer);

  return model === null
    ? `${engineLabel} · ANGLE · ${resolution}`
    : `${engineLabel} · ANGLE · ${model} · ${resolution}`;
}

/** Construye las once filas del contrato de métricas. */
export function buildRasterMetricRows(
  report: BenchmarkReport | null,
): readonly RasterMetricRow[] {
  if (report === null) {
    return RASTER_METRIC_ROW_ORDER.map((id) => ({
      id,
      status: id === 'reference' ? 'reference' : 'pending',
      values: [],
    }));
  }

  const load = report.aggregates.loads.find((entry) => entry.strokes === 5_000);
  const json = report.aggregates.json.find((entry) => entry.strokes === 2_000);
  const memory = report.aggregates.memory;

  return [
    { id: 'reference', status: 'reference', values: [] },
    {
      id: 'load',
      status: combineStatus([findCheck(report, 'load-5k')]),
      values: [value(load?.summary)],
    },
    {
      id: 'preview',
      status: combineStatus([findCheck(report, 'preview-p95')]),
      values: [
        report.aggregates.previewFrame?.p95 ?? null,
        report.aggregates.previewCpu?.p95 ?? null,
      ],
    },
    {
      id: 'commit',
      status: combineStatus([findCheck(report, 'commit-p95')]),
      values: [
        report.aggregates.commitFrame?.p95 ?? null,
        report.aggregates.commitCpu?.p95 ?? null,
      ],
    },
    {
      id: 'pan',
      status: combineStatus([
        findCheck(report, 'pan-p95'),
        findCheck(report, 'fps-target'),
      ]),
      values: [
        report.aggregates.pan?.p95Ms ?? null,
        report.aggregates.pan?.fps ?? null,
      ],
    },
    {
      id: 'longTasks',
      status: combineStatus([findCheck(report, 'long-tasks')]),
      values: [report.aggregates.longTasks],
    },
    {
      id: 'memory',
      status: combineStatus([
        findCheck(report, 'memory-peak'),
        findCheck(report, 'memory-incremental'),
      ]),
      values: [value(memory?.peak), value(memory?.incremental)],
    },
    {
      id: 'json',
      status: combineStatus([findCheck(report, 'json-2k')]),
      values: [value(json?.summary)],
    },
    {
      id: 'undo',
      status: combineStatus([findCheck(report, 'undo-p95')]),
      values: [bestUndo(report)],
    },
    {
      id: 'png',
      status: combineStatus([
        findCheck(report, 'png-1x'),
        findCheck(report, 'png-2x'),
        findCheck(report, 'png-4x'),
      ]),
      values: [
        value(report.aggregates.png['1x']),
        value(report.aggregates.png['2x']),
        value(report.aggregates.png['4x']),
      ],
    },
    {
      id: 'svg',
      status: combineStatus([findCheck(report, 'svg-budget')]),
      values: [value(report.aggregates.svg.bytes)],
    },
  ];
}

/** Estado del veredicto que muestra el pie del panel. */
export type RasterVerdict = 'go' | 'conditional-go' | 'no-go' | 'pending';

/** Veredicto visible a partir del informe. */
export function rasterVerdict(report: BenchmarkReport | null): RasterVerdict {
  if (report === null || report.verdict === 'incomplete') {
    return 'pending';
  }

  return report.verdict;
}
