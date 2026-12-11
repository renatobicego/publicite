import * as forge from 'node-forge';

import { ArcaError } from '../arca.errors';
import { parseXml } from '../arca.soap';
import {
  buildTra,
  certificateNotAfter,
  parseLoginCmsResponse,
  requestWsaaTicket,
  signTra,
} from '../arca.wsaa';
import {
  FAKE_SIGN,
  FAKE_TOKEN,
  fakeFetch,
  loginOk,
  soapFault,
  testCredentials,
} from './arca.fake';

/** Todos los OID del árbol ASN.1. */
function collectOids(node: any, out: string[] = []): string[] {
  if (node?.type === forge.asn1.Type.OID && typeof node.value === 'string') {
    out.push(forge.asn1.derToOid(node.value));
  } else if (Array.isArray(node?.value)) {
    node.value.forEach((child: any) => collectOids(child, out));
  }
  return out;
}

describe('WSAA', () => {
  it('arma el TRA con ±10 minutos y el servicio', () => {
    const now = new Date('2026-12-09T15:00:00.000Z');
    const tra = buildTra('ws_sr_padron_a13', now);
    expect(tra).toContain('<loginTicketRequest version="1.0">');
    expect(tra).toContain(`<uniqueId>${now.getTime() / 1000}</uniqueId>`);
    expect(tra).toContain('<generationTime>2026-12-09T14:50:00+00:00</generationTime>');
    expect(tra).toContain('<expirationTime>2026-12-09T15:10:00+00:00</expirationTime>');
    expect(tra).toContain('<service>ws_sr_padron_a13</service>');
  });

  it('firma en CMS SignedData con el TRA adentro, SHA-256 y el certificado', () => {
    const credentials = testCredentials();
    const tra = buildTra('ws_sr_padron_a13');
    const cms = signTra(tra, credentials);

    const asn1 = forge.asn1.fromDer(forge.util.decode64(cms));
    const message = forge.pkcs7.messageFromAsn1(asn1) as any;
    expect(message.type).toBe(forge.pki.oids.signedData);
    // -nodetach: el contenido viaja dentro del CMS.
    expect(forge.util.decodeUtf8(message.rawCapture.content.value[0].value)).toBe(tra);
    expect(message.certificates).toHaveLength(1);
    expect(forge.pki.certificateToPem(message.certificates[0])).toBe(credentials.certPem);
    const oids = collectOids(asn1);
    expect(oids).toContain(forge.pki.oids.sha256);
    expect(oids).toContain(forge.pki.oids.messageDigest);
    expect(oids).toContain(forge.pki.oids.signingTime);
    expect(oids).not.toContain(forge.pki.oids.sha1);
  });

  it('una clave que no es PEM es un error de certificado', () => {
    expect(() =>
      signTra('<x/>', { certPem: testCredentials().certPem, keyPem: 'no es una clave' }),
    ).toThrow(ArcaError);
  });

  it('lee el vencimiento del certificado', () => {
    expect(certificateNotAfter(testCredentials().certPem)!.getTime()).toBeGreaterThan(Date.now());
    expect(certificateNotAfter('basura')).toBeNull();
  });

  it('lee token, sign y vencimiento del loginCmsReturn escapado', () => {
    const body = parseXml(loginOk(12 * 60 * 60 * 1000).body);
    const ticket = parseLoginCmsResponse(body);
    expect(ticket.token).toBe(FAKE_TOKEN);
    expect(ticket.sign).toBe(FAKE_SIGN);
    expect(ticket.expiresAt.getTime()).toBeGreaterThan(Date.now() + 11 * 60 * 60 * 1000);
  });

  it('pide el ticket con loginCms e in0', async () => {
    const { fetchImpl, calls } = fakeFetch(() => loginOk());
    const ticket = await requestWsaaTicket('ws_sr_padron_a13', testCredentials(), {
      fetchImpl,
      url: 'https://wsaa.test/LoginCms',
    });
    expect(ticket.token).toBe(FAKE_TOKEN);
    expect(calls).toHaveLength(1);
    expect(calls[0].soapMethod).toBe('loginCms');
    expect(calls[0].body).toContain('xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov"');
    expect(calls[0].body).toMatch(/<wsaa:in0>[A-Za-z0-9+/=]+<\/wsaa:in0>/);
  });

  it('coe.alreadyAuthenticated → ticket_in_use', async () => {
    const { fetchImpl } = fakeFetch(() => soapFault('wsaa-fault-already-authenticated.xml'));
    await expect(
      requestWsaaTicket('ws_sr_padron_a13', testCredentials(), { fetchImpl }),
    ).rejects.toMatchObject({ kind: 'ticket_in_use' });
  });

  it('certificado vencido → certificate', async () => {
    const { fetchImpl } = fakeFetch(() => soapFault('wsaa-fault-cert-expired.xml'));
    await expect(
      requestWsaaTicket('ws_sr_padron_a13', testCredentials(), { fetchImpl }),
    ).rejects.toMatchObject({ kind: 'certificate' });
  });
});
