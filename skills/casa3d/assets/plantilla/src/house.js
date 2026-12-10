// Catálogo y valores por defecto. Lo usan el plano 2D, el modelo 3D y scripts/validar.mjs.
//
// El plano de cada proyecto vive en data/plano.json (lo escribe Claude a partir del croquis y las fotos,
// y luego lo edita el usuario en el navegador). Formato completo: references/formato-plano.md de la skill casa3d.
//
// Unidades: metros. Ejes de planta:
//   x = de izquierda a derecha, mirando la fachada desde la calle
//   y = desde la fachada (y = 0) hacia el fondo de la casa

export const T = 0.25; // muro grueso típico (perimetral / portante)
export const P = 0.15; // tabique típico
export const CEIL = 2.6; // altura piso-techo por defecto (cada plano la fija en "height")
export const DOOR_H = 2.1;
export const ARCH_H = 2.4;
export const POLY_H = 2.65; // altura del techo de policarbonato de los ambientes con open: "poly"

export const ZONES = {
  social: 'Social',
  intimo: 'Dormitorios y estudio',
  servicio: 'Servicios',
  exterior: 'Abierto (patio, lavandería)',
  ajeno: 'No es de la casa',
};

// Vanos: atraviesan el muro (la hornacina solo lo rebaja). Para agregar un tipo nuevo basta con sumarlo aquí.
export const OPENING_TYPES = {
  door: { label: 'Puerta', w: 0.8, sill: 0, head: 2.1, door: true },
  glassdoor: { label: 'Puerta de vidrio', w: 0.85, sill: 0, head: 2.1, door: true },
  irondoor: { label: 'Puerta de fierro', w: 0.9, sill: 0, head: 2.2, door: true },
  opening: { label: 'Vano sin puerta', w: 0.9, sill: 0, head: 2.1 },
  window: { label: 'Ventana', w: 1.2, sill: 1.0, head: 2.2, window: true },
  highwindow: { label: 'Ventana alta', w: 0.8, sill: 1.8, head: 2.4, window: true },
  glasspanel: { label: 'Paño de vidrio fijo', w: 0.6, sill: 0, head: null, window: true }, // head null = hasta el techo
  niche: { label: 'Hornacina', w: 0.8, sill: 1.1, head: 1.9, depth: 0.12 },
};
// Puertas: opcionalmente leaves: [a, b] (dos hojas de distinto ancho, a = la del inicio del borde)
// y glassTop: true (vidrio encima de la puerta hasta el techo, sin muro).

// Empotrados: elementos fijos pegados a una pared (no la atraviesan). z1 = null → hasta el techo.
export const FIXTURE_TYPES = {
  closet: { label: 'Closet empotrado', short: 'Closet', w: 1.2, depth: 0.6, z0: 0, z1: null },
  lowcab: { label: 'Mueble bajo', short: 'Mueble bajo', w: 1.2, depth: 0.6, z0: 0, z1: 0.9 },
  highcab: { label: 'Mueble alto', short: 'Mueble alto', w: 1.2, depth: 0.35, z0: 1.5, z1: 2.2 },
  // muro que baja del techo sin llegar al piso; cruza el ambiente hasta la pared de enfrente
  dropwall: { label: 'Muro colgante', short: 'Muro colgante', w: 0.15, depth: 'across', z0: 2.1, z1: null, wLabel: 'Espesor', dLabel: 'Largo' },
};

// Piso por defecto según la zona (cada ambiente puede fijar el suyo con "floor": una clave de src/textures.js)
export const ZONE_FLOORS = { social: 'woodGrey', intimo: 'woodRustic', servicio: 'greyTile', exterior: 'cement', ajeno: 'cement' };

const rect = (x1, y1, x2, y2) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];

// Casa de ejemplo: solo se usa si el proyecto todavía no tiene data/plano.json ni data/plano-inicial.json.
// Vanos y empotrados en coordenadas absolutas: lado del ambiente (s frente, n fondo, w izq., e der.)
// y tramo a–b sobre ese lado (x si el lado es s/n, y si es w/e).
export const DEFAULT_PLAN = {
  name: 'Casa de ejemplo',
  height: 2.6,
  notes: 'Plano de ejemplo: reemplázalo por el de tu casa (data/plano.json).',
  footprint: [[0, 0], [8, 0], [8, 10], [0, 10]],
  rooms: [
    { id: 'sala', name: 'Sala comedor', zone: 'social', poly: rect(0.25, 0.25, 4.85, 5.0) },
    { id: 'dorm', name: 'Dormitorio', zone: 'intimo', poly: rect(5.0, 0.25, 7.75, 3.6) },
    { id: 'bano', name: 'Baño', zone: 'servicio', poly: rect(5.0, 3.75, 7.75, 5.6), floor: 'whiteTile',
      wallFinish: [{ z0: 0, z1: 1.8, tex: 'whiteTile' }] },
    { id: 'cocina', name: 'Cocina', zone: 'servicio', poly: rect(0.25, 5.15, 4.85, 7.6) },
    { id: 'lavanderia', name: 'Lavandería', zone: 'servicio', poly: rect(5.0, 5.75, 7.75, 7.6) },
    { id: 'patio', name: 'Patio', zone: 'exterior', open: 'sky', poly: rect(0.25, 7.75, 7.75, 9.75) },
  ],
  openings: [
    { room: 'sala', side: 's', a: 0.9, b: 1.85, type: 'door', hinge: 'lo', swing: 'in' }, // puerta de calle
    { room: 'sala', side: 's', a: 2.6, b: 4.2, type: 'window', sill: 0.9, head: 2.2 },
    { room: 'dorm', side: 's', a: 5.7, b: 7.1, type: 'window', sill: 1.0, head: 2.2 },
    { room: 'dorm', side: 'w', a: 2.6, b: 3.4, type: 'door', hinge: 'hi', swing: 'in' }, // dormitorio ← sala
    { room: 'bano', side: 'w', a: 4.1, b: 4.8, type: 'door', hinge: 'lo', swing: 'in' }, // baño ← sala
    { room: 'sala', side: 'n', a: 2.0, b: 3.0, type: 'opening', head: ARCH_H }, // sala → cocina
    { room: 'cocina', side: 'e', a: 6.3, b: 7.1, type: 'door', hinge: 'lo', swing: 'out' }, // cocina → lavandería
    { room: 'cocina', side: 'n', a: 1.0, b: 1.85, type: 'glassdoor', hinge: 'lo', swing: 'out' }, // cocina → patio
    { room: 'cocina', side: 'n', a: 2.6, b: 3.8, type: 'window', sill: 1.0, head: 2.2 },
    { room: 'lavanderia', side: 'n', a: 5.8, b: 6.9, type: 'window', sill: 1.0, head: 2.2 },
  ],
  fixtures: [
    { room: 'dorm', side: 'e', a: 0.6, b: 2.4, type: 'closet', depth: 0.6, z0: 0, z1: null },
    { room: 'cocina', side: 'w', a: 5.3, b: 7.4, type: 'lowcab', depth: 0.6, z0: 0, z1: 0.9 },
  ],
};

export const zoneColors = {
  social: '#efe5d6',
  intimo: '#e1e8f1',
  servicio: '#e3eee4',
  exterior: '#f1f4f6',
  ajeno: '#ebe8e4',
};
