import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { EntityTypeManager } from '@/renderer/components/entities/entity-type-manager';
import { I18nProvider } from '@/renderer/i18n/provider';
import { es as messages } from '@/renderer/messages/es';
import {
  ENTITY_FIELD_SECTION_MAX_LENGTH,
  type EntityFieldDefinition,
  type EntityTypeSummary,
} from '@/shared/contracts/entity-types';

const BASE_TIME = 1_760_000_000_000;

const customType: EntityTypeSummary = {
  id: '01900000-0000-7000-8000-000000000010',
  worldId: '01900000-0000-7000-8000-000000000001',
  key: 'lugar-ritual',
  name: 'Lugar ritual',
  icon: 'book-open',
  color: 'moss',
  isSystem: false,
  fields: [],
  createdAt: BASE_TIME,
  updatedAt: BASE_TIME,
};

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

function renderWithI18n(ui: ReactElement) {
  return render(<I18nProvider locale="es">{ui}</I18nProvider>);
}

function stubRemove(deleted: boolean) {
  const remove = vi.fn(async () => ({ ok: true as const, data: { deleted } }));

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { entityTypes: { remove } },
  });

  return remove;
}

const typeWithSections: EntityTypeSummary = {
  ...customType,
  id: '01900000-0000-7000-8000-000000000011',
  key: 'personaje-prueba',
  name: 'Personaje prueba',
  fields: [
    {
      key: 'apodo',
      label: 'Apodo',
      type: 'text',
      required: false,
      section: 'Rasgos físicos',
    },
    {
      key: 'altura',
      label: 'Altura',
      type: 'number',
      required: false,
    },
    {
      key: 'color-ojos',
      label: 'Color de ojos',
      type: 'text',
      required: false,
      section: 'Rasgos físicos',
    },
    {
      key: 'notas',
      label: 'Notas',
      type: 'text',
      required: false,
      section: 'Datos personales',
    },
    // Los tres tipos restantes reutilizan secciones ya usadas para no
    // alterar el orden del datalist que comprueba el test de sugerencias.
    {
      key: 'fecha-ingreso',
      label: 'Fecha de ingreso',
      type: 'date',
      required: false,
      section: 'Datos personales',
    },
    {
      key: 'estado',
      label: 'Estado',
      type: 'select',
      required: true,
      section: 'Datos personales',
      options: [
        { value: 'activo', label: 'Activo' },
        { value: 'inactivo', label: 'Inactivo' },
      ],
    },
    {
      key: 'aliado',
      label: 'Aliado',
      type: 'reference',
      required: false,
      section: 'Rasgos físicos',
      targetTypeKey: 'personaje-prueba',
    },
  ],
};

const systemType: EntityTypeSummary = {
  ...typeWithSections,
  id: '01900000-0000-7000-8000-000000000012',
  key: 'personaje-sistema',
  name: 'Personaje del sistema',
  isSystem: true,
};

interface SaveEntityTypeInput {
  readonly worldId: string;
  readonly id?: string;
  readonly name: string;
  readonly icon?: string;
  readonly color?: string;
  readonly fields: readonly EntityFieldDefinition[];
}

function stubEntityTypesApi() {
  const create = vi.fn(async (input: SaveEntityTypeInput) => ({
    ok: true as const,
    data: { ...customType, name: input.name },
  }));
  const update = vi.fn(async (input: SaveEntityTypeInput) => ({
    ok: true as const,
    data: { ...customType, name: input.name },
  }));
  const duplicate = vi.fn(
    async (input: {
      readonly worldId: string;
      readonly id: string;
      readonly name: string;
    }) => ({
      ok: true as const,
      data: {
        ...customType,
        id: '01900000-0000-7000-8000-000000000099',
        name: input.name,
      },
    }),
  );
  const remove = vi.fn(async () => ({
    ok: true as const,
    data: { deleted: true },
  }));

  Object.defineProperty(window, 'worldCraft', {
    configurable: true,
    value: { entityTypes: { create, update, duplicate, remove } },
  });

  return { create, duplicate, remove, update };
}

function renderManager(types: readonly EntityTypeSummary[]) {
  return renderWithI18n(
    <EntityTypeManager
      open
      worldId={customType.worldId ?? ''}
      types={types}
      onClose={() => {}}
      onChanged={async () => {}}
      onNotify={() => {}}
    />,
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function openEdit(user: User, type: EntityTypeSummary): Promise<void> {
  await user.click(
    screen.getByRole('button', {
      name: messages.entities.types.editNamed(type.name),
    }),
  );
}

function sectionInputs(): HTMLElement[] {
  return screen.getAllByLabelText(messages.entities.types.fieldSection);
}

function datalistValues(): (string | null)[] {
  const datalist = document.querySelector('datalist');

  return Array.from(datalist?.querySelectorAll('option') ?? []).map((option) =>
    option.getAttribute('value'),
  );
}

describe('gestor de tipos · borrado bloqueado (F1)', () => {
  it('muestra el aviso dentro de la confirmación y no cierra el diálogo', async () => {
    const user = userEvent.setup();
    const remove = stubRemove(false);

    renderWithI18n(
      <EntityTypeManager
        open
        worldId={customType.worldId ?? ''}
        types={[customType]}
        onClose={() => {}}
        onChanged={async () => {}}
        onNotify={() => {}}
      />,
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.entities.types.removeNamed(customType.name),
      }),
    );

    const confirm = screen.getByRole('group');

    expect(confirm).toHaveTextContent(messages.entities.types.removeBody);

    await user.click(
      screen.getByRole('button', {
        name: messages.entities.types.removeSubmit,
      }),
    );

    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith({
        worldId: customType.worldId,
        id: customType.id,
      });
    });

    const dialog = within(
      screen.getByRole('dialog', {
        name: messages.entities.types.title,
      }),
    );

    // El aviso pertenece a la confirmación que sigue abierta: no depende del
    // toast global, que queda bajo la top layer del showModal().
    const alert = dialog.getByRole('alert');

    expect(alert).toHaveTextContent(messages.entities.types.removeBlocked);
    expect(
      dialog.queryByRole('button', {
        name: messages.entities.types.removeSubmit,
      }),
    ).not.toBeInTheDocument();
    expect(
      dialog.getByRole('button', { name: messages.entities.types.cancel }),
    ).toBeVisible();

    await waitFor(() => {
      expect(alert).toHaveFocus();
    });
  });

  it('limpia el aviso y cierra la confirmación al cancelar', async () => {
    const user = userEvent.setup();
    const remove = stubRemove(false);

    renderWithI18n(
      <EntityTypeManager
        open
        worldId={customType.worldId ?? ''}
        types={[customType]}
        onClose={() => {}}
        onChanged={async () => {}}
        onNotify={() => {}}
      />,
    );

    await user.click(
      screen.getByRole('button', {
        name: messages.entities.types.removeNamed(customType.name),
      }),
    );
    await user.click(
      screen.getByRole('button', {
        name: messages.entities.types.removeSubmit,
      }),
    );

    await screen.findByRole('alert');

    await user.click(
      screen.getByRole('button', { name: messages.entities.types.cancel }),
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('al cerrar con error y reabrir no conserva confirmación ni aviso', async () => {
    const user = userEvent.setup();
    stubRemove(false);

    const props = {
      worldId: customType.worldId ?? '',
      types: [customType],
      onClose: () => {},
      onChanged: async () => {},
      onNotify: () => {},
    } as const;
    const { rerender } = renderWithI18n(<EntityTypeManager open {...props} />);

    await user.click(
      screen.getByRole('button', {
        name: messages.entities.types.removeNamed(customType.name),
      }),
    );
    await user.click(
      screen.getByRole('button', {
        name: messages.entities.types.removeSubmit,
      }),
    );
    await screen.findByRole('alert');

    // Cerrar el diálogo con el pie limpia confirmación y error aunque el
    // componente siga montado en la página.
    await user.click(
      screen
        .getAllByRole('button', {
          name: messages.entities.types.close,
        })
        .at(-1) as HTMLElement,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();

    rerender(
      <I18nProvider locale="es">
        <EntityTypeManager open={false} {...props} />
      </I18nProvider>,
    );
    rerender(
      <I18nProvider locale="es">
        <EntityTypeManager open {...props} />
      </I18nProvider>,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();

    // Cambiar de tipo también retira la confirmación pendiente.
    await user.click(
      screen.getByRole('button', {
        name: messages.entities.types.removeNamed(customType.name),
      }),
    );

    expect(screen.getByRole('group')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: messages.entities.types.editNamed(customType.name),
      }),
    );

    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('gestor de tipos · sección de campo (#310)', () => {
  it('al guardar recorta la sección editada y conserva sus espacios internos', async () => {
    const user = userEvent.setup();
    const { create, duplicate, update } = stubEntityTypesApi();

    renderManager([typeWithSections]);
    await openEdit(user, typeWithSections);

    // fireEvent fija el valor exacto, incluidos los espacios extremos e
    // internos que userEvent podría normalizar al teclear.
    fireEvent.change(sectionInputs()[0] as HTMLElement, {
      target: { value: '  Rasgos  físicos  ' },
    });

    await user.click(
      screen.getByRole('button', { name: messages.entities.types.save }),
    );

    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });

    const input = update.mock.calls[0]?.[0];

    expect(create).not.toHaveBeenCalled();
    expect(duplicate).not.toHaveBeenCalled();
    expect(input).toMatchObject({
      worldId: typeWithSections.worldId,
      id: typeWithSections.id,
      name: typeWithSections.name,
    });
    // Trim aplicado, pero los dos espacios internos no se colapsan.
    expect(input?.fields[0]).toMatchObject({
      key: 'apodo',
      section: 'Rasgos  físicos',
    });
    expect('section' in (input?.fields[0] ?? {})).toBe(true);
  });

  it('campo sin sección o con solo espacios se guarda sin clave section', async () => {
    const user = userEvent.setup();
    const { update } = stubEntityTypesApi();

    renderManager([typeWithSections]);
    await openEdit(user, typeWithSections);

    // El segundo campo nunca tuvo sección; el primero pasa a tener solo
    // espacios, es decir, grupo general.
    fireEvent.change(sectionInputs()[0] as HTMLElement, {
      target: { value: '   ' },
    });

    await user.click(
      screen.getByRole('button', { name: messages.entities.types.save }),
    );

    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });

    const fields = update.mock.calls[0]?.[0].fields ?? [];

    expect(fields).toHaveLength(typeWithSections.fields.length);
    expect(fields[0]).toMatchObject({ key: 'apodo' });
    expect('section' in (fields[0] ?? {})).toBe(false);
    expect(fields[1]).toMatchObject({ key: 'altura' });
    expect('section' in (fields[1] ?? {})).toBe(false);
  });

  it('el datalist ofrece las secciones existentes sin duplicados y admite una nueva', async () => {
    const user = userEvent.setup();
    const { update } = stubEntityTypesApi();

    renderManager([typeWithSections]);
    await openEdit(user, typeWithSections);

    // 'Rasgos físicos' aparece en el 1.º y el 3.er campo: una sola opción,
    // en orden de primera aparición; la sección vacía no se ofrece.
    expect(datalistValues()).toEqual(['Rasgos físicos', 'Datos personales']);

    fireEvent.change(sectionInputs()[1] as HTMLElement, {
      target: { value: '  Historia secreta  ' },
    });

    // La nueva sección entra en orden de primera aparición: es la del
    // segundo campo, antes de 'Datos personales' (cuarto campo).
    expect(datalistValues()).toEqual([
      'Rasgos físicos',
      'Historia secreta',
      'Datos personales',
    ]);

    await user.click(
      screen.getByRole('button', { name: messages.entities.types.save }),
    );

    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });

    const fields = update.mock.calls[0]?.[0].fields ?? [];

    expect(fields[1]).toMatchObject({
      key: 'altura',
      section: 'Historia secreta',
    });
    expect(fields[0]).toMatchObject({ section: 'Rasgos físicos' });
    expect(fields[3]).toMatchObject({ section: 'Datos personales' });
  });

  it('una sección de más de 80 caracteres tras el recorte no se guarda y muestra el error', async () => {
    const user = userEvent.setup();
    const { create, duplicate, update } = stubEntityTypesApi();

    renderManager([typeWithSections]);
    await openEdit(user, typeWithSections);

    fireEvent.change(sectionInputs()[0] as HTMLElement, {
      target: {
        value: `  ${'x'.repeat(ENTITY_FIELD_SECTION_MAX_LENGTH + 1)}  `,
      },
    });

    await user.click(
      screen.getByRole('button', { name: messages.entities.types.save }),
    );

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(
      messages.entities.types.fieldSectionTooLong(
        String(ENTITY_FIELD_SECTION_MAX_LENGTH),
      ),
    );
    expect(create).not.toHaveBeenCalled();
    expect(duplicate).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    // Se sigue en el formulario para corregir la sección.
    expect(
      screen.getByRole('button', { name: messages.entities.types.save }),
    ).toBeVisible();
  });

  it('una sección de exactamente 80 caracteres tras el recorte sí se guarda', async () => {
    const user = userEvent.setup();
    const { update } = stubEntityTypesApi();
    const section80 = 'y'.repeat(ENTITY_FIELD_SECTION_MAX_LENGTH);

    renderManager([typeWithSections]);
    await openEdit(user, typeWithSections);

    fireEvent.change(sectionInputs()[0] as HTMLElement, {
      target: { value: `  ${section80}  ` },
    });

    await user.click(
      screen.getByRole('button', { name: messages.entities.types.save }),
    );

    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });

    expect(update.mock.calls[0]?.[0].fields[0]).toMatchObject({
      section: section80,
    });
  });

  it('cancelar la edición no altera la sección original del tipo', async () => {
    const user = userEvent.setup();
    stubEntityTypesApi();

    renderManager([typeWithSections]);
    await openEdit(user, typeWithSections);

    fireEvent.change(sectionInputs()[0] as HTMLElement, {
      target: { value: 'Sección descartada' },
    });

    await user.click(
      screen.getByRole('button', { name: messages.entities.types.cancel }),
    );

    await openEdit(user, typeWithSections);

    expect(sectionInputs()[0]).toHaveValue('Rasgos físicos');
    expect(typeWithSections.fields[0]).toMatchObject({
      section: 'Rasgos físicos',
    });
  });

  it('al guardar conserva la sección en campos date, select y reference', async () => {
    const user = userEvent.setup();
    const { update } = stubEntityTypesApi();

    renderManager([typeWithSections]);
    await openEdit(user, typeWithSections);

    // Índices 4, 5 y 6 del fixture: date, select y reference. Se edita cada
    // sección (con espacios extremos) para cubrir el spread de `section`
    // de cada rama de toFields, no solo que fromType la lea.
    fireEvent.change(sectionInputs()[4] as HTMLElement, {
      target: { value: '  Calendario  ' },
    });
    fireEvent.change(sectionInputs()[5] as HTMLElement, {
      target: { value: '  Estado del personaje  ' },
    });
    fireEvent.change(sectionInputs()[6] as HTMLElement, {
      target: { value: '  Vínculos  ' },
    });

    await user.click(
      screen.getByRole('button', { name: messages.entities.types.save }),
    );

    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });

    const fields = update.mock.calls[0]?.[0].fields ?? [];

    expect(fields[4]).toMatchObject({
      key: 'fecha-ingreso',
      type: 'date',
      section: 'Calendario',
    });
    expect('section' in (fields[4] ?? {})).toBe(true);
    expect(fields[5]).toMatchObject({
      key: 'estado',
      type: 'select',
      section: 'Estado del personaje',
      options: [
        { value: 'activo', label: 'Activo' },
        { value: 'inactivo', label: 'Inactivo' },
      ],
    });
    expect('section' in (fields[5] ?? {})).toBe(true);
    expect(fields[6]).toMatchObject({
      key: 'aliado',
      type: 'reference',
      section: 'Vínculos',
      targetTypeKey: 'personaje-prueba',
    });
    expect('section' in (fields[6] ?? {})).toBe(true);
  });

  it('un tipo del sistema no ofrece botón Editar', async () => {
    renderManager([systemType, typeWithSections]);

    expect(
      screen.queryByRole('button', {
        name: messages.entities.types.editNamed(systemType.name),
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: messages.entities.types.editNamed(typeWithSections.name),
      }),
    ).toBeVisible();
    // Duplicar sí sigue disponible para el tipo del sistema.
    expect(
      screen.getByRole('button', {
        name: messages.entities.types.duplicateNamed(systemType.name),
      }),
    ).toBeVisible();
  });

  it('al duplicar se conserva la sección de los campos', async () => {
    const user = userEvent.setup();
    const { duplicate, update } = stubEntityTypesApi();

    renderManager([typeWithSections]);

    await user.click(
      screen.getByRole('button', {
        name: messages.entities.types.duplicateNamed(typeWithSections.name),
      }),
    );
    await user.click(
      screen.getByRole('button', {
        name: messages.entities.types.duplicateSubmit,
      }),
    );

    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });

    expect(duplicate).toHaveBeenCalledWith({
      worldId: typeWithSections.worldId,
      id: typeWithSections.id,
      name: `${typeWithSections.name} copia`,
    });

    const input = update.mock.calls[0]?.[0];

    expect(input?.id).toBe('01900000-0000-7000-8000-000000000099');
    expect(input?.fields[0]).toMatchObject({
      key: 'apodo',
      section: 'Rasgos físicos',
    });
    expect('section' in (input?.fields[1] ?? {})).toBe(false);
  });
});
