import type { ComponentProps } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { MapBackgroundDialog } from '@/renderer/components/maps/map-background-dialog';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import type { MapBackground } from '@/shared/maps/style';

const copy = messages.maps.editor.background;

beforeAll(() => {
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

const READY_BACKGROUND: MapBackground = {
  assetId: 'asset-1',
  bounds: {
    west: -3.70379,
    south: 40.41678,
    east: -3.5,
    north: 40.5,
  },
  opacity: 0.6,
};

function makeProps(
  overrides: Partial<ComponentProps<typeof MapBackgroundDialog>> = {},
): ComponentProps<typeof MapBackgroundDialog> {
  return {
    open: true,
    status: 'none',
    background: null,
    dataUrl: null,
    viewBounds: null,
    onClose: vi.fn(),
    onImport: vi.fn(async () => {}),
    onRemove: vi.fn(),
    onOpacity: vi.fn(),
    onBounds: vi.fn(),
    ...overrides,
  };
}

function renderDialog(
  overrides: Partial<ComponentProps<typeof MapBackgroundDialog>> = {},
) {
  const props = makeProps(overrides);

  render(
    <I18nProvider locale="es">
      <MapBackgroundDialog {...props} />
    </I18nProvider>,
  );

  return props;
}

describe('diálogo de fondo raster', () => {
  it('en el vacío explica el asset local y permite elegir una imagen', async () => {
    const user = userEvent.setup();
    const props = renderDialog();

    expect(
      screen.getByRole('dialog', { name: copy.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(copy.lead)).toBeInTheDocument();
    expect(screen.getByText(copy.emptyTitle)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: copy.choose }));
    expect(props.onImport).toHaveBeenCalledTimes(1);
  });

  it('con fondo muestra la vista previa, la opacidad y los límites', () => {
    renderDialog({
      status: 'ready',
      background: READY_BACKGROUND,
      dataUrl: 'data:image/webp;base64,AAAA',
    });

    expect(
      screen.getByRole('img', { name: copy.previewAlt }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(copy.opacityLabel)).toHaveValue('60');
    expect(screen.getByLabelText(copy.bounds.west)).toHaveValue(
      '-3,7037900',
    );
    expect(screen.getByLabelText(copy.bounds.south)).toHaveValue(
      '40,4167800',
    );
  });

  it('aplica la opacidad al mover el control', () => {
    const props = renderDialog({
      status: 'ready',
      background: READY_BACKGROUND,
      dataUrl: 'data:image/webp;base64,AAAA',
    });
    const slider = screen.getByLabelText(copy.opacityLabel);

    fireEvent.change(slider, { target: { value: '20' } });

    expect(props.onOpacity).toHaveBeenCalledWith(0.2);
  });

  it('aplica los límites con Intro y descarta valores inválidos', () => {
    const props = renderDialog({
      status: 'ready',
      background: READY_BACKGROUND,
      dataUrl: 'data:image/webp;base64,AAAA',
    });
    const west = screen.getByLabelText(copy.bounds.west);

    fireEvent.change(west, { target: { value: '-4,5' } });
    fireEvent.keyDown(west, { key: 'Enter' });

    expect(props.onBounds).toHaveBeenCalledWith({
      west: -4.5,
      south: 40.41678,
      east: -3.5,
      north: 40.5,
    });

    fireEvent.change(west, { target: { value: '200' } });
    fireEvent.keyDown(west, { key: 'Enter' });

    expect(props.onBounds).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toHaveTextContent(copy.invalidBounds);
  });

  it('usa la vista actual para rellenar los límites', async () => {
    const user = userEvent.setup();
    const props = renderDialog({
      status: 'ready',
      background: READY_BACKGROUND,
      dataUrl: 'data:image/webp;base64,AAAA',
      viewBounds: { west: -10, south: 35, east: 10, north: 45, zoom: 5 },
    });

    await user.click(screen.getByRole('button', { name: copy.useView }));

    expect(props.onBounds).toHaveBeenCalledWith({
      west: -10,
      south: 35,
      east: 10,
      north: 45,
    });
  });

  it('pide confirmación antes de quitar el fondo', async () => {
    const user = userEvent.setup();
    const props = renderDialog({
      status: 'ready',
      background: READY_BACKGROUND,
      dataUrl: 'data:image/webp;base64,AAAA',
    });

    await user.click(screen.getByRole('button', { name: copy.remove }));

    const confirm = screen.getByRole('dialog', {
      name: copy.removeDialog.title,
    });

    expect(
      within(confirm).getByText(copy.removeDialog.body),
    ).toBeInTheDocument();
    expect(props.onRemove).not.toHaveBeenCalled();

    await user.click(
      within(confirm).getByRole('button', {
        name: copy.removeDialog.confirm,
      }),
    );

    expect(props.onRemove).toHaveBeenCalledTimes(1);
  });

  it('explica el asset ausente y ofrece elegir otra imagen o quitarlo', async () => {
    const user = userEvent.setup();
    const props = renderDialog({
      status: 'missing',
      background: READY_BACKGROUND,
    });

    expect(screen.getByText(copy.missingTitle)).toBeInTheDocument();
    expect(screen.getByText(copy.missingDescription)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: copy.chooseOther }));
    expect(props.onImport).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: copy.removeReference }),
    );
    expect(
      screen.getByRole('dialog', { name: copy.removeDialog.title }),
    ).toBeInTheDocument();
  });

  it('muestra el error de render y permite reintentar', async () => {
    const user = userEvent.setup();
    const props = renderDialog({
      status: 'error',
      background: READY_BACKGROUND,
    });

    expect(screen.getByRole('alert')).toHaveTextContent(copy.renderError);

    await user.click(screen.getByRole('button', { name: copy.retry }));
    expect(props.onImport).toHaveBeenCalledTimes(1);
  });

  it('bloquea el cierre y los campos mientras carga', () => {
    renderDialog({
      status: 'loading',
      background: READY_BACKGROUND,
      dataUrl: 'data:image/webp;base64,AAAA',
    });

    const dialog = screen.getByRole('dialog', { name: copy.title });

    expect(dialog).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText(copy.loading)).toBeInTheDocument();
    for (const button of screen.getAllByRole('button', {
      name: messages.components.dialog.close,
    })) {
      expect(button).toBeDisabled();
    }
  });

  it('no tiene violaciones críticas con el fondo listo', async () => {
    const { container } = render(
      <I18nProvider locale="es">
        <MapBackgroundDialog
          {...makeProps({
            status: 'ready',
            background: READY_BACKGROUND,
            dataUrl: 'data:image/webp;base64,AAAA',
          })}
        />
      </I18nProvider>,
    );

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
