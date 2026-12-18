/**
 * Portada de un libro de la sección de Escritura.
 *
 * Es presentacional: recibe el libro activo, sus capítulos y los callbacks, y
 * posee solo el id del encabezado. Muestra el resumen y las métricas del libro
 * arriba y delega el listado y la gestión de capítulos en
 * `WritingChaptersPanel`, para no duplicar las acciones de renombrar, mover o
 * eliminar. No llama a la API ni decide qué capítulo queda activo; eso vive en
 * `WritingPage`.
 */
import { useId } from 'react';

import type {
  WritingBookSummary,
  WritingChapterMoveDirection,
  WritingChapterSummary,
} from '../../shared/contracts/writing';
import { useI18n } from '../i18n/provider';
import { WritingChaptersPanel } from './writing-chapters-panel';

export interface WritingBookViewProps {
  readonly book: WritingBookSummary;
  readonly chapters: readonly WritingChapterSummary[];
  /** Deshabilita toda acción mientras hay una mutación pendiente. */
  readonly busy?: boolean;
  /**
   * Abre un capítulo en su pestaña del shell.
   *
   * La portada no edita capítulos: solo pide su apertura. Sin callback (p. ej.
   * en pruebas aisladas) la selección no navega.
   */
  readonly onOpenChapter?:
    ((chapter: WritingChapterSummary) => void) | undefined;
  readonly onCreateChapter: () => void;
  readonly onRenameChapter: (chapterId: string, title: string) => void;
  readonly onMoveChapter: (
    chapterId: string,
    direction: WritingChapterMoveDirection,
  ) => void;
  readonly onDeleteChapter: (chapterId: string) => void;
}

/**
 * Portada del libro activo con su resumen, sus totales y sus capítulos.
 *
 * Los totales se derivan de la lista cargada de capítulos, no del resumen del
 * libro, que puede quedar desfasado tras crear, renombrar o eliminar: la lista
 * es la fuente de verdad de esta vista. Cada capítulo se identifica por título,
 * resumen breve (o vista previa del texto si aún no tiene resumen) y recuento.
 */
export function WritingBookView({
  book,
  chapters,
  busy = false,
  onOpenChapter,
  onCreateChapter,
  onRenameChapter,
  onMoveChapter,
  onDeleteChapter,
}: WritingBookViewProps) {
  const { messages, formats } = useI18n();
  const writing = messages.writing;
  const titleId = useId();
  const wordCount = chapters.reduce(
    (total, chapter) => total + chapter.wordCount,
    0,
  );
  const hasDescription = book.description.trim().length > 0;

  return (
    <section className="wc-writing-book-view" aria-labelledby={titleId}>
      <header className="wc-writing-book-view__header">
        <h3 className="wc-page__section-title" id={titleId}>
          {book.title}
        </h3>
        <p
          className={hasDescription ? 'wc-page__section-lead' : 'wc-page__note'}
        >
          {hasDescription ? book.description : writing.bookView.noDescription}
        </p>
        <p className="wc-page__note">
          {formats.plural(chapters.length, writing.books.chapterCount)}
          {' · '}
          {formats.plural(wordCount, writing.books.wordCount)}
        </p>
      </header>

      <WritingChaptersPanel
        chapters={chapters}
        activeChapterId={null}
        busy={busy}
        onSelect={(chapterId) => {
          const chapter = chapters.find(
            (candidate) => candidate.id === chapterId,
          );

          if (chapter !== undefined) {
            onOpenChapter?.(chapter);
          }
        }}
        onCreate={onCreateChapter}
        onRename={onRenameChapter}
        onMove={onMoveChapter}
        onDelete={onDeleteChapter}
      />
    </section>
  );
}
