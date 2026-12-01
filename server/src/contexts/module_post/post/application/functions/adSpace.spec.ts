import { adSpaceReachFromGeo, normalizeAdSpace } from './adSpace';
import { AdSpaceMedium } from '../../domain/entity/enum/post-adspace.enums';
import {
  GeoReachScope,
  GeoZoneLevel,
} from 'src/contexts/module_shared/geo-reach/geo-reach.enums';

describe('normalizeAdSpace', () => {
  it('radio: pide banda y dial, y descarta campos de otros medios', () => {
    const res = normalizeAdSpace({
      medium: AdSpaceMedium.radio,
      mediaName: ' Radio Sol ',
      band: 'FM' as any,
      frequency: '99.5',
      coverageArea: 'province' as any,
      coverageName: 'Mendoza',
      formats: ['Spot 30"', 'spot 30"', 'Mención'],
      followers: 1000,
      placeAddress: 'no va',
    });
    expect(res).toEqual({
      medium: 'radio',
      mediaName: 'Radio Sol',
      audience: null,
      formats: ['Spot 30"', 'Mención'],
      mediaUrl: null,
      coverageArea: 'province',
      coverageName: 'Mendoza',
      band: 'FM',
      frequency: '99.5',
      program: null,
      schedule: null,
    });
  });

  it('vía pública exige dirección; online exige link válido', () => {
    expect(() =>
      normalizeAdSpace({
        medium: AdSpaceMedium.outdoor,
        mediaName: 'Cartel',
        outdoorType: 'LED',
      }),
    ).toThrow('Falta la ubicación del cartel en el mapa.');
    expect(() =>
      normalizeAdSpace({
        medium: AdSpaceMedium.influencer,
        mediaName: 'Ana',
        networks: ['Instagram'],
        mediaUrl: 'instagram.com/ana',
      }),
    ).toThrow('http');
    expect(
      normalizeAdSpace({
        medium: AdSpaceMedium.influencer,
        mediaName: 'Ana',
        networks: ['Instagram'],
        mediaUrl: 'https://instagram.com/ana',
        followers: 12000,
      }).followers,
    ).toBe(12000);
  });

  it('rechaza medio inválido y falta de datos', () => {
    expect(() => normalizeAdSpace(null)).toThrow();
    expect(() => normalizeAdSpace({ medium: 'cine' as any, mediaName: 'x' })).toThrow();
    expect(() =>
      normalizeAdSpace({ medium: AdSpaceMedium.radio, mediaName: 'Radio Sol', band: 'FM' as any }),
    ).toThrow('Falta el dial.');
  });
});

describe('adSpaceReachFromGeo (dirección y alcance salen de la ubicación)', () => {
  const areas = {
    province: { key: 'g:mza', name: 'Mendoza' },
    country: { key: 'AR', name: 'Argentina' },
  };

  it('vía pública: la dirección es la del punto del mapa, aunque el cliente mande otra', () => {
    const res = normalizeAdSpace(
      {
        medium: AdSpaceMedium.outdoor,
        mediaName: 'Cartel',
        outdoorType: 'LED',
        placeAddress: 'otra',
      },
      adSpaceReachFromGeo(AdSpaceMedium.outdoor, { description: 'San Martín 100, Mendoza' }),
    );
    expect(res.placeAddress).toBe('San Martín 100, Mendoza');
  });

  it('medios con cobertura: zona, mundo o radio', () => {
    expect(
      adSpaceReachFromGeo(AdSpaceMedium.radio, {
        scope: GeoReachScope.zone,
        zoneLevel: GeoZoneLevel.province,
        areas,
      }),
    ).toEqual({ coverageArea: 'province', coverageName: 'Mendoza' });
    expect(
      adSpaceReachFromGeo(AdSpaceMedium.tv, { scope: GeoReachScope.world }),
    ).toEqual({ coverageArea: 'international', coverageName: null });
    expect(
      adSpaceReachFromGeo(AdSpaceMedium.newspaper, { ratio: 25000 }),
    ).toEqual({ coverageArea: null, coverageName: '25 km a la redonda' });
    expect(adSpaceReachFromGeo(AdSpaceMedium.influencer, { ratio: 5000 })).toEqual({});
  });

  it('el alcance del cliente no pisa al de la ubicación', () => {
    const res = normalizeAdSpace(
      {
        medium: AdSpaceMedium.tv,
        mediaName: 'Canal 7',
        coverageArea: 'neighborhood' as any,
      },
      adSpaceReachFromGeo(AdSpaceMedium.tv, { scope: GeoReachScope.world }),
    );
    expect(res.coverageArea).toBe('international');
  });
});
