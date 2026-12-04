import { ExecutionContext, INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Model, Types } from 'mongoose';
import * as request from 'supertest';

import {
  isValidNick,
  isValidTeamName,
  nickNorm,
} from '../cubitoRun/application/functions/cubito-run.names';
import {
  CHANGED_SESSION,
  NO_SESSION,
  resolvePlayer,
} from '../cubitoRun/application/functions/cubito-run.session';
import { CubitoRunService } from '../cubitoRun/application/service/cubito-run.service';
import { CubitoRunRepository } from '../cubitoRun/infraestructure/repository/cubito-run.repository';
import {
  CUBITO_RUN_MODELS,
  CubitoRunNickRankingSchema,
  CubitoRunNickSchema,
  CubitoRunSaveSchema,
  CubitoRunTeamRankingSchema,
  CubitoRunTeamSchema,
} from '../cubitoRun/infraestructure/schemas/cubito-run.schemas';
import { CubitoRunModule } from '../cubitoRun/infraestructure/module/cubito-run.module';
import { AllExceptionsFilter } from 'src/contexts/module_shared/exceptionFilter/infrastructure/exception.filter';
import { ClerkAuthGuardOptional } from 'src/contexts/module_shared/auth/clerk-auth/clerk.auth.guard.optional';

/** El "token" que guarda el juego: sin firma, sólo dice qué cuenta cree tener. */
function gameToken(userId: string): string {
  const enc = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${enc({ alg: 'none' })}.${enc({ sub: userId, name: 'Jugador' })}.`;
}

async function expectMessage(promise: Promise<unknown>, message: string) {
  await expect(promise).rejects.toMatchObject({ response: message });
}

describe('Cubito Run - reglas de nicks y equipos', () => {
  it('normaliza los nicks para que no se puedan copiar', () => {
    expect(nickNorm('Cub1to')).toBe('cubito');
    expect(nickNorm('  CUBITO  ')).toBe('cubito');
    expect(nickNorm('Ñandú-7.x')).toBe('nandutx');
    expect(nickNorm('L0l@')).toBe('ioia');
  });

  it('valida el largo y los caracteres del nick', () => {
    expect(isValidNick('Cubito')).toBe(true);
    expect(isValidNick('Ñandú 2')).toBe(true);
    expect(isValidNick('ab')).toBe(false);
    expect(isValidNick('a'.repeat(17))).toBe(false);
    expect(isValidNick('...--')).toBe(false);
    expect(isValidNick('hola<b>')).toBe(false);
    expect(isValidNick(42)).toBe(false);
  });

  it('valida el nombre del equipo', () => {
    expect(isValidTeamName('Los Cubitos')).toBe(true);
    expect(isValidTeamName('a'.repeat(25))).toBe(false);
    expect(isValidTeamName('a.b')).toBe(false);
  });
});

describe('Cubito Run - quién juega', () => {
  const userId = new Types.ObjectId().toString();

  it('es el usuario de la sesión de Clerk', () => {
    expect(resolvePlayer(userId, gameToken(userId))).toBe(userId);
    expect(resolvePlayer(userId, undefined)).toBe(userId);
    expect(resolvePlayer(userId, 'basura')).toBe(userId);
  });

  it('sin sesión no hay cuenta', () => {
    expect(() => resolvePlayer(undefined, gameToken(userId))).toThrow(NO_SESSION);
    expect(() => resolvePlayer('abc', gameToken(userId))).toThrow(NO_SESSION);
  });

  it('si el juego tiene guardada otra cuenta, se lo avisa para que la olvide', () => {
    const other = new Types.ObjectId().toString();
    expect(() => resolvePlayer(userId, gameToken(other))).toThrow(CHANGED_SESSION);
  });
});

describe('Cubito Run - servicio contra Mongo', () => {
  let mongod: MongoMemoryServer;
  let service: CubitoRunService;
  let nickModel: Model<any>;
  let teamModel: Model<any>;
  let saveModel: Model<any>;
  let nickRankingModel: Model<any>;
  let teamRankingModel: Model<any>;

  const newUser = () => new Types.ObjectId().toString();

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    nickModel = mongoose.model(CUBITO_RUN_MODELS.nick, CubitoRunNickSchema);
    nickRankingModel = mongoose.model(CUBITO_RUN_MODELS.nickRanking, CubitoRunNickRankingSchema);
    teamModel = mongoose.model(CUBITO_RUN_MODELS.team, CubitoRunTeamSchema);
    teamRankingModel = mongoose.model(CUBITO_RUN_MODELS.teamRanking, CubitoRunTeamRankingSchema);
    saveModel = mongoose.model(CUBITO_RUN_MODELS.save, CubitoRunSaveSchema);
    await Promise.all(
      [nickModel, nickRankingModel, teamModel, teamRankingModel, saveModel].map((m) => m.init()),
    );
    const repository = new CubitoRunRepository(
      nickModel,
      nickRankingModel,
      teamModel,
      teamRankingModel,
      saveModel,
    );
    service = new CubitoRunService(repository);
  });

  afterEach(async () => {
    await Promise.all(
      [nickModel, nickRankingModel, teamModel, teamRankingModel, saveModel].map((m) =>
        m.deleteMany({}),
      ),
    );
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  describe('nicks', () => {
    it('reserva hasta 3 nicks y los devuelve en orden', async () => {
      const ana = newUser();
      await service.reserveNick(ana, 'Uno');
      await service.reserveNick(ana, 'Dos');
      await service.reserveNick(ana, 'Tres');
      // Volver a reservar uno propio no hace nada.
      await service.reserveNick(ana, 'uno');
      await expectMessage(service.reserveNick(ana, 'Cuatro'), 'Ya tenés 3 nicks reservados');
      expect(await service.myNicks(ana)).toEqual([{ nick: 'Uno' }, { nick: 'Dos' }, { nick: 'Tres' }]);
    });

    it('no deja reservar un nick ajeno ni una copia', async () => {
      const ana = newUser();
      const bruno = newUser();
      await service.reserveNick(ana, 'Cubito');
      expect(await service.isNickAvailable('Cub1to')).toBe(false);
      expect(await service.isNickAvailable('Otro')).toBe(true);
      expect(await service.isNickAvailable('x')).toBe(false);
      await expectMessage(service.reserveNick(bruno, 'Cub1to'), 'Ese nick ya es de otro jugador');
      await expectMessage(service.reserveNick(bruno, '!!'), 'Nick inválido: de 3 a 16 letras o números');
    });

    it('un nick suelto queda bloqueado 30 días para otros, no para su dueño', async () => {
      const ana = newUser();
      const bruno = newUser();
      await service.reserveNick(ana, 'Cubito');
      await service.releaseNick(ana, 'Cubito');
      expect(await service.myNicks(ana)).toEqual([]);
      await expectMessage(
        service.reserveNick(bruno, 'Cubito'),
        'Ese nick se soltó hace poco: queda libre 30 días después',
      );
      await service.reserveNick(ana, 'Cubito');
      expect(await service.myNicks(ana)).toEqual([{ nick: 'Cubito' }]);

      await service.releaseNick(ana, 'Cubito');
      await nickModel.updateOne(
        { nickNorm: 'cubito' },
        { releasedAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) },
      );
      expect(await service.isNickAvailable('Cubito')).toBe(true);
      await service.reserveNick(bruno, 'CUBITO');
      expect(await service.myNicks(bruno)).toEqual([{ nick: 'CUBITO' }]);
    });

    it('sólo el dueño suelta un nick', async () => {
      const ana = newUser();
      await service.reserveNick(ana, 'Cubito');
      await expectMessage(service.releaseNick(newUser(), 'Cubito'), 'Ese nick no es tuyo');
    });

    it('dos reservas simultáneas no pasan el tope de 3', async () => {
      const ana = newUser();
      await service.reserveNick(ana, 'Uno');
      await service.reserveNick(ana, 'Dos');
      await Promise.allSettled([
        service.reserveNick(ana, 'Tres'),
        service.reserveNick(ana, 'Cuatro'),
        service.reserveNick(ana, 'Cinco'),
      ]);
      expect((await service.myNicks(ana)).length).toBeLessThanOrEqual(3);
    });
  });

  describe('ranking individual', () => {
    it('sólo modo difícil, con nick propio, y queda el mejor', async () => {
      const ana = newUser();
      await service.reserveNick(ana, 'Ana');
      await expectMessage(
        service.saveHardScore(ana, 'Ana', 'facil', 100, 1, 10),
        'Solo el modo difícil entra al ranking',
      );
      await expectMessage(
        service.saveHardScore(newUser(), 'Ana', 'dificil', 100, 1, 10),
        'Ese nick no es tuyo',
      );
      await expectMessage(service.saveHardScore(ana, 'Ana', 'dificil', 3_000_001, 1, 10), 'puntaje inválido');
      await expectMessage(service.saveHardScore(ana, 'Ana', 'dificil', 10, 101, 10), 'datos inválidos');
      await expectMessage(service.saveHardScore(ana, 'Ana', 'dificil', 10.5, 1, 10), 'puntaje inválido');

      await service.saveHardScore(ana, 'Ana', 'dificil', 500, 5, 100);
      await service.saveHardScore(ana, 'Ana', 'dificil', 400, 9, 50); // peor: menos puntos
      await service.saveHardScore(ana, 'Ana', 'dificil', 500, 6, 120); // peor: mismo puntaje, más tiempo
      expect(await service.topNicks()).toEqual([
        { nick_norm: 'ana', nick: 'Ana', puntos: 500, nivel: 5, tiempo: 100 },
      ]);
      await service.saveHardScore(ana, 'Ana', 'dificil', 500, 7, 90); // mejor: menos tiempo
      expect((await service.topNicks())[0]).toMatchObject({ puntos: 500, nivel: 7, tiempo: 90 });
    });

    it('ordena por puntos y, si empatan, por menor tiempo; soltar el nick lo saca', async () => {
      const [ana, bruno, carla] = [newUser(), newUser(), newUser()];
      await service.reserveNick(ana, 'Ana');
      await service.reserveNick(bruno, 'Bruno');
      await service.reserveNick(carla, 'Carla');
      await service.saveHardScore(ana, 'Ana', 'dificil', 100, 2, 50);
      await service.saveHardScore(bruno, 'Bruno', 'dificil', 300, 4, 80);
      await service.saveHardScore(carla, 'Carla', 'dificil', 100, 2, 40);
      expect((await service.topNicks()).map((r) => r.nick)).toEqual(['Bruno', 'Carla', 'Ana']);
      await service.releaseNick(bruno, 'Bruno');
      expect((await service.topNicks()).map((r) => r.nick)).toEqual(['Carla', 'Ana']);
    });
  });

  describe('equipos', () => {
    async function players(count: number) {
      const list: { user: string; nick: string }[] = [];
      for (let i = 0; i < count; i++) {
        const user = newUser();
        const nick = `Jugador${String.fromCharCode(97 + i)}`;
        await service.reserveNick(user, nick);
        list.push({ user, nick });
      }
      return list;
    }

    it('crea un equipo con código y se suman hasta 5', async () => {
      const team = await players(6);
      const code = await service.createTeam(team[0].user, team[0].nick, 'Los Cubitos');
      expect(code).toMatch(/^[A-Z2-9]{6}$/);
      for (const p of team.slice(1, 5)) {
        expect(await service.joinTeam(p.user, p.nick, ` ${code.toLowerCase()} `)).toBe('Los Cubitos');
      }
      await expectMessage(service.joinTeam(team[5].user, team[5].nick, code), 'El equipo ya tiene 5 jugadores');
      await expectMessage(service.joinTeam(team[5].user, team[5].nick, 'ZZZZZZ'), 'No hay ningún equipo con ese código');

      const [mine] = await service.myTeam(team[2].user, team[2].nick);
      expect(mine).toEqual({
        nombre: 'Los Cubitos',
        codigo: code,
        integrantes: team.slice(0, 5).map((p) => p.nick),
        capitan: false,
      });
      expect((await service.myTeam(team[0].user, team[0].nick))[0].capitan).toBe(true);
      expect(await service.myTeam(team[5].user, team[5].nick)).toEqual([]);
    });

    it('seis que se suman a la vez no pasan de 5', async () => {
      const team = await players(7);
      const code = await service.createTeam(team[0].user, team[0].nick, 'Carrera');
      await Promise.allSettled(team.slice(1).map((p) => service.joinTeam(p.user, p.nick, code)));
      const saved = await teamModel.findOne({ code }).lean<any>();
      expect(saved.members).toHaveLength(5);
    });

    it('un nick está en un solo equipo y el nombre no se repite', async () => {
      const [a, b] = await players(2);
      const code = await service.createTeam(a.user, a.nick, 'Los Cubitos');
      await expectMessage(service.createTeam(a.user, a.nick, 'Otro equipo'), 'Ese nick ya está en un equipo: primero salí del otro');
      await expectMessage(service.createTeam(b.user, b.nick, 'Los Cub1tos'), 'Ya existe un equipo con ese nombre');
      await expectMessage(service.createTeam(b.user, b.nick, 'ab'), 'Nombre de equipo inválido: de 3 a 24 letras o números');
      await service.createTeam(b.user, b.nick, 'Rivales');
      await expectMessage(service.joinTeam(b.user, b.nick, code), 'Ese nick ya está en un equipo: primero salí del otro');
    });

    it('si sale el capitán pasa al más antiguo; si sale el último, se borra el equipo y su ranking', async () => {
      const [a, b, c] = await players(3);
      const code = await service.createTeam(a.user, a.nick, 'Los Cubitos');
      await service.joinTeam(b.user, b.nick, code);
      await service.joinTeam(c.user, c.nick, code);
      await service.saveTeamScore(c.user, c.nick, 1000, 10, 300);
      expect(await service.topTeams()).toEqual([
        { nombre: 'Los Cubitos', integrantes: `${a.nick} · ${b.nick} · ${c.nick}`, puntos: 1000, nivel: 10, tiempo: 300 },
      ]);

      await service.leaveTeam(a.user, a.nick);
      expect((await service.myTeam(b.user, b.nick))[0].capitan).toBe(true);
      await service.saveTeamScore(b.user, b.nick, 2000, 12, 400);
      expect((await service.topTeams())[0].integrantes).toBe(`${b.nick} · ${c.nick}`);

      await service.leaveTeam(b.user, b.nick);
      await service.releaseNick(c.user, c.nick); // soltar el nick también saca del equipo
      expect(await teamModel.countDocuments()).toBe(0);
      expect(await service.topTeams()).toEqual([]);
    });

    it('el puntaje de equipo pide estar en uno y respeta el tope', async () => {
      const [a] = await players(1);
      await expectMessage(service.saveTeamScore(a.user, a.nick, 10, 1, 1), 'Ese nick no está en ningún equipo');
      await service.createTeam(a.user, a.nick, 'Solito');
      await expectMessage(service.saveTeamScore(a.user, a.nick, 15_000_001, 1, 1), 'puntaje inválido');
      await service.saveTeamScore(a.user, a.nick, 15_000_000, 1, 1);
    });
  });

  describe('partidas', () => {
    it('guarda y carga la partida de un nick propio', async () => {
      const ana = newUser();
      await service.reserveNick(ana, 'Ana');
      expect(await service.loadGame(ana, 'Ana')).toBeNull();
      const data = { nivel: 7, $raro: { 'a.b': [1, 2] }, vidas: 3 };
      await service.saveGame(ana, 'Ana', data);
      expect(await service.loadGame(ana, 'Ana')).toEqual(data);
      await expectMessage(service.loadGame(newUser(), 'Ana'), 'Ese nick no es tuyo');
      await expectMessage(service.saveGame(ana, 'Ana', { x: 'a'.repeat(200_001) }), 'La partida es demasiado grande');
      await expectMessage(service.saveGame(ana, 'Ana', null), 'datos inválidos');

      await service.releaseNick(ana, 'Ana');
      expect(await saveModel.countDocuments()).toBe(0);
    });
  });
});

describe('Cubito Run - API HTTP', () => {
  let mongod: MongoMemoryServer;
  let app: INestApplication;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    const moduleRef = await Test.createTestingModule({
      imports: [MongooseModule.forRoot(mongod.getUri()), CubitoRunModule],
      providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
    })
      // En vez de verificar un token de Clerk, el usuario de la sesión viene en un header.
      .overrideGuard(ClerkAuthGuardOptional)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          req.userRequestId = req.headers['x-test-user'];
          return true;
        },
      })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    // Los índices únicos tienen que existir antes de probar choques.
    await Promise.all(Object.values(CUBITO_RUN_MODELS).map((name) => app.get(`${name}Model`).init()));
  });

  afterAll(async () => {
    await app.close();
    await mongod.stop();
  });

  const rpc = (fn: string, body: Record<string, unknown>, sessionUser?: string) => {
    const req = request(app.getHttpServer()).post(`/cubito-run/rest/v1/rpc/${fn}`);
    if (sessionUser) req.set('x-test-user', sessionUser);
    return req.send(body);
  };

  it('responde como Supabase: JSON en los resultados y `message` en los errores', async () => {
    const userId = new Types.ObjectId().toString();
    const token = gameToken(userId);

    const free = await rpc('nick_disponible', { p_nick: 'Cubito' });
    expect(free.status).toBe(200);
    expect(JSON.parse(free.text)).toBe(true);

    const reserved = await rpc('reservar_nick', { p_token: token, p_nick: 'Cubito' }, userId);
    expect(reserved.status).toBe(200);
    expect(JSON.parse(reserved.text)).toBeNull();

    expect(JSON.parse((await rpc('mis_nicks', { p_token: token }, userId)).text)).toEqual([{ nick: 'Cubito' }]);

    const code = await rpc('crear_equipo', { p_token: token, p_nick: 'Cubito', p_nombre: 'Equipo Uno' }, userId);
    expect(JSON.parse(code.text)).toMatch(/^[A-Z2-9]{6}$/);

    await rpc('guardar_puntaje_dificil', {
      p_token: token, p_nick: 'Cubito', p_modo: 'dificil', p_puntos: 900, p_nivel: 3, p_tiempo: 60,
    }, userId);
    const ranking = await request(app.getHttpServer()).get(
      '/cubito-run/rest/v1/ranking_nicks?select=nick_norm,nick,puntos,nivel,tiempo&order=puntos.desc,tiempo.asc&limit=100',
    );
    expect(ranking.body).toEqual([{ nick_norm: 'cubito', nick: 'Cubito', puntos: 900, nivel: 3, tiempo: 60 }]);
    const teams = await request(app.getHttpServer()).get('/cubito-run/rest/v1/ranking_equipos');
    expect(teams.body).toEqual([]);

    const otherUser = new Types.ObjectId().toString();
    const taken = await rpc('reservar_nick', { p_token: gameToken(otherUser), p_nick: 'Cub1to' }, otherUser);
    expect(taken.status).toBe(400);
    expect(taken.body.message).toBe('Ese nick ya es de otro jugador');

    const noSession = await rpc('mis_nicks', { p_token: token });
    expect(noSession.status).toBe(400);
    expect(noSession.body.message).toBe(NO_SESSION);

    const otherAccount = await rpc('mis_nicks', { p_token: token }, otherUser);
    expect(otherAccount.body.message).toBe(CHANGED_SESSION);

    const unknown = await rpc('borrar_todo', {});
    expect(unknown.status).toBe(404);

    // El ranking anónimo viejo se acepta y se descarta.
    const legacy = await rpc('guardar_puntaje', { p_jugador: 'x', p_nombre: 'Trucho', p_puntos: 999999 });
    expect(legacy.status).toBe(200);
  });
});
