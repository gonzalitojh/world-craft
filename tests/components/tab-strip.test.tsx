import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  TabStrip,
  type TabStripItem,
} from '../../src/renderer/shell/tab-strip';

const items: readonly TabStripItem[] = [
  { key: 'home', title: 'Inicio', closable: false },
  {
    key: 'world:1',
    title: 'Mundo Ámbar',
    closable: true,
    icon: <svg data-testid="icon-world" viewBox="0 0 16 16" />,
    tone: 'world',
  },
  {
    key: 'entity:1:2',
    title: 'Ficha del héroe',
    closable: true,
    icon: <svg data-testid="icon-hero" viewBox="0 0 16 16" />,
    tone: 'moss',
  },
];

const closeLabel = (title: string): string => `Cerrar ${title}`;

function renderStrip(activeKey: string | undefined) {
  const onActivate = vi.fn();
  const onClose = vi.fn();

  const view = render(
    <TabStrip
      items={items}
      activeKey={activeKey}
      label="Documentos abiertos"
      closeLabel={closeLabel}
      onActivate={onActivate}
      onClose={onClose}
    />,
  );

  return { ...view, onActivate, onClose };
}

describe('TabStrip', () => {
  it('muestra la tira con su nombre accesible y todas las pestañas', () => {
    renderStrip('home');

    const strip = screen.getByRole('tablist', { name: 'Documentos abiertos' });
    const tabs = within(strip).getAllByRole('tab');

    expect(tabs).toHaveLength(3);
    expect(tabs[0]).toHaveTextContent('Inicio');
    expect(tabs[1]).toHaveTextContent('Mundo Ámbar');
    expect(tabs[2]).toHaveTextContent('Ficha del héroe');
  });

  it('solo ofrece cierre en las pestañas cerrables, con nombre accesible', () => {
    renderStrip('home');

    expect(
      screen.getByRole('button', { name: 'Cerrar Mundo Ámbar' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Cerrar Ficha del héroe' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Cerrar Inicio' }),
    ).not.toBeInTheDocument();
  });

  it('marca la activa como seleccionada y le da el tabindex móvil', () => {
    renderStrip('world:1');

    const active = screen.getByRole('tab', { name: 'Mundo Ámbar' });
    const home = screen.getByRole('tab', { name: 'Inicio' });

    expect(active).toHaveAttribute('aria-selected', 'true');
    expect(active).toHaveAttribute('tabindex', '0');
    expect(home).toHaveAttribute('aria-selected', 'false');
    expect(home).toHaveAttribute('tabindex', '-1');
  });

  it('sin pestaña activa ninguna está seleccionada y la primera conserva el tabindex móvil', () => {
    renderStrip(undefined);

    const home = screen.getByRole('tab', { name: 'Inicio' });
    const world = screen.getByRole('tab', { name: 'Mundo Ámbar' });
    const entity = screen.getByRole('tab', { name: 'Ficha del héroe' });

    expect(home).toHaveAttribute('aria-selected', 'false');
    expect(home).toHaveAttribute('tabindex', '0');
    expect(world).toHaveAttribute('aria-selected', 'false');
    expect(world).toHaveAttribute('tabindex', '-1');
    expect(entity).toHaveAttribute('aria-selected', 'false');
    expect(entity).toHaveAttribute('tabindex', '-1');
  });

  it('activa una pestaña con clic', async () => {
    const user = userEvent.setup();
    const { onActivate } = renderStrip('home');

    await user.click(screen.getByRole('tab', { name: 'Ficha del héroe' }));

    expect(onActivate).toHaveBeenCalledWith('entity:1:2');
  });

  it('navega con flechas, Inicio y Fin sin activar', async () => {
    const user = userEvent.setup();
    const { onActivate } = renderStrip('home');
    const home = screen.getByRole('tab', { name: 'Inicio' });
    const world = screen.getByRole('tab', { name: 'Mundo Ámbar' });
    const entity = screen.getByRole('tab', { name: 'Ficha del héroe' });

    home.focus();

    await user.keyboard('{ArrowRight}');
    expect(world).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(entity).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(home).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(entity).toHaveFocus();

    await user.keyboard('{Home}');
    expect(home).toHaveFocus();

    await user.keyboard('{End}');
    expect(entity).toHaveFocus();

    expect(onActivate).not.toHaveBeenCalled();
  });

  it('sin pestaña activa navega con flechas, Inicio y Fin sin activar', async () => {
    const user = userEvent.setup();
    const { onActivate } = renderStrip(undefined);
    const home = screen.getByRole('tab', { name: 'Inicio' });
    const world = screen.getByRole('tab', { name: 'Mundo Ámbar' });
    const entity = screen.getByRole('tab', { name: 'Ficha del héroe' });

    home.focus();

    await user.keyboard('{ArrowRight}');
    expect(world).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(entity).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(home).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(entity).toHaveFocus();

    await user.keyboard('{Home}');
    expect(home).toHaveFocus();

    await user.keyboard('{End}');
    expect(entity).toHaveFocus();

    expect(onActivate).not.toHaveBeenCalled();
  });

  it('activa la pestaña enfocada con Enter y con Espacio', async () => {
    const user = userEvent.setup();
    const { onActivate } = renderStrip('home');

    screen.getByRole('tab', { name: 'Inicio' }).focus();

    await user.keyboard('{ArrowRight}{Enter}');
    expect(onActivate).toHaveBeenLastCalledWith('world:1');

    await user.keyboard('{ArrowRight}');
    await user.keyboard(' ');
    expect(onActivate).toHaveBeenLastCalledWith('entity:1:2');
  });

  it('sin pestaña activa activa la pestaña enfocada con Enter y con Espacio', async () => {
    const user = userEvent.setup();
    const { onActivate } = renderStrip(undefined);

    screen.getByRole('tab', { name: 'Inicio' }).focus();

    await user.keyboard('{ArrowRight}{Enter}');
    expect(onActivate).toHaveBeenLastCalledWith('world:1');

    await user.keyboard('{ArrowRight}');
    await user.keyboard(' ');
    expect(onActivate).toHaveBeenLastCalledWith('entity:1:2');
  });

  it('el botón de cierre no activa la pestaña', async () => {
    const user = userEvent.setup();
    const { onActivate, onClose } = renderStrip('home');

    await user.click(
      screen.getByRole('button', { name: 'Cerrar Mundo Ámbar' }),
    );

    expect(onClose).toHaveBeenCalledWith('world:1');
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('Supr cierra la pestaña activa cuando es cerrable', async () => {
    const user = userEvent.setup();
    const { onClose } = renderStrip('world:1');

    screen.getByRole('tab', { name: 'Mundo Ámbar' }).focus();
    await user.keyboard('{Delete}');

    expect(onClose).toHaveBeenCalledWith('world:1');
  });

  it('Supr no cierra la pestaña activa si no es cerrable', async () => {
    const user = userEvent.setup();
    const { onClose } = renderStrip('home');

    screen.getByRole('tab', { name: 'Inicio' }).focus();
    await user.keyboard('{Delete}');

    expect(onClose).not.toHaveBeenCalled();
  });

  it('Supr no cierra la pestaña enfocada si no hay activa', async () => {
    const user = userEvent.setup();
    const { onClose } = renderStrip(undefined);

    screen.getByRole('tab', { name: 'Mundo Ámbar' }).focus();
    await user.keyboard('{Delete}');

    expect(onClose).not.toHaveBeenCalled();
  });

  it('deja visible la pestaña activa al cambiar sin robar el foco', () => {
    const onActivate = vi.fn();
    const onClose = vi.fn();
    const strip = (
      <TabStrip
        items={items}
        activeKey="home"
        label="Documentos abiertos"
        closeLabel={closeLabel}
        onActivate={onActivate}
        onClose={onClose}
      />
    );
    const { rerender } = render(strip);

    const target = screen.getByRole('tab', { name: 'Ficha del héroe' });
    const scrollIntoView = vi.fn();
    target.scrollIntoView = scrollIntoView;

    rerender(
      <TabStrip
        items={items}
        activeKey="entity:1:2"
        label="Documentos abiertos"
        closeLabel={closeLabel}
        onActivate={onActivate}
        onClose={onClose}
      />,
    );

    expect(scrollIntoView).toHaveBeenCalledWith({
      block: 'nearest',
      inline: 'nearest',
    });
    expect(target).not.toHaveFocus();
  });

  it('con una sola pestaña fija sigue siendo usable con teclado', async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    const home: TabStripItem = {
      key: 'home',
      title: 'Inicio',
      closable: false,
    };

    render(
      <TabStrip
        items={[home]}
        activeKey="home"
        label="Documentos abiertos"
        closeLabel={closeLabel}
        onActivate={onActivate}
        onClose={vi.fn()}
      />,
    );

    const tab = screen.getByRole('tab', { name: 'Inicio' });
    tab.focus();

    await user.keyboard('{ArrowRight}{ArrowLeft}{Home}{End}');
    expect(tab).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onActivate).toHaveBeenCalledWith('home');
  });

  it('el icono es decorativo y no cambia el nombre accesible', () => {
    renderStrip('home');

    const tab = screen.getByRole('tab', { name: 'Mundo Ámbar' });
    const icon = within(tab).getByTestId('icon-world');

    expect(icon.parentElement).toHaveClass('wc-tab-strip__icon');
    expect(icon.parentElement).toHaveAttribute('aria-hidden', 'true');
    expect(tab).toHaveAccessibleName('Mundo Ámbar');
  });

  it('aplica data-tab-tone con el tono indicado en cada pestaña', () => {
    renderStrip('home');

    const world = screen.getByRole('tab', { name: 'Mundo Ámbar' });
    const hero = screen.getByRole('tab', { name: 'Ficha del héroe' });

    expect(world.closest('[role="presentation"]')).toHaveAttribute(
      'data-tab-tone',
      'world',
    );
    expect(hero.closest('[role="presentation"]')).toHaveAttribute(
      'data-tab-tone',
      'moss',
    );
  });

  it('una pestaña sin icono ni tono no renderiza ni uno ni otro', () => {
    const { container } = renderStrip('home');

    const home = screen.getByRole('tab', { name: 'Inicio' });

    expect(home.querySelector('.wc-tab-strip__icon')).toBeNull();
    expect(container.querySelectorAll('.wc-tab-strip__icon')).toHaveLength(2);
    expect(home.closest('[role="presentation"]')).not.toHaveAttribute(
      'data-tab-tone',
    );
    expect(container.querySelectorAll('[data-tab-tone]')).toHaveLength(2);
  });

  it('navega, activa y cierra con teclado una pestaña con icono', async () => {
    const user = userEvent.setup();
    const { onActivate, onClose } = renderStrip('world:1');

    const world = screen.getByRole('tab', { name: 'Mundo Ámbar' });
    const hero = screen.getByRole('tab', { name: 'Ficha del héroe' });
    world.focus();

    await user.keyboard('{ArrowRight}');
    expect(hero).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onActivate).toHaveBeenCalledWith('entity:1:2');

    await user.keyboard('{ArrowLeft}{Delete}');
    expect(world).toHaveFocus();
    expect(onClose).toHaveBeenCalledWith('world:1');
  });
});
