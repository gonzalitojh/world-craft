import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { GraphInspectorPanel } from '@/renderer/graph/graph-inspector-panel';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import type { EntitySummary, EntityTag } from '@/shared/contracts/entities';

const BASE_TIME = 1_760_000_000_000;
const WORLD = 'world-1';

function makeTag(
  id: string,
  name: string,
  color: EntityTag['color'],
): EntityTag {
  return { id, worldId: WORLD, name, color, createdAt: BASE_TIME };
}

function makeEntity(overrides: Partial<EntitySummary> = {}): EntitySummary {
  return {
    id: 'entity-mara',
    worldId: WORLD,
    typeId: 'type-character',
    typeKey: 'character',
    typeName: 'Personaje',
    typeIcon: 'user-round',
    typeColor: 'moss',
    name: 'Mara Viento',
    slug: 'mara-viento',
    aliases: [],
    summary: 'Capitana de la goleta.',
    imageAssetId: null,
    isFavorite: false,
    status: 'active',
    tags: [],
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

function renderPanel(ui: ReactElement) {
  return render(<I18nProvider locale="es">{ui}</I18nProvider>);
}

describe('panel de inspección del grafo', () => {
  it('se anuncia como región con la ficha y muestra sus datos', () => {
    renderPanel(
      <GraphInspectorPanel
        entity={makeEntity({
          imageAssetId: 'asset-cover',
          isFavorite: true,
          tags: [
            makeTag('tag-1', 'Pirata', 'danger'),
            makeTag('tag-2', 'Mar', 'prussian'),
          ],
        })}
        side="left"
        onClose={() => {}}
        onOpenEntity={() => {}}
      />,
    );

    const region = screen.getByRole('region', { name: 'Mara Viento' });

    expect(region).toHaveClass('wc-graph-inspector--left');
    expect(within(region).getByText('Personaje')).toBeInTheDocument();
    expect(
      within(region).getByText('Capitana de la goleta.'),
    ).toBeInTheDocument();
    expect(
      within(region).getByText(messages.graph.inspectorFavorite),
    ).toBeInTheDocument();
    expect(within(region).getByText('Pirata')).toBeInTheDocument();
    expect(within(region).getByText('Mar')).toBeInTheDocument();
  });

  it('usa la miniatura de la portada cuando la ficha la tiene', () => {
    const { container } = renderPanel(
      <GraphInspectorPanel
        entity={makeEntity({ imageAssetId: 'asset-cover' })}
        side="right"
        onClose={() => {}}
        onOpenEntity={() => {}}
      />,
    );

    const image = container.querySelector('img');

    expect(image).toHaveAttribute('src', 'wc-asset://thumb/asset-cover');
    // Decorativa: el nombre de la ficha va al lado.
    expect(image).toHaveAttribute('alt', '');
    expect(container.querySelector('.wc-entity-card__icon')).toBeNull();
  });

  it('sin portada pinta el icono del tipo y acota el lado derecho', () => {
    const { container } = renderPanel(
      <GraphInspectorPanel
        entity={makeEntity()}
        side="right"
        onClose={() => {}}
        onOpenEntity={() => {}}
      />,
    );

    expect(container.querySelector('img')).toBeNull();
    expect(
      container.querySelector('.wc-entity-card__icon svg'),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Mara Viento' })).toHaveClass(
      'wc-graph-inspector--right',
    );
  });

  it('sin resumen ni etiquetas no inventa contenido', () => {
    renderPanel(
      <GraphInspectorPanel
        entity={makeEntity({ summary: null })}
        side="left"
        onClose={() => {}}
        onOpenEntity={() => {}}
      />,
    );

    const region = screen.getByRole('region', { name: 'Mara Viento' });

    expect(
      within(region).getByText(messages.entities.card.noSummary),
    ).toBeInTheDocument();
    expect(
      within(region).getByText(messages.graph.inspectorNotFavorite),
    ).toBeInTheDocument();
    expect(
      within(region).queryByRole('list', {
        name: messages.entities.detail.tagsTitle,
      }),
    ).toBeNull();
  });

  it('lista todas las etiquetas aunque sean muchas', () => {
    const tags = Array.from({ length: 12 }, (_, index) =>
      makeTag(`tag-${index}`, `Etiqueta ${index}`, 'moss'),
    );

    renderPanel(
      <GraphInspectorPanel
        entity={makeEntity({ tags })}
        side="left"
        onClose={() => {}}
        onOpenEntity={() => {}}
      />,
    );

    const list = screen.getByRole('list', {
      name: messages.entities.detail.tagsTitle,
    });

    expect(within(list).getAllByRole('listitem')).toHaveLength(12);
  });

  it('abre la ficha existente con el botón del panel', async () => {
    const user = userEvent.setup();
    const onOpenEntity = vi.fn();

    renderPanel(
      <GraphInspectorPanel
        entity={makeEntity()}
        side="left"
        onClose={() => {}}
        onOpenEntity={onOpenEntity}
      />,
    );

    await user.click(
      screen.getByRole('button', { name: messages.graph.inspectorOpen }),
    );

    expect(onOpenEntity).toHaveBeenCalledWith('entity-mara');
  });

  it('pide cerrar el panel con su acción', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    renderPanel(
      <GraphInspectorPanel
        entity={makeEntity()}
        side="right"
        onClose={onClose}
        onOpenEntity={() => {}}
      />,
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.graph.inspectorClose('Mara Viento'),
      }),
    );

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
