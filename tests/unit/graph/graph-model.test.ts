import { describe, expect, it } from 'vitest';

import {
  buildGraphModel,
  layoutGraph,
  normalizeGraphText,
  rankGraphSearchMatches,
} from '@/renderer/graph/graph-model';
import type { EntitySummary } from '@/shared/contracts/entities';
import type {
  RelationEdge,
  RelationEntityRef,
} from '@/shared/contracts/relations';

const WORLD = '01900000-0000-7000-8000-000000000099';
const TYPE_CHARACTER = '018f0000-0000-7000-8000-000000000101';
const TYPE_CITY = '018f0000-0000-7000-8000-000000000102';
const REL_LOCATED = '018f0000-0000-7000-8000-000000000201';
const REL_MENTOR = '018f0000-0000-7000-8000-000000000202';

function makeEntity(
  id: string,
  name: string,
  overrides: Partial<EntitySummary> = {},
): EntitySummary {
  return {
    id,
    worldId: WORLD,
    typeId: TYPE_CHARACTER,
    typeKey: 'character',
    typeName: 'Personaje',
    typeIcon: 'user-round',
    typeColor: 'moss',
    name,
    slug: name.toLocaleLowerCase('es').replaceAll(' ', '-'),
    aliases: [],
    summary: null,
    imageAssetId: null,
    isFavorite: false,
    status: 'active',
    tags: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function entityRef(entity: EntitySummary): RelationEntityRef {
  return {
    id: entity.id,
    name: entity.name,
    typeKey: entity.typeKey,
    typeName: entity.typeName,
    typeIcon: entity.typeIcon,
    typeColor: entity.typeColor,
  };
}

function makeRelation(
  id: string,
  source: EntitySummary,
  target: EntitySummary,
  overrides: Partial<RelationEdge> = {},
): RelationEdge {
  return {
    id,
    worldId: WORLD,
    typeId: REL_LOCATED,
    typeKey: 'located-in',
    typeName: 'Ubicado en',
    typeInverseName: 'Contiene',
    typeColor: 'prussian',
    isSystemType: true,
    label: null,
    inverseLabel: null,
    notes: null,
    strength: 3,
    metadata: {},
    source: entityRef(source),
    target: entityRef(target),
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const mara = makeEntity('entity-mara', 'Mara Viento');
const puerto = makeEntity('entity-puerto', 'Puerto Sal', {
  typeId: TYPE_CITY,
  typeKey: 'city',
  typeName: 'Ciudad',
  typeIcon: 'building-2',
  typeColor: 'ochre',
});
const bruma = makeEntity('entity-bruma', 'Bruma', {
  aliases: ['La Niebla', 'Márgara'],
  imageAssetId: 'asset-cover',
  isFavorite: true,
});

describe('construcción del modelo de grafo', () => {
  it('devuelve un grafo vacío para un mundo sin fichas ni relaciones', () => {
    expect(buildGraphModel([], [])).toEqual({ nodes: [], edges: [] });
  });

  it('proyecta los datos navegables de cada ficha', () => {
    const model = buildGraphModel([bruma], []);

    expect(model.nodes).toEqual([
      {
        id: 'entity-bruma',
        name: 'Bruma',
        typeId: TYPE_CHARACTER,
        typeKey: 'character',
        typeName: 'Personaje',
        typeIcon: 'user-round',
        typeColor: 'moss',
        imageAssetId: 'asset-cover',
        isFavorite: true,
      },
    ]);
  });

  it('deduplica dos relaciones del mismo par y tipo', () => {
    const model = buildGraphModel(
      [mara, puerto],
      [
        makeRelation('relation-2', mara, puerto),
        makeRelation('relation-1', mara, puerto),
      ],
    );

    expect(model.edges).toHaveLength(1);
    expect(model.edges[0]).toMatchObject({
      sourceId: 'entity-mara',
      targetId: 'entity-puerto',
      typeId: REL_LOCATED,
      relationIds: ['relation-1', 'relation-2'],
    });
  });

  it('trata las aristas invertidas como el mismo par', () => {
    const model = buildGraphModel(
      [mara, puerto],
      [
        makeRelation('relation-1', mara, puerto),
        makeRelation('relation-2', puerto, mara),
      ],
    );

    expect(model.edges).toHaveLength(1);
  });

  it('conserva tipos distintos entre el mismo par', () => {
    const model = buildGraphModel(
      [mara, puerto],
      [
        makeRelation('relation-1', mara, puerto),
        makeRelation('relation-2', mara, puerto, {
          typeId: REL_MENTOR,
          typeKey: 'mentor',
          typeName: 'Mentor de',
          typeInverseName: 'Aprendiz de',
          typeColor: 'moss',
        }),
      ],
    );

    expect(model.edges).toHaveLength(2);
    expect(new Set(model.edges.map((edge) => edge.typeId))).toEqual(
      new Set([REL_LOCATED, REL_MENTOR]),
    );
  });

  it('conserva una autorelación una sola vez', () => {
    const model = buildGraphModel(
      [mara],
      [
        makeRelation('relation-1', mara, mara),
        makeRelation('relation-2', mara, mara),
      ],
    );

    expect(model.edges).toHaveLength(1);
    expect(model.edges[0]?.sourceId).toBe('entity-mara');
    expect(model.edges[0]?.targetId).toBe('entity-mara');
  });

  it('descarta aristas cuyo extremo no está en el mundo visible', () => {
    const model = buildGraphModel(
      [mara],
      [makeRelation('relation-1', mara, puerto)],
    );

    expect(model.edges).toEqual([]);
  });

  it('no muta las listas recibidas', () => {
    const entities = [puerto, mara];
    const relations = [
      makeRelation('relation-2', mara, puerto),
      makeRelation('relation-1', mara, puerto),
    ];
    const entitiesSnapshot = [...entities];
    const relationsSnapshot = [...relations];

    buildGraphModel(entities, relations, { hideIsolated: true });

    expect(entities).toEqual(entitiesSnapshot);
    expect(relations).toEqual(relationsSnapshot);
  });
});

describe('filtros del modelo de grafo', () => {
  const entities = [mara, puerto, bruma];
  const relations = [makeRelation('relation-1', mara, puerto)];

  it('filtra por tipo de ficha', () => {
    const model = buildGraphModel(entities, relations, {
      entityTypeIds: [TYPE_CITY],
    });

    expect(model.nodes.map((node) => node.id)).toEqual(['entity-puerto']);
    expect(model.edges).toEqual([]);
  });

  it('con varios tipos de ficha muestra la unión', () => {
    const model = buildGraphModel(entities, relations, {
      entityTypeIds: [TYPE_CHARACTER, TYPE_CITY],
    });

    expect(model.nodes.map((node) => node.id)).toEqual([
      'entity-bruma',
      'entity-mara',
      'entity-puerto',
    ]);
    expect(model.edges).toHaveLength(1);
  });

  it('filtra por tipo de relación', () => {
    const model = buildGraphModel(entities, relations, {
      relationTypeIds: [REL_MENTOR],
    });

    expect(model.nodes).toHaveLength(3);
    expect(model.edges).toEqual([]);
  });

  it('busca sin acentos en el nombre', () => {
    const model = buildGraphModel(entities, relations, { search: 'MARÁ' });

    expect(model.nodes.map((node) => node.id)).toEqual(['entity-mara']);
    expect(model.edges).toEqual([]);
  });

  it('busca sin acentos en los alias', () => {
    const model = buildGraphModel(entities, relations, { search: 'margara' });

    expect(model.nodes.map((node) => node.id)).toEqual(['entity-bruma']);
  });

  it('oculta los nodos aislados después de filtrar aristas', () => {
    const model = buildGraphModel(entities, relations, { hideIsolated: true });

    expect(model.nodes.map((node) => node.id)).toEqual([
      'entity-mara',
      'entity-puerto',
    ]);
    expect(model.edges).toHaveLength(1);
  });

  it('sin relaciones y ocultando aislados no queda ningún nodo', () => {
    const model = buildGraphModel(entities, [], { hideIsolated: true });

    expect(model.nodes).toEqual([]);
  });

  it('combina los filtros de forma predecible', () => {
    const model = buildGraphModel(entities, relations, {
      entityTypeIds: [TYPE_CHARACTER],
      relationTypeIds: [REL_LOCATED],
      search: 'mara',
      hideIsolated: false,
    });

    expect(model.nodes.map((node) => node.id)).toEqual(['entity-mara']);
    expect(model.edges).toEqual([]);
  });

  it('no filtra con filtros ausentes ni con una búsqueda de solo espacios', () => {
    expect(buildGraphModel(entities, relations, { search: '   ' })).toEqual(
      buildGraphModel(entities, relations),
    );
  });

  it('una lista de tipos vacía no deja pasar nada', () => {
    const withoutEntities = buildGraphModel(entities, relations, {
      entityTypeIds: [],
    });

    expect(withoutEntities.nodes).toEqual([]);
    expect(withoutEntities.edges).toEqual([]);

    const withoutRelations = buildGraphModel(entities, relations, {
      relationTypeIds: [],
    });

    expect(withoutRelations.nodes).toHaveLength(3);
    expect(withoutRelations.edges).toEqual([]);
  });

  it('normaliza texto sin acentos ni mayúsculas', () => {
    expect(normalizeGraphText('  Márgara Ñandú ')).toBe('  margara nandu ');
  });
});

describe('coincidencias de búsqueda', () => {
  const aurora = makeEntity('entity-aurora', 'Aurora', {
    aliases: ['Nereida'],
  });
  const ceniza = makeEntity('entity-ceniza', 'Ceniza');
  const nebula = makeEntity('entity-nebula', 'Nébula');
  const nodes = buildGraphModel([aurora, ceniza, nebula], []).nodes;

  it('prioriza el prefijo del nombre y después el nombre contenido', () => {
    expect(
      rankGraphSearchMatches(nodes, 'a', 5).map((node) => node.id),
    ).toEqual(['entity-aurora', 'entity-ceniza', 'entity-nebula']);
  });

  it('cuenta como último candidato lo que solo coincide por alias', () => {
    expect(
      rankGraphSearchMatches(nodes, 'nereida', 5).map((node) => node.id),
    ).toEqual(['entity-aurora', 'entity-ceniza', 'entity-nebula']);
  });

  it('recorta a la lista corta pedida', () => {
    expect(rankGraphSearchMatches(nodes, 'a', 2)).toHaveLength(2);
  });

  it('sin término útil no devuelve coincidencias', () => {
    expect(rankGraphSearchMatches(nodes, '   ', 5)).toEqual([]);
    expect(rankGraphSearchMatches(nodes, 'aurora', 0)).toEqual([]);
  });

  it('desempata por nombre aunque el id vaya en otro orden', () => {
    const mara = makeEntity('entity-z-mara', 'Mara Viento');
    const bruma = makeEntity('entity-a-bruma', 'Bruma');
    const tied = buildGraphModel([mara, bruma], []).nodes;

    expect(rankGraphSearchMatches(tied, 'r', 2).map((node) => node.id)).toEqual(
      ['entity-a-bruma', 'entity-z-mara'],
    );
  });
});

describe('determinismo del modelo', () => {
  it('produce el mismo resultado con el mismo documento', () => {
    const entities = [bruma, puerto, mara];
    const relations = [
      makeRelation('relation-2', puerto, mara),
      makeRelation('relation-1', mara, puerto),
      makeRelation('relation-3', mara, bruma, {
        typeId: REL_MENTOR,
        typeKey: 'mentor',
      }),
    ];

    expect(
      buildGraphModel(entities, relations, { hideIsolated: true }),
    ).toEqual(buildGraphModel(entities, relations, { hideIsolated: true }));
  });

  it('no depende del orden de entrada', () => {
    const relations = [
      makeRelation('relation-2', puerto, mara),
      makeRelation('relation-1', mara, puerto),
    ];

    expect(buildGraphModel([mara, puerto], relations)).toEqual(
      buildGraphModel([puerto, mara], [...relations].reverse()),
    );
  });
});

describe('layout del grafo', () => {
  const model = buildGraphModel(
    [mara, puerto, bruma],
    [
      makeRelation('relation-1', mara, puerto),
      makeRelation('relation-2', mara, bruma, { typeId: REL_MENTOR }),
    ],
  );

  it('devuelve un mapa vacío sin nodos', () => {
    expect(layoutGraph({ nodes: [], edges: [] })).toEqual(new Map());
  });

  it('sitúa un único nodo sin fijar en el centro', () => {
    const single = buildGraphModel([mara], []);
    const positions = layoutGraph(single, new Map(), {
      width: 400,
      height: 200,
    });

    expect(positions.get('entity-mara')).toEqual({
      x: 200,
      y: 100,
      pinned: false,
    });
  });

  it('respeta exactamente la posición fijada, incluso fuera del área', () => {
    const pinned = new Map([['entity-puerto', { x: -50, y: 999 }]]);
    const positions = layoutGraph(model, pinned, {
      width: 400,
      height: 300,
      iterations: 100,
    });

    expect(positions.get('entity-puerto')).toEqual({
      x: -50,
      y: 999,
      pinned: true,
    });
  });

  it('marca como no fijados los nodos libres y los mantiene dentro del área', () => {
    const positions = layoutGraph(model, new Map(), {
      width: 400,
      height: 300,
      padding: 20,
      iterations: 40,
    });

    for (const id of ['entity-mara', 'entity-bruma']) {
      const position = positions.get(id);

      expect(position?.pinned).toBe(false);
      expect(position?.x).toBeGreaterThanOrEqual(20);
      expect(position?.x).toBeLessThanOrEqual(380);
      expect(position?.y).toBeGreaterThanOrEqual(20);
      expect(position?.y).toBeLessThanOrEqual(280);
    }
  });

  it('es determinista con la misma entrada', () => {
    const options = { width: 500, height: 320, iterations: 30 };
    const pinned = new Map([['entity-bruma', { x: 10, y: 10 }]]);

    expect(layoutGraph(model, pinned, options)).toEqual(
      layoutGraph(model, pinned, options),
    );
  });

  it('ignora posiciones fijadas de nodos que no están en el modelo', () => {
    const positions = layoutGraph(
      model,
      new Map([['entity-ajena', { x: 1, y: 2 }]]),
      {
        iterations: 5,
      },
    );

    expect(positions.has('entity-ajena')).toBe(false);
  });
});
