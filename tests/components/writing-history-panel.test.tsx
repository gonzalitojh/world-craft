import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { createFormatters } from '@/renderer/i18n/formats';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  WritingHistoryPanel,
  type WritingHistoryPanelProps,
} from '@/renderer/writing/writing-history-panel';
import { ipcErr, ipcOk, type IpcResult } from '@/shared/contracts/result';
import type {
  WorldCraftWritingApi,
  WritingChapterVersionSummary,
  WritingVersionCreateResult,
  WritingVersionListInput,
  WritingVersionOrigin,
  WritingVersionRestoreResult,
} from '@/shared/contracts/writing';

const history = messages.writing.history;
const formats = createFormatters('es');

const WORLD_ID = '01900000-0000-7000-8000-000000000001';
const CHAPTER_ID = '01900000-0000-7000-8000-000000000002';
const CHAPTER_B = '01900000-0000-7000-8000-000000000003';
const VERSION_ID = '01900000-0000-7000-8000-000000000004';
const BASE_TIME = 1_760_000_000_000;
const DAY = 86_400_000;

beforeAll(() => {
  // jsdom no implementa los métodos modales del `<dialog>` nativo.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });

  return { promise, resolve };
}

function version(
  origin: WritingVersionOrigin,
  overrides: Partial<WritingChapterVersionSummary> = {},
): WritingChapterVersionSummary {
  return {
    id: VERSION_ID,
    chapterId: CHAPTER_ID,
    origin,
    label: origin === 'manual' ? 'Hito del faro' : null,
    textPreview: 'La marea baja dejó al descubierto el muelle.',
    createdAt: BASE_TIME,
    ...overrides,
  };
}

/** Subconjunto de la API de escritura que consume el historial. */
type HistoryApi = Pick<
  WorldCraftWritingApi,
  'listVersions' | 'createVersion' | 'restoreVersion'
>;

function installWritingApi(overrides: Partial<HistoryApi> = {}): HistoryApi {
  const writing: HistoryApi = {
    listVersions: async () =>
      ipcOk<readonly WritingChapterVersionSummary[]>([]),
    createVersion: async () =>
      ipcOk<WritingVersionCreateResult>({
        created: false,
        reason: 'not-found',
      }),
    restoreVersion: async () =>
      ipcOk<WritingVersionRestoreResult>({
        restored: false,
        reason: 'not-found',
      }),
    ...overrides,
  };

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { writing },
  });

  return writing;
}

function renderPanel(overrides: Partial<WritingHistoryPanelProps> = {}) {
  const onBeforeAction = vi.fn(async () => true);
  const onRestored = vi.fn();
  const onNotify = vi.fn();
  const props: WritingHistoryPanelProps = {
    worldId: WORLD_ID,
    chapterId: CHAPTER_ID,
    onBeforeAction,
    onRestored,
    onNotify,
    ...overrides,
  };

  const element = (next: WritingHistoryPanelProps) => (
    <I18nProvider locale="es">
      <WritingHistoryPanel {...next} />
    </I18nProvider>
  );

  const view = render(element(props));

  const rerenderWith = (next: Partial<WritingHistoryPanelProps>): void => {
    view.rerender(element({ ...props, ...next }));
  };

  return { ...view, rerenderWith, onBeforeAction, onRestored, onNotify };
}

async function openHistory(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.click(screen.getByRole('button', { name: /^Historial/ }));
}

describe('historial del capítulo', () => {
  it('lista las versiones con origen, etiqueta, fecha, vista previa y botón accesible', async () => {
    const user = userEvent.setup();
    const manual = version('manual', {
      id: 'v-manual',
      label: 'Hito del faro',
    });
    const auto = version('auto', {
      id: 'v-auto',
      textPreview: 'Primer borrador automático.',
      createdAt: BASE_TIME - DAY,
    });
    const restore = version('restore', {
      id: 'v-restore',
      textPreview: 'Antes de restaurar la escena.',
      createdAt: BASE_TIME - 2 * DAY,
    });
    const listVersions = vi.fn(async () => ipcOk([manual, auto, restore]));

    installWritingApi({ listVersions });
    renderPanel();
    await openHistory(user);

    expect(listVersions).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
      limit: 200,
    });
    expect(await screen.findByText(history.origins.manual)).toBeInTheDocument();
    expect(screen.getByText(history.origins.auto)).toBeInTheDocument();
    expect(screen.getByText(history.origins.restore)).toBeInTheDocument();
    expect(screen.getByText('Hito del faro')).toBeInTheDocument();
    expect(screen.getByText('Primer borrador automático.')).toBeInTheDocument();
    expect(
      screen.getByText('Antes de restaurar la escena.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('list', { name: history.listLabel }),
    ).toBeInTheDocument();

    const manualDate = formats.formatDateTime(manual.createdAt);

    expect(screen.getByText(manualDate)).toHaveAttribute(
      'datetime',
      new Date(manual.createdAt).toISOString(),
    );
    expect(
      screen.getByRole('button', {
        name: history.restoreNamed(manual.label, manualDate),
      }),
    ).toBeInTheDocument();
  });

  it('muestra el vacío cuando no hay versiones', async () => {
    const user = userEvent.setup();

    installWritingApi({
      listVersions: vi.fn(async () =>
        ipcOk<readonly WritingChapterVersionSummary[]>([]),
      ),
    });
    renderPanel();
    await openHistory(user);

    expect(await screen.findByText(history.empty)).toBeInTheDocument();
    expect(screen.getByText(history.emptyDescription)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: history.listLabel })).toBeNull();
  });

  it('muestra la carga mientras la lectura sigue pendiente y después la lista', async () => {
    const user = userEvent.setup();
    const pending =
      deferred<IpcResult<readonly WritingChapterVersionSummary[]>>();

    installWritingApi({ listVersions: vi.fn(() => pending.promise) });
    renderPanel();
    await openHistory(user);

    expect(screen.getByText(history.loading)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: history.listLabel })).toBeNull();

    await act(async () => {
      pending.resolve(ipcOk([version('manual')]));
    });

    expect(await screen.findByText('Hito del faro')).toBeInTheDocument();
  });

  it('si falla la carga muestra el error y el reintento vuelve a pedir la lista', async () => {
    const user = userEvent.setup();
    const listVersions = vi
      .fn()
      .mockResolvedValueOnce(ipcErr('INTERNAL_ERROR'))
      .mockResolvedValueOnce(ipcOk([version('manual')]));

    installWritingApi({ listVersions });
    renderPanel();
    await openHistory(user);

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(history.loadError);

    await user.click(
      within(alert).getByRole('button', { name: history.retry }),
    );

    expect(await screen.findByText('Hito del faro')).toBeInTheDocument();
    expect(listVersions).toHaveBeenCalledTimes(2);
  });

  it('al cambiar de capítulo recarga con el id nuevo y descarta la respuesta tardía', async () => {
    const user = userEvent.setup();
    const late = deferred<IpcResult<readonly WritingChapterVersionSummary[]>>();
    const oldVersion = version('manual', {
      id: 'v-old',
      label: 'Versión vieja',
      textPreview: 'Texto del capítulo viejo.',
    });
    const newVersion = version('auto', {
      id: 'v-new',
      chapterId: CHAPTER_B,
      textPreview: 'Texto del capítulo nuevo.',
    });
    const listVersions = vi.fn((input: WritingVersionListInput) =>
      input.chapterId === CHAPTER_ID
        ? late.promise
        : Promise.resolve(
            ipcOk<readonly WritingChapterVersionSummary[]>([newVersion]),
          ),
    );

    installWritingApi({ listVersions });
    const { rerenderWith } = renderPanel();

    await openHistory(user);
    await waitFor(() => {
      expect(listVersions).toHaveBeenCalledWith({
        worldId: WORLD_ID,
        chapterId: CHAPTER_ID,
        limit: 200,
      });
    });

    rerenderWith({ chapterId: CHAPTER_B });

    expect(
      await screen.findByText('Texto del capítulo nuevo.'),
    ).toBeInTheDocument();
    expect(listVersions).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      chapterId: CHAPTER_B,
      limit: 200,
    });

    await act(async () => {
      late.resolve(ipcOk([oldVersion]));
    });

    expect(screen.queryByText('Texto del capítulo viejo.')).toBeNull();
    expect(screen.queryByText('Versión vieja')).toBeNull();
  });

  it('guardar una versión manual fuerza el autoguardado, valida y la añade sin recargar', async () => {
    const user = userEvent.setup();
    const gate = deferred<boolean>();
    const onBeforeAction = vi.fn(() => gate.promise);
    const existing = version('auto', { id: 'v-auto' });
    const created = version('manual', { id: 'v-created', label: 'Hito nuevo' });
    const listVersions = vi.fn(async () =>
      ipcOk<readonly WritingChapterVersionSummary[]>([existing]),
    );
    const createVersion = vi.fn(async () =>
      ipcOk<WritingVersionCreateResult>({ created: true, version: created }),
    );

    installWritingApi({ listVersions, createVersion });
    const { onNotify } = renderPanel({ onBeforeAction });

    await openHistory(user);
    await screen.findByText(history.origins.auto);

    await user.click(screen.getByRole('button', { name: history.save }));

    expect(onBeforeAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();

    await act(async () => {
      gate.resolve(true);
    });

    const dialog = await screen.findByRole('dialog', {
      name: history.saveDialog.title,
    });

    await user.click(
      within(dialog).getByRole('button', { name: history.saveDialog.submit }),
    );

    expect(
      within(dialog).getByText(history.saveDialog.required),
    ).toBeInTheDocument();
    expect(createVersion).not.toHaveBeenCalled();

    await user.type(
      within(dialog).getByLabelText(new RegExp(history.saveDialog.label)),
      'Hito nuevo',
    );
    await user.click(
      within(dialog).getByRole('button', { name: history.saveDialog.submit }),
    );

    expect(createVersion).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
      label: 'Hito nuevo',
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(onNotify).toHaveBeenCalledWith(history.saveDialog.success);
    expect(screen.getByText('Hito nuevo')).toBeInTheDocument();

    // La respuesta ya trae el resumen: no se pide la lista otra vez mientras
    // el autoguardado sigue vaciando su cola.
    await act(async () => {
      await Promise.resolve();
    });
    expect(listVersions).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Hito nuevo')).toBeInTheDocument();
  });

  it('un doble envío de la versión no crea dos versiones', async () => {
    const user = userEvent.setup();
    const pending = deferred<IpcResult<WritingVersionCreateResult>>();
    const created = version('manual', { id: 'v-created', label: 'Hito único' });
    const createVersion = vi.fn(() => pending.promise);

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([version('auto')])),
      createVersion,
    });
    renderPanel();

    await openHistory(user);
    await screen.findByText(history.origins.auto);
    await user.click(screen.getByRole('button', { name: history.save }));

    const dialog = await screen.findByRole('dialog', {
      name: history.saveDialog.title,
    });

    await user.type(
      within(dialog).getByLabelText(new RegExp(history.saveDialog.label)),
      'Hito único',
    );

    const submit = within(dialog).getByRole('button', {
      name: history.saveDialog.submit,
    });

    // Dos clics en el mismo turno: React todavía no repintó el botón ocupado y
    // solo la guardia síncrona con ref evita la segunda petición.
    act(() => {
      submit.click();
      submit.click();
    });

    expect(createVersion).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve(ipcOk({ created: true, version: created }));
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(screen.getByText('Hito único')).toBeInTheDocument();
  });

  it('si se alcanza el límite manual muestra el aviso y no cierra el diálogo', async () => {
    const user = userEvent.setup();
    const createVersion = vi.fn(async () =>
      ipcOk<WritingVersionCreateResult>({
        created: false,
        reason: 'manual-limit',
      }),
    );

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([version('auto')])),
      createVersion,
    });
    renderPanel();
    await openHistory(user);
    await screen.findByText(history.origins.auto);

    await user.click(screen.getByRole('button', { name: history.save }));

    const dialog = await screen.findByRole('dialog', {
      name: history.saveDialog.title,
    });

    await user.type(
      within(dialog).getByLabelText(new RegExp(history.saveDialog.label)),
      'Hito',
    );
    await user.click(
      within(dialog).getByRole('button', { name: history.saveDialog.submit }),
    );

    expect(
      await within(dialog).findByText(history.saveDialog.limit),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('dialog', { name: history.saveDialog.title }),
    ).toBeInTheDocument();
  });

  it('no abre los diálogos si el autoguardado pendiente no se pudo guardar', async () => {
    const user = userEvent.setup();
    const onBeforeAction = vi.fn(async () => false);

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([version('manual')])),
    });
    const { onNotify } = renderPanel({ onBeforeAction });

    await openHistory(user);
    await screen.findByText(history.origins.manual);

    await user.click(screen.getByRole('button', { name: history.save }));

    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledWith(history.unsavedError);
    });
    expect(screen.queryByRole('dialog')).toBeNull();

    onNotify.mockClear();
    await user.click(
      screen.getByRole('button', { name: /^Restaurar la versión/ }),
    );

    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledWith(history.unsavedError);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('un error IPC al guardar la versión muestra el mensaje y conserva el diálogo', async () => {
    const user = userEvent.setup();

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([version('auto')])),
      createVersion: vi.fn(async () => ipcErr('INTERNAL_ERROR')),
    });
    renderPanel();
    await openHistory(user);
    await screen.findByText(history.origins.auto);

    await user.click(screen.getByRole('button', { name: history.save }));

    const dialog = await screen.findByRole('dialog', {
      name: history.saveDialog.title,
    });

    await user.type(
      within(dialog).getByLabelText(new RegExp(history.saveDialog.label)),
      'Hito',
    );
    await user.click(
      within(dialog).getByRole('button', { name: history.saveDialog.submit }),
    );

    expect(
      await within(dialog).findByText(history.saveDialog.error),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('dialog', { name: history.saveDialog.title }),
    ).toBeInTheDocument();
  });

  it('si el capítulo ya no existe al guardar muestra el aviso y conserva el diálogo', async () => {
    const user = userEvent.setup();

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([version('auto')])),
      createVersion: vi.fn(async () =>
        ipcOk<WritingVersionCreateResult>({
          created: false,
          reason: 'not-found',
        }),
      ),
    });
    renderPanel();
    await openHistory(user);
    await screen.findByText(history.origins.auto);

    await user.click(screen.getByRole('button', { name: history.save }));

    const dialog = await screen.findByRole('dialog', {
      name: history.saveDialog.title,
    });

    await user.type(
      within(dialog).getByLabelText(new RegExp(history.saveDialog.label)),
      'Hito',
    );
    await user.click(
      within(dialog).getByRole('button', { name: history.saveDialog.submit }),
    );

    expect(
      await within(dialog).findByText(history.saveDialog.missing),
    ).toBeInTheDocument();
  });

  it('cerrar y reabrir la sección vuelve a cargar el historial', async () => {
    const user = userEvent.setup();
    const listVersions = vi.fn(async () => ipcOk([version('manual')]));

    installWritingApi({ listVersions });
    renderPanel();

    await openHistory(user);
    await screen.findByText(history.origins.manual);
    expect(listVersions).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /^Historial/ }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /^Historial/ }),
      ).toHaveAttribute('aria-expanded', 'false');
    });

    await openHistory(user);
    await waitFor(() => {
      expect(listVersions).toHaveBeenCalledTimes(2);
    });
  });

  it('restaura con vista previa, confirmación y aviso a la vista', async () => {
    const user = userEvent.setup();
    const gate = deferred<boolean>();
    const onBeforeAction = vi.fn(() => gate.promise);
    const target = version('manual', {
      id: 'v-manual',
      label: 'Hito del faro',
    });
    const restoreVersion = vi.fn(async () =>
      ipcOk<WritingVersionRestoreResult>({ restored: true }),
    );

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([target])),
      restoreVersion,
    });
    const { onRestored, onNotify } = renderPanel({ onBeforeAction });

    await openHistory(user);

    const date = formats.formatDateTime(target.createdAt);
    const restoreButton = await screen.findByRole('button', {
      name: history.restoreNamed(target.label, date),
    });

    await user.click(restoreButton);

    expect(onBeforeAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();

    await act(async () => {
      gate.resolve(true);
    });

    const dialog = await screen.findByRole('dialog', {
      name: history.restoreDialog.title(date),
    });
    const preview = within(dialog).getByRole('region', {
      name: history.restoreDialog.previewLabel,
    });

    expect(preview).toHaveTextContent(target.textPreview);

    await user.click(
      within(dialog).getByRole('button', {
        name: history.restoreDialog.submit,
      }),
    );

    expect(restoreVersion).toHaveBeenCalledWith({
      worldId: WORLD_ID,
      chapterId: CHAPTER_ID,
      versionId: target.id,
    });
    await waitFor(() => {
      expect(onNotify).toHaveBeenCalledWith(history.restoreDialog.success);
      expect(onRestored).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    // El disparador no se deshabilita mientras espera el autoguardado: el
    // diálogo lo captura y devuelve el foco al cerrar.
    await waitFor(() => {
      expect(restoreButton).toHaveFocus();
    });
  });

  it('si el capítulo ya coincide con la versión no restaura ni avisa a la vista', async () => {
    const user = userEvent.setup();
    const target = version('manual', {
      id: 'v-manual',
      label: 'Hito del faro',
    });
    const restoreVersion = vi.fn(async () =>
      ipcOk<WritingVersionRestoreResult>({
        restored: false,
        reason: 'unchanged',
      }),
    );

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([target])),
      restoreVersion,
    });
    const { onRestored } = renderPanel();

    await openHistory(user);
    await user.click(
      await screen.findByRole('button', { name: /^Restaurar la versión/ }),
    );

    const dialog = await screen.findByRole('dialog');

    await user.click(
      within(dialog).getByRole('button', {
        name: history.restoreDialog.submit,
      }),
    );

    expect(
      await within(dialog).findByText(history.restoreDialog.unchanged),
    ).toBeInTheDocument();
    expect(onRestored).not.toHaveBeenCalled();
  });

  it('si la versión ya no existe al restaurar muestra el aviso y no avisa a la vista', async () => {
    const user = userEvent.setup();
    const target = version('manual', {
      id: 'v-manual',
      label: 'Hito del faro',
    });

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([target])),
      restoreVersion: vi.fn(async () =>
        ipcOk<WritingVersionRestoreResult>({
          restored: false,
          reason: 'not-found',
        }),
      ),
    });
    const { onRestored } = renderPanel();

    await openHistory(user);
    await user.click(
      await screen.findByRole('button', { name: /^Restaurar la versión/ }),
    );

    const dialog = await screen.findByRole('dialog');

    await user.click(
      within(dialog).getByRole('button', {
        name: history.restoreDialog.submit,
      }),
    );

    expect(
      await within(dialog).findByText(history.restoreDialog.missing),
    ).toBeInTheDocument();
    expect(onRestored).not.toHaveBeenCalled();
  });

  it('un error IPC al restaurar muestra el mensaje genérico', async () => {
    const user = userEvent.setup();
    const target = version('manual', {
      id: 'v-manual',
      label: 'Hito del faro',
    });

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([target])),
      restoreVersion: vi.fn(async () => ipcErr('INTERNAL_ERROR')),
    });
    renderPanel();

    await openHistory(user);
    await user.click(
      await screen.findByRole('button', { name: /^Restaurar la versión/ }),
    );

    const dialog = await screen.findByRole('dialog');

    await user.click(
      within(dialog).getByRole('button', {
        name: history.restoreDialog.submit,
      }),
    );

    expect(
      await within(dialog).findByText(history.restoreDialog.error),
    ).toBeInTheDocument();
  });

  it('disabled deshabilita guardar y restaurar', async () => {
    const user = userEvent.setup();

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([version('manual')])),
    });
    renderPanel({ disabled: true });
    await openHistory(user);
    await screen.findByText(history.origins.manual);

    expect(screen.getByRole('button', { name: history.save })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /^Restaurar la versión/ }),
    ).toBeDisabled();
  });

  it('no tiene violaciones críticas ni serias de axe con versiones', async () => {
    const user = userEvent.setup();

    installWritingApi({
      listVersions: vi.fn(async () =>
        ipcOk([
          version('manual', { id: 'v-manual', label: 'Hito del faro' }),
          version('auto', { id: 'v-auto', createdAt: BASE_TIME - DAY }),
        ]),
      ),
    });
    const { container } = renderPanel();

    await openHistory(user);
    await screen.findByText(history.origins.manual);

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking, JSON.stringify(blocking)).toEqual([]);
  });

  it('no tiene violaciones críticas ni serias de axe con el diálogo de restaurar abierto', async () => {
    const user = userEvent.setup();

    installWritingApi({
      listVersions: vi.fn(async () => ipcOk([version('manual')])),
    });
    const { container } = renderPanel();

    await openHistory(user);
    await user.click(
      await screen.findByRole('button', { name: /^Restaurar la versión/ }),
    );
    await screen.findByRole('dialog');

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking, JSON.stringify(blocking)).toEqual([]);
  });
});
