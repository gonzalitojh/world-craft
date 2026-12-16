import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import {
  EntityResourcesSection,
  type EntityResourcesSectionProps,
} from '@/renderer/components/entities/entity-resources-section';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import type { AssetSummary } from '@/shared/contracts/assets';

const BASE_TIME = 1_760_000_000_000;
const ASSET_ID = '01900000-0000-7000-8000-000000000006';

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
});

const retrato: AssetSummary = {
  id: ASSET_ID,
  worldId: '01900000-0000-7000-8000-000000000001',
  width: 512,
  height: 512,
  alt: 'Retrato',
  createdAt: BASE_TIME,
};

function renderSection(overrides: Partial<EntityResourcesSectionProps> = {}): {
  readonly onRemoveImage: ReturnType<typeof vi.fn>;
  readonly rerenderSection: (
    next: Partial<EntityResourcesSectionProps>,
  ) => void;
} {
  const onRemoveImage = vi.fn();
  const props: EntityResourcesSectionProps = {
    mainAssetId: null,
    gallery: [retrato],
    pending: false,
    onRemoveImage,
    ...overrides,
  };
  const view = render(
    <I18nProvider locale="es">
      <EntityResourcesSection {...props} />
    </I18nProvider>,
  );

  return {
    onRemoveImage,
    rerenderSection: (next) => {
      view.rerender(
        <I18nProvider locale="es">
          <EntityResourcesSection {...props} {...next} />
        </I18nProvider>,
      );
    },
  };
}

function removeButton(name: string): HTMLElement {
  return screen.getByRole('button', { name });
}

describe('sección de recursos', () => {
  it('pide confirmación antes de quitar y cancelar no cambia nada', async () => {
    const user = userEvent.setup();
    const { onRemoveImage } = renderSection();
    const remove = removeButton(
      messages.entities.detail.removeImageNamed('Retrato'),
    );

    await user.click(remove);

    const dialog = screen.getByRole('dialog', {
      name: messages.entities.detail.removeTitle('Retrato'),
    });

    expect(
      within(dialog).getByText(messages.entities.detail.removeBody),
    ).toBeVisible();
    expect(
      within(dialog).queryByText(messages.entities.detail.removeCoverWarning),
    ).toBeNull();
    expect(onRemoveImage).not.toHaveBeenCalled();

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.removeCancel,
      }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(onRemoveImage).not.toHaveBeenCalled();
    expect(remove).toHaveFocus();
  });

  it('Escape cancela y devuelve el foco al botón que abrió el diálogo', async () => {
    const user = userEvent.setup();
    const { onRemoveImage } = renderSection();
    const remove = removeButton(
      messages.entities.detail.removeImageNamed('Retrato'),
    );

    await user.click(remove);

    const dialog = screen.getByRole('dialog', {
      name: messages.entities.detail.removeTitle('Retrato'),
    });

    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(onRemoveImage).not.toHaveBeenCalled();
    expect(remove).toHaveFocus();
  });

  it('advierte si la imagen es la portada y solo la quita al confirmar', async () => {
    const user = userEvent.setup();
    const { onRemoveImage } = renderSection({ mainAssetId: ASSET_ID });

    await user.click(
      removeButton(messages.entities.detail.removeCoverNamed('Retrato')),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.entities.detail.removeTitle('Retrato'),
    });

    expect(
      within(dialog).getByText(messages.entities.detail.removeCoverWarning),
    ).toBeVisible();
    expect(onRemoveImage).not.toHaveBeenCalled();

    await user.click(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.removeSubmit,
      }),
    );

    expect(onRemoveImage).toHaveBeenCalledTimes(1);
    expect(onRemoveImage).toHaveBeenCalledWith(ASSET_ID);
  });

  it('un doble clic en confirmar no repite la retirada', async () => {
    const user = userEvent.setup();
    const { onRemoveImage } = renderSection({ mainAssetId: ASSET_ID });

    await user.click(
      removeButton(messages.entities.detail.removeCoverNamed('Retrato')),
    );

    const submit = screen.getByRole('button', {
      name: messages.entities.detail.removeSubmit,
    });

    fireEvent.click(submit);
    fireEvent.click(submit);

    expect(onRemoveImage).toHaveBeenCalledTimes(1);
  });

  it('mantiene el diálogo bloqueado y las acciones deshabilitadas mientras pending', async () => {
    const user = userEvent.setup();
    const { onRemoveImage, rerenderSection } = renderSection();

    await user.click(
      removeButton(messages.entities.detail.removeImageNamed('Retrato')),
    );

    const dialog = screen.getByRole('dialog', {
      name: messages.entities.detail.removeTitle('Retrato'),
    });

    rerenderSection({ pending: true });

    expect(dialog).toHaveAttribute('aria-busy', 'true');
    expect(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.removeCancel,
      }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', {
        name: messages.entities.detail.removeSubmit,
      }),
    ).toBeDisabled();

    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(
      screen.getByRole('dialog', {
        name: messages.entities.detail.removeTitle('Retrato'),
      }),
    ).toBeVisible();
    expect(onRemoveImage).not.toHaveBeenCalled();
  });
});
