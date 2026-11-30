import type { ComponentProps } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axeCore from 'axe-core';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { MapExportDialog } from '@/renderer/components/maps/map-export-dialog';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';

const copy = messages.maps.editor.export;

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

function renderDialog(
  overrides: Partial<ComponentProps<typeof MapExportDialog>> = {},
) {
  return render(
    <I18nProvider locale="es">
      <MapExportDialog
        open
        mapName="Costa norte"
        exporting={false}
        error={null}
        hasVisibleLayers
        labelCount={0}
        backgroundStatus="none"
        backgroundDataUrl={null}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        {...overrides}
      />
    </I18nProvider>,
  );
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog', { name: copy.title });
}

describe('diálogo de exportación: extensión y contenido', () => {
  it('parte del encuadre actual y envía las opciones elegidas en SVG', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    renderDialog({ labelCount: 3, onSubmit });

    expect(
      screen.getByLabelText(copy.extent.current.label),
    ).toBeChecked();
    expect(
      screen.getByLabelText(copy.extent.full.label),
    ).not.toBeChecked();
    expect(screen.getByLabelText(copy.includeLabels)).toBeChecked();
    expect(screen.getByLabelText(copy.includeScale)).toBeChecked();
    expect(screen.getByLabelText(copy.includeLegend)).toBeChecked();

    await user.click(screen.getByLabelText(copy.formats.svg.label));
    await user.click(screen.getByLabelText(copy.extent.full.label));
    await user.click(screen.getByRole('button', { name: copy.submit }));

    expect(onSubmit).toHaveBeenCalledWith('svg', 'Costa norte', {
      extent: 'full',
      includeLabels: true,
      includeScaleBar: true,
      includeLegend: true,
    });
  });

  it('deshabilita extensión, etiquetas, escala y leyenda en GeoJSON con su ayuda', async () => {
    const user = userEvent.setup();

    renderDialog({
      labelCount: 3,
      backgroundStatus: 'ready',
      backgroundDataUrl: 'data:image/webp;base64,AAAA',
    });

    expect(screen.getByLabelText(copy.extent.current.label)).toBeDisabled();
    expect(screen.getByLabelText(copy.extent.full.label)).toBeDisabled();
    expect(screen.getByLabelText(copy.includeLabels)).toBeDisabled();
    expect(screen.getByLabelText(copy.includeScale)).toBeDisabled();
    expect(screen.getByLabelText(copy.includeLegend)).toBeDisabled();
    expect(screen.getByText(copy.geojsonNoExtent)).toBeInTheDocument();
    expect(screen.getAllByText(copy.geojsonNoOptions).length).toBeGreaterThan(
      0,
    );

    await user.click(screen.getByLabelText(copy.formats.png.label));
    expect(screen.getByLabelText(copy.extent.current.label)).toBeEnabled();
    expect(screen.getByLabelText(copy.includeScale)).toBeEnabled();
  });

  it('sin etiquetas deja la casilla desmarcada y la explica', async () => {
    const user = userEvent.setup();

    renderDialog({ labelCount: 0 });

    const labels = screen.getByLabelText(copy.includeLabels);

    expect(labels).not.toBeChecked();
    expect(labels).toBeDisabled();

    await user.click(screen.getByLabelText(copy.formats.svg.label));

    expect(screen.getByText(copy.noLabels)).toBeInTheDocument();
  });

  it('deshabilita la exportación si no hay capas visibles', () => {
    renderDialog({ hasVisibleLayers: false });

    expect(screen.getByRole('button', { name: copy.submit })).toBeDisabled();
    expect(screen.getByText(copy.hiddenNote)).toBeInTheDocument();
  });

  it('no envía etiquetas ni overlays cuando el formato es GeoJSON', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    renderDialog({ labelCount: 3, onSubmit });

    await user.click(screen.getByRole('button', { name: copy.submit }));

    expect(onSubmit).toHaveBeenCalledWith('geojson', 'Costa norte', {
      extent: 'current',
      includeLabels: false,
      includeScaleBar: false,
      includeLegend: false,
    });
  });
});

describe('diálogo de exportación: avisos', () => {
  it('avisa de que se exportará sin fondo cuando no está disponible', () => {
    renderDialog({ backgroundStatus: 'missing' });

    expect(screen.getByText(copy.backgroundMissing)).toBeInTheDocument();
  });

  it('avisa del fondo grande solo en SVG', async () => {
    const user = userEvent.setup();
    const dataUrl = `data:image/webp;base64,${'A'.repeat(1_600_000)}`;

    renderDialog({
      backgroundStatus: 'ready',
      backgroundDataUrl: dataUrl,
    });

    expect(
      screen.queryByText(copy.largeBackgroundWarning),
    ).not.toBeInTheDocument();

    await user.click(screen.getByLabelText(copy.formats.svg.label));
    expect(screen.getByText(copy.largeBackgroundWarning)).toBeInTheDocument();
  });

  it('valida el nombre vacío dentro del diálogo', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    renderDialog({ onSubmit });

    await user.clear(screen.getByLabelText(copy.nameLabel, { exact: false }));
    await user.click(screen.getByRole('button', { name: copy.submit }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(copy.nameRequired)).toBeInTheDocument();
  });

  it('muestra el error de exportación junto al nombre', () => {
    renderDialog({ error: copy.writeError });

    expect(
      within(dialog()).getByRole('alert'),
    ).toHaveTextContent(copy.writeError);
  });
});

describe('diálogo de exportación: accesibilidad', () => {
  it('no tiene violaciones críticas con GeoJSON', async () => {
    const { container } = renderDialog();

    const results = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const blocking = results.violations.filter(
      (violation) =>
        violation.impact === 'critical' || violation.impact === 'serious',
    );

    expect(blocking).toEqual([]);
  });
});
