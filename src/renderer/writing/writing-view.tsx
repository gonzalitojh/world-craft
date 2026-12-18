/**
 * Sección de Escritura de un mundo.
 *
 * Es una sección del mundo, no una pestaña propia: no llama a la API de
 * pestañas. La vista es dueña de las listas de libros y de capítulos: las carga
 * por IPC, bloquea mutaciones concurrentes y recarga tras cada cambio
 * conservando el libro y el capítulo activos. También carga el documento del
 * capítulo activo, mantiene su borrador en memoria y lo autoguarda por IPC con
 * estado visible.
 *
 * La columna lateral lista los libros y la principal decide según la selección:
 * la portada del libro (`WritingBookView`) mientras no hay capítulo activo o la
 * vista del capítulo con su editor e historial cuando se elige uno. Volver al
 * libro cierra el capítulo tras forzar su autoguardado.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
} from 'react';

import type { EntityRichTextDocument } from '../../shared/contracts/entities';
import type { WorldDetail } from '../../shared/contracts/worlds';
import type {
  WritingBookSummary,
  WritingChapterMoveDirection,
  WritingChapterSummary,
} from '../../shared/contracts/writing';
import { Button } from '../components/button';
import { EmptyState } from '../components/empty-state';
import { Tabs } from '../components/tabs';
import { useEntityCandidates } from '../hooks/use-entity-candidates';
import { useI18n } from '../i18n/provider';
import { WritingBooksPanel } from './writing-books-panel';
import { WritingBookView } from './writing-book-view';
import { WritingBrainstormPanel } from './writing-brainstorm-panel';
import { WritingEditor } from './writing-editor';
import { WritingHistoryPanel } from './writing-history-panel';
import { useWritingAutosave } from './use-writing-autosave';

/** Estado de la lista de capítulos o de libros. */
type ChaptersStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Estado del documento del capítulo activo. */
type ChapterStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Última lectura del capítulo activo.
 *
 * `revision` distingue un reintento de la misma lectura: mientras no coincide,
 * la vista se pinta como cargando y una respuesta vieja no escribe estado.
 */
interface ChapterSnapshot {
  readonly worldId: string;
  readonly bookId: string;
  readonly chapterId: string;
  readonly revision: number;
  readonly status: 'ready' | 'error';
  readonly draft: EntityRichTextDocument | null;
}

/** Resultado interno de una lectura de capítulos. */
type ChaptersRequest =
  | {
      readonly status: 'ok';
      readonly chapters: readonly WritingChapterSummary[];
    }
  | { readonly status: 'error' }
  /** La respuesta llegó tarde: otro mundo, libro o carga ya manda. */
  | { readonly status: 'stale' };

/** Resultado interno de una lectura de libros. */
type BooksRequest =
  | { readonly status: 'ok'; readonly books: readonly WritingBookSummary[] }
  | { readonly status: 'error' }
  | { readonly status: 'stale' };

export interface WritingPageProps {
  /** Mundo de la sección; `null` cuando todavía no hay ninguno abierto. */
  readonly world: WorldDetail | null;
  /**
   * Abre la pestaña de una ficha existente desde una mención del editor.
   *
   * Contrato para las rebanadas siguientes: el editor ya lo usa, pero la
   * navegación todavía no está conectada en la aplicación.
   */
  readonly onOpenEntity?: (entityId: string) => void;
  /**
   * Abre un capítulo en el editor.
   *
   * Contrato para las rebanadas siguientes: el editor del capítulo activo ya
   * vive en esta vista, así que de momento no se usa.
   */
  readonly onOpenChapter?: (chapterId: string) => void;
}

/**
 * Sección de Escritura de un mundo.
 *
 * Carga los libros del mundo activo al montarse y al cambiar de mundo (la
 * vista no se remonta entre mundos, así que un token descarta respuestas
 * obsoletas). Con el libro activo carga sus capítulos; al cambiar de libro
 * cierra el capítulo anterior tras forzar su autoguardado y recarga la lista
 * del nuevo. Las mutaciones se serializan con un bloqueo síncrono y, al
 * terminar, recargan la lista; el manuscrito nunca se queda sin capítulos. Al
 * cambiar de capítulo se carga su documento por IPC y se descarta el borrador
 * anterior: el efecto limpia la lectura en vuelo antes de la siguiente.
 */
export function WritingPage({ world, onOpenEntity }: WritingPageProps) {
  const { messages, formats } = useI18n();
  const writing = messages.writing;
  const api = window.worldCraft.writing;

  const [chapters, setChapters] = useState<readonly WritingChapterSummary[]>(
    [],
  );
  const [books, setBooks] = useState<readonly WritingBookSummary[]>([]);
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  // Resultado de la última carga y mundo al que pertenece. El estado «cargando»
  // se deriva en render cuando aún no hay resultado para el mundo abierto, para
  // no fijar estado de forma síncrona dentro del efecto.
  const [loadState, setLoadState] = useState<{
    readonly worldId: string | null;
    readonly status: ChaptersStatus;
  }>({ worldId: null, status: 'idle' });
  const [booksLoadState, setBooksLoadState] = useState<{
    readonly worldId: string | null;
    readonly status: ChaptersStatus;
  }>({ worldId: null, status: 'idle' });
  const [pending, setPending] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState('');
  // Documento del capítulo activo y borrador en memoria. Se guarda junto al
  // capítulo y la revisión a los que pertenece para no aplicar respuestas
  // tardías ni ediciones del capítulo anterior.
  const [chapterSnapshot, setChapterSnapshot] =
    useState<ChapterSnapshot | null>(null);
  const [chapterRevision, setChapterRevision] = useState(0);

  const worldId = world?.id ?? null;
  const candidates = useEntityCandidates(worldId);
  // Autoguardado del capítulo activo: la vista le entrega cada borrador y pinta
  // su estado; al cambiar de capítulo, libro o mundo se fuerza lo pendiente.
  const autosave = useWritingAutosave({
    worldId,
    bookId: activeBookId,
    chapterId: activeChapterId,
    save: api.saveChapter,
    onSaved: (saved) => {
      // Refresca solo los metadatos derivados del texto; el título puede haber
      // cambiado por otra operación y no se pisa con la respuesta del guardado.
      setChapters((current) =>
        current.map((chapter) =>
          chapter.id === saved.id
            ? {
                ...chapter,
                wordCount: saved.wordCount,
                textPreview: saved.textPreview,
                updatedAt: saved.updatedAt,
              }
            : chapter,
        ),
      );
    },
  });
  // Sin resultado para el mundo abierto se pinta «cargando»: el efecto no
  // fija estado de forma síncrona.
  const booksStatus: ChaptersStatus =
    worldId === null
      ? 'idle'
      : booksLoadState.worldId === worldId
        ? booksLoadState.status
        : 'loading';
  // Los capítulos solo se piden cuando la lista de libros del mundo ya llegó.
  const booksReady =
    worldId !== null && booksStatus === 'ready' && activeBookId !== null;
  const status: ChaptersStatus =
    worldId === null
      ? 'idle'
      : loadState.worldId === worldId
        ? loadState.status
        : 'loading';
  const chapterStatus: ChapterStatus =
    activeChapterId === null
      ? 'idle'
      : chapterSnapshot !== null &&
          chapterSnapshot.worldId === worldId &&
          chapterSnapshot.bookId === activeBookId &&
          chapterSnapshot.chapterId === activeChapterId &&
          chapterSnapshot.revision === chapterRevision
        ? chapterSnapshot.status
        : 'loading';
  // Token de la última lectura: solo la respuesta más reciente escribe estado.
  const loadTokenRef = useRef(0);
  // Token de la última lectura de libros: dos cargas del mismo mundo no pueden
  // aplicar una lista antigua después de una nueva.
  const booksTokenRef = useRef(0);
  // Mundo y libro a los que pertenece el token; una mutación del mundo o libro
  // anterior no debe pisar la carga del nuevo.
  const worldIdRef = useRef<string | null>(worldId);
  const bookIdRef = useRef<string | null>(null);
  // Bloqueo síncrono: `pending` llega tarde a los dobles clics.
  const pendingRef = useRef(false);

  /**
   * Fija el libro activo y cierra el capítulo y la lista anteriores.
   *
   * El autoguardado pendiente ya quedó asociado a su libro en la cola del
   * hook, que fuerza el guardado al cambiar de clave; por eso aquí solo se
   * reinicia el estado de lectura.
   */
  const resetToBook = useCallback((nextBookId: string | null): void => {
    bookIdRef.current = nextBookId;
    setActiveBookId(nextBookId);
    setActiveChapterId(null);
    setChapters([]);

    if (worldIdRef.current !== null && nextBookId !== null) {
      setLoadState({ worldId: worldIdRef.current, status: 'loading' });
    }
  }, []);

  /** Aplica una lista de libros y reconcilia el libro activo. */
  const applyBooks = useCallback(
    (
      list: readonly WritingBookSummary[],
      preferredId: string | null = null,
    ): void => {
      setBooks(list);

      const current = bookIdRef.current;
      let next: string | null = null;

      for (const candidate of [preferredId, current]) {
        if (candidate !== null && list.some((book) => book.id === candidate)) {
          next = candidate;
          break;
        }
      }

      next ??= list[0]?.id ?? null;

      if (next !== current) {
        resetToBook(next);
      }
    },
    [resetToBook],
  );

  /** Cambia de libro cerrando el capítulo anterior tras forzar su guardado. */
  const switchBook = (nextBookId: string): void => {
    if (bookIdRef.current === nextBookId) {
      return;
    }

    void autosave.flush();
    resetToBook(nextBookId);
  };

  const requestBooks = useCallback(
    async (targetWorldId: string): Promise<BooksRequest> => {
      if (worldIdRef.current !== targetWorldId) {
        return { status: 'stale' };
      }

      booksTokenRef.current += 1;
      const token = booksTokenRef.current;
      const result = await api.listBooks({ worldId: targetWorldId });

      if (
        token !== booksTokenRef.current ||
        worldIdRef.current !== targetWorldId
      ) {
        return { status: 'stale' };
      }

      return result.ok
        ? { status: 'ok', books: result.data }
        : { status: 'error' };
    },
    [api],
  );

  const loadBooks = useCallback(
    async (targetWorldId: string): Promise<void> => {
      const request = await requestBooks(targetWorldId);

      if (request.status === 'stale') {
        return;
      }

      if (request.status === 'error') {
        setBooksLoadState({ worldId: targetWorldId, status: 'error' });
        return;
      }

      let list = request.books;

      if (list.length === 0) {
        // Un mundo sin libros recibe uno inicial: el manuscrito siempre tiene
        // dónde crear capítulos. Es una defensa extra: el servicio ya garantiza
        // el libro inicial al listar.
        const token = booksTokenRef.current;
        const created = await api.createBook({ worldId: targetWorldId });

        if (
          token !== booksTokenRef.current ||
          worldIdRef.current !== targetWorldId
        ) {
          return;
        }

        if (!created.ok) {
          setBooksLoadState({ worldId: targetWorldId, status: 'error' });
          return;
        }

        list = [created.data];
      }

      applyBooks(list);
      setBooksLoadState({ worldId: targetWorldId, status: 'ready' });
    },
    [api, applyBooks, requestBooks],
  );

  const requestChapters = useCallback(
    async (
      targetWorldId: string,
      targetBookId: string,
    ): Promise<ChaptersRequest> => {
      // Una operación pendiente de un mundo o libro que ya no está abierto no
      // recarga.
      if (
        worldIdRef.current !== targetWorldId ||
        bookIdRef.current !== targetBookId
      ) {
        return { status: 'stale' };
      }

      loadTokenRef.current += 1;
      const token = loadTokenRef.current;
      const result = await api.listChapters({
        worldId: targetWorldId,
        bookId: targetBookId,
      });

      if (
        token !== loadTokenRef.current ||
        worldIdRef.current !== targetWorldId ||
        bookIdRef.current !== targetBookId
      ) {
        return { status: 'stale' };
      }

      if (!result.ok) {
        return { status: 'error' };
      }

      setChapters(result.data);
      return { status: 'ok', chapters: result.data };
    },
    [api],
  );

  const loadChapters = useCallback(
    async (targetWorldId: string, targetBookId: string): Promise<void> => {
      const request = await requestChapters(targetWorldId, targetBookId);

      if (request.status === 'stale') {
        return;
      }

      if (request.status === 'error') {
        setLoadState({ worldId: targetWorldId, status: 'error' });
        return;
      }

      setActiveChapterId((current) =>
        current !== null &&
        request.chapters.some((chapter) => chapter.id === current)
          ? current
          : null,
      );
      setLoadState({ worldId: targetWorldId, status: 'ready' });
      setOperationError(null);
    },
    [requestChapters],
  );

  /**
   * Recarga el capítulo activo tras restaurar una versión.
   *
   * La restauración cambia texto, recuento y fecha en el proceso principal sin
   * pasar por el autoguardado, así que se relee el capítulo y también la lista
   * de capítulos para que la vista no muestre metadatos viejos. La lista se
   * refresca sin tocar el estado de carga: un fallo ahí no debe sustituir el
   * editor recién restaurado por la pantalla de error del manuscrito.
   */
  const handleChapterRestored = (): void => {
    setChapterRevision((current) => current + 1);

    if (worldId === null || activeBookId === null) {
      return;
    }

    void requestChapters(worldId, activeBookId).then((request) => {
      if (request.status === 'error') {
        setOperationError(writing.chapters.operationError);
      }
    });
  };

  useEffect(() => {
    worldIdRef.current = worldId;

    if (worldId === null) {
      // Sin mundo no se pinta la lista; invalidar los tokens descarta cualquier
      // carga en vuelo sin tocar estado desde el efecto.
      loadTokenRef.current += 1;
      booksTokenRef.current += 1;
      return;
    }

    // La carga se difiere para no fijar estado de forma síncrona en el efecto
    // (mismo patrón que la lista de mapas).
    const timer = window.setTimeout(() => {
      void loadBooks(worldId);
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [worldId, loadBooks]);

  // Carga los capítulos del libro activo. Espera a que la lista de libros del
  // mundo esté lista: así nunca se piden capítulos de un libro de otro mundo.
  useEffect(() => {
    if (!booksReady || worldId === null || activeBookId === null) {
      return;
    }

    const timer = window.setTimeout(() => {
      void loadChapters(worldId, activeBookId);
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [booksReady, worldId, activeBookId, loadChapters]);

  // Carga el documento del capítulo activo. La limpieza del efecto cancela la
  // lectura anterior: cambiar de capítulo, libro o mundo nunca aplica su
  // respuesta.
  useEffect(() => {
    if (
      !booksReady ||
      worldId === null ||
      activeBookId === null ||
      activeChapterId === null
    ) {
      return;
    }

    const targetWorldId = worldId;
    const targetBookId = activeBookId;
    const targetChapterId = activeChapterId;
    const revision = chapterRevision;
    let cancelled = false;

    void api
      .getChapter({
        worldId: targetWorldId,
        bookId: targetBookId,
        chapterId: targetChapterId,
      })
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (!result.ok || result.data === null) {
          setChapterSnapshot({
            worldId: targetWorldId,
            bookId: targetBookId,
            chapterId: targetChapterId,
            revision,
            status: 'error',
            draft: null,
          });
          return;
        }

        setChapterSnapshot({
          worldId: targetWorldId,
          bookId: targetBookId,
          chapterId: targetChapterId,
          revision,
          status: 'ready',
          draft: result.data.document,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [
    api,
    booksReady,
    worldId,
    activeBookId,
    activeChapterId,
    chapterRevision,
  ]);

  // Solo se aceptan ediciones del capítulo que sigue activo: el editor se
  // desmonta al cambiar, así que una transición tardía no puede pisar el nuevo.
  // El borrador aceptado se encola para el autoguardado.
  const handleChapterChange = (
    document: EntityRichTextDocument | null,
  ): void => {
    const current = chapterSnapshot;

    if (
      current === null ||
      current.status !== 'ready' ||
      current.worldId !== worldId ||
      current.bookId !== activeBookId ||
      current.chapterId !== activeChapterId
    ) {
      return;
    }

    setChapterSnapshot({ ...current, draft: document });
    autosave.schedule(document);
  };

  const handleEditorBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget;

    if (next instanceof Node && event.currentTarget.contains(next)) {
      return;
    }

    void autosave.flush();
  };

  const announce = (message: string): void => {
    setLiveMessage(message);
  };

  const beginPending = (): boolean => {
    if (pendingRef.current) {
      return false;
    }

    pendingRef.current = true;
    setPending(true);
    setOperationError(null);
    return true;
  };

  const endPending = (): void => {
    pendingRef.current = false;
    setPending(false);
  };

  /**
   * Decide el capítulo activo tras una recarga.
   *
   * Conserva el actual (o `preferredId`) si sigue existiendo. Si no hay nada
   * seleccionado, la portada del libro sigue visible: solo un capítulo pedido
   * que ya no existe cae en el primero de la lista.
   */
  const reconcileActive = (
    list: readonly WritingChapterSummary[],
    preferredId: string | null = null,
  ): void => {
    setActiveChapterId((current) => {
      // Se prefiere el id pedido y, si ya no existe, el activo anterior: una
      // recarga no debe perder la selección si el capítulo sigue ahí.
      for (const candidate of [preferredId, current]) {
        if (
          candidate !== null &&
          list.some((chapter) => chapter.id === candidate)
        ) {
          return candidate;
        }
      }

      if (preferredId === null) {
        return null;
      }

      return list[0]?.id ?? null;
    });
  };

  const handleCreate = async (): Promise<void> => {
    if (worldId === null || activeBookId === null || !beginPending()) {
      return;
    }

    const created = await api.createChapter({
      worldId,
      bookId: activeBookId,
    });

    if (!created.ok) {
      endPending();
      setOperationError(writing.chapters.operationError);
      return;
    }

    const request = await requestChapters(worldId, activeBookId);
    endPending();

    if (request.status === 'error') {
      setOperationError(writing.chapters.operationError);
      return;
    }

    if (request.status === 'ok') {
      reconcileActive(request.chapters, created.data.id);
      announce(writing.chapters.created(created.data.title));
    }
  };

  const handleRename = async (
    chapterId: string,
    title: string,
  ): Promise<void> => {
    if (worldId === null || activeBookId === null || !beginPending()) {
      return;
    }

    const result = await api.renameChapter({
      worldId,
      bookId: activeBookId,
      chapterId,
      title,
    });

    if (!result.ok || result.data === null) {
      endPending();
      setOperationError(writing.chapters.operationError);
      return;
    }

    const request = await requestChapters(worldId, activeBookId);
    endPending();

    if (request.status === 'error') {
      setOperationError(writing.chapters.operationError);
      return;
    }

    if (request.status === 'ok') {
      reconcileActive(request.chapters);
      announce(writing.chapters.renamed(result.data.title));
    }
  };

  const handleMove = async (
    chapterId: string,
    direction: WritingChapterMoveDirection,
  ): Promise<void> => {
    if (worldId === null || activeBookId === null || !beginPending()) {
      return;
    }

    const result = await api.reorderChapter({
      worldId,
      bookId: activeBookId,
      chapterId,
      direction,
    });

    if (worldIdRef.current !== worldId || bookIdRef.current !== activeBookId) {
      endPending();
      return;
    }

    endPending();

    if (!result.ok) {
      setOperationError(writing.chapters.operationError);
      return;
    }

    // La respuesta ya trae la lista ordenada: no hace falta recargar.
    setChapters(result.data);
    const moved = result.data.find((chapter) => chapter.id === chapterId);

    if (moved !== undefined) {
      announce(writing.chapters.moved(moved.title));
    }
  };

  const handleDelete = async (chapterId: string): Promise<void> => {
    if (worldId === null || activeBookId === null || !beginPending()) {
      return;
    }

    const deletedIndex = chapters.findIndex(
      (chapter) => chapter.id === chapterId,
    );
    const removedTitle = chapters[deletedIndex]?.title;
    const result = await api.removeChapter({
      worldId,
      bookId: activeBookId,
      chapterId,
    });

    if (!result.ok || !result.data.deleted) {
      endPending();
      setOperationError(writing.chapters.operationError);
      return;
    }

    const request = await requestChapters(worldId, activeBookId);

    if (request.status === 'error') {
      endPending();
      setOperationError(writing.chapters.operationError);
      return;
    }

    if (request.status === 'stale') {
      endPending();
      return;
    }

    if (request.chapters.length === 0) {
      // El manuscrito nunca se queda sin capítulos: se crea uno vacío.
      const created = await api.createChapter({
        worldId,
        bookId: activeBookId,
      });

      if (!created.ok) {
        endPending();
        setOperationError(writing.chapters.operationError);
        return;
      }

      const afterCreate = await requestChapters(worldId, activeBookId);
      endPending();

      if (afterCreate.status === 'error') {
        setOperationError(writing.chapters.operationError);
        return;
      }
    } else {
      endPending();
    }

    // La portada del libro sigue siendo el destino tras eliminar: el capítulo
    // cerrado no se reabre en otro vecino.
    setActiveChapterId(null);

    if (removedTitle !== undefined && worldIdRef.current === worldId) {
      announce(writing.chapters.removed(removedTitle));
    }
  };

  const handleSelectBook = (bookId: string): void => {
    switchBook(bookId);
  };

  const handleCreateBook = async (): Promise<void> => {
    if (worldId === null || !beginPending()) {
      return;
    }

    const created = await api.createBook({ worldId });

    if (!created.ok) {
      endPending();
      setOperationError(writing.books.operationError);
      return;
    }

    const request = await requestBooks(worldId);
    endPending();

    if (request.status === 'error') {
      setOperationError(writing.books.operationError);
      return;
    }

    if (request.status === 'ok') {
      applyBooks(request.books, created.data.id);
      announce(writing.books.created(created.data.title));
    }
  };

  const handleRenameBook = async (
    bookId: string,
    title: string,
  ): Promise<void> => {
    if (worldId === null || !beginPending()) {
      return;
    }

    const result = await api.renameBook({ worldId, bookId, title });

    if (!result.ok || result.data === null) {
      endPending();
      setOperationError(writing.books.operationError);
      return;
    }

    const request = await requestBooks(worldId);
    endPending();

    if (request.status === 'error') {
      setOperationError(writing.books.operationError);
      return;
    }

    if (request.status === 'ok') {
      applyBooks(request.books);
      announce(writing.books.renamed(result.data.title));
    }
  };

  const activeIndex = chapters.findIndex(
    (chapter) => chapter.id === activeChapterId,
  );
  const activeChapter =
    activeIndex === -1 ? null : (chapters[activeIndex] ?? null);
  const activeBook = books.find((book) => book.id === activeBookId) ?? null;

  /**
   * Vuelve a la portada del libro cerrando el capítulo activo.
   *
   * Fuerza el autoguardado pendiente antes de descartar el borrador: el
   * capítulo se cierra igual que al cambiar de capítulo o libro.
   */
  const handleBackToBook = (): void => {
    void autosave.flush();
    setActiveChapterId(null);
  };

  const retryLoad = (): void => {
    if (worldId === null) {
      return;
    }

    if (booksStatus === 'error') {
      setBooksLoadState({ worldId, status: 'loading' });
      void loadBooks(worldId);
      return;
    }

    setLoadState({ worldId, status: 'loading' });

    if (activeBookId !== null) {
      void loadChapters(worldId, activeBookId);
    }
  };

  return (
    <div className="wc-page">
      <header className="wc-page__intro">
        <h2 className="wc-page__title">{writing.title}</h2>
        <p className="wc-page__section-lead">{writing.lead}</p>
      </header>

      {world === null ? (
        <EmptyState
          title={writing.noWorldTitle}
          description={writing.noWorldDescription}
          headingLevel={3}
        />
      ) : (
        <Tabs
          label={writing.title}
          items={[
            {
              id: 'manuscript',
              label: writing.subviews.manuscript,
              content:
                booksStatus === 'loading' ? (
                  <p className="wc-page__status" role="status">
                    {writing.loading}
                  </p>
                ) : booksStatus === 'error' ? (
                  <section className="wc-alert" role="alert">
                    <h3 className="wc-alert__title">{writing.errorTitle}</h3>
                    <p>{writing.books.loadErrorDescription}</p>
                    <div className="wc-alert__actions">
                      <Button variant="secondary" onClick={retryLoad}>
                        {writing.retry}
                      </Button>
                    </div>
                  </section>
                ) : (
                  <div className="wc-writing">
                    <div className="wc-writing__side">
                      <WritingBooksPanel
                        books={books}
                        activeBookId={activeBookId}
                        busy={pending}
                        onSelect={handleSelectBook}
                        onCreate={() => {
                          void handleCreateBook();
                        }}
                        onRename={(bookId, title) => {
                          void handleRenameBook(bookId, title);
                        }}
                      />
                    </div>

                    <div className="wc-writing__main">
                      {operationError !== null ? (
                        <p className="wc-form__error" role="alert">
                          {operationError}
                        </p>
                      ) : null}

                      {status === 'loading' ? (
                        <p className="wc-page__status" role="status">
                          {writing.loading}
                        </p>
                      ) : status === 'error' ? (
                        <section className="wc-alert" role="alert">
                          <h3 className="wc-alert__title">
                            {writing.errorTitle}
                          </h3>
                          <p>{writing.errorDescription}</p>
                          <div className="wc-alert__actions">
                            <Button variant="secondary" onClick={retryLoad}>
                              {writing.retry}
                            </Button>
                          </div>
                        </section>
                      ) : activeBook === null ? (
                        <EmptyState
                          title={writing.emptyTitle}
                          description={writing.emptyDescription(world.name)}
                          headingLevel={3}
                        />
                      ) : activeChapter === null ? (
                        <WritingBookView
                          book={activeBook}
                          chapters={chapters}
                          busy={pending}
                          onSelectChapter={setActiveChapterId}
                          onCreateChapter={() => {
                            void handleCreate();
                          }}
                          onRenameChapter={(chapterId, title) => {
                            void handleRename(chapterId, title);
                          }}
                          onMoveChapter={(chapterId, direction) => {
                            void handleMove(chapterId, direction);
                          }}
                          onDeleteChapter={(chapterId) => {
                            void handleDelete(chapterId);
                          }}
                        />
                      ) : (
                        <>
                          <div>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={handleBackToBook}
                            >
                              {writing.chapters.backToBook}
                            </Button>
                          </div>
                          <h3 className="wc-page__section-title">
                            {activeChapter.title}
                          </h3>
                          <p className="wc-page__note">
                            {writing.chapters.position(
                              formats.formatNumber(activeIndex + 1),
                            )}
                            {' · '}
                            {formats.plural(
                              activeChapter.wordCount,
                              writing.chapters.wordCount,
                            )}
                          </p>

                          {chapterStatus === 'loading' ? (
                            <p className="wc-page__status" role="status">
                              {writing.editor.loading}
                            </p>
                          ) : chapterStatus === 'error' ? (
                            <section className="wc-alert" role="alert">
                              <h4 className="wc-alert__title">
                                {writing.editor.errorTitle}
                              </h4>
                              <p>{writing.editor.errorDescription}</p>
                              <div className="wc-alert__actions">
                                <Button
                                  variant="secondary"
                                  onClick={() => {
                                    setChapterRevision(
                                      (current) => current + 1,
                                    );
                                  }}
                                >
                                  {writing.retry}
                                </Button>
                              </div>
                            </section>
                          ) : chapterStatus === 'ready' &&
                            chapterSnapshot !== null ? (
                            <>
                              <div
                                className="wc-writing-editor__status"
                                role="group"
                                aria-label={writing.autosave.groupLabel}
                              >
                                <p
                                  className={
                                    autosave.state === 'error'
                                      ? 'wc-form__error'
                                      : 'wc-page__note'
                                  }
                                  role={
                                    autosave.state === 'error'
                                      ? 'alert'
                                      : 'status'
                                  }
                                >
                                  {writing.autosave[autosave.state]}
                                </p>
                                {autosave.state === 'error' ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                      void autosave.retry();
                                    }}
                                  >
                                    {writing.autosave.retry}
                                  </Button>
                                ) : null}
                              </div>
                              <div onBlur={handleEditorBlur}>
                                <WritingEditor
                                  document={chapterSnapshot.draft}
                                  chapterTitle={activeChapter.title}
                                  candidates={candidates.candidates}
                                  candidatesState={candidates.state}
                                  onRetryCandidates={candidates.retry}
                                  onChange={handleChapterChange}
                                  onOpenEntity={onOpenEntity}
                                />
                              </div>
                            </>
                          ) : null}

                          <WritingHistoryPanel
                            worldId={worldId}
                            chapterId={activeChapter.id}
                            disabled={pending || autosave.state === 'error'}
                            onBeforeAction={autosave.flush}
                            onRestored={handleChapterRestored}
                            onNotify={announce}
                          />
                        </>
                      )}
                    </div>
                  </div>
                ),
            },
            {
              id: 'ideas',
              label: writing.subviews.ideas,
              content: (
                <WritingBrainstormPanel worldId={worldId} onNotify={announce} />
              ),
            },
          ]}
        />
      )}

      <p className="wc-visually-hidden" role="status" aria-live="polite">
        {liveMessage}
      </p>
    </div>
  );
}
