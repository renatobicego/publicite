import {
  arcaDate,
  comparePersona,
  evaluateArcaPersonas,
  fieldMatches,
  normalizeName,
  wordMatches,
} from '../application/functions/compareArcaIdentity';

// Datos ficticios.
const declared = {
  dni: '30111222',
  name: 'Juan Carlos',
  lastName: 'Pérez Gómez',
  birthDate: '1985-03-15',
};
const persona = {
  idPersona: '20301112224',
  nombre: 'JUAN CARLOS',
  apellido: 'PEREZ GOMEZ',
  numeroDocumento: '30111222',
  fechaNacimiento: '1985-03-15T12:00:00-03:00',
};

describe('normalizeName', () => {
  it('mayúsculas, sin tildes ni signos, espacios simples', () => {
    expect(normalizeName("  María-José  O'Brien ")).toBe('MARIA JOSE O BRIEN');
    expect(normalizeName('Muñoz')).toBe('MUNOZ');
    expect(normalizeName('Höllmayer')).toBe('HOLLMAYER');
    expect(normalizeName(undefined)).toBe('');
  });
});

describe('comparación de nombres', () => {
  it('coincide con tildes de un lado y no del otro', () => {
    expect(comparePersona(declared, persona)).toBe('coincide');
  });

  it('coincide si omite el segundo nombre', () => {
    expect(comparePersona({ ...declared, name: 'Juan' }, persona)).toBe('coincide');
  });

  it('coincide si omite un apellido', () => {
    expect(comparePersona({ ...declared, lastName: 'Gomez' }, persona)).toBe('coincide');
  });

  it('coincide con la letra que ARCA pierde (la cambia por un espacio)', () => {
    // Caso real: un apellido con diéresis vino como "REYES H LLMAYER".
    const arca = { ...persona, apellido: 'REYES H LLMAYER' };
    expect(comparePersona({ ...declared, lastName: 'Höllmayer' }, arca)).toBe('coincide');
    expect(comparePersona({ ...declared, lastName: 'Reyes Höllmayer' }, arca)).toBe('coincide');
  });

  it('coincide con la letra que ARCA pierde (desaparece)', () => {
    const arca = { ...persona, apellido: 'MLLER' };
    expect(comparePersona({ ...declared, lastName: 'Müller' }, arca)).toBe('coincide');
  });

  it('no coincide con otro apellido', () => {
    expect(comparePersona({ ...declared, lastName: 'Rodríguez' }, persona)).toBe('apellido_distinto');
  });

  it('no coincide con otro nombre', () => {
    expect(comparePersona({ ...declared, name: 'Pedro' }, persona)).toBe('nombre_distinto');
  });

  it('una partícula sola no alcanza ("DE")', () => {
    const arca = { ...persona, apellido: 'DE LA TORRE' };
    expect(comparePersona({ ...declared, lastName: 'De la Fuente' }, arca)).toBe('apellido_distinto');
    expect(comparePersona({ ...declared, lastName: 'de la Torre' }, arca)).toBe('coincide');
  });

  it('una inicial sola no alcanza', () => {
    expect(comparePersona({ ...declared, name: 'J.' }, persona)).toBe('nombre_distinto');
  });

  it('acepta el apellido pegado ("D\'Angelo" = "DANGELO")', () => {
    const arca = { ...persona, apellido: 'DANGELO' };
    expect(comparePersona({ ...declared, lastName: "D'Angelo" }, arca)).toBe('coincide');
  });

  it('registro viejo con todo en el apellido', () => {
    const arca = { ...persona, nombre: undefined, apellido: 'PEREZ GOMEZ JUAN CARLOS' };
    expect(comparePersona(declared, arca)).toBe('coincide');
  });

  it('no tolera más de lo debido en palabras cortas', () => {
    expect(wordMatches('ANA', 'AN')).toBe(false);
    expect(wordMatches('LUIS', 'LU S')).toBe(true);
    expect(wordMatches('LUIS', 'LUCAS')).toBe(false);
    expect(fieldMatches('', 'PEREZ')).toBe(false);
  });
});

describe('fecha de nacimiento', () => {
  it('si ARCA la trae, tiene que coincidir', () => {
    expect(comparePersona({ ...declared, birthDate: '1985-03-16' }, persona)).toBe('fecha_distinta');
  });

  it('se toma el día del texto, sin correrlo por zona horaria', () => {
    const arca = { ...persona, fechaNacimiento: '1985-03-15T00:00:00-03:00' };
    expect(comparePersona(declared, arca)).toBe('coincide');
  });

  it('si ARCA no la trae, no se compara', () => {
    expect(comparePersona({ ...declared, birthDate: '2000-01-01' }, { ...persona, fechaNacimiento: undefined })).toBe('coincide');
  });

  it('acepta dd/mm/aaaa', () => {
    expect(arcaDate('15/03/1985')).toBe('1985-03-15');
    expect(arcaDate('cualquier cosa')).toBeNull();
  });
});

describe('evaluateArcaPersonas', () => {
  it('coincide', () => {
    expect(evaluateArcaPersonas(declared, [persona], { incomplete: false })).toEqual({
      status: 'coincide',
      outcomeCode: 'coincide',
    });
  });

  it('persona fallecida → no_coincide aunque el nombre coincida', () => {
    const fallecida = { ...persona, fechaFallecimiento: '2020-06-01T12:00:00-03:00' };
    expect(evaluateArcaPersonas(declared, [fallecida], { incomplete: false })).toEqual({
      status: 'no_coincide',
      outcomeCode: 'fallecida',
    });
  });

  it('datos distintos → no_coincide con el motivo', () => {
    expect(
      evaluateArcaPersonas({ ...declared, lastName: 'Rodríguez' }, [persona], { incomplete: false }),
    ).toEqual({ status: 'no_coincide', outcomeCode: 'apellido_distinto' });
  });

  it('con varios CUIT/CUIL alcanza con que uno coincida', () => {
    const otra = { ...persona, idPersona: '27301112225', nombre: 'MARIA', apellido: 'LOPEZ' };
    expect(evaluateArcaPersonas(declared, [otra, persona], { incomplete: false }).status).toBe('coincide');
  });

  it('sin personas → sin_verificar (DNI no encontrado)', () => {
    expect(evaluateArcaPersonas(declared, [], { incomplete: false })).toEqual({
      status: 'sin_verificar',
      outcomeCode: 'dni_no_encontrado',
    });
  });

  it('ignora personas con otro número de documento', () => {
    const otraDni = { ...persona, numeroDocumento: '99999999' };
    expect(evaluateArcaPersonas(declared, [otraDni], { incomplete: false }).status).toBe('sin_verificar');
  });

  it('si faltó consultar alguna y ninguna coincide → sin_verificar', () => {
    const otra = { ...persona, nombre: 'MARIA', apellido: 'LOPEZ' };
    expect(evaluateArcaPersonas(declared, [otra], { incomplete: true })).toEqual({
      status: 'sin_verificar',
      outcomeCode: 'arca_error',
    });
  });
});
