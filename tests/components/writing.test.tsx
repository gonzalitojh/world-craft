import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import { WritingPage } from '@/renderer/writing/writing-view';
import type { WorldDetail } from '@/shared/contracts/worlds';

const BASE_TIME = 1_760_000_000_000;
const WORLD_A = '01900000-0000-7000-8000-00000000000a';
const WORLD_B = '01900000-0000-7000-8000-00000000000b';

function makeWorld(id: string, name: string): WorldDetail {
  return {
    id,
    name,
    slug: name.toLocaleLowerCase('es').replaceAll(' ', '-'),
    summary: null,
    genres: [],
    language: 'es',
    status: 'active',
    coverAssetId: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    archivedAt: null,
    description: null,
  };
}

const worldA = makeWorld(WORLD_A, 'Las Mareas Grises');
const worldB = makeWorld(WORLD_B, 'El Bosque Ahogado');

function renderWriting(ui: ReactElement) {
  return render(<I18nProvider locale="es">{ui}</I18nProvider>);
}

describe('vista base de Escritura', () => {
  it('pinta el marco y el vacío con el nombre del mundo', () => {
    renderWriting(<WritingPage world={worldA} />);

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: messages.writing.title,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(messages.writing.lead)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: messages.writing.emptyTitle }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.writing.emptyDescription(worldA.name)),
    ).toBeInTheDocument();
  });

  it('sin mundo avisa de que no hay mundo abierto y no pinta el vacío', () => {
    renderWriting(<WritingPage world={null} />);

    expect(
      screen.getByRole('heading', { name: messages.writing.noWorldTitle }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.writing.noWorldDescription),
    ).toBeInTheDocument();
    expect(screen.queryByText(messages.writing.emptyTitle)).toBeNull();
  });

  it('en carga anuncia el estado y no pinta el vacío', () => {
    renderWriting(<WritingPage world={worldA} state="loading" />);

    expect(screen.getByRole('status')).toHaveTextContent(
      messages.writing.loading,
    );
    expect(screen.queryByText(messages.writing.emptyTitle)).toBeNull();
  });

  it('en error muestra la alerta y reintenta con el callback', async () => {
    const onRetry = vi.fn();

    renderWriting(
      <WritingPage world={worldA} state="error" onRetry={onRetry} />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      messages.writing.errorTitle,
    );
    await userEvent.click(
      screen.getByRole('button', { name: messages.writing.retry }),
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('en error sin callback no ofrece reintentar', () => {
    renderWriting(<WritingPage world={worldA} state="error" />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: messages.writing.retry }),
    ).toBeNull();
  });

  it('al cambiar de mundo actualiza el vacío sin conservar el anterior', () => {
    const { rerender } = renderWriting(<WritingPage world={worldA} />);

    expect(
      screen.getByText(messages.writing.emptyDescription(worldA.name)),
    ).toBeInTheDocument();

    rerender(
      <I18nProvider locale="es">
        <WritingPage world={worldB} />
      </I18nProvider>,
    );

    expect(
      screen.getByText(messages.writing.emptyDescription(worldB.name)),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(messages.writing.emptyDescription(worldA.name)),
    ).toBeNull();
  });
});
