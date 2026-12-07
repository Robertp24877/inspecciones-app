'use strict';
// Catálogo de puntos de inspección (español / inglés para el reporte).

const ITEMS = {
  // Generales de habitación
  walls: ['Paredes', 'Walls'],
  paint: ['Pintura', 'Paint'],
  ceiling: ['Techo / cielo raso', 'Ceiling'],
  floor: ['Piso', 'Floor'],
  carpet: ['Alfombra', 'Carpet'],
  baseboards: ['Zócalos / rodapiés', 'Baseboards'],
  doors: ['Puertas', 'Doors'],
  knobs: ['Manillas / jaladores', 'Door knobs / handles'],
  windows: ['Ventanas y mallas', 'Windows & screens'],
  blinds: ['Persianas / cortinas', 'Blinds / window coverings'],
  switches: ['Apagadores', 'Light switches'],
  outlets: ['Tomacorrientes', 'Electrical outlets'],
  gfci: ['Tomacorrientes GFCI', 'GFCI outlets'],
  lights: ['Lámparas / luminarias', 'Light fixtures'],
  fan: ['Abanico de techo', 'Ceiling fan'],
  smoke: ['Detector de humo', 'Smoke detector'],
  vents: ['Rejillas de A/C', 'A/C vents / registers'],
  closet: ['Clóset', 'Closet'],
  closetDoors: ['Puertas del clóset', 'Closet doors'],
  stairs: ['Escaleras / pasamanos', 'Stairs / handrails'],
  doorStops: ['Topes de puerta', 'Door stops'],
  petEvidence: ['Evidencia de mascotas', 'Pet evidence'],

  // Exterior
  roof: ['Techo (exterior)', 'Roof'],
  gutters: ['Canaletas y bajantes', 'Gutters & downspouts'],
  foundation: ['Fundaciones / bases', 'Foundation'],
  siding: ['Paredes exteriores / revestimiento', 'Exterior walls / siding'],
  extPaint: ['Pintura exterior', 'Exterior paint'],
  sprinklers: ['Sprinklers de riego', 'Irrigation sprinklers'],
  lawn: ['Grama / jardín', 'Lawn / landscaping'],
  fences: ['Cercas y portones', 'Fences & gates'],
  driveway: ['Entrada de autos / aceras', 'Driveway & walkways'],
  extLights: ['Luces exteriores', 'Exterior lights'],
  hoseBibs: ['Llaves de agua exteriores', 'Exterior hose bibs'],
  acUnit: ['Unidad exterior de A/C', 'A/C condenser unit'],
  patio: ['Patio / porche', 'Patio / porch'],
  mailbox: ['Buzón', 'Mailbox'],

  // Entrada principal
  frontDoor: ['Puerta principal', 'Front door'],
  locks: ['Cerraduras / deadbolt', 'Locks / deadbolt'],
  frontHandle: ['Manilla / jalador', 'Handle / knob'],
  doorbell: ['Timbre', 'Doorbell'],
  porchLight: ['Luz de entrada', 'Porch light'],
  weatherstrip: ['Marco y burlete', 'Door frame & weatherstripping'],
  peephole: ['Mirilla', 'Peephole'],
  screenDoor: ['Puerta de malla / tormenta', 'Screen / storm door'],

  // Cocina
  cabinets: ['Gabinetes', 'Cabinets'],
  countertops: ['Topes / encimeras', 'Countertops'],
  backsplash: ['Backsplash', 'Backsplash'],
  sink: ['Fregadero', 'Sink'],
  faucet: ['Grifo', 'Faucet'],
  disposal: ['Triturador de basura', 'Garbage disposal'],
  underSink: ['Plomería bajo el fregadero', 'Plumbing under sink'],
  stove: ['Estufa / horno', 'Range / oven'],
  hood: ['Extractor / campana', 'Range hood / exhaust fan'],
  microwave: ['Microondas', 'Microwave'],
  fridge: ['Refrigerador', 'Refrigerator'],
  dishwasher: ['Lavaplatos', 'Dishwasher'],
  pantry: ['Despensa', 'Pantry'],

  // Baño
  toilet: ['Inodoro', 'Toilet'],
  lavatory: ['Lavamanos', 'Bathroom sink'],
  tub: ['Bañera / ducha', 'Tub / shower'],
  showerValve: ['Regadera y llaves de ducha', 'Shower head & valve'],
  showerDoor: ['Puerta / barra de cortina', 'Shower door / curtain rod'],
  tile: ['Azulejos y lechada', 'Tile & grout'],
  caulk: ['Silicón / sellador', 'Caulking'],
  vanity: ['Gabinete del lavamanos', 'Vanity cabinet'],
  mirror: ['Espejo / botiquín', 'Mirror / medicine cabinet'],
  bathFan: ['Extractor de baño', 'Bathroom exhaust fan'],
  accessories: ['Toallero / portapapel', 'Towel bars / TP holder'],
  leaks: ['Plomería / fugas', 'Plumbing / leaks'],

  // Lavandería
  washerHookup: ['Conexiones de agua', 'Washer water connections'],
  drain: ['Desagüe', 'Drain'],
  dryerVent: ['Conexión / ventilación de secadora', 'Dryer hookup / vent'],
  washerDryer: ['Lavadora / secadora', 'Washer / dryer'],
  waterHeater: ['Calentador de agua', 'Water heater'],

  // Garaje
  garageDoor: ['Puerta de garaje', 'Garage door'],
  opener: ['Abridor y control remoto', 'Opener & remote'],
  sensors: ['Sensores de seguridad', 'Safety sensors'],
  concrete: ['Piso de concreto', 'Concrete floor'],
  entryDoor: ['Puerta de acceso a la casa', 'Entry door to house'],
  panel: ['Panel eléctrico / breakers', 'Electrical panel / breakers'],

  // Ático
  atticAccess: ['Acceso / escalera del ático', 'Attic access / ladder'],
  insulation: ['Aislamiento', 'Insulation'],
  framing: ['Estructura / vigas', 'Framing / rafters'],
  moisture: ['Filtraciones / humedad', 'Leaks / moisture'],
  ducts: ['Ductos de A/C', 'A/C ductwork'],
  ventilation: ['Ventilación', 'Ventilation'],
  wiring: ['Cableado eléctrico', 'Electrical wiring'],
  pests: ['Plagas', 'Pests'],

  // Sótano
  sumpPump: ['Bomba de sumidero', 'Sump pump'],

  // Sistemas generales
  hvac: ['Sistema A/C y calefacción', 'HVAC system'],
  acFilter: ['Filtro de A/C', 'A/C filter'],
  thermostat: ['Termostato', 'Thermostat'],
  waterPressure: ['Presión de agua', 'Water pressure'],
  mainShutoff: ['Llave de paso principal', 'Main water shutoff'],
  coDetector: ['Detectores de humo / CO', 'Smoke / CO detectors'],
  keys: ['Llaves y controles entregados', 'Keys & remotes returned'],
};

const ROOM_BASE = ['walls', 'paint', 'ceiling', 'floor', 'carpet', 'baseboards', 'doors', 'knobs', 'doorStops',
  'windows', 'blinds', 'switches', 'outlets', 'lights', 'fan', 'smoke', 'vents'];

// Tipos de área: nombre (es/en), si se numera, y sus puntos por defecto.
const AREA_TYPES = {
  exterior: { es: 'Exterior', en: 'Exterior',
    items: ['roof', 'gutters', 'foundation', 'siding', 'extPaint', 'windows', 'sprinklers', 'lawn',
      'fences', 'driveway', 'patio', 'extLights', 'hoseBibs', 'acUnit', 'mailbox'] },
  entrada: { es: 'Entrada principal', en: 'Main entrance',
    items: ['frontDoor', 'locks', 'frontHandle', 'weatherstrip', 'peephole', 'doorbell', 'porchLight', 'screenDoor'] },
  sala: { es: 'Sala', en: 'Living room', items: ROOM_BASE },
  comedor: { es: 'Comedor', en: 'Dining room', items: ROOM_BASE },
  cocina: { es: 'Cocina', en: 'Kitchen',
    items: ['cabinets', 'countertops', 'backsplash', 'sink', 'faucet', 'underSink', 'disposal', 'stove', 'hood',
      'microwave', 'fridge', 'dishwasher', 'pantry', 'walls', 'paint', 'ceiling', 'floor', 'baseboards',
      'doors', 'windows', 'blinds', 'switches', 'gfci', 'outlets', 'lights', 'fan', 'smoke'] },
  pasillo: { es: 'Pasillo', en: 'Hallway',
    items: ['walls', 'paint', 'ceiling', 'floor', 'carpet', 'baseboards', 'closet', 'closetDoors', 'switches',
      'outlets', 'lights', 'smoke', 'vents', 'stairs'] },
  habitacion: { es: 'Habitación', en: 'Bedroom', numbered: true, firstEs: 'Habitación principal', firstEn: 'Primary bedroom',
    items: [...ROOM_BASE, 'closet', 'closetDoors'] },
  bano: { es: 'Baño', en: 'Bathroom', numbered: true, firstEs: 'Baño principal', firstEn: 'Primary bathroom',
    items: ['toilet', 'lavatory', 'faucet', 'vanity', 'mirror', 'tub', 'showerValve', 'showerDoor', 'tile', 'caulk',
      'leaks', 'bathFan', 'accessories', 'walls', 'paint', 'ceiling', 'floor', 'baseboards', 'doors', 'knobs', 'doorStops',
      'windows', 'switches', 'gfci', 'lights'] },
  lavanderia: { es: 'Lavandería', en: 'Laundry room',
    items: ['washerHookup', 'drain', 'dryerVent', 'washerDryer', 'waterHeater', 'cabinets', 'walls', 'paint',
      'floor', 'doors', 'switches', 'outlets', 'lights'] },
  garaje: { es: 'Garaje', en: 'Garage',
    items: ['garageDoor', 'opener', 'sensors', 'concrete', 'walls', 'ceiling', 'entryDoor', 'locks', 'windows',
      'switches', 'outlets', 'lights', 'waterHeater', 'panel'] },
  atico: { es: 'Ático', en: 'Attic',
    items: ['atticAccess', 'insulation', 'framing', 'moisture', 'ducts', 'ventilation', 'wiring', 'pests'] },
  sotano: { es: 'Sótano', en: 'Basement',
    items: ['walls', 'foundation', 'moisture', 'floor', 'ceiling', 'stairs', 'sumpPump', 'switches', 'outlets',
      'lights', 'windows'] },
  sistemas: { es: 'Sistemas generales', en: 'General systems',
    items: ['hvac', 'acFilter', 'thermostat', 'panel', 'waterHeater', 'waterPressure', 'mainShutoff',
      'coDetector', 'pests', 'petEvidence', 'keys'] },
  otro: { es: 'Otra área', en: 'Other area', items: ROOM_BASE },
};

const STATUS = {
  pending: { es: 'Pendiente', en: 'Not reviewed' },
  ok: { es: 'OK', en: 'OK' },
  repair: { es: 'Reparar', en: 'Repair' },
  replace: { es: 'Reemplazar', en: 'Replace' },
  na: { es: 'N/A', en: 'N/A' },
};

const INSPECTION_TYPES = {
  moveout: { es: 'Salida de inquilino', en: 'Move-out' },
  movein: { es: 'Entrada de inquilino', en: 'Move-in' },
  routine: { es: 'Rutina', en: 'Routine' },
};

// Key ancillary items (filters, alarms, extinguishers) shown on the report cover.
const ANCILLARY_TYPES = {
  airFilter: { en: 'Air filter', detail: 'Size, e.g. 20 x 25 x 1', statuses: ['Clean', 'New', 'Dirty', 'Missing'] },
  smokeWired: { en: 'Smoke alarm (wired)', detail: 'Exp. date, e.g. Apr 2035', statuses: ['Passed', 'Failed', 'Not tested', 'Missing'] },
  smokeWireless: { en: 'Smoke alarm (wireless)', detail: 'Exp. date, e.g. Apr 2035', statuses: ['Passed', 'Failed', 'Not tested', 'Missing'] },
  smokeCo: { en: 'Smoke/CO combo alarm', detail: 'Exp. date, e.g. Apr 2035', statuses: ['Passed', 'Failed', 'Not tested', 'Missing'] },
  coDetector: { en: 'CO detector', detail: 'Exp. date, e.g. Apr 2035', statuses: ['Passed', 'Failed', 'Not tested', 'Missing'] },
  extinguisher: { en: 'Fire extinguisher', detail: 'Exp. date, e.g. Apr 2030', statuses: ['Charged', 'Discharged', 'Expired', 'Missing'] },
};
const ANCILLARY_GOOD = ['Clean', 'New', 'Passed', 'Charged'];
const ANCILLARY_NEUTRAL = ['Not tested'];

// Smell test options for each area.
const SMELLS = ['No odor', 'Musty', 'Pet', 'Smoke', 'Mildew', 'Sewer', 'Garbage', 'Chemical'];
